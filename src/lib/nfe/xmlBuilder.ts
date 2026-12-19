import { buildNFeAccessKey } from "./accessKey.ts";
import {
  getUfInfo,
  isValidCfop,
  isValidNcm,
  onlyDigits,
  validateBuyerFiscalProfile,
  validateStoreFiscalReadiness,
  type BuyerFiscalProfile,
  type StoreFiscalSettings,
} from "./fiscalValidation.ts";

export const NFE_NAMESPACE = "http://www.portalfiscal.inf.br/nfe";
export const HOMOLOG_DEST_NAME = "NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL";
export const HOMOLOG_PROD_NAME = "NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL";

export type NFePaymentMethod = "pix" | "credit_card" | "debit_card" | "cash" | "other";

export interface NFeItemInput {
  code: string;
  description: string;
  quantity: number;
  unitPrice: number;
  discount?: number;
  ncm?: string | null;
  cest?: string | null;
  cfop?: string | null;
  origem?: number | null;
  unidade?: string | null;
  csosn?: string | null;
  ibsCbsCst?: string | null;
  ibsCbsCClassTrib?: string | null;
  ibsAliq?: number | null;
  ibsMunAliq?: number | null;
  cbsAliq?: number | null;
}

export interface NFeBuildInput {
  store: StoreFiscalSettings;
  buyer: BuyerFiscalProfile;
  items: NFeItemInput[];
  nNF: number;
  serie?: number;
  dhEmi?: Date | string;
  cNF?: string;
  paymentMethod?: NFePaymentMethod;
  discountTotal?: number;
  freightTotal?: number;
  infoComplementar?: string;
}

export interface NFeBuildResult {
  xml: string;
  chNFe: string;
  cNF: string;
  cDV: string;
  infNFeId: string;
  totalValue: number;
  ibsTotal: number;
  cbsTotal: number;
}

export function cleanXmlText(value: string | null | undefined, maxLen?: number): string {
  const cleaned = String(value ?? "")
    // Strip forbidden XML control characters
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return typeof maxLen === "number" ? cleaned.slice(0, maxLen).trim() : cleaned;
}

