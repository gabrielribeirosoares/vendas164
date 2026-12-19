import { validateAccessKey } from "./accessKey.ts";
import { HOMOLOG_DEST_NAME, HOMOLOG_PROD_NAME, NFE_NAMESPACE } from "./xmlBuilder.ts";
import { verifyXmlSignature } from "./xmlSigner.ts";

export interface NFeValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  chNFe?: string;
}

function getTagValue(xml: string, tag: string): string | null {
  const match = xml.match(new RegExp(`<${tag}>([^<]*)</${tag}>`));
  return match ? match[1] : null;
}

function getAllTagValues(xml: string, tag: string): string[] {
  const values: string[] = [];
  const regex = new RegExp(`<${tag}>([^<]*)</${tag}>`, "g");
  let match: RegExpExecArray | null;
  while ((match = regex.exec(xml)) !== null) {
    values.push(match[1]);
  }
  return values;
}

function parseNum(value: string | null | undefined): number {
  const n = Number(value ?? "0");
  return Number.isFinite(n) ? n : NaN;
}

function approxEqual(a: number, b: number, tolerance = 0.01): boolean {
  return Math.abs(a - b) <= tolerance;
}

function checkBalancedTags(xml: string): string | null {
  const stack: string[] = [];
  const regex = /<\/([A-Za-z_:][\w:.-]*)\s*>|<([A-Za-z_:][\w:.-]*)(?:\s+(?:[^>"']|"[^"]*"|'[^']*')*)?(\/?)>/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(xml)) !== null) {
    if (match[1]) {
      const top = stack.pop();
      if (top !== match[1]) {
        return `Tag de fechamento inesperada </${match[1]}> (esperado: </${top ?? "nenhuma"}>).`;
      }
    } else if (match[2] && match[3] !== "/") {
      stack.push(match[2]);
    }
  }
  if (stack.length > 0) {
    return `Tag não fechada: <${stack[stack.length - 1]}>.`;
  }
  return null;
}

export function validateNFeXml(
  xml: string,
  options?: { requireSignature?: boolean },
): NFeValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!xml || typeof xml !== "string") {
    return { valid: false, errors: ["XML vazio ou inválido."], warnings };
  }

  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(xml)) {
    errors.push("XML contém caracteres de controle inválidos.");
  }

  if (!xml.includes(`<NFe xmlns="${NFE_NAMESPACE}">`)) {
    errors.push(`Tag raiz deve ser <NFe xmlns="${NFE_NAMESPACE}">.`);
  }

  const infMatch = xml.match(/<infNFe Id="(NFe\d{44})" versao="4\.00">/);
  if (!infMatch) {
    errors.push("Tag <infNFe Id=\"NFe...44dígitos\" versao=\"4.00\"> ausente ou inválida.");
  }

  const balanceErr = checkBalancedTags(xml);
  if (balanceErr) {
    errors.push(balanceErr);
  }

  const chNFe = infMatch ? infMatch[1].slice(3) : undefined;
  if (chNFe) {
    const keyCheck = validateAccessKey(chNFe);
    if (!keyCheck.valid) {
      errors.push(keyCheck.reason || "Chave de acesso inválida.");
    } else {
      const cUF = getTagValue(xml, "cUF");
      const serie = getTagValue(xml, "serie");
      const nNF = getTagValue(xml, "nNF");
      const cNF = getTagValue(xml, "cNF");
      const cDV = getTagValue(xml, "cDV");
      const emitCnpj = getTagValue(xml, "CNPJ");
      if (cUF && chNFe.slice(0, 2) !== cUF.padStart(2, "0")) errors.push("cUF diverge da chave de acesso.");
      if (emitCnpj && chNFe.slice(6, 20) !== emitCnpj.padStart(14, "0")) errors.push("CNPJ do emitente diverge da chave de acesso.");
      if (serie && chNFe.slice(22, 25) !== serie.padStart(3, "0")) errors.push("Série diverge da chave de acesso.");
      if (nNF && chNFe.slice(25, 34) !== nNF.padStart(9, "0")) errors.push("nNF diverge da chave de acesso.");
      if (cNF && chNFe.slice(35, 43) !== cNF.padStart(8, "0")) errors.push("cNF diverge da chave de acesso.");
      if (cDV && chNFe.slice(43, 44) !== cDV) errors.push("cDV diverge da chave de acesso.");
    }
  }

  // Exact XSD 4.00 section ordering inside infNFe
  const requiredSections = ["<ide>", "<emit>", "<dest>", "<det nItem=", "<total>", "<transp>", "<pag>"];
  let prevPos = -1;
  for (const section of requiredSections) {
    const pos = xml.indexOf(section);
    if (pos === -1) {
      errors.push(`Seção obrigatória ausente: ${section}`);
    } else {
      if (pos < prevPos) {
        errors.push(`Ordem inválida de seções no leiaute NF-e 4.00 próximo de ${section}.`);
      }
      prevPos = pos;
    }
  }

  const infAdicPos = xml.indexOf("<infAdic>");
  if (infAdicPos !== -1 && infAdicPos < prevPos) {
    errors.push("Seção <infAdic> deve vir após <pag>.");
  }

  // Homologation rules
  const tpAmb = getTagValue(xml, "tpAmb");
  if (tpAmb === "2") {
    const destBlock = xml.match(/<dest>[\s\S]*?<\/dest>/)?.[0] ?? "";
    if (!destBlock.includes(`<xNome>${HOMOLOG_DEST_NAME}</xNome>`)) {
      errors.push("Em homologação (tpAmb=2), o nome do destinatário deve ser o texto exigido pela SEFAZ.");
    }
    const firstDet = xml.match(/<det nItem="1">[\s\S]*?<\/det>/)?.[0] ?? "";
    if (!firstDet.includes(`<xProd>${HOMOLOG_PROD_NAME}</xProd>`)) {
      errors.push("Em homologação (tpAmb=2), a descrição do item 1 deve ser o texto exigido pela SEFAZ.");
    }
  }

  // Totals consistency
  const itemMatches = [...xml.matchAll(/<det nItem="\d+">[\s\S]*?<\/det>/g)];
  if (itemMatches.length === 0) {
    errors.push("A NF-e deve conter ao menos um item <det>.");
  }
  const sumItemProd = itemMatches.reduce((acc, m) => acc + parseNum(getTagValue(m[0], "vProd")), 0);
  const icmsTotBlock = xml.match(/<ICMSTot>[\s\S]*?<\/ICMSTot>/)?.[0] ?? "";
  const totProd = parseNum(getTagValue(icmsTotBlock, "vProd"));
  const totFrete = parseNum(getTagValue(icmsTotBlock, "vFrete"));
  const totSeg = parseNum(getTagValue(icmsTotBlock, "vSeg"));
  const totDesc = parseNum(getTagValue(icmsTotBlock, "vDesc"));
  const totOutro = parseNum(getTagValue(icmsTotBlock, "vOutro"));
  const totNF = parseNum(getTagValue(icmsTotBlock, "vNF"));

  if (!approxEqual(sumItemProd, totProd)) {
    errors.push(`Somatório de vProd dos itens (${sumItemProd.toFixed(2)}) diverge de ICMSTot/vProd (${totProd.toFixed(2)}).`);
  }
  const expectedVNF = totProd - totDesc + totFrete + totSeg + totOutro;
  if (!approxEqual(expectedVNF, totNF)) {
    errors.push(`ICMSTot/vNF (${totNF.toFixed(2)}) diverge do cálculo esperado (${expectedVNF.toFixed(2)}).`);
  }

  const pagTotal = getAllTagValues(xml, "vPag").reduce((acc, v) => acc + parseNum(v), 0);
  if (pagTotal + 0.01 < totNF) {
    errors.push(`Somatório de pagamentos vPag (${pagTotal.toFixed(2)}) menor que vNF (${totNF.toFixed(2)}).`);
  }

  // NT 2025.002 — IBS/CBS validation when present
  const ibsCbsItemBlocks = itemMatches
    .map((m) => m[0].match(/<IBSCBS>[\s\S]*?<\/IBSCBS>/)?.[0])
    .filter((b): b is string => Boolean(b));
  const ibsTotBlock = xml.match(/<IBSCBSTot>[\s\S]*?<\/IBSCBSTot>/)?.[0];

  if (ibsCbsItemBlocks.length > 0 && !ibsTotBlock) {
    errors.push("Itens possuem grupo <IBSCBS>, mas o totalizador <IBSCBSTot> está ausente.");
  }
  if (ibsTotBlock) {
    let sumBc = 0;
    let sumIbs = 0;
    let sumCbs = 0;
    for (const block of ibsCbsItemBlocks) {
      const cst = getTagValue(block, "CST");
      const cClassTrib = getTagValue(block, "cClassTrib");
      if (!cst || !/^\d{3}$/.test(cst)) errors.push(`CST IBS/CBS inválido: ${cst ?? "ausente"} (esperado 3 dígitos).`);
      if (!cClassTrib || !/^\d{6}$/.test(cClassTrib)) {
        errors.push(`cClassTrib IBS/CBS inválido: ${cClassTrib ?? "ausente"} (esperado 6 dígitos).`);
      }
      sumBc += parseNum(getTagValue(block, "vBC"));
      sumIbs += parseNum(getTagValue(block, "vIBS"));
      sumCbs += parseNum(getTagValue(block, "vCBS"));
    }
    const totBc = parseNum(getTagValue(ibsTotBlock, "vBCIBSCBS"));
    const totIbs = parseNum(getTagValue(ibsTotBlock, "vIBS"));
    const totCbs = parseNum(getTagValue(ibsTotBlock, "vCBS"));
    if (!approxEqual(sumBc, totBc)) errors.push(`IBSCBSTot/vBCIBSCBS (${totBc.toFixed(2)}) diverge dos itens (${sumBc.toFixed(2)}).`);
    if (!approxEqual(sumIbs, totIbs)) errors.push(`IBSCBSTot/vIBS (${totIbs.toFixed(2)}) diverge dos itens (${sumIbs.toFixed(2)}).`);
    if (!approxEqual(sumCbs, totCbs)) errors.push(`IBSCBSTot/vCBS (${totCbs.toFixed(2)}) diverge dos itens (${sumCbs.toFixed(2)}).`);
  } else {
    warnings.push("XML sem grupo IBS/CBS (NT 2025.002) — opcional enquanto não exigido para o regime da loja.");
  }

  // XML-DSig verification
  const hasSignature = xml.includes("<Signature");
  if (options?.requireSignature && !hasSignature) {
    errors.push("XML não está assinado (elemento <Signature> ausente).");
  } else if (hasSignature) {
    const sigCheck = verifyXmlSignature(xml, "infNFe");
    if (!sigCheck.valid) {
      errors.push(sigCheck.reason || "Assinatura digital XML inválida.");
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    chNFe,
  };
}
