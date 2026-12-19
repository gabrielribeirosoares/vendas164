import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PDFDocument } from "pdf-lib";
import { CODE128_PATTERNS, encodeCode128C } from "../src/lib/nfe/code128.ts";
import { generateDanfePdfBytes, parseNFeXmlForDanfe } from "../src/lib/nfe/danfePdf.ts";
import { buildNFeProcXml } from "../src/lib/nfe/sefazSoap.ts";
import { buildNFeXml } from "../src/lib/nfe/xmlBuilder.ts";
import { validateNFeXml } from "../src/lib/nfe/xmlValidator.ts";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

const baseStore = {
  store_id: "20000000-0000-4000-8000-000000000001",
  enabled: true,
  cnpj: "11222333000181",
  razao_social: "Loja Exemplo 164 LTDA",
  nome_fantasia: "Loja 164",
  inscricao_estadual: "ISENTO",
  crt: 1,
  cep: "88015100",
  logradouro: "Rua Felipe Schmidt",
  numero: "100",
  bairro: "Centro",
  municipio: "Florianópolis",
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
  default_ibs_cbs_cst: "000",
  default_ibs_cbs_cclasstrib: "000001",
  default_ibs_aliq: 0.05,
  default_ibs_mun_aliq: 0.05,
  default_cbs_aliq: 10.4,
  nat_op: "VENDA DE MERCADORIA",
  info_complementar: "Documento emitido por ME ou EPP optante pelo Simples Nacional.",
};

const baseBuyer = {
  document_type: "CPF",
  document_number: "52998224725",
  legal_name: "Colecionador Teste",
  email: "colecionador@example.com",
  cep: "01001000",
  logradouro: "Praça da Sé",
  numero: "1",
  bairro: "Sé",
  municipio: "São Paulo",
  codigo_municipio_ibge: "3550308",
  uf: "SP",
};

test("Code 128C encoder validates patterns and encodes 44-digit NF-e access key", () => {
  assert.equal(CODE128_PATTERNS.length, 107);
  for (let i = 0; i <= 105; i++) {
    const sum = CODE128_PATTERNS[i].split("").reduce((acc, d) => acc + Number(d), 0);
    assert.equal(sum, 11, `pattern ${i} must sum to 11`);
  }
  const stopSum = CODE128_PATTERNS[106].split("").reduce((acc, d) => acc + Number(d), 0);
  assert.equal(stopSum, 13);

  const key44 = "42261211222333000181550010000000011123456789";
  const modules = encodeCode128C(key44);
  // Start (6) + 22 pairs * 6 + Checksum (6) + Stop (7) = 151 alternating bar/space widths
  assert.equal(modules.length, 6 + 22 * 6 + 6 + 7);
  assert.throws(() => encodeCode128C("123"), /tamanho par/);
  assert.throws(() => encodeCode128C("42AB"), /numérica/);
});

test("NF-e XML supports 2027 standard rates (IBS UF 0.05% + IBS Mun 0.05% + CBS 10.40%)", () => {
  const built = buildNFeXml({
    store: { ...baseStore, environment: "producao" },
    buyer: baseBuyer,
    items: [{ code: "MGT-2027", description: "Porsche 911 GT3 RS 1:64", quantity: 2, unitPrice: 100 }],
    nNF: 1,
    dhEmi: "2027-01-15T10:00:00-03:00",
    cNF: "87654321",
  });

  assert.match(built.xml, /<gIBSUF><pIBSUF>0\.0500<\/pIBSUF><vIBSUF>0\.10<\/vIBSUF><\/gIBSUF>/);
  assert.match(built.xml, /<gIBSMun><pIBSMun>0\.0500<\/pIBSMun><vIBSMun>0\.10<\/vIBSMun><\/gIBSMun>/);
  assert.match(built.xml, /<vIBS>0\.20<\/vIBS>/);
  assert.match(built.xml, /<gCBS><pCBS>10\.4000<\/pCBS><vCBS>20\.80<\/vCBS><\/gCBS>/);
  assert.match(built.xml, /<vNFTot>221\.00<\/vNFTot>/);
  assert.equal(built.ibsTotal, 0.2);
  assert.equal(built.cbsTotal, 20.8);

  const check = validateNFeXml(built.xml);
  assert.equal(check.valid, true, check.errors.join("; "));
});

