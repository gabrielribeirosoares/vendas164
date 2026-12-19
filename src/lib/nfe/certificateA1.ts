import forge from "node-forge";
import { onlyDigits } from "./fiscalValidation.ts";

export const ICP_BRASIL_CNPJ_OID = "2.16.76.1.3.3";
export const ICP_BRASIL_CPF_OID = "2.16.76.1.3.1";

export interface ParsedA1Certificate {
  commonName: string;
  issuerName: string;
  serialNumber: string;
  cnpj: string | null;
  cnpjBase: string | null;
  validFrom: Date;
  validTo: Date;
  daysUntilExpiry: number;
  isExpired: boolean;
  isNotYetValid: boolean;
  certDerBase64: string;
  certPem: string;
  privateKeyPem: string;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function uint8ArrayToBinaryString(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return binary;
}

function extractPrintableTextFromAsn1(node: forge.asn1.Asn1): string {
  if (typeof node.value === "string") {
    // Handle nested DER inside OCTET STRING
    if (node.type === forge.asn1.Type.OCTETSTRING) {
      try {
        const inner = forge.asn1.fromDer(node.value);
        const nested = extractPrintableTextFromAsn1(inner);
        if (nested) return nested;
      } catch {
        // raw octet string bytes
      }
    }
    return node.value;
  }
  if (Array.isArray(node.value)) {
    for (const child of node.value) {
      const text = extractPrintableTextFromAsn1(child);
      if (text) return text;
    }
  }
  return "";
}

function findOidValueInAsn1(node: forge.asn1.Asn1, targetOid: string): string | null {
  if (!Array.isArray(node.value)) return null;

  for (let i = 0; i < node.value.length; i++) {
    const child = node.value[i];
    if (child.type === forge.asn1.Type.OID && typeof child.value === "string") {
      try {
        const oid = forge.asn1.derToOid(child.value);
        if (oid === targetOid && i + 1 < node.value.length) {
          const valText = extractPrintableTextFromAsn1(node.value[i + 1]);
          const digits = onlyDigits(valText);
          if (digits.length >= 14) return digits.slice(0, 14);
        }
      } catch {
        // ignore invalid OID
      }
    }
    const nested = findOidValueInAsn1(child, targetOid);
    if (nested) return nested;
  }
  return null;
}

function hasOidInCertificate(cert: forge.pki.Certificate, targetOid: string): boolean {
  const sanExt = cert.getExtension("subjectAltName") as
    | { value?: string; altNames?: Array<{ type: number; value?: unknown }> }
    | null;
  if (!sanExt) return false;
  if (Array.isArray(sanExt.altNames)) {
    for (const alt of sanExt.altNames) {
      if (alt.type === 0 && Array.isArray(alt.value) && alt.value[0]?.type === forge.asn1.Type.OID) {
        try {
          if (forge.asn1.derToOid(alt.value[0].value) === targetOid) return true;
        } catch {
          // ignore
        }
      }
    }
  }
  if (sanExt.value && typeof sanExt.value === "string") {
    try {
      const asn1 = forge.asn1.fromDer(sanExt.value);
      const walk = (node: forge.asn1.Asn1): boolean => {
        if (node.type === forge.asn1.Type.OID && typeof node.value === "string") {
          try {
            if (forge.asn1.derToOid(node.value) === targetOid) return true;
          } catch {
            // ignore
          }
        }
        return Array.isArray(node.value) && node.value.some(walk);
      };
      return walk(asn1);
    } catch {
      return false;
    }
  }
  return false;
}

function extractCnpjFromCertificate(cert: forge.pki.Certificate, commonName: string): string | null {
  const sanExt = cert.getExtension("subjectAltName") as
    | { value?: string; altNames?: Array<{ type: number; value?: unknown }> }
    | null;

  // Prefer parsed altNames array (type 0 = otherName) across all ICP-Brasil issuers
  if (Array.isArray(sanExt?.altNames)) {
    for (const entry of sanExt.altNames) {
      if (entry.type === 0 && Array.isArray(entry.value) && entry.value.length >= 2) {
        const oidNode = entry.value[0];
        if (oidNode?.type === forge.asn1.Type.OID && typeof oidNode.value === "string") {
          try {
            if (forge.asn1.derToOid(oidNode.value) === ICP_BRASIL_CNPJ_OID) {
              const valText = extractPrintableTextFromAsn1(entry.value[1]);
              const digits = onlyDigits(valText);
              if (digits.length >= 14) return digits.slice(0, 14);
            }
          } catch {
            // continue
          }
        }
      }
    }
  }

  if (sanExt?.value && typeof sanExt.value === "string") {
    try {
      const asn1 = forge.asn1.fromDer(sanExt.value);
      const oidCnpj = findOidValueInAsn1(asn1, ICP_BRASIL_CNPJ_OID);
      if (oidCnpj) return oidCnpj;
    } catch {
      // fallback below
    }
  }

  // Fallback: ICP-Brasil CN often ends with ":<14-digit-cnpj>"
  const cnMatch = commonName.match(/:\s*(\d{14})\s*$/) || commonName.match(/\b(\d{14})\b/);
  if (cnMatch) return cnMatch[1];

  return null;
}

function getAttrValue(attributes: forge.pki.CertificateField[], shortName: string): string {
  const found = attributes.find((attr) => attr.shortName === shortName || attr.name === shortName);
  return typeof found?.value === "string" ? found.value : "";
}

function selectSigningBag(
  p12: forge.pkcs12.Pkcs12Pfx,
): { cert: forge.pki.Certificate; privateKey: forge.pki.rsa.PrivateKey } {
  const certBags = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? [];
  const keyBags =
    p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] ?? [];
  const plainKeyBags = p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] ?? [];
  const allKeyBags = [...keyBags, ...plainKeyBags].filter((bag) => Boolean(bag.key));

  if (allKeyBags.length === 0) {
    throw new Error("Nenhuma chave privada encontrada no arquivo .pfx/.p12.");
  }
  const validCertBags = certBags.filter((bag) => Boolean(bag.cert));
  if (validCertBags.length === 0) {
    throw new Error("Nenhum certificado X.509 encontrado no arquivo .pfx/.p12.");
  }

  // Match certificate to private key by localKeyId first, then RSA modulus
  for (const keyBag of allKeyBags) {
    const keyId = keyBag.attributes?.localKeyId?.[0];
    if (keyId) {
      const matched = validCertBags.find((cb) => cb.attributes?.localKeyId?.[0] === keyId);
      if (matched?.cert && keyBag.key) {
        return { cert: matched.cert, privateKey: keyBag.key as forge.pki.rsa.PrivateKey };
      }
    }
    const rsaKey = keyBag.key as forge.pki.rsa.PrivateKey;
    if (rsaKey?.n) {
      const matchedByModulus = validCertBags.find((cb) => {
        const pub = cb.cert?.publicKey as forge.pki.rsa.PublicKey | undefined;
        return pub?.n && pub.n.equals(rsaKey.n);
      });
      if (matchedByModulus?.cert) {
        return { cert: matchedByModulus.cert, privateKey: rsaKey };
      }
    }
  }

  return {
    cert: validCertBags[0].cert!,
    privateKey: allKeyBags[0].key as forge.pki.rsa.PrivateKey,
  };
}

