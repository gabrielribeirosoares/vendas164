import assert from "node:assert/strict";
import { createVerify } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import forge from "node-forge";
import { buildNFeAccessKey, computeMod11Dv, validateAccessKey } from "../src/lib/nfe/accessKey.ts";
import { parsePfxCertificate, ICP_BRASIL_CNPJ_OID, ICP_BRASIL_CPF_OID } from "../src/lib/nfe/certificateA1.ts";
import {
  clearAllCertificateSessions,
  getStoreCertificateSession,
  setStoreCertificateSession,
} from "../src/lib/nfe/certificateSession.ts";
import {
  HOMOLOG_DEST_NAME,
  HOMOLOG_PROD_NAME,
  NFE_NAMESPACE,
  buildCancelEventXml,
  buildInutilizacaoXml,
  buildNFeXml,
} from "../src/lib/nfe/xmlBuilder.ts";
import { extractAndCanonicalizeElement, extractElementXml } from "../src/lib/nfe/xmlC14n.ts";
import { signNFeXml, verifyXmlSignature } from "../src/lib/nfe/xmlSigner.ts";
import { validateNFeXml } from "../src/lib/nfe/xmlValidator.ts";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

function buildTestPfx({ cnpj, password, notBefore, notAfter, includeSanOid = true }) {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = "01";
  cert.validity.notBefore = notBefore;
  cert.validity.notAfter = notAfter;

  const cn = includeSanOid ? `EMPRESA TESTE LTDA` : `EMPRESA TESTE LTDA:${cnpj}`;
  const attrs = [
    { name: "commonName", value: cn },
    { name: "countryName", value: "BR" },
    { name: "organizationName", value: "ICP-Brasil Teste" },
  ];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);

  if (includeSanOid && cnpj) {
    // Build DER subjectAltName extension with otherName OID 2.16.76.1.3.3 = CNPJ
    const otherNameAsn1 = forge.asn1.create(forge.asn1.Class.CONTEXT_SPECIFIC, 0, true, [
      forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.OID, false, forge.asn1.oidToDer(ICP_BRASIL_CNPJ_OID).getBytes()),
      forge.asn1.create(forge.asn1.Class.CONTEXT_SPECIFIC, 0, true, [
        forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.OCTETSTRING, false, cnpj),
      ]),
    ]);
    const sanSeq = forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.SEQUENCE, true, [otherNameAsn1]);
    cert.setExtensions([
      {
        name: "subjectAltName",
        value: forge.asn1.toDer(sanSeq).getBytes(),
      },
    ]);
  }

  cert.sign(keys.privateKey, forge.md.sha256.create());

  const p12Asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], password, {
    friendlyName: "test-a1",
    algorithm: "3des",
  });
  const derBytes = forge.asn1.toDer(p12Asn1).getBytes();
  const out = new Uint8Array(derBytes.length);
  for (let i = 0; i < derBytes.length; i++) out[i] = derBytes.charCodeAt(i);
  return out;
}

const baseStore = {
  store_id: "20000000-0000-4000-8000-000000000001",
  enabled: true,
  cnpj: "11222333000181",
  razao_social: "Miniaturas Teste LTDA",
  nome_fantasia: "Miniaturas 164",
  inscricao_estadual: "ISENTO",
  crt: 1,
  cep: "88015100",
  logradouro: "Rua Felipe Schmidt",
  numero: "100",
  bairro: "Centro",
  municipio: "Florianopolis",
  codigo_municipio_ibge: "4205407",
  uf: "SC",
  telefone: "48999998888",
  environment: "homologacao",
  nfe_series: 1,
  default_ncm: "95030099",
  default_cfop_intra: "5102",
  default_cfop_inter: "6102",
  default_origem: 0,
  default_unidade: "UN",
  default_csosn: "102",
  nat_op: "VENDA DE MERCADORIA",
  info_complementar: "Documento emitido por ME ou EPP optante pelo Simples Nacional.",
};

