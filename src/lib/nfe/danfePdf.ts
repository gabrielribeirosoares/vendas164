import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatAccessKey } from "./accessKey.ts";
import { encodeCode128C } from "./code128.ts";
import { formatCep, formatCpfCnpj, onlyDigits } from "./fiscalValidation.ts";

export interface DanfeItem {
  nItem: string;
  cProd: string;
  xProd: string;
  ncm: string;
  csosn: string;
  cfop: string;
  uCom: string;
  qCom: string;
  vUnCom: string;
  vProd: string;
  vIbs?: string;
  vCbs?: string;
}

export interface DanfeData {
  chNFe: string;
  nNF: string;
  serie: string;
  tpAmb: "1" | "2";
  natOp: string;
  dhEmi: string;
  nProt?: string;
  dhRecbto?: string;
  emit: {
    cnpj: string;
    xNome: string;
    xFant?: string;
    ie: string;
    addressLine1: string;
    addressLine2: string;
    cep: string;
    fone?: string;
  };
  dest: {
    doc: string;
    xNome: string;
    ie?: string;
    addressLine1: string;
    addressLine2: string;
    cep: string;
    fone?: string;
  };
  totals: {
    vBC: string;
    vICMS: string;
    vBCST: string;
    vST: string;
    vProd: string;
    vFrete: string;
    vSeg: string;
    vDesc: string;
    vOutro: string;
    vIPI: string;
    vNF: string;
  };
  ibsCbsTot?: {
    vBCIBSCBS: string;
    vIBSUF: string;
    vIBSMun: string;
    vIBS: string;
    vCBS: string;
    vNFTot?: string;
  };
  items: DanfeItem[];
  infCpl?: string;
}

function unescapeXml(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function getTag(xml: string, tag: string): string {
  const match = xml.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
  return match ? unescapeXml(match[1].trim()) : "";
}

function getBlock(xml: string, tag: string): string {
  const match = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`));
  return match ? match[1] : "";
}

function fmtBrl(value: string | number | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return "0,00";
  return num.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDateBr(iso: string | undefined): string {
  if (!iso) return "";
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}`;
  return iso.slice(0, 16);
}

// Sanitize text for PDF StandardFonts (WinAnsi encoding) so pdf-lib never throws on exotic Unicode chars.
function safePdfText(value: string | undefined | null, maxLen?: number): string {
  const normalized = String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "")
    .trim();
  return typeof maxLen === "number" ? normalized.slice(0, maxLen) : normalized;
}

