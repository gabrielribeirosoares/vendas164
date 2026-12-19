import { NFE_NAMESPACE } from "./xmlBuilder.ts";

const SOAP12_NS = "http://www.w3.org/2003/05/soap-envelope";

function wrapSoap12(wsdlActionNs: string, innerXml: string): string {
  return (
    `<?xml version="1.0" encoding="utf-8"?>` +
    `<soap12:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap12="${SOAP12_NS}">` +
    `<soap12:Body>` +
    `<nfeDadosMsg xmlns="${wsdlActionNs}">${innerXml}</nfeDadosMsg>` +
    `</soap12:Body>` +
    `</soap12:Envelope>`
  );
}

function stripXmlDeclaration(xml: string): string {
  return xml.replace(/^\s*<\?xml[^?]*\?>\s*/i, "").trim();
}

function getTag(xml: string, tag: string): string | undefined {
  const match = xml.match(new RegExp(`<(?:[\\w-]+:)?${tag}(?:\\s[^>]*)?>([^<]*)</(?:[\\w-]+:)?${tag}>`));
  return match ? match[1].trim() : undefined;
}

function extractBlock(xml: string, tag: string): string | undefined {
  const match = xml.match(new RegExp(`<(?:[\\w-]+:)?${tag}(?:\\s[^>]*)?>[\\s\\S]*?</(?:[\\w-]+:)?${tag}>`));
  return match ? match[0] : undefined;
}

export function buildAutorizacaoSoapEnvelope(
  signedNFeXml: string,
  idLote: string,
  indSinc: "1" | "0" = "1",
): string {
  const cleanNfe = stripXmlDeclaration(signedNFeXml);
  const cleanLote = String(idLote).replace(/\D/g, "").slice(0, 15) || "1";
  const enviNFe =
    `<enviNFe xmlns="${NFE_NAMESPACE}" versao="4.00">` +
    `<idLote>${cleanLote}</idLote>` +
    `<indSinc>${indSinc}</indSinc>` +
    cleanNfe +
    `</enviNFe>`;
  return wrapSoap12("http://www.portalfiscal.inf.br/nfe/wsdl/NFeAutorizacao4", enviNFe);
}

export function buildRetAutorizacaoSoapEnvelope(tpAmb: "1" | "2", nRec: string): string {
  const cleanRec = String(nRec).replace(/\D/g, "").slice(0, 15);
  const consReciNFe =
    `<consReciNFe xmlns="${NFE_NAMESPACE}" versao="4.00">` +
    `<tpAmb>${tpAmb}</tpAmb>` +
    `<nRec>${cleanRec}</nRec>` +
    `</consReciNFe>`;
  return wrapSoap12("http://www.portalfiscal.inf.br/nfe/wsdl/NFeRetAutorizacao4", consReciNFe);
}

export function buildRecepcaoEventoSoapEnvelope(signedEventoXml: string, idLote: string): string {
  const cleanEvento = stripXmlDeclaration(signedEventoXml);
  const cleanLote = String(idLote).replace(/\D/g, "").slice(0, 15) || "1";
  const envEvento =
    `<envEvento xmlns="${NFE_NAMESPACE}" versao="1.00">` +
    `<idLote>${cleanLote}</idLote>` +
    cleanEvento +
    `</envEvento>`;
  return wrapSoap12("http://www.portalfiscal.inf.br/nfe/wsdl/NFeRecepcaoEvento4", envEvento);
}

export function buildInutilizacaoSoapEnvelope(signedInutXml: string): string {
  const cleanInut = stripXmlDeclaration(signedInutXml);
  return wrapSoap12("http://www.portalfiscal.inf.br/nfe/wsdl/NFeInutilizacao4", cleanInut);
}

export function buildStatusServicoSoapEnvelope(cUF: string, tpAmb: "1" | "2"): string {
  const cleanUF = String(cUF).replace(/\D/g, "").padStart(2, "0").slice(-2);
  const consStatServ =
    `<consStatServ xmlns="${NFE_NAMESPACE}" versao="4.00">` +
    `<tpAmb>${tpAmb}</tpAmb>` +
    `<cUF>${cleanUF}</cUF>` +
    `<xServ>STATUS</xServ>` +
    `</consStatServ>`;
  return wrapSoap12("http://www.portalfiscal.inf.br/nfe/wsdl/NFeStatusServico4", consStatServ);
}