const baseBuyerSC = {
  document_type: "CPF",
  document_number: "52998224725",
  legal_name: "Gabriel Teste",
  email: "gabriel@example.com",
  cep: "88015100",
  logradouro: "Rua Teste",
  numero: "200",
  bairro: "Centro",
  municipio: "Florianopolis",
  codigo_municipio_ibge: "4205407",
  uf: "SC",
};

const baseBuyerSP = {
  ...baseBuyerSC,
  cep: "01001000",
  municipio: "Sao Paulo",
  codigo_municipio_ibge: "3550308",
  uf: "SP",
};

const now = new Date("2026-12-19T15:00:00Z");
const validFrom = new Date("2026-01-01T00:00:00Z");
const validTo = new Date("2027-12-31T23:59:59Z");
const expiredTo = new Date("2025-12-31T23:59:59Z");

test("access key generation and Mod 11 DV validation", () => {
  const { chNFe, cNF, cDV } = buildNFeAccessKey({
    cUF: "42",
    dhEmi: "2026-12-19T12:00:00-03:00",
    cnpj: "11.222.333/0001-81",
    serie: 1,
    nNF: 42,
    cNF: "87654321",
  });
  assert.equal(chNFe.length, 44);
  assert.equal(cNF, "87654321");
  assert.equal(cDV, computeMod11Dv(chNFe.slice(0, 43)));
  assert.equal(validateAccessKey(chNFe).valid, true);

  const tampered = `${chNFe.slice(0, 43)}${(Number(cDV) + 1) % 10}`;
  assert.equal(validateAccessKey(tampered).valid, false);
});

test("A1 .pfx parser validates ICP-Brasil OID CNPJ, branch CNPJ-base, password, and expiration", () => {
  const validPfx = buildTestPfx({ cnpj: "11222333000181", password: "secret", notBefore: validFrom, notAfter: validTo });
  const parsed = parsePfxCertificate(validPfx, "secret", "11222333000181", { now });
  assert.equal(parsed.cnpj, "11222333000181");
  assert.equal(parsed.cnpjBase, "11222333");
  assert.equal(parsed.isExpired, false);

  // Branch CNPJ with same 8-digit root is accepted per SEFAZ MOC rule
  const branchParsed = parsePfxCertificate(validPfx, "secret", "11222333000262", { now });
  assert.equal(branchParsed.cnpjBase, "11222333");

  // Wrong password rejected
  assert.throws(() => parsePfxCertificate(validPfx, "wrong", "11222333000181", { now }), /Senha incorreta/);

  // Expired certificate rejected
  const expiredPfx = buildTestPfx({ cnpj: "11222333000181", password: "secret", notBefore: new Date("2024-01-01"), notAfter: expiredTo });
  assert.throws(() => parsePfxCertificate(expiredPfx, "secret", "11222333000181", { now }), /vencido/i);

  // Different CNPJ-base rejected
  const wrongCnpjPfx = buildTestPfx({ cnpj: "99888777000166", password: "secret", notBefore: validFrom, notAfter: validTo });
  assert.throws(() => parsePfxCertificate(wrongCnpjPfx, "secret", "11222333000181", { now }), /não pertence à mesma empresa/i);

  // e-CPF (OID 2.16.76.1.3.1) gives explicit guidance message
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cpfCert = forge.pki.createCertificate();
  cpfCert.publicKey = keys.publicKey;
  cpfCert.serialNumber = "02";
  cpfCert.validity.notBefore = validFrom;
  cpfCert.validity.notAfter = validTo;
  const attrs = [{ name: "commonName", value: "JOAO TESTE:52998224725" }];
  cpfCert.setSubject(attrs);
  cpfCert.setIssuer(attrs);
  const otherCpf = forge.asn1.create(forge.asn1.Class.CONTEXT_SPECIFIC, 0, true, [
    forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.OID, false, forge.asn1.oidToDer(ICP_BRASIL_CPF_OID).getBytes()),
    forge.asn1.create(forge.asn1.Class.CONTEXT_SPECIFIC, 0, true, [
      forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.OCTETSTRING, false, "0101199052998224725"),
    ]),
  ]);
  const cpfSan = forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.SEQUENCE, true, [otherCpf]);
  cpfCert.setExtensions([{ name: "subjectAltName", value: forge.asn1.toDer(cpfSan).getBytes() }]);
  cpfCert.sign(keys.privateKey, forge.md.sha256.create());
  const cpfP12Der = forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cpfCert], "secret", { algorithm: "3des" })).getBytes();
  const cpfBytes = new Uint8Array(cpfP12Der.length);
  for (let i = 0; i < cpfP12Der.length; i++) cpfBytes[i] = cpfP12Der.charCodeAt(i);
  assert.throws(() => parsePfxCertificate(cpfBytes, "secret", "11222333000181", { now }), /e-CPF/);
});