export function parseNFeXmlForDanfe(xml: string): DanfeData {
  const infMatch = xml.match(/<infNFe Id="NFe(\d{44})"/);
  const chNFe = infMatch ? infMatch[1] : onlyDigits(getTag(xml, "chNFe"));
  if (!chNFe || chNFe.length !== 44) {
    throw new Error("Chave de acesso de 44 dígitos não encontrada no XML da NF-e.");
  }

  const ide = getBlock(xml, "ide");
  const emit = getBlock(xml, "emit");
  const enderEmit = getBlock(emit, "enderEmit");
  const dest = getBlock(xml, "dest");
  const enderDest = getBlock(dest, "enderDest");
  const prot = getBlock(xml, "infProt");
  const icmsTot = getBlock(xml, "ICMSTot");
  const ibsTot = getBlock(xml, "IBSCBSTot");

  const items: DanfeItem[] = [];
  const detMatches = xml.matchAll(/<det nItem="(\d+)">([\s\S]*?)<\/det>/g);
  for (const m of detMatches) {
    const det = m[2];
    const prod = getBlock(det, "prod");
    const imposto = getBlock(det, "imposto");
    const ibsBlock = getBlock(imposto, "IBSCBS");
    items.push({
      nItem: m[1],
      cProd: getTag(prod, "cProd"),
      xProd: getTag(prod, "xProd"),
      ncm: getTag(prod, "NCM"),
      csosn: getTag(imposto, "CSOSN") || getTag(imposto, "CST"),
      cfop: getTag(prod, "CFOP"),
      uCom: getTag(prod, "uCom"),
      qCom: getTag(prod, "qCom"),
      vUnCom: getTag(prod, "vUnCom"),
      vProd: getTag(prod, "vProd"),
      vIbs: ibsBlock ? getTag(ibsBlock, "vIBS") : undefined,
      vCbs: ibsBlock ? getTag(ibsBlock, "vCBS") : undefined,
    });
  }

  return {
    chNFe,
    nNF: getTag(ide, "nNF") || "1",
    serie: getTag(ide, "serie") || "1",
    tpAmb: getTag(ide, "tpAmb") === "1" ? "1" : "2",
    natOp: getTag(ide, "natOp") || "VENDA DE MERCADORIA",
    dhEmi: getTag(ide, "dhEmi"),
    nProt: getTag(prot, "nProt") || undefined,
    dhRecbto: getTag(prot, "dhRecbto") || undefined,
    emit: {
      cnpj: getTag(emit, "CNPJ"),
      xNome: getTag(emit, "xNome"),
      xFant: getTag(emit, "xFant") || undefined,
      ie: getTag(emit, "IE"),
      addressLine1: [getTag(enderEmit, "xLgr"), getTag(enderEmit, "nro"), getTag(enderEmit, "xCpl")]
        .filter(Boolean)
        .join(", "),
      addressLine2: [getTag(enderEmit, "xBairro"), getTag(enderEmit, "xMun"), getTag(enderEmit, "UF")]
        .filter(Boolean)
        .join(" - "),
      cep: getTag(enderEmit, "CEP"),
      fone: getTag(enderEmit, "fone") || undefined,
    },
    dest: {
      doc: getTag(dest, "CNPJ") || getTag(dest, "CPF"),
      xNome: getTag(dest, "xNome"),
      ie: getTag(dest, "IE") || undefined,
      addressLine1: [getTag(enderDest, "xLgr"), getTag(enderDest, "nro"), getTag(enderDest, "xCpl")]
        .filter(Boolean)
        .join(", "),
      addressLine2: [getTag(enderDest, "xBairro"), getTag(enderDest, "xMun"), getTag(enderDest, "UF")]
        .filter(Boolean)
        .join(" - "),
      cep: getTag(enderDest, "CEP"),
      fone: getTag(enderDest, "fone") || undefined,
    },
    totals: {
      vBC: getTag(icmsTot, "vBC") || "0.00",
      vICMS: getTag(icmsTot, "vICMS") || "0.00",
      vBCST: getTag(icmsTot, "vBCST") || "0.00",
      vST: getTag(icmsTot, "vST") || "0.00",
      vProd: getTag(icmsTot, "vProd") || "0.00",
      vFrete: getTag(icmsTot, "vFrete") || "0.00",
      vSeg: getTag(icmsTot, "vSeg") || "0.00",
      vDesc: getTag(icmsTot, "vDesc") || "0.00",
      vOutro: getTag(icmsTot, "vOutro") || "0.00",
      vIPI: getTag(icmsTot, "vIPI") || "0.00",
      vNF: getTag(icmsTot, "vNF") || "0.00",
    },
    ibsCbsTot: ibsTot
      ? {
          vBCIBSCBS: getTag(ibsTot, "vBCIBSCBS") || "0.00",
          vIBSUF: getTag(ibsTot, "vIBSUF") || "0.00",
          vIBSMun: getTag(ibsTot, "vIBSMun") || "0.00",
          vIBS: getTag(ibsTot, "vIBS") || "0.00",
          vCBS: getTag(ibsTot, "vCBS") || "0.00",
          vNFTot: getTag(xml, "vNFTot") || undefined,
        }
      : undefined,
    items,
    infCpl: getTag(xml, "infCpl") || undefined,
  };
}

