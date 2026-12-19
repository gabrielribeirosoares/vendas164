export type NfeAuthorizer =
  | "SVRS"
  | "RS"
  | "SP"
  | "PR"
  | "MG"
  | "AM"
  | "BA"
  | "GO"
  | "MS"
  | "MT"
  | "PE"
  | "SVAN";

export interface UfInfo {
  code: string;
  name: string;
  cUF: string;
  authorizer: NfeAuthorizer;
}

export const UF_LIST: readonly UfInfo[] = [
  { code: "AC", name: "Acre", cUF: "12", authorizer: "SVRS" },
  { code: "AL", name: "Alagoas", cUF: "27", authorizer: "SVRS" },
  { code: "AM", name: "Amazonas", cUF: "13", authorizer: "AM" },
  { code: "AP", name: "Amapá", cUF: "16", authorizer: "SVRS" },
  { code: "BA", name: "Bahia", cUF: "29", authorizer: "BA" },
  { code: "CE", name: "Ceará", cUF: "23", authorizer: "SVRS" },
  { code: "DF", name: "Distrito Federal", cUF: "53", authorizer: "SVRS" },
  { code: "ES", name: "Espírito Santo", cUF: "32", authorizer: "SVRS" },
  { code: "GO", name: "Goiás", cUF: "52", authorizer: "GO" },
  { code: "MA", name: "Maranhão", cUF: "21", authorizer: "SVAN" },
  { code: "MG", name: "Minas Gerais", cUF: "31", authorizer: "MG" },
  { code: "MS", name: "Mato Grosso do Sul", cUF: "50", authorizer: "MS" },
  { code: "MT", name: "Mato Grosso", cUF: "51", authorizer: "MT" },
  { code: "PA", name: "Pará", cUF: "15", authorizer: "SVRS" },
  { code: "PB", name: "Paraíba", cUF: "25", authorizer: "SVRS" },
  { code: "PE", name: "Pernambuco", cUF: "26", authorizer: "PE" },
  { code: "PI", name: "Piauí", cUF: "22", authorizer: "SVRS" },
  { code: "PR", name: "Paraná", cUF: "41", authorizer: "PR" },
  { code: "RJ", name: "Rio de Janeiro", cUF: "33", authorizer: "SVRS" },
  { code: "RN", name: "Rio Grande do Norte", cUF: "24", authorizer: "SVRS" },
  { code: "RO", name: "Rondônia", cUF: "11", authorizer: "SVRS" },
  { code: "RR", name: "Roraima", cUF: "14", authorizer: "SVRS" },
  { code: "RS", name: "Rio Grande do Sul", cUF: "43", authorizer: "RS" },
  { code: "SC", name: "Santa Catarina", cUF: "42", authorizer: "SVRS" },
  { code: "SE", name: "Sergipe", cUF: "28", authorizer: "SVRS" },
  { code: "SP", name: "São Paulo", cUF: "35", authorizer: "SP" },
  { code: "TO", name: "Tocantins", cUF: "17", authorizer: "SVRS" },
] as const;

export const CSOSN_OPTIONS = [
  { code: "102", label: "102 — Tributada pelo Simples Nacional sem permissão de crédito" },
  { code: "101", label: "101 — Tributada pelo Simples Nacional com permissão de crédito" },
  { code: "103", label: "103 — Isenção do ICMS no Simples Nacional para faixa de receita bruta" },
  { code: "201", label: "201 — Com permissão de crédito e cobrança do ICMS por ST" },
  { code: "202", label: "202 — Sem permissão de crédito e cobrança do ICMS por ST" },
  { code: "203", label: "203 — Isenção do ICMS para faixa de receita bruta e com ST" },
  { code: "300", label: "300 — Imune" },
  { code: "400", label: "400 — Não tributada pelo Simples Nacional" },
  { code: "500", label: "500 — ICMS cobrado anteriormente por ST ou antecipação" },
  { code: "900", label: "900 — Outros" },
] as const;

export const ORIGEM_OPTIONS = [
  { code: 0, label: "0 — Nacional (exceto indicadas nos códigos 3, 4, 5 e 8)" },
  { code: 1, label: "1 — Estrangeira — Importação direta (exceto código 6)" },
  { code: 2, label: "2 — Estrangeira — Adquirida no mercado interno (exceto código 7)" },
  { code: 3, label: "3 — Nacional — Conteúdo de importação > 40% e <= 70%" },
  { code: 4, label: "4 — Nacional — Produção conforme processos produtivos básicos" },
  { code: 5, label: "5 — Nacional — Conteúdo de importação <= 40%" },
  { code: 6, label: "6 — Estrangeira — Importação direta sem similar nacional (CAMEX)" },
  { code: 7, label: "7 — Estrangeira — Adquirida no mercado interno sem similar nacional (CAMEX)" },
  { code: 8, label: "8 — Nacional — Conteúdo de importação > 70%" },
] as const;