test("buildNFeXml builds valid NF-e 4.00 XML for intra/interstate, homologation, and NT 2025.002 IBS/CBS", () => {
  // Intrastate SC -> SC, homologation
  const intra = buildNFeXml({
    store: baseStore,
    buyer: baseBuyerSC,
    items: [
      { code: "MGT001", description: "Skyline R34 Mini GT", quantity: 2, unitPrice: 120.5 },
    ],
    nNF: 1,
    dhEmi: "2026-12-19T12:00:00-03:00",
    cNF: "12345678",
  });
  assert.match(intra.xml, /<idDest>1<\/idDest>/);
  assert.match(intra.xml, /<CFOP>5102<\/CFOP>/);
  assert.ok(intra.xml.includes(`<xNome>${HOMOLOG_DEST_NAME}</xNome>`));
  assert.ok(intra.xml.includes(`<xProd>${HOMOLOG_PROD_NAME}</xProd>`));
  assert.equal(validateNFeXml(intra.xml).valid, true);

  // Interstate SC -> SP with NT 2025.002 IBS/CBS configured
  const interIbsCbs = buildNFeXml({
    store: {
      ...baseStore,
      environment: "producao",
      default_ibs_cbs_cst: "000",
      default_ibs_cbs_cclasstrib: "000001",
      default_ibs_aliq: 0.1,
      default_cbs_aliq: 0.9,
    },
    buyer: baseBuyerSP,
    items: [
      { code: "KH001", description: "Kaido House Silverado", quantity: 1, unitPrice: 350 },
    ],
    nNF: 7,
    dhEmi: "2026-12-19T12:00:00-03:00",
    cNF: "87654321",
    paymentMethod: "credit_card",
  });
  assert.match(interIbsCbs.xml, /<idDest>2<\/idDest>/);
  assert.match(interIbsCbs.xml, /<CFOP>6102<\/CFOP>/);
  assert.match(interIbsCbs.xml, /<IBSCBS><CST>000<\/CST><cClassTrib>000001<\/cClassTrib>/);
  assert.match(interIbsCbs.xml, /<gIBSUF><pIBSUF>0\.1000<\/pIBSUF><vIBSUF>0\.35<\/vIBSUF><\/gIBSUF>/);
  assert.match(interIbsCbs.xml, /<gCBS><pCBS>0\.9000<\/pCBS><vCBS>3\.15<\/vCBS><\/gCBS>/);
  assert.match(interIbsCbs.xml, /<IBSCBSTot><vBCIBSCBS>350\.00<\/vBCIBSCBS>/);
  assert.match(interIbsCbs.xml, /<vNFTot>353\.50<\/vNFTot>/);
  assert.equal(interIbsCbs.ibsTotal, 0.35);
  assert.equal(interIbsCbs.cbsTotal, 3.15);

  const check = validateNFeXml(interIbsCbs.xml);
  assert.equal(check.valid, true, check.errors.join("; "));
});