export function parseAutorizacaoResponse(soapXml: string): {
  cStat: string;
  xMotivo: string;
  nProt?: string;
  dhRecbto?: string;
  chNFe?: string;
  nRec?: string;
  protNFeXml?: string;
} {
  const protNFeXml = extractBlock(soapXml, "protNFe");
  if (protNFeXml) {
    return {
      cStat: getTag(protNFeXml, "cStat") || "",
      xMotivo: getTag(protNFeXml, "xMotivo") || "",
      nProt: getTag(protNFeXml, "nProt"),
      dhRecbto: getTag(protNFeXml, "dhRecbto"),
      chNFe: getTag(protNFeXml, "chNFe"),
      protNFeXml,
    };
  }
  return {
    cStat: getTag(soapXml, "cStat") || "",
    xMotivo: getTag(soapXml, "xMotivo") || "",
    nRec: getTag(soapXml, "nRec"),
    dhRecbto: getTag(soapXml, "dhRecbto"),
  };
}

export function parseEventoResponse(soapXml: string): {
  cStat: string;
  xMotivo: string;
  nProt?: string;
  dhRegEvento?: string;
  retEventoXml?: string;
} {
  const retEventoXml = extractBlock(soapXml, "retEvento");
  const target = retEventoXml || soapXml;
  return {
    cStat: getTag(target, "cStat") || "",
    xMotivo: getTag(target, "xMotivo") || "",
    nProt: getTag(target, "nProt"),
    dhRegEvento: getTag(target, "dhRegEvento"),
    retEventoXml,
  };
}

export function parseInutilizacaoResponse(soapXml: string): {
  cStat: string;
  xMotivo: string;
  nProt?: string;
  dhRecbto?: string;
  retInutNFeXml?: string;
} {
  const retInutNFeXml = extractBlock(soapXml, "retInutNFe");
  const target = retInutNFeXml || soapXml;
  return {
    cStat: getTag(target, "cStat") || "",
    xMotivo: getTag(target, "xMotivo") || "",
    nProt: getTag(target, "nProt"),
    dhRecbto: getTag(target, "dhRecbto"),
    retInutNFeXml,
  };
}

export function parseStatusServicoResponse(soapXml: string): {
  cStat: string;
  xMotivo: string;
  tMed?: string;
  dhRecbto?: string;
} {
  return {
    cStat: getTag(soapXml, "cStat") || "",
    xMotivo: getTag(soapXml, "xMotivo") || "",
    tMed: getTag(soapXml, "tMed"),
    dhRecbto: getTag(soapXml, "dhRecbto"),
  };
}

export function buildNFeProcXml(signedNFeXml: string, protNFeXml: string): string {
  return (
    `<?xml version="1.0" encoding="utf-8"?>` +
    `<nfeProc xmlns="${NFE_NAMESPACE}" versao="4.00">` +
    stripXmlDeclaration(signedNFeXml) +
    stripXmlDeclaration(protNFeXml) +
    `</nfeProc>`
  );
}

export function buildProcEventoNFeXml(signedEventoXml: string, retEventoXml: string): string {
  return (
    `<?xml version="1.0" encoding="utf-8"?>` +
    `<procEventoNFe xmlns="${NFE_NAMESPACE}" versao="1.00">` +
    stripXmlDeclaration(signedEventoXml) +
    stripXmlDeclaration(retEventoXml) +
    `</procEventoNFe>`
  );
}

export function extractSefazHttpError(statusCode: number, body: string): string | null {
  const raw = String(body || "");
  const hasCStat = /<(?:[\w-]+:)?cStat(?:\s[^>]*)?>\s*\d+\s*<\/(?:[\w-]+:)?cStat>/.test(raw);
  if (hasCStat) return null;

  // SOAP 1.2 Reason/Text or SOAP 1.1 faultstring
  const soapReason =
    raw.match(/<(?:[\w-]+:)?Reason[^>]*>[\s\S]*?<(?:[\w-]+:)?Text[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?Text>/i)?.[1] ??
    raw.match(/<(?:[\w-]+:)?faultstring[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?faultstring>/i)?.[1];
  if (soapReason) {
    const clean = soapReason.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 240);
    return `SEFAZ retornou erro SOAP (HTTP ${statusCode || "?"}): ${clean}`;
  }

  if (statusCode === 401 || statusCode === 403) {
    return `SEFAZ recusou a conexão mTLS (HTTP ${statusCode}). Verifique se o certificado A1 é um e-CNPJ ICP-Brasil válido (não autoassinado, não vencido e não revogado) e credenciado na UF.`;
  }

  const stripped = raw
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);

  if (statusCode >= 400) {
    return stripped
      ? `Resposta inesperada da SEFAZ (HTTP ${statusCode}): ${stripped}`
      : `SEFAZ retornou erro HTTP ${statusCode} sem detalhe XML.`;
  }

  return stripped
    ? `Resposta inesperada da SEFAZ sem cStat (HTTP ${statusCode || "?"}): ${stripped}`
    : `SEFAZ respondeu sem código cStat (HTTP ${statusCode || "?"}).`;
}