export const CRT_OPTIONS = [
  { code: 1, label: "1 — Simples Nacional", supported: true },
  { code: 4, label: "4 — Simples Nacional — MEI", supported: true },
  { code: 2, label: "2 — Simples Nacional — Excesso de sublimite (em breve)", supported: false },
  { code: 3, label: "3 — Regime Normal — Lucro Presumido/Real (em breve)", supported: false },
] as const;

export interface StoreFiscalSettings {
  store_id: string;
  enabled: boolean;
  cnpj: string;
  razao_social: string;
  nome_fantasia?: string | null;
  inscricao_estadual: string;
  inscricao_municipal?: string | null;
  cnae?: string | null;
  crt: number;
  cep: string;
  logradouro: string;
  numero: string;
  complemento?: string | null;
  bairro: string;
  municipio: string;
  codigo_municipio_ibge: string;
  uf: string;
  telefone?: string | null;
  environment: "homologacao" | "producao";
  homologacao_tested_at?: string | null;
  production_confirmed_at?: string | null;
  nfe_series: number;
  default_ncm: string;
  default_cfop_intra: string;
  default_cfop_inter: string;
  default_origem: number;
  default_unidade: string;
  default_csosn: string;
  default_ibs_cbs_cst?: string | null;
  default_ibs_cbs_cclasstrib?: string | null;
  default_ibs_aliq?: number | null;
  default_ibs_mun_aliq?: number | null;
  default_cbs_aliq?: number | null;
  nat_op: string;
  info_complementar?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface BuyerFiscalProfile {
  user_id?: string;
  document_type: "CPF" | "CNPJ";
  document_number: string;
  legal_name: string;
  ie?: string | null;
  email?: string | null;
  phone?: string | null;
  cep: string;
  logradouro: string;
  numero: string;
  complemento?: string | null;
  bairro: string;
  municipio: string;
  codigo_municipio_ibge: string;
  uf: string;
}

export function onlyDigits(value: string | null | undefined): string {
  return String(value ?? "").replace(/\D/g, "");
}

export function isValidCpf(value: string | null | undefined): boolean {
  const digits = onlyDigits(value);
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(digits[i]) * (10 - i);
  let check1 = (sum * 10) % 11;
  if (check1 === 10) check1 = 0;
  if (check1 !== Number(digits[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) sum += Number(digits[i]) * (11 - i);
  let check2 = (sum * 10) % 11;
  if (check2 === 10) check2 = 0;
  return check2 === Number(digits[10]);
}

export function isValidCnpj(value: string | null | undefined): boolean {
  const digits = onlyDigits(value);
  if (digits.length !== 14 || /^(\d)\1{13}$/.test(digits)) return false;

  const weights1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const weights2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

  const calc = (weights: number[]) => {
    let sum = 0;
    for (let i = 0; i < weights.length; i++) {
      sum += Number(digits[i]) * weights[i];
    }
    const rem = sum % 11;
    return rem < 2 ? 0 : 11 - rem;
  };

  return calc(weights1) === Number(digits[12]) && calc(weights2) === Number(digits[13]);
}

export function isValidCpfCnpj(value: string | null | undefined): boolean {
  const digits = onlyDigits(value);
  if (digits.length === 11) return isValidCpf(digits);
  if (digits.length === 14) return isValidCnpj(digits);
  return false;
}

export function formatCpfCnpj(value: string | null | undefined): string {
  const digits = onlyDigits(value).slice(0, 14);
  if (digits.length <= 11) {
    return digits
      .replace(/^(\d{3})(\d)/, "$1.$2")
      .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
      .replace(/\.(\d{3})(\d)/, ".$1-$2");
  }
  return digits
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1/$2")
    .replace(/(\d{4})(\d)/, "$1-$2");
}

export function formatCep(value: string | null | undefined): string {
  const digits = onlyDigits(value).slice(0, 8);
  return digits.replace(/^(\d{5})(\d)/, "$1-$2");
}

export function isValidNcm(value: string | null | undefined): boolean {
  return /^\d{8}$/.test(onlyDigits(value));
}

export function isValidCfop(value: string | null | undefined): boolean {
  return /^[123567]\d{3}$/.test(onlyDigits(value));
}

export function isValidIbgeCode(value: string | null | undefined): boolean {
  return /^\d{7}$/.test(onlyDigits(value));
}

export function isValidIe(value: string | null | undefined): boolean {
  const trimmed = String(value ?? "").trim().toUpperCase();
  if (!trimmed) return false;
  if (trimmed === "ISENTO") return true;
  const digits = onlyDigits(trimmed);
  return digits.length >= 8 && digits.length <= 14;
}

export function isValidUf(value: string | null | undefined): boolean {
  const uf = String(value ?? "").trim().toUpperCase();
  return UF_LIST.some((item) => item.code === uf);
}

export function getUfInfo(value: string | null | undefined): UfInfo | undefined {
  const uf = String(value ?? "").trim().toUpperCase();
  return UF_LIST.find((item) => item.code === uf);
}

export function validateStoreFiscalReadiness(settings: Partial<StoreFiscalSettings> | null | undefined): {
  readyForHomologacao: boolean;
  readyForProducao: boolean;
  missingFields: string[];
} {
  const missingFields: string[] = [];
  if (!settings) {
    return {
      readyForHomologacao: false,
      readyForProducao: false,
      missingFields: ["Configuração fiscal não preenchida"],
    };
  }

  if (!isValidCnpj(settings.cnpj)) missingFields.push("CNPJ válido do emitente");
  if (!String(settings.razao_social ?? "").trim()) missingFields.push("Razão Social");
  if (!isValidIe(settings.inscricao_estadual)) missingFields.push("Inscrição Estadual (ou ISENTO)");
  if (![1, 4].includes(Number(settings.crt))) missingFields.push("Regime tributário Simples Nacional (CRT 1 ou 4)");
  if (onlyDigits(settings.cep).length !== 8) missingFields.push("CEP (8 dígitos)");
  if (!String(settings.logradouro ?? "").trim()) missingFields.push("Logradouro");
  if (!String(settings.numero ?? "").trim()) missingFields.push("Número do endereço");
  if (!String(settings.bairro ?? "").trim()) missingFields.push("Bairro");
  if (!String(settings.municipio ?? "").trim()) missingFields.push("Município");
  if (!isValidIbgeCode(settings.codigo_municipio_ibge)) missingFields.push("Código IBGE do município (7 dígitos)");
  if (!isValidUf(settings.uf)) missingFields.push("UF");
  if (!Number.isInteger(Number(settings.nfe_series)) || Number(settings.nfe_series) < 1 || Number(settings.nfe_series) > 999) {
    missingFields.push("Série da NF-e (1 a 999)");
  }
  if (!isValidNcm(settings.default_ncm)) missingFields.push("NCM padrão (8 dígitos)");
  if (!isValidCfop(settings.default_cfop_intra)) missingFields.push("CFOP interno padrão (4 dígitos)");
  if (!isValidCfop(settings.default_cfop_inter)) missingFields.push("CFOP interestadual padrão (4 dígitos)");
  if (!String(settings.default_unidade ?? "").trim()) missingFields.push("Unidade comercial padrão");
  if (!CSOSN_OPTIONS.some((item) => item.code === String(settings.default_csosn ?? "").trim())) {
    missingFields.push("CSOSN padrão válido");
  }
  if (!String(settings.nat_op ?? "").trim()) missingFields.push("Natureza da operação");

  const readyForHomologacao = missingFields.length === 0;
  const readyForProducao =
    readyForHomologacao &&
    Boolean(settings.homologacao_tested_at) &&
    Boolean(settings.production_confirmed_at);

  return {
    readyForHomologacao,
    readyForProducao,
    missingFields,
  };
}

export function validateBuyerFiscalProfile(profile: Partial<BuyerFiscalProfile> | null | undefined): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (!profile) {
    return { valid: false, errors: ["Informe seus dados fiscais para emissão da NF-e."] };
  }

  const digits = onlyDigits(profile.document_number);
  if (digits.length === 11) {
    if (!isValidCpf(digits)) errors.push("CPF inválido.");
  } else if (digits.length === 14) {
    if (!isValidCnpj(digits)) errors.push("CNPJ inválido.");
  } else {
    errors.push("Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido.");
  }

  if (!String(profile.legal_name ?? "").trim() || String(profile.legal_name ?? "").trim().length < 3) {
    errors.push("Informe seu nome completo ou razão social.");
  }
  if (onlyDigits(profile.cep).length !== 8) errors.push("CEP inválido (8 dígitos).");
  if (!String(profile.logradouro ?? "").trim()) errors.push("Informe o logradouro.");
  if (!String(profile.numero ?? "").trim()) errors.push("Informe o número do endereço.");
  if (!String(profile.bairro ?? "").trim()) errors.push("Informe o bairro.");
  if (!String(profile.municipio ?? "").trim()) errors.push("Informe o município.");
  if (!isValidIbgeCode(profile.codigo_municipio_ibge)) errors.push("Código IBGE do município inválido (consulte pelo CEP).");
  if (!isValidUf(profile.uf)) errors.push("Selecione uma UF válida.");

  return {
    valid: errors.length === 0,
    errors,
  };
}

export async function fetchAddressByCep(cep: string): Promise<{
  logradouro: string;
  bairro: string;
  municipio: string;
  uf: string;
  codigo_municipio_ibge: string;
}> {
  const digits = onlyDigits(cep);
  if (digits.length !== 8) {
    throw new Error("Informe um CEP com 8 dígitos.");
  }

  const response = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
  if (!response.ok) {
    throw new Error("Não foi possível consultar o CEP no ViaCEP.");
  }
  const data = (await response.json()) as {
    erro?: boolean;
    logradouro?: string;
    bairro?: string;
    localidade?: string;
    uf?: string;
    ibge?: string;
  };
  if (data.erro || !data.uf || !data.localidade) {
    throw new Error("CEP não encontrado.");
  }
  return {
    logradouro: data.logradouro || "",
    bairro: data.bairro || "",
    municipio: data.localidade || "",
    uf: data.uf.toUpperCase(),
    codigo_municipio_ibge: onlyDigits(data.ibge || ""),
  };
}