export function parsePfxCertificate(
  pfxBytes: Uint8Array,
  password: string,
  expectedStoreCnpj?: string,
  options?: { now?: Date },
): ParsedA1Certificate {
  if (!pfxBytes || pfxBytes.byteLength === 0) {
    throw new Error("Selecione um arquivo de certificado A1 (.pfx ou .p12).");
  }
  if (!password) {
    throw new Error("Informe a senha do certificado A1.");
  }

  let p12: forge.pkcs12.Pkcs12Pfx;
  try {
    const p12Der = uint8ArrayToBinaryString(pfxBytes);
    const p12Asn1 = forge.asn1.fromDer(p12Der);
    p12 = forge.pkcs12.pkcs12FromAsn1(p12Asn1, false, password);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (/mac|password|decrypt|padding|invalid/i.test(msg)) {
      throw new Error("Senha incorreta ou arquivo .pfx/.p12 inválido.");
    }
    throw new Error("Não foi possível ler o arquivo .pfx/.p12. Confira se é um certificado A1 válido.");
  }

  const { cert, privateKey } = selectSigningBag(p12);
  const now = options?.now ?? new Date();
  const validFrom = cert.validity.notBefore;
  const validTo = cert.validity.notAfter;
  const isExpired = validTo.getTime() < now.getTime();
  const isNotYetValid = validFrom.getTime() > now.getTime();
  const daysUntilExpiry = Math.ceil((validTo.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));

  const commonName = getAttrValue(cert.subject.attributes, "CN") || "Certificado A1";
  const issuerName = getAttrValue(cert.issuer.attributes, "CN") || getAttrValue(cert.issuer.attributes, "O") || "Autoridade Certificadora";
  const cnpj = extractCnpjFromCertificate(cert, commonName);
  const cnpjBase = cnpj ? cnpj.slice(0, 8) : null;

  if (isExpired) {
    throw new Error(
      `Certificado vencido em ${validTo.toLocaleDateString("pt-BR")}. Renove o e-CNPJ A1 para emitir NF-e.`,
    );
  }
  if (isNotYetValid) {
    throw new Error(
      `Certificado ainda não está válido (início em ${validFrom.toLocaleDateString("pt-BR")}).`,
    );
  }

  const expectedDigits = onlyDigits(expectedStoreCnpj);
  if (expectedDigits.length === 14) {
    if (!cnpj) {
      if (hasOidInCertificate(cert, ICP_BRASIL_CPF_OID)) {
        throw new Error(
          "Este certificado é um e-CPF (Pessoa Física). Para emitir NF-e de loja (CNPJ), a SEFAZ exige um certificado e-CNPJ A1.",
        );
      }
      throw new Error(
        "Não foi encontrado CNPJ no certificado (verifique se é um e-CNPJ ICP-Brasil e não um e-CPF).",
      );
    }
    if (cnpj.slice(0, 8) !== expectedDigits.slice(0, 8)) {
      throw new Error(
        `O CNPJ do certificado (${cnpj}) não pertence à mesma empresa do CNPJ cadastrado na loja (${expectedDigits}).`,
      );
    }
  }

  const certAsn1 = forge.pki.certificateToAsn1(cert);
  const certDerBytes = forge.asn1.toDer(certAsn1).getBytes();
  const certDerBase64 = forge.util.encode64(certDerBytes);

  return {
    commonName,
    issuerName,
    serialNumber: cert.serialNumber,
    cnpj,
    cnpjBase,
    validFrom,
    validTo,
    daysUntilExpiry,
    isExpired,
    isNotYetValid,
    certDerBase64,
    certPem: forge.pki.certificateToPem(cert),
    privateKeyPem: forge.pki.privateKeyToPem(privateKey),
  };
}