test("DANFE A4 PDF generator produces valid readable PDF for homologation and authorized nfeProc", async () => {
  const homolog = buildNFeXml({
    store: baseStore,
    buyer: baseBuyer,
    items: [{ code: "HW-RL", description: "Hot Wheels RLC Skyline R34", quantity: 1, unitPrice: 250 }],
    nNF: 1,
    dhEmi: "2027-01-15T10:00:00-03:00",
    cNF: "12345678",
  });

  const parsedHomolog = parseNFeXmlForDanfe(homolog.xml);
  assert.equal(parsedHomolog.tpAmb, "2");
  assert.equal(parsedHomolog.ibsCbsTot?.vIBSMun, "0.13");

  const homologPdf = await generateDanfePdfBytes(homolog.xml);
  assert.ok(homologPdf.byteLength > 2000);
  assert.equal(new TextDecoder().decode(homologPdf.subarray(0, 5)), "%PDF-");
  const loadedHomolog = await PDFDocument.load(homologPdf);
  assert.equal(loadedHomolog.getPageCount(), 1);
  assert.ok(Math.abs(loadedHomolog.getPage(0).getWidth() - 595.28) < 1);

  const prod = buildNFeXml({
    store: { ...baseStore, environment: "producao" },
    buyer: baseBuyer,
    items: [{ code: "MGT-01", description: "Mini GT Supra MK4", quantity: 1, unitPrice: 120 }],
    nNF: 2,
    dhEmi: "2027-01-15T11:00:00-03:00",
    cNF: "23456789",
  });
  const nfeProc = buildNFeProcXml(
    prod.xml,
    `<protNFe versao="4.00"><infProt><chNFe>${prod.chNFe}</chNFe><dhRecbto>2027-01-15T11:00:05-03:00</dhRecbto><nProt>142270000000123</nProt><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe>`,
  );
  const prodPdf = await generateDanfePdfBytes(nfeProc);
  assert.ok(prodPdf.byteLength > 2000);
  const loadedProd = await PDFDocument.load(prodPdf);
  assert.equal(loadedProd.getPageCount(), 1);
});

test("Phase 4 wires 2027 IBS Mun field, DANFE downloads, and buyer delivery in seller and collector UIs", async () => {
  const [fiscalTab, docsPanel, emitDialog, certCard, buyerCard, storeOrders, painel] = await Promise.all([
    read("src/components/vendedor/FiscalSettingsTab.tsx"),
    read("src/components/vendedor/NFeDocumentsPanel.tsx"),
    read("src/components/vendedor/EmitNFeDialog.tsx"),
    read("src/components/vendedor/CertificateA1SessionCard.tsx"),
    read("src/components/store/BuyerOrderNFeCard.tsx"),
    read("src/components/store/StoreOrdersTab.tsx"),
    read("src/routes/_authenticated/painel.tsx"),
  ]);

  assert.match(fiscalTab, /default_ibs_mun_aliq/);
  assert.match(fiscalTab, /Alíquota IBS Mun/);
  assert.match(docsPanel, /downloadDanfePdf/);
  assert.match(docsPanel, /delivered_buyer/);
  assert.match(emitDialog, /downloadDanfePdf/);
  assert.match(emitDialog, /WhatsApp/);
  assert.match(certCard, /openDanfePdfInNewTab/);
  assert.match(buyerCard, /downloadDanfePdf/);
  assert.match(buyerCard, /downloadXmlFile/);
  assert.match(storeOrders, /<BuyerOrderNFeCard/);
  assert.match(painel, /<BuyerOrderNFeCard/);
});
