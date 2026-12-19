export type SefazStatusCategory =
  | "authorized"
  | "processing"
  | "cancelled"
  | "inutilized"
  | "service_ok"
  | "rejected";

export interface SefazStatusTranslation {
  category: SefazStatusCategory;
  title: string;
  friendlyMessage: string;
  retryable: boolean;
}

const KNOWN_CODES: Record<string, SefazStatusTranslation> = {
  "100": {
    category: "authorized",
    title: "NF-e autorizada",
    friendlyMessage: "Nota Fiscal Eletrônica autorizada pela SEFAZ com protocolo válido.",
    retryable: false,
  },
  "101": {
    category: "cancelled",
    title: "Cancelamento homologado",
    friendlyMessage: "A NF-e foi cancelada oficialmente na SEFAZ.",
    retryable: false,
  },
  "102": {
    category: "inutilized",
    title: "Numeração inutilizada",
    friendlyMessage: "Faixa numérica inutilizada na SEFAZ com sucesso.",
    retryable: false,
  },
  "103": {
    category: "processing",
    title: "Lote recebido",
    friendlyMessage: "A SEFAZ recebeu o lote e está processando a autorização.",
    retryable: true,
  },
  "104": {
    category: "processing",
    title: "Lote processado",
    friendlyMessage: "Lote processado pela SEFAZ; confira o status individual da nota.",
    retryable: true,
  },
  "105": {
    category: "processing",
    title: "Lote em processamento",
    friendlyMessage: "A SEFAZ ainda está processando o lote. Tente consultar novamente em alguns segundos.",
    retryable: true,
  },
  "107": {
    category: "service_ok",
    title: "SEFAZ em operação",
    friendlyMessage: "O webservice da SEFAZ respondeu normalmente e está pronto para emitir notas.",
    retryable: false,
  },
  "135": {
    category: "cancelled",
    title: "Evento registrado e vinculado",
    friendlyMessage: "Evento de cancelamento registrado e vinculado à NF-e na SEFAZ.",
    retryable: false,
  },
  "155": {
    category: "cancelled",
    title: "Cancelamento fora de prazo homologado",
    friendlyMessage: "Cancelamento fora do prazo registrado e aceito pela SEFAZ.",
    retryable: false,
  },
  "204": {
    category: "rejected",
    title: "Duplicidade de NF-e",
    friendlyMessage: "Esta NF-e (número e série) já foi autorizada anteriormente na SEFAZ. Verifique a consulta antes de reenviar.",
    retryable: false,
  },
  "206": {
    category: "rejected",
    title: "Número inutilizado",
    friendlyMessage: "Este número de NF-e já foi inutilizado na SEFAZ e não pode ser usado.",
    retryable: false,
  },
  "209": {
    category: "rejected",
    title: "IE do emitente inválida",
    friendlyMessage: "A Inscrição Estadual da loja não confere com o cadastro na SEFAZ. Revise em Fiscal / NF-e.",
    retryable: true,
  },
  "210": {
    category: "rejected",
    title: "IE do destinatário inválida",
    friendlyMessage: "A Inscrição Estadual do comprador está inválida. Deixe em branco se não for contribuinte de ICMS.",
    retryable: true,
  },
  "213": {
    category: "rejected",
    title: "CNPJ-Base do emitente difere do certificado",
    friendlyMessage: "O certificado A1 selecionado pertence a outra empresa (raiz do CNPJ diferente da loja).",
    retryable: true,
  },
  "215": {
    category: "rejected",
    title: "Falha no schema XML",
    friendlyMessage: "A SEFAZ encontrou um campo fora do leiaute XSD 4.00. Confira NCM, CFOP, endereços e códigos IBS/CBS.",
    retryable: true,
  },
  "225": {
    category: "rejected",
    title: "Falha no schema XML do lote",
    friendlyMessage: "A estrutura do lote XML foi recusada pelo validador da SEFAZ. Revise os dados fiscais e tente novamente.",
    retryable: true,
  },
  "232": {
    category: "rejected",
    title: "IE do destinatário não informada",
    friendlyMessage: "O comprador está marcado como contribuinte mas está sem IE. Corrija os dados fiscais do comprador.",
    retryable: true,
  },
  "233": {
    category: "rejected",
    title: "IE do destinatário não cadastrada",
    friendlyMessage: "A Inscrição Estadual informada para o comprador não foi encontrada na SEFAZ da UF dele.",
    retryable: true,
  },
  "244": {
    category: "rejected",
    title: "Certificado difere do emitente",
    friendlyMessage: "O CNPJ do certificado digital não corresponde ao CNPJ do emitente nem da matriz.",
    retryable: true,
  },
  "280": {
    category: "rejected",
    title: "Certificado transmissor inválido",
    friendlyMessage: "O certificado usado na conexão mTLS foi recusado pela SEFAZ. Verifique se é um e-CNPJ A1 ICP-Brasil válido.",
    retryable: true,
  },
  "282": {
    category: "rejected",
    title: "Certificado transmissor sem CNPJ",
    friendlyMessage: "O certificado enviado não possui CNPJ (use e-CNPJ A1, não e-CPF).",
    retryable: true,
  },
  "295": {
    category: "rejected",
    title: "Certificado de assinatura fora da ICP-Brasil",
    friendlyMessage: "Use um certificado digital A1 emitido por Autoridade Certificadora credenciada na ICP-Brasil.",
    retryable: true,
  },
  "297": {
    category: "rejected",
    title: "Assinatura digital divergente",
    friendlyMessage: "A assinatura XML-DSig calculada não bateu com o conteúdo recebido pela SEFAZ. Tente assinar e reenviar.",
    retryable: true,
  },
  "298": {
    category: "rejected",
    title: "Assinatura fora do padrão",
    friendlyMessage: "A estrutura da assinatura XML foi recusada pela SEFAZ.",
    retryable: true,
  },
  "301": {
    category: "rejected",
    title: "Uso denegado (irregularidade fiscal emitente)",
    friendlyMessage: "A SEFAZ denegou o uso por irregularidade fiscal do emitente. Consulte seu contador.",
    retryable: false,
  },
  "302": {
    category: "rejected",
    title: "Uso denegado (irregularidade fiscal destinatário)",
    friendlyMessage: "A SEFAZ denegou o uso por irregularidade fiscal do destinatário.",
    retryable: false,
  },
  "501": {
    category: "rejected",
    title: "Prazo de cancelamento expirado",
    friendlyMessage: "O prazo legal para cancelamento direto na SEFAZ expirou. Consulte seu contador para emissão de nota de devolução.",
    retryable: false,
  },
  "502": {
    category: "rejected",
    title: "Erro na chave de acesso",
    friendlyMessage: "A chave de acesso não confere com os dados do XML. Gere novamente o rascunho.",
    retryable: true,
  },
  "539": {
    category: "rejected",
    title: "Duplicidade com diferença na chave",
    friendlyMessage: "Já existe uma NF-e autorizada com este mesmo número e série para outra chave.",
    retryable: false,
  },
  "610": {
    category: "rejected",
    title: "Total da NF difere dos itens",
    friendlyMessage: "O valor total da nota não bate com a soma dos produtos/descontos. Revise os valores do pedido.",
    retryable: true,
  },
  "694": {
    category: "rejected",
    title: "DIFAL não informado",
    friendlyMessage: "A operação interestadual exigiu grupo de partilha de ICMS (não aplicável ao Simples Nacional normal; verifique CSOSN/CRT).",
    retryable: true,
  },
  "778": {
    category: "rejected",
    title: "NCM inexistente",
    friendlyMessage: "O NCM informado não existe na tabela oficial da Receita Federal. Revise o NCM da loja ou do produto (ex: 95030099).",
    retryable: true,
  },
  "938": {
    category: "rejected",
    title: "Campos tributários incompletos",
    friendlyMessage: "Faltam campos obrigatórios para o grupo tributário informado. Verifique com seu contador.",
    retryable: true,
  },
};

export function translateSefazStatus(cStat: string | null | undefined, xMotivo?: string | null): SefazStatusTranslation {
  const code = String(cStat ?? "").trim();
  const known = KNOWN_CODES[code];
  if (known) {
    return {
      ...known,
      friendlyMessage: xMotivo ? `${known.friendlyMessage} (SEFAZ: ${xMotivo})` : known.friendlyMessage,
    };
  }
  const cleanMotivo = xMotivo?.trim() || "Resposta não mapeada da SEFAZ.";
  return {
    category: "rejected",
    title: code ? `Rejeição SEFAZ ${code}` : "Erro de retorno SEFAZ",
    friendlyMessage: cleanMotivo,
    retryable: true,
  };
}