function drawBox(
  page: PDFPage,
  x: number,
  yTop: number,
  w: number,
  h: number,
  label: string,
  value: string,
  fonts: { regular: PDFFont; bold: PDFFont },
  opts?: { alignRight?: boolean; fontSize?: number; boldValue?: boolean },
) {
  const yBottom = yTop - h;
  page.drawRectangle({
    x,
    y: yBottom,
    width: w,
    height: h,
    borderColor: rgb(0.15, 0.15, 0.15),
    borderWidth: 0.6,
  });
  if (label) {
    page.drawText(safePdfText(label).toUpperCase(), {
      x: x + 3,
      y: yTop - 7,
      size: 4.8,
      font: fonts.regular,
      color: rgb(0.3, 0.3, 0.3),
    });
  }
  const font = opts?.boldValue ? fonts.bold : fonts.regular;
  const size = opts?.fontSize ?? 7.2;
  const cleanVal = safePdfText(value);
  let textX = x + 3;
  if (opts?.alignRight) {
    const tw = font.widthOfTextAtSize(cleanVal, size);
    textX = Math.max(x + 3, x + w - tw - 3);
  }
  page.drawText(cleanVal, {
    x: textX,
    y: yBottom + Math.max(3.5, (h - size) / 2 - 2),
    size,
    font,
    color: rgb(0.05, 0.05, 0.05),
    maxWidth: w - 6,
  });
}

function drawBarcode128C(page: PDFPage, digits: string, x: number, yBottom: number, width: number, height: number) {
  const modules = encodeCode128C(digits);
  const totalModules = modules.reduce((acc, w) => acc + w, 0);
  const unitWidth = width / totalModules;
  let cursor = x;
  for (let i = 0; i < modules.length; i++) {
    const w = modules[i] * unitWidth;
    if (i % 2 === 0) {
      page.drawRectangle({
        x: cursor,
        y: yBottom,
        width: w,
        height,
        color: rgb(0, 0, 0),
      });
    }
    cursor += w;
  }
}