export function escapeXml(value: string | null | undefined, maxLen?: number): string {
  return cleanXmlText(value, maxLen)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function fmtMoney(value: number): string {
  return (Number.isFinite(value) ? value : 0).toFixed(2);
}

function fmtQtyOrUnit(value: number): string {
  return (Number.isFinite(value) ? value : 0).toFixed(4);
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatNFeDateTime(input?: Date | string): string {
  if (typeof input === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/.test(input)) {
    return input;
  }
  const date = input ? (input instanceof Date ? input : new Date(input)) : new Date();
  if (Number.isNaN(date.getTime())) {
    throw new Error("Data de emissão inválida.");
  }
  const brt = new Date(date.getTime() - 3 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${brt.getUTCFullYear()}-${pad(brt.getUTCMonth() + 1)}-${pad(brt.getUTCDate())}T${pad(brt.getUTCHours())}:${pad(brt.getUTCMinutes())}:${pad(brt.getUTCSeconds())}-03:00`;
}

function mapPaymentCode(method: NFePaymentMethod = "pix"): string {
  switch (method) {
    case "pix":
      return "17";
    case "credit_card":
      return "03";
    case "debit_card":
      return "04";
    case "cash":
      return "01";
    default:
      return "99";
  }
}

function resolveCfop(
  itemCfop: string | null | undefined,
  defaultIntra: string,
  defaultInter: string,
  isInterstate: boolean,
): string {
  const cleanItem = onlyDigits(itemCfop);
  if (cleanItem && isValidCfop(cleanItem)) {
    if (isInterstate && cleanItem.startsWith("5")) return `6${cleanItem.slice(1)}`;
    if (!isInterstate && cleanItem.startsWith("6")) return `5${cleanItem.slice(1)}`;
    return cleanItem;
  }
  return onlyDigits(isInterstate ? defaultInter : defaultIntra);
}

function buildIcmsSimplesXml(orig: number, csosn: string): string {
  const cleanCsosn = csosn.trim();
  if (cleanCsosn === "101") {
    return `<ICMS><ICMSSN101><orig>${orig}</orig><CSOSN>101</CSOSN><pCredSN>0.0000</pCredSN><vCredICMSSN>0.00</vCredICMSSN></ICMSSN101></ICMS>`;
  }
  if (cleanCsosn === "201") {
    return `<ICMS><ICMSSN201><orig>${orig}</orig><CSOSN>201</CSOSN><modBCST>4</modBCST><vBCST>0.00</vBCST><pICMSST>0.0000</pICMSST><vICMSST>0.00</vICMSST><pCredSN>0.0000</pCredSN><vCredICMSSN>0.00</vCredICMSSN></ICMSSN201></ICMS>`;
  }
  if (cleanCsosn === "202" || cleanCsosn === "203") {
    return `<ICMS><ICMSSN202><orig>${orig}</orig><CSOSN>${cleanCsosn}</CSOSN><modBCST>4</modBCST><vBCST>0.00</vBCST><pICMSST>0.0000</pICMSST><vICMSST>0.00</vICMSST></ICMSSN202></ICMS>`;
  }
  if (cleanCsosn === "500") {
    return `<ICMS><ICMSSN500><orig>${orig}</orig><CSOSN>500</CSOSN><vBCSTRet>0.00</vBCSTRet><pST>0.0000</pST><vICMSSubstituto>0.00</vICMSSubstituto><vICMSSTRet>0.00</vICMSSTRet></ICMSSN500></ICMS>`;
  }
  if (cleanCsosn === "900") {
    return `<ICMS><ICMSSN900><orig>${orig}</orig><CSOSN>900</CSOSN></ICMSSN900></ICMS>`;
  }
  // 102, 103, 300, 400
  const sn102Code = ["102", "103", "300", "400"].includes(cleanCsosn) ? cleanCsosn : "102";
  return `<ICMS><ICMSSN102><orig>${orig}</orig><CSOSN>${sn102Code}</CSOSN></ICMSSN102></ICMS>`;
}

export function buildNFeXml(input: NFeBuildInput): NFeBuildResult {
  const { store, buyer, items } = input;

  const storeCheck = validateStoreFiscalReadiness(store);
  if (!storeCheck.readyForHomologacao) {
    throw new Error(`Configuração fiscal da loja incompleta: ${storeCheck.missingFields[0]}.`);
  }

  const buyerCheck = validateBuyerFiscalProfile(buyer);
  if (!buyerCheck.valid) {
    throw new Error(`Dados fiscais do comprador inválidos: ${buyerCheck.errors[0]}`);
  }

  if (!items || items.length === 0) {
    throw new Error("A NF-e precisa ter ao menos 1 item.");
  }

  const emitUf = getUfInfo(store.uf);
  const destUf = getUfInfo(buyer.uf);
  if (!emitUf || !destUf) {
    throw new Error("UF do emitente ou do destinatário inválida.");
  }

  const serie = input.serie ?? store.nfe_series ?? 1;
  const nNF = Math.trunc(input.nNF);
  if (!Number.isInteger(nNF) || nNF < 1 || nNF > 999999999) {
    throw new Error("Número da NF-e (nNF) inválido.");
  }

  const dhEmi = formatNFeDateTime(input.dhEmi);
  const emitCnpj = onlyDigits(store.cnpj);
  const emitIe = store.inscricao_estadual.trim().toUpperCase() === "ISENTO" ? "ISENTO" : onlyDigits(store.inscricao_estadual);
  const tpAmb = store.environment === "producao" ? "1" : "2";
  const isInterstate = emitUf.code !== destUf.code;
  const idDest = isInterstate ? "2" : "1";

  const { chNFe, cNF, cDV } = buildNFeAccessKey({
    cUF: emitUf.cUF,
    dhEmi,
    cnpj: emitCnpj,
    mod: "55",
    serie,
    nNF,
    tpEmis: "1",
    cNF: input.cNF,
  });
  const infNFeId = `NFe${chNFe}`;

  // Emitente
  const emitFone = onlyDigits(store.telefone);
  const emitXml = [
    `<emit>`,
    `<CNPJ>${emitCnpj}</CNPJ>`,
    `<xNome>${escapeXml(store.razao_social, 60)}</xNome>`,
    store.nome_fantasia?.trim() ? `<xFant>${escapeXml(store.nome_fantasia, 60)}</xFant>` : "",
    `<enderEmit>`,
    `<xLgr>${escapeXml(store.logradouro, 60)}</xLgr>`,
    `<nro>${escapeXml(store.numero, 60)}</nro>`,
    store.complemento?.trim() ? `<xCpl>${escapeXml(store.complemento, 60)}</xCpl>` : "",
    `<xBairro>${escapeXml(store.bairro, 60)}</xBairro>`,
    `<cMun>${onlyDigits(store.codigo_municipio_ibge)}</cMun>`,
    `<xMun>${escapeXml(store.municipio, 60)}</xMun>`,
    `<UF>${emitUf.code}</UF>`,
    `<CEP>${onlyDigits(store.cep)}</CEP>`,
    `<cPais>1058</cPais>`,
    `<xPais>BRASIL</xPais>`,
    emitFone.length >= 6 && emitFone.length <= 14 ? `<fone>${emitFone}</fone>` : "",
    `</enderEmit>`,
    `<IE>${escapeXml(emitIe)}</IE>`,
    `<CRT>${Number(store.crt) === 4 ? "4" : "1"}</CRT>`,
    `</emit>`,
  ].join("");

  // Destinatário
  const buyerDoc = onlyDigits(buyer.document_number);
  const buyerIeDigits = buyer.ie?.trim().toUpperCase() === "ISENTO" ? "" : onlyDigits(buyer.ie);
  const isContributorPj = buyerDoc.length === 14 && buyerIeDigits.length >= 8;
  const indIEDest = isContributorPj ? "1" : "9";
  const destName = tpAmb === "2" ? HOMOLOG_DEST_NAME : escapeXml(buyer.legal_name, 60);
  const buyerFone = onlyDigits(buyer.phone);

  const destXml = [
    `<dest>`,
    buyerDoc.length === 14 ? `<CNPJ>${buyerDoc}</CNPJ>` : `<CPF>${buyerDoc}</CPF>`,
    `<xNome>${destName}</xNome>`,
    `<enderDest>`,
    `<xLgr>${escapeXml(buyer.logradouro, 60)}</xLgr>`,
    `<nro>${escapeXml(buyer.numero, 60)}</nro>`,
    buyer.complemento?.trim() ? `<xCpl>${escapeXml(buyer.complemento, 60)}</xCpl>` : "",
    `<xBairro>${escapeXml(buyer.bairro, 60)}</xBairro>`,
    `<cMun>${onlyDigits(buyer.codigo_municipio_ibge)}</cMun>`,
    `<xMun>${escapeXml(buyer.municipio, 60)}</xMun>`,
    `<UF>${destUf.code}</UF>`,
    `<CEP>${onlyDigits(buyer.cep)}</CEP>`,
    `<cPais>1058</cPais>`,
    `<xPais>BRASIL</xPais>`,
    buyerFone.length >= 6 && buyerFone.length <= 14 ? `<fone>${buyerFone}</fone>` : "",
    `</enderDest>`,
    `<indIEDest>${indIEDest}</indIEDest>`,
    isContributorPj ? `<IE>${buyerIeDigits}</IE>` : "",
    buyer.email?.trim() ? `<email>${escapeXml(buyer.email, 60)}</email>` : "",
    `</dest>`,
  ].join("");

  // Itens
  let totalProd = 0;
  let totalDesc = round2(Math.max(0, Number(input.discountTotal ?? 0)));
  let totalItemDisc = 0;
  const totalFreight = round2(Math.max(0, Number(input.freightTotal ?? 0)));

  let hasIbsCbs = false;
  let totalBcIbsCbs = 0;
  let totalIbsUf = 0;
  let totalIbsMun = 0;
  let totalIbs = 0;
  let totalCbs = 0;

  const detParts: string[] = [];
  items.forEach((item, index) => {
    const nItem = index + 1;
    const qty = Number(item.quantity);
    const unitPrice = Number(item.unitPrice);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new Error(`Quantidade inválida no item ${nItem}.`);
    }
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      throw new Error(`Valor unitário inválido no item ${nItem}.`);
    }

    const vProd = round2(qty * unitPrice);
    const vDescItem = round2(Math.max(0, Number(item.discount ?? 0)));
    totalProd = round2(totalProd + vProd);
    totalItemDisc = round2(totalItemDisc + vDescItem);

    const ncm = onlyDigits(item.ncm) || onlyDigits(store.default_ncm);
    if (!isValidNcm(ncm)) {
      throw new Error(`NCM inválido no item ${nItem}: ${ncm}`);
    }
    const cfop = resolveCfop(item.cfop, store.default_cfop_intra, store.default_cfop_inter, isInterstate);
    if (!isValidCfop(cfop)) {
      throw new Error(`CFOP inválido no item ${nItem}: ${cfop}`);
    }
    const orig = item.origem !== null && item.origem !== undefined ? Number(item.origem) : Number(store.default_origem || 0);
    const unidade = cleanXmlText(item.unidade || store.default_unidade || "UN", 6).toUpperCase();
    const csosn = cleanXmlText(item.csosn || store.default_csosn || "102", 3);
    const xProd = tpAmb === "2" && nItem === 1 ? HOMOLOG_PROD_NAME : escapeXml(item.description, 120);
    const cest = onlyDigits(item.cest);

    // NT 2025.002 — IBS/CBS (optional while store/accountant defines it)
    const ibsCbsCst = onlyDigits(item.ibsCbsCst ?? store.default_ibs_cbs_cst);
    const ibsCbsCClassTrib = onlyDigits(item.ibsCbsCClassTrib ?? store.default_ibs_cbs_cclasstrib);
    let ibsCbsXml = "";
    if (ibsCbsCst.length === 3 && ibsCbsCClassTrib.length === 6) {
      hasIbsCbs = true;
      const vBC = round2(Math.max(0, vProd - vDescItem));
      const pIBSUF = Number(item.ibsAliq ?? store.default_ibs_aliq ?? 0);
      const pIBSMun = Number(item.ibsMunAliq ?? store.default_ibs_mun_aliq ?? 0);
      const pCBS = Number(item.cbsAliq ?? store.default_cbs_aliq ?? 0);
      const vIBSUF = round2((vBC * pIBSUF) / 100);
      const vIBSMun = round2((vBC * pIBSMun) / 100);
      const vIBS = round2(vIBSUF + vIBSMun);
      const vCBS = round2((vBC * pCBS) / 100);

      totalBcIbsCbs = round2(totalBcIbsCbs + vBC);
      totalIbsUf = round2(totalIbsUf + vIBSUF);
      totalIbsMun = round2(totalIbsMun + vIBSMun);
      totalIbs = round2(totalIbs + vIBS);
      totalCbs = round2(totalCbs + vCBS);

      ibsCbsXml = [
        `<IBSCBS>`,
        `<CST>${ibsCbsCst}</CST>`,
        `<cClassTrib>${ibsCbsCClassTrib}</cClassTrib>`,
        `<gIBSCBS>`,
        `<vBC>${fmtMoney(vBC)}</vBC>`,
        `<gIBSUF><pIBSUF>${fmtQtyOrUnit(pIBSUF)}</pIBSUF><vIBSUF>${fmtMoney(vIBSUF)}</vIBSUF></gIBSUF>`,
        `<gIBSMun><pIBSMun>${fmtQtyOrUnit(pIBSMun)}</pIBSMun><vIBSMun>${fmtMoney(vIBSMun)}</vIBSMun></gIBSMun>`,
        `<vIBS>${fmtMoney(vIBS)}</vIBS>`,
        `<gCBS><pCBS>${fmtQtyOrUnit(pCBS)}</pCBS><vCBS>${fmtMoney(vCBS)}</vCBS></gCBS>`,
        `</gIBSCBS>`,
        `</IBSCBS>`,
      ].join("");
    }

    detParts.push(
      [
        `<det nItem="${nItem}">`,
        `<prod>`,
        `<cProd>${escapeXml(item.code || String(nItem), 60)}</cProd>`,
        `<cEAN>SEM GTIN</cEAN>`,
        `<xProd>${xProd}</xProd>`,
        `<NCM>${ncm}</NCM>`,
        cest.length === 7 ? `<CEST>${cest}</CEST>` : "",
        `<CFOP>${cfop}</CFOP>`,
        `<uCom>${escapeXml(unidade)}</uCom>`,
        `<qCom>${fmtQtyOrUnit(qty)}</qCom>`,
        `<vUnCom>${fmtQtyOrUnit(unitPrice)}</vUnCom>`,
        `<vProd>${fmtMoney(vProd)}</vProd>`,
        `<cEANTrib>SEM GTIN</cEANTrib>`,
        `<uTrib>${escapeXml(unidade)}</uTrib>`,
        `<qTrib>${fmtQtyOrUnit(qty)}</qTrib>`,
        `<vUnTrib>${fmtQtyOrUnit(unitPrice)}</vUnTrib>`,
        vDescItem > 0 ? `<vDesc>${fmtMoney(vDescItem)}</vDesc>` : "",
        `<indTot>1</indTot>`,
        `</prod>`,
        `<imposto>`,
        buildIcmsSimplesXml(orig, csosn),
        `<PIS><PISOutr><CST>99</CST><vBC>0.00</vBC><pPIS>0.0000</pPIS><vPIS>0.00</vPIS></PISOutr></PIS>`,
        `<COFINS><COFINSOutr><CST>99</CST><vBC>0.00</vBC><pCOFINS>0.0000</pCOFINS><vCOFINS>0.00</vCOFINS></COFINSOutr></COFINS>`,
        ibsCbsXml,
        `</imposto>`,
        `</det>`,
      ].join(""),
    );
  });

  if (totalItemDisc > 0) totalDesc = totalItemDisc;
  const vNF = round2(Math.max(0, totalProd - totalDesc + totalFreight));
  const vNFTot = round2(vNF + totalIbs + totalCbs);

  const ibsCbsTotXml = hasIbsCbs
    ? [
        `<IBSCBSTot>`,
        `<vBCIBSCBS>${fmtMoney(totalBcIbsCbs)}</vBCIBSCBS>`,
        `<gIBS>`,
        `<gIBSUF><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSUF>${fmtMoney(totalIbsUf)}</vIBSUF></gIBSUF>`,
        `<gIBSMun><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSMun>${fmtMoney(totalIbsMun)}</vIBSMun></gIBSMun>`,
        `<vIBS>${fmtMoney(totalIbs)}</vIBS>`,
        `<vCredPres>0.00</vCredPres>`,
        `<vCredPresCondSus>0.00</vCredPresCondSus>`,
        `</gIBS>`,
        `<gCBS>`,
        `<vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vCBS>${fmtMoney(totalCbs)}</vCBS><vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus>`,
        `</gCBS>`,
        `</IBSCBSTot>`,
        `<vNFTot>${fmtMoney(vNFTot)}</vNFTot>`,
      ].join("")
    : "";

  const totalXml = [
    `<total>`,
    `<ICMSTot>`,
    `<vBC>0.00</vBC>`,
    `<vICMS>0.00</vICMS>`,
    `<vICMSDeson>0.00</vICMSDeson>`,
    `<vFCP>0.00</vFCP>`,
    `<vBCST>0.00</vBCST>`,
    `<vST>0.00</vST>`,
    `<vFCPST>0.00</vFCPST>`,
    `<vFCPSTRet>0.00</vFCPSTRet>`,
    `<vProd>${fmtMoney(totalProd)}</vProd>`,
    `<vFrete>${fmtMoney(totalFreight)}</vFrete>`,
    `<vSeg>0.00</vSeg>`,
    `<vDesc>${fmtMoney(totalDesc)}</vDesc>`,
    `<vII>0.00</vII>`,
    `<vIPI>0.00</vIPI>`,
    `<vIPIDevol>0.00</vIPIDevol>`,
    `<vPIS>0.00</vPIS>`,
    `<vCOFINS>0.00</vCOFINS>`,
    `<vOutro>0.00</vOutro>`,
    `<vNF>${fmtMoney(vNF)}</vNF>`,
    `</ICMSTot>`,
    ibsCbsTotXml,
    `</total>`,
  ].join("");

  const ideXml = [
    `<ide>`,
    `<cUF>${emitUf.cUF}</cUF>`,
    `<cNF>${cNF}</cNF>`,
    `<natOp>${escapeXml(store.nat_op || "VENDA DE MERCADORIA", 60)}</natOp>`,
    `<mod>55</mod>`,
    `<serie>${serie}</serie>`,
    `<nNF>${nNF}</nNF>`,
    `<dhEmi>${dhEmi}</dhEmi>`,
    `<tpNF>1</tpNF>`,
    `<idDest>${idDest}</idDest>`,
    `<cMunFG>${onlyDigits(store.codigo_municipio_ibge)}</cMunFG>`,
    `<tpImp>1</tpImp>`,
    `<tpEmis>1</tpEmis>`,
    `<cDV>${cDV}</cDV>`,
    `<tpAmb>${tpAmb}</tpAmb>`,
    `<finNFe>1</finNFe>`,
    `<indFinal>1</indFinal>`,
    `<indPres>2</indPres>`,
    `<procEmi>0</procEmi>`,
    `<verProc>Vendas164-1.0</verProc>`,
    `</ide>`,
  ].join("");

  const tPag = mapPaymentCode(input.paymentMethod);
  const transpXml = `<transp><modFrete>9</modFrete></transp>`;
  const pagXml = `<pag><detPag><indPag>0</indPag><tPag>${tPag}</tPag><vPag>${fmtMoney(vNF)}</vPag></detPag></pag>`;

  const infCpl = cleanXmlText(input.infoComplementar ?? store.info_complementar, 5000);
  const infAdicXml = infCpl ? `<infAdic><infCpl>${escapeXml(infCpl)}</infCpl></infAdic>` : "";

  const xml = [
    `<NFe xmlns="${NFE_NAMESPACE}">`,
    `<infNFe Id="${infNFeId}" versao="4.00">`,
    ideXml,
    emitXml,
    destXml,
    detParts.join(""),
    totalXml,
    transpXml,
    pagXml,
    infAdicXml,
    `</infNFe>`,
    `</NFe>`,
  ].join("");

  return {
    xml,
    chNFe,
    cNF,
    cDV,
    infNFeId,
    totalValue: vNF,
    ibsTotal: totalIbs,
    cbsTotal: totalCbs,
  };
}

export function buildCancelEventXml(params: {
  cUF: string;
  tpAmb: "1" | "2";
  cnpj: string;
  chNFe: string;
  nProt: string;
  xJust: string;
  dhEvento?: Date | string;
  nSeqEvento?: number;
}): { xml: string; infEventoId: string } {
  const xJust = cleanXmlText(params.xJust, 255);
  if (xJust.length < 15) {
    throw new Error("A justificativa de cancelamento deve ter no mínimo 15 caracteres.");
  }
  const chNFe = onlyDigits(params.chNFe);
  if (chNFe.length !== 44) {
    throw new Error("Chave de acesso inválida para cancelamento.");
  }
  const cnpj = onlyDigits(params.cnpj);
  if (cnpj.length !== 14) {
    throw new Error("CNPJ inválido para cancelamento.");
  }
  const nSeq = Math.max(1, Math.min(99, Math.trunc(params.nSeqEvento ?? 1)));
  const infEventoId = `ID110111${chNFe}${String(nSeq).padStart(2, "0")}`;
  const dhEvento = formatNFeDateTime(params.dhEvento);
  const cUF = onlyDigits(params.cUF).padStart(2, "0").slice(-2);

  const xml = [
    `<evento xmlns="${NFE_NAMESPACE}" versao="1.00">`,
    `<infEvento Id="${infEventoId}">`,
    `<cOrgao>${cUF}</cOrgao>`,
    `<tpAmb>${params.tpAmb}</tpAmb>`,
    `<CNPJ>${cnpj}</CNPJ>`,
    `<chNFe>${chNFe}</chNFe>`,
    `<dhEvento>${dhEvento}</dhEvento>`,
    `<tpEvento>110111</tpEvento>`,
    `<nSeqEvento>${nSeq}</nSeqEvento>`,
    `<verEvento>1.00</verEvento>`,
    `<detEvento versao="1.00">`,
    `<descEvento>Cancelamento</descEvento>`,
    `<nProt>${escapeXml(onlyDigits(params.nProt))}</nProt>`,
    `<xJust>${escapeXml(xJust)}</xJust>`,
    `</detEvento>`,
    `</infEvento>`,
    `</evento>`,
  ].join("");

  return { xml, infEventoId };
}

export function buildInutilizacaoXml(params: {
  cUF: string;
  tpAmb: "1" | "2";
  ano: string;
  cnpj: string;
  serie: number;
  nNFIni: number;
  nNFFin: number;
  xJust: string;
}): { xml: string; infInutId: string } {
  const xJust = cleanXmlText(params.xJust, 255);
  if (xJust.length < 15) {
    throw new Error("A justificativa de inutilização deve ter no mínimo 15 caracteres.");
  }
  const nNFIni = Math.trunc(params.nNFIni);
  const nNFFin = Math.trunc(params.nNFFin);
  if (nNFIni < 1 || nNFFin < nNFIni) {
    throw new Error("Intervalo de numeração inválido para inutilização.");
  }
  const cUF = onlyDigits(params.cUF).padStart(2, "0").slice(-2);
  const ano = onlyDigits(params.ano).slice(-2).padStart(2, "0");
  const cnpj = onlyDigits(params.cnpj).padStart(14, "0").slice(-14);
  const serieStr = String(Math.trunc(params.serie)).padStart(3, "0");
  const iniStr = String(nNFIni).padStart(9, "0");
  const finStr = String(nNFFin).padStart(9, "0");
  const infInutId = `ID${cUF}${ano}${cnpj}55${serieStr}${iniStr}${finStr}`;

  const xml = [
    `<inutNFe xmlns="${NFE_NAMESPACE}" versao="4.00">`,
    `<infInut Id="${infInutId}">`,
    `<tpAmb>${params.tpAmb}</tpAmb>`,
    `<xServ>INUTILIZAR</xServ>`,
    `<cUF>${cUF}</cUF>`,
    `<ano>${ano}</ano>`,
    `<CNPJ>${cnpj}</CNPJ>`,
    `<mod>55</mod>`,
    `<serie>${Math.trunc(params.serie)}</serie>`,
    `<nNFIni>${nNFIni}</nNFIni>`,
    `<nNFFin>${nNFFin}</nNFFin>`,
    `<xJust>${escapeXml(xJust)}</xJust>`,
    `</infInut>`,
    `</inutNFe>`,
  ].join("");

  return { xml, infInutId };
}
