import { onlyDigits } from "./fiscalValidation.ts";

export function computeMod11Dv(key43: string): string {
  const digits = onlyDigits(key43);
  if (digits.length !== 43) {
    throw new Error(`Chave base para cálculo do DV deve ter 43 dígitos (recebido: ${digits.length}).`);
  }
  let sum = 0;
  let weight = 2;
  for (let i = digits.length - 1; i >= 0; i--) {
    sum += Number(digits[i]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const rem = sum % 11;
  const dv = rem < 2 ? 0 : 11 - rem;
  return String(dv);
}

function resolveAamm(dhEmi: Date | string): string {
  if (typeof dhEmi === "string") {
    const match = dhEmi.match(/^(\d{4})-(\d{2})-/);
    if (match) {
      return `${match[1].slice(2)}${match[2]}`;
    }
  }
  const date = dhEmi instanceof Date ? dhEmi : new Date(dhEmi);
  if (Number.isNaN(date.getTime())) {
    throw new Error("Data de emissão inválida para geração da chave de acesso.");
  }
  // Convert to BRT (-03:00) for YYMM alignment with dhEmi
  const brt = new Date(date.getTime() - 3 * 60 * 60 * 1000);
  const yy = String(brt.getUTCFullYear()).slice(2);
  const mm = String(brt.getUTCMonth() + 1).padStart(2, "0");
  return `${yy}${mm}`;
}

function generateRandomCNf(nNF: number): string {
  const forbidden = String(nNF).padStart(8, "0");
  for (let attempt = 0; attempt < 20; attempt++) {
    let raw = "";
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      raw = String((buf[0] % 89999999) + 10000000);
    } else {
      raw = String(Math.floor(Math.random() * 89999999) + 10000000);
    }
    if (raw !== forbidden) return raw;
  }
  return forbidden === "10203040" ? "87654321" : "10203040";
}

export function buildNFeAccessKey(params: {
  cUF: string;
  dhEmi: Date | string;
  cnpj: string;
  mod?: string;
  serie: number;
  nNF: number;
  tpEmis?: string;
  cNF?: string;
}): { chNFe: string; cNF: string; cDV: string } {
  const cUF = onlyDigits(params.cUF).padStart(2, "0").slice(-2);
  const aamm = resolveAamm(params.dhEmi);
  const cnpj = onlyDigits(params.cnpj).padStart(14, "0").slice(-14);
  const mod = onlyDigits(params.mod ?? "55").padStart(2, "0").slice(-2);
  const serie = String(Math.trunc(params.serie)).padStart(3, "0");
  const nNF = String(Math.trunc(params.nNF)).padStart(9, "0");
  const tpEmis = onlyDigits(params.tpEmis ?? "1").slice(0, 1) || "1";

  const cNF = params.cNF ? onlyDigits(params.cNF).padStart(8, "0").slice(-8) : generateRandomCNf(params.nNF);
  if (cNF === String(Math.trunc(params.nNF)).padStart(8, "0")) {
    throw new Error("O código numérico aleatório (cNF) não pode ser igual ao número da NF-e (nNF).");
  }

  const key43 = `${cUF}${aamm}${cnpj}${mod}${serie}${nNF}${tpEmis}${cNF}`;
  const cDV = computeMod11Dv(key43);
  return { chNFe: `${key43}${cDV}`, cNF, cDV };
}

export function formatAccessKey(chNFe: string): string {
  const digits = onlyDigits(chNFe);
  return digits.replace(/(\d{4})(?=\d)/g, "$1 ");
}

export function validateAccessKey(chNFe: string): { valid: boolean; reason?: string } {
  const digits = onlyDigits(chNFe);
  if (digits.length !== 44) {
    return { valid: false, reason: `Chave de acesso deve ter 44 dígitos (atual: ${digits.length}).` };
  }
  const mod = digits.slice(20, 22);
  if (mod !== "55" && mod !== "65") {
    return { valid: false, reason: `Modelo fiscal inválido na chave: ${mod}.` };
  }
  const expectedDv = computeMod11Dv(digits.slice(0, 43));
  if (digits[43] !== expectedDv) {
    return { valid: false, reason: `Dígito verificador inválido (esperado: ${expectedDv}, encontrado: ${digits[43]}).` };
  }
  return { valid: true };
}