test("XML-DSig RSA-SHA1 signing passes internal verifier and independent node:crypto verification on NFe, cancel, and inut", () => {
  const pfx = buildTestPfx({ cnpj: "11222333000181", password: "secret", notBefore: validFrom, notAfter: validTo });
  const cert = parsePfxCertificate(pfx, "secret", "11222333000181", { now });

  const built = buildNFeXml({
    store: {
      ...baseStore,
      default_ibs_cbs_cst: "000",
      default_ibs_cbs_cclasstrib: "000001",
      default_ibs_aliq: 0.1,
      default_cbs_aliq: 0.9,
    },
    buyer: baseBuyerSC,
    items: [{ code: "HW01", description: "Hot Wheels RL", quantity: 1, unitPrice: 200 }],
    nNF: 5,
    dhEmi: "2026-12-19T12:00:00-03:00",
    cNF: "55443322",
  });

  const signedNfe = signNFeXml(built.xml, cert, "infNFe");
  assert.equal(verifyXmlSignature(signedNfe, "infNFe").valid, true);
  assert.equal(validateNFeXml(signedNfe, { requireSignature: true }).valid, true);

  // Independent verification using Node.js native crypto
  const sigFrag = extractElementXml(signedNfe, "Signature");
  const sigValueB64 = sigFrag.match(/<SignatureValue>([^<]+)<\/SignatureValue>/)[1];
  const { canonical: canonicalSignedInfo } = extractAndCanonicalizeElement(sigFrag, "SignedInfo", "http://www.w3.org/2000/09/xmldsig#");
  const verifier = createVerify("RSA-SHA1");
  verifier.update(canonicalSignedInfo, "utf8");
  assert.equal(verifier.verify(cert.certPem, Buffer.from(sigValueB64, "base64")), true);

  // Tamper detection
  const tampered = signedNfe.replace("<vNF>200.00</vNF>", "<vNF>1.00</vNF>");
  assert.equal(verifyXmlSignature(tampered, "infNFe").valid, false);
  assert.equal(validateNFeXml(tampered, { requireSignature: true }).valid, false);

  // Cancel event signing
  const cancel = buildCancelEventXml({
    cUF: "42",
    tpAmb: "2",
    cnpj: "11222333000181",
    chNFe: built.chNFe,
    nProt: "142260000000001",
    xJust: "Cancelamento solicitado pelo comprador em teste de homologacao.",
    dhEvento: "2026-12-19T12:15:00-03:00",
  });
  const signedCancel = signNFeXml(cancel.xml, cert, "infEvento");
  assert.equal(verifyXmlSignature(signedCancel, "infEvento").valid, true);

  // Inutilizacao signing
  const inut = buildInutilizacaoXml({
    cUF: "42",
    tpAmb: "2",
    ano: "26",
    cnpj: "11222333000181",
    serie: 1,
    nNFIni: 10,
    nNFFin: 12,
    xJust: "Quebra de sequencia numerica durante teste em homologacao.",
  });
  const signedInut = signNFeXml(inut.xml, cert, "infInut");
  assert.equal(verifyXmlSignature(signedInut, "infInut").valid, true);
  assert.ok(signedInut.includes(`xmlns="${NFE_NAMESPACE}"`));
});

test("certificateSession isolates stores strictly in RAM and never uses browser persistent storage", async () => {
  const pfxA = buildTestPfx({ cnpj: "11222333000181", password: "pwA", notBefore: validFrom, notAfter: validTo });
  const certA = parsePfxCertificate(pfxA, "pwA", "11222333000181", { now });

  clearAllCertificateSessions();
  setStoreCertificateSession("store-a", certA, pfxA, "pwA");
  assert.equal(getStoreCertificateSession("store-a")?.certificate.cnpj, "11222333000181");
  assert.equal(getStoreCertificateSession("store-b"), null);
  clearAllCertificateSessions();
  assert.equal(getStoreCertificateSession("store-a"), null);

  const [sessionSrc, certSrc, signerSrc] = await Promise.all([
    read("src/lib/nfe/certificateSession.ts"),
    read("src/lib/nfe/certificateA1.ts"),
    read("src/lib/nfe/xmlSigner.ts"),
  ]);
  for (const src of [sessionSrc, certSrc, signerSrc]) {
    assert.doesNotMatch(src, /\b(localStorage|sessionStorage|indexedDB)\s*[.[\(]/);
  }
});