export async function generateDanfePdfBytes(xml: string): Promise<Uint8Array> {
  const data = parseNFeXmlForDanfe(xml);
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const fonts = { regular, bold };

  const PAGE_W = 595.28;
  const PAGE_H = 841.89;
  const M = 22;
  const CONTENT_W = PAGE_W - M * 2;
  const isHomolog = data.tpAmb === "2" || !data.nProt;

  let page = pdf.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - M;

  const drawWatermark = (targetPage: PDFPage) => {
    if (!isHomolog) return;
    targetPage.drawText("SEM VALOR FISCAL - HOMOLOGACAO", {
      x: 95,
      y: 250,
      size: 28,
      font: bold,
      color: rgb(0.85, 0.12, 0.12),
      opacity: 0.18,
      rotate: degrees(40),
    });
  };

  drawWatermark(page);

  // 1. Receipt stub (Canhoto)
  const stubH = 38;
  drawBox(
    page,
    M,
    y,
    CONTENT_W - 108,
    stubH / 2,
    `RECEBEMOS DE ${safePdfText(data.emit.xNome, 42)} OS PRODUTOS CONSTANTES DA NOTA FISCAL INDICADA AO LADO`,
    "",
    fonts,
  );
  drawBox(page, M, y - stubH / 2, 110, stubH / 2, "DATA DE RECEBIMENTO", "", fonts);
  drawBox(page, M + 110, y - stubH / 2, CONTENT_W - 218, stubH / 2, "IDENTIFICACAO E ASSINATURA DO RECEBEDOR", "", fonts);
  drawBox(
    page,
    M + CONTENT_W - 108,
    y,
    108,
    stubH,
    "NF-e",
    `No. ${data.nNF.padStart(9, "0")}  Serie ${data.serie}`,
    fonts,
    { boldValue: true, fontSize: 7.4 },
  );

  y -= stubH + 6;
  page.drawLine({
    start: { x: M, y },
    end: { x: M + CONTENT_W, y },
    thickness: 0.5,
    dashArray: [3, 3],
    color: rgb(0.4, 0.4, 0.4),
  });
  y -= 8;

  // 2. Main 3-column DANFE Header
  const headerH = 104;
  const col1W = 212;
  const col2W = 92;
  const col3W = CONTENT_W - col1W - col2W;

  // Emitente box
  page.drawRectangle({ x: M, y: y - headerH, width: col1W, height: headerH, borderWidth: 0.6, borderColor: rgb(0.15, 0.15, 0.15) });
  page.drawText(safePdfText(data.emit.xNome, 42), { x: M + 8, y: y - 22, size: 9, font: bold, maxWidth: col1W - 16 });
  if (data.emit.xFant) {
    page.drawText(safePdfText(data.emit.xFant, 42), { x: M + 8, y: y - 34, size: 7.5, font: regular, color: rgb(0.25, 0.25, 0.25) });
  }
  page.drawText(safePdfText(data.emit.addressLine1, 52), { x: M + 8, y: y - 54, size: 6.8, font: regular, maxWidth: col1W - 16 });
  page.drawText(safePdfText(data.emit.addressLine2, 52), { x: M + 8, y: y - 64, size: 6.8, font: regular, maxWidth: col1W - 16 });
  page.drawText(`CEP: ${formatCep(data.emit.cep)}${data.emit.fone ? `  Tel: ${safePdfText(data.emit.fone)}` : ""}`, {
    x: M + 8,
    y: y - 74,
    size: 6.8,
    font: regular,
  });

  // Center DANFE box
  const c2x = M + col1W;
  page.drawRectangle({ x: c2x, y: y - headerH, width: col2W, height: headerH, borderWidth: 0.6, borderColor: rgb(0.15, 0.15, 0.15) });
  page.drawText("DANFE", { x: c2x + 25, y: y - 16, size: 12, font: bold });
  page.drawText("Documento Auxiliar da", { x: c2x + 12, y: y - 26, size: 6, font: regular });
  page.drawText("Nota Fiscal Eletronica", { x: c2x + 12, y: y - 33, size: 6, font: regular });
  page.drawText("0 - ENTRADA", { x: c2x + 8, y: y - 47, size: 5.5, font: regular });
  page.drawText("1 - SAIDA", { x: c2x + 8, y: y - 55, size: 5.5, font: regular });
  page.drawRectangle({ x: c2x + 66, y: y - 56, width: 16, height: 14, borderWidth: 0.6, borderColor: rgb(0.15, 0.15, 0.15) });
  page.drawText("1", { x: c2x + 71.5, y: y - 52, size: 8.5, font: bold });
  page.drawText(`No. ${data.nNF.padStart(9, "0")}`, { x: c2x + 8, y: y - 72, size: 7.5, font: bold });
  page.drawText(`Serie: ${data.serie}`, { x: c2x + 8, y: y - 82, size: 7.2, font: regular });
  page.drawText("Folha 1/1", { x: c2x + 8, y: y - 92, size: 6.5, font: regular });

  // Barcode + Access Key box
  const c3x = c2x + col2W;
  page.drawRectangle({ x: c3x, y: y - headerH, width: col3W, height: headerH, borderWidth: 0.6, borderColor: rgb(0.15, 0.15, 0.15) });
  drawBarcode128C(page, data.chNFe, c3x + 8, y - 44, col3W - 16, 36);
  page.drawText("CHAVE DE ACESSO", { x: c3x + 6, y: y - 54, size: 5, font: regular, color: rgb(0.3, 0.3, 0.3) });
  page.drawText(formatAccessKey(data.chNFe), { x: c3x + 6, y: y - 64, size: 6.3, font: bold, maxWidth: col3W - 12 });
  page.drawText("Consulta de autenticidade no portal nacional da NF-e", { x: c3x + 6, y: y - 78, size: 5.2, font: regular });
  page.drawText("www.nfe.fazenda.gov.br/portal ou no site da SEFAZ Autorizadora", { x: c3x + 6, y: y - 85, size: 5.2, font: regular });

  y -= headerH;

  // Row: Natureza da Operação + Protocolo
  drawBox(page, M, y, col1W + col2W, 20, "NATUREZA DA OPERACAO", data.natOp, fonts, { boldValue: true });
  drawBox(
    page,
    c3x,
    y,
    col3W,
    20,
    "PROTOCOLO DE AUTORIZACAO DE USO",
    data.nProt ? `${data.nProt} - ${fmtDateBr(data.dhRecbto)}` : "AGUARDANDO AUTORIZACAO (SEM VALOR FISCAL)",
    fonts,
    { boldValue: Boolean(data.nProt), fontSize: 6.4 },
  );
  y -= 20;

  // Row: IE + CNPJ
  drawBox(page, M, y, CONTENT_W / 2, 20, "INSCRICAO ESTADUAL", data.emit.ie, fonts);
  drawBox(page, M + CONTENT_W / 2, y, CONTENT_W / 2, 20, "CNPJ", formatCpfCnpj(data.emit.cnpj), fonts, { boldValue: true });
  y -= 26;

  // 3. Destinatário / Remetente
  page.drawText("DESTINATARIO / REMETENTE", { x: M, y: y + 1, size: 5.6, font: bold });
  y -= 3;
  drawBox(page, M, y, CONTENT_W - 170, 20, "NOME / RAZAO SOCIAL", data.dest.xNome, fonts, { boldValue: true });
  drawBox(page, M + CONTENT_W - 170, y, 100, 20, "CNPJ / CPF", formatCpfCnpj(data.dest.doc), fonts);
  drawBox(page, M + CONTENT_W - 70, y, 70, 20, "DATA EMISSAO", fmtDateBr(data.dhEmi), fonts, { fontSize: 6.2 });
  y -= 20;
  drawBox(page, M, y, CONTENT_W - 180, 20, "ENDERECO", data.dest.addressLine1, fonts);
  drawBox(page, M + CONTENT_W - 180, y, 110, 20, "BAIRRO / MUNICIPIO / UF", data.dest.addressLine2, fonts, { fontSize: 6.2 });
  drawBox(page, M + CONTENT_W - 70, y, 70, 20, "CEP", formatCep(data.dest.cep), fonts);
  y -= 26;

  // 4. Cálculo do Imposto (ICMSTot)
  page.drawText("CALCULO DO IMPOSTO", { x: M, y: y + 1, size: 5.6, font: bold });
  y -= 3;
  const tw5 = CONTENT_W / 5;
  drawBox(page, M, y, tw5, 20, "BASE CALC. ICMS", fmtBrl(data.totals.vBC), fonts, { alignRight: true });
  drawBox(page, M + tw5, y, tw5, 20, "VALOR DO ICMS", fmtBrl(data.totals.vICMS), fonts, { alignRight: true });
  drawBox(page, M + tw5 * 2, y, tw5, 20, "BASE CALC. ICMS ST", fmtBrl(data.totals.vBCST), fonts, { alignRight: true });
  drawBox(page, M + tw5 * 3, y, tw5, 20, "VALOR DO ICMS ST", fmtBrl(data.totals.vST), fonts, { alignRight: true });
  drawBox(page, M + tw5 * 4, y, tw5, 20, "VALOR TOTAL DOS PRODUTOS", fmtBrl(data.totals.vProd), fonts, { alignRight: true, boldValue: true });
  y -= 20;
  drawBox(page, M, y, tw5, 20, "VALOR DO FRETE", fmtBrl(data.totals.vFrete), fonts, { alignRight: true });
  drawBox(page, M + tw5, y, tw5, 20, "VALOR DO SEGURO", fmtBrl(data.totals.vSeg), fonts, { alignRight: true });
  drawBox(page, M + tw5 * 2, y, tw5, 20, "DESCONTO", fmtBrl(data.totals.vDesc), fonts, { alignRight: true });
  drawBox(page, M + tw5 * 3, y, tw5, 20, "VALOR DO IPI", fmtBrl(data.totals.vIPI), fonts, { alignRight: true });
  drawBox(page, M + tw5 * 4, y, tw5, 20, "VALOR TOTAL DA NOTA", fmtBrl(data.totals.vNF), fonts, { alignRight: true, boldValue: true });
  y -= 26;

  // 4b. Reforma Tributária (NT 2025.002 — IBS/CBS)
  if (data.ibsCbsTot) {
    page.drawText("REFORMA TRIBUTARIA — IBS / CBS (NT 2025.002)", { x: M, y: y + 1, size: 5.6, font: bold });
    y -= 3;
    const tw6 = CONTENT_W / 6;
    drawBox(page, M, y, tw6, 20, "BASE IBS/CBS", fmtBrl(data.ibsCbsTot.vBCIBSCBS), fonts, { alignRight: true });
    drawBox(page, M + tw6, y, tw6, 20, "IBS UF", fmtBrl(data.ibsCbsTot.vIBSUF), fonts, { alignRight: true });
    drawBox(page, M + tw6 * 2, y, tw6, 20, "IBS MUNICIPIO", fmtBrl(data.ibsCbsTot.vIBSMun), fonts, { alignRight: true });
    drawBox(page, M + tw6 * 3, y, tw6, 20, "IBS TOTAL", fmtBrl(data.ibsCbsTot.vIBS), fonts, { alignRight: true, boldValue: true });
    drawBox(page, M + tw6 * 4, y, tw6, 20, "CBS TOTAL", fmtBrl(data.ibsCbsTot.vCBS), fonts, { alignRight: true, boldValue: true });
    drawBox(page, M + tw6 * 5, y, tw6, 20, "TOTAL C/ IBS+CBS", fmtBrl(data.ibsCbsTot.vNFTot ?? data.totals.vNF), fonts, { alignRight: true, boldValue: true });
    y -= 26;
  }

  // 5. Produtos / Serviços Table
  const cols = [
    { label: "COD", w: 52 },
    { label: "DESCRICAO DO PRODUTO", w: CONTENT_W - 310 },
    { label: "NCM", w: 46 },
    { label: "CSOSN", w: 32 },
    { label: "CFOP", w: 30 },
    { label: "UN", w: 22 },
    { label: "QTD", w: 36 },
    { label: "V.UNIT", w: 46 },
    { label: "V.TOTAL", w: 46 },
  ];

  const drawItemsHeader = () => {
    page.drawText("DADOS DOS PRODUTOS / SERVICOS", { x: M, y: y + 1, size: 5.6, font: bold });
    y -= 3;
    let cx = M;
    for (const col of cols) {
      drawBox(page, cx, y, col.w, 14, "", col.label, fonts, { boldValue: true, fontSize: 5.4 });
      cx += col.w;
    }
    y -= 14;
  };

  drawItemsHeader();

  for (const item of data.items) {
    if (y < 110) {
      page = pdf.addPage([PAGE_W, PAGE_H]);
      y = PAGE_H - M;
      drawWatermark(page);
      drawItemsHeader();
    }
    const rowH = 16;
    const values = [
      item.cProd.slice(0, 10),
      item.xProd.slice(0, 56),
      item.ncm,
      item.csosn,
      item.cfop,
      item.uCom,
      fmtBrl(item.qCom),
      fmtBrl(item.vUnCom),
      fmtBrl(item.vProd),
    ];
    let cx = M;
    cols.forEach((col, idx) => {
      drawBox(page, cx, y, col.w, rowH, "", values[idx], fonts, {
        fontSize: 5.8,
        alignRight: idx >= 6,
      });
      cx += col.w;
    });
    y -= rowH;
  }

  // 6. Dados Adicionais (infCpl)
  y = Math.min(y - 14, 120);
  page.drawText("DADOS ADICIONAIS", { x: M, y: y + 1, size: 5.6, font: bold });
  y -= 3;
  drawBox(
    page,
    M,
    y,
    CONTENT_W,
    58,
    "INFORMACOES COMPLEMENTARES",
    data.infCpl || "Documento emitido por ME ou EPP optante pelo Simples Nacional.",
    fonts,
    { fontSize: 6.4 },
  );

  // Footer
  page.drawText("Emitido pelo sistema proprio de NF-e do Vendas 1:64 — sem valor fiscal caso esteja em ambiente de homologacao.", {
    x: M,
    y: 16,
    size: 5.5,
    font: regular,
    color: rgb(0.45, 0.45, 0.45),
  });

  return pdf.save();
}

export async function downloadDanfePdf(filename: string, xml: string): Promise<void> {
  const bytes = await generateDanfePdfBytes(xml);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".pdf") ? filename : `${filename}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function openDanfePdfInNewTab(xml: string): Promise<void> {
  const bytes = await generateDanfePdfBytes(xml);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  window.open(url, "_blank", "noopener,noreferrer");
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
