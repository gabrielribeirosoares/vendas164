import { getUfInfo, type NfeAuthorizer } from "./fiscalValidation.ts";

export type SefazEnvironment = "homologacao" | "producao";

export type SefazService =
  | "autorizacao"
  | "retAutorizacao"
  | "recepcaoEvento"
  | "inutilizacao"
  | "statusServico"
  | "consultaProtocolo";

type EndpointTable = Record<SefazEnvironment, Record<SefazService, string>>;

const SOAP_ACTIONS: Record<SefazService, string> = {
  autorizacao: "http://www.portalfiscal.inf.br/nfe/wsdl/NFeAutorizacao4/nfeAutorizacaoLote",
  retAutorizacao: "http://www.portalfiscal.inf.br/nfe/wsdl/NFeRetAutorizacao4/nfeRetAutorizacaoLote",
  recepcaoEvento: "http://www.portalfiscal.inf.br/nfe/wsdl/NFeRecepcaoEvento4/nfeRecepcaoEvento",
  inutilizacao: "http://www.portalfiscal.inf.br/nfe/wsdl/NFeInutilizacao4/nfeInutilizacaoNF",
  statusServico: "http://www.portalfiscal.inf.br/nfe/wsdl/NFeStatusServico4/nfeStatusServicoNF",
  consultaProtocolo: "http://www.portalfiscal.inf.br/nfe/wsdl/NFeConsultaProtocolo4/nfeConsultaNF",
};

const AUTHORIZER_ENDPOINTS: Record<NfeAuthorizer, EndpointTable> = {
  SVRS: {
    homologacao: {
      autorizacao: "https://nfe-homologacao.svrs.rs.gov.br/ws/NfeAutorizacao/NFeAutorizacao4.asmx",
      retAutorizacao: "https://nfe-homologacao.svrs.rs.gov.br/ws/NfeRetAutorizacao/NFeRetAutorizacao4.asmx",
      recepcaoEvento: "https://nfe-homologacao.svrs.rs.gov.br/ws/recepcaoevento/recepcaoevento4.asmx",
      inutilizacao: "https://nfe-homologacao.svrs.rs.gov.br/ws/nfeinutilizacao/nfeinutilizacao4.asmx",
      statusServico: "https://nfe-homologacao.svrs.rs.gov.br/ws/NfeStatusServico/NfeStatusServico4.asmx",
      consultaProtocolo: "https://nfe-homologacao.svrs.rs.gov.br/ws/NfeConsulta/NfeConsulta4.asmx",
    },
    producao: {
      autorizacao: "https://nfe.svrs.rs.gov.br/ws/NfeAutorizacao/NFeAutorizacao4.asmx",
      retAutorizacao: "https://nfe.svrs.rs.gov.br/ws/NfeRetAutorizacao/NFeRetAutorizacao4.asmx",
      recepcaoEvento: "https://nfe.svrs.rs.gov.br/ws/recepcaoevento/recepcaoevento4.asmx",
      inutilizacao: "https://nfe.svrs.rs.gov.br/ws/nfeinutilizacao/nfeinutilizacao4.asmx",
      statusServico: "https://nfe.svrs.rs.gov.br/ws/NfeStatusServico/NfeStatusServico4.asmx",
      consultaProtocolo: "https://nfe.svrs.rs.gov.br/ws/NfeConsulta/NfeConsulta4.asmx",
    },
  },
  RS: {
    homologacao: {
      autorizacao: "https://nfe-homologacao.sefazrs.rs.gov.br/ws/NfeAutorizacao/NFeAutorizacao4.asmx",
      retAutorizacao: "https://nfe-homologacao.sefazrs.rs.gov.br/ws/NfeRetAutorizacao/NFeRetAutorizacao4.asmx",
      recepcaoEvento: "https://nfe-homologacao.sefazrs.rs.gov.br/ws/recepcaoevento/recepcaoevento4.asmx",
      inutilizacao: "https://nfe-homologacao.sefazrs.rs.gov.br/ws/nfeinutilizacao/nfeinutilizacao4.asmx",
      statusServico: "https://nfe-homologacao.sefazrs.rs.gov.br/ws/NfeStatusServico/NfeStatusServico4.asmx",
      consultaProtocolo: "https://nfe-homologacao.sefazrs.rs.gov.br/ws/NfeConsulta/NfeConsulta4.asmx",
    },
    producao: {
      autorizacao: "https://nfe.sefazrs.rs.gov.br/ws/NfeAutorizacao/NFeAutorizacao4.asmx",
      retAutorizacao: "https://nfe.sefazrs.rs.gov.br/ws/NfeRetAutorizacao/NFeRetAutorizacao4.asmx",
      recepcaoEvento: "https://nfe.sefazrs.rs.gov.br/ws/recepcaoevento/recepcaoevento4.asmx",
      inutilizacao: "https://nfe.sefazrs.rs.gov.br/ws/nfeinutilizacao/nfeinutilizacao4.asmx",
      statusServico: "https://nfe.sefazrs.rs.gov.br/ws/NfeStatusServico/NfeStatusServico4.asmx",
      consultaProtocolo: "https://nfe.sefazrs.rs.gov.br/ws/NfeConsulta/NfeConsulta4.asmx",
    },
  },
  SP: {
    homologacao: {
      autorizacao: "https://homologacao.nfe.fazenda.sp.gov.br/ws/nfeautorizacao4.asmx",
      retAutorizacao: "https://homologacao.nfe.fazenda.sp.gov.br/ws/nferetautorizacao4.asmx",
      recepcaoEvento: "https://homologacao.nfe.fazenda.sp.gov.br/ws/nferecepcaoevento4.asmx",
      inutilizacao: "https://homologacao.nfe.fazenda.sp.gov.br/ws/nfeinutilizacao4.asmx",
      statusServico: "https://homologacao.nfe.fazenda.sp.gov.br/ws/nfestatusservico4.asmx",
      consultaProtocolo: "https://homologacao.nfe.fazenda.sp.gov.br/ws/nfeconsultaprotocolo4.asmx",
    },
    producao: {
      autorizacao: "https://nfe.fazenda.sp.gov.br/ws/nfeautorizacao4.asmx",
      retAutorizacao: "https://nfe.fazenda.sp.gov.br/ws/nferetautorizacao4.asmx",
      recepcaoEvento: "https://nfe.fazenda.sp.gov.br/ws/nferecepcaoevento4.asmx",
      inutilizacao: "https://nfe.fazenda.sp.gov.br/ws/nfeinutilizacao4.asmx",
      statusServico: "https://nfe.fazenda.sp.gov.br/ws/nfestatusservico4.asmx",
      consultaProtocolo: "https://nfe.fazenda.sp.gov.br/ws/nfeconsultaprotocolo4.asmx",
    },
  },
  PR: {
    homologacao: {
      autorizacao: "https://homologacao.nfe.sefa.pr.gov.br/nfe/NFeAutorizacao4",
      retAutorizacao: "https://homologacao.nfe.sefa.pr.gov.br/nfe/NFeRetAutorizacao4",
      recepcaoEvento: "https://homologacao.nfe.sefa.pr.gov.br/nfe/NFeRecepcaoEvento4",
      inutilizacao: "https://homologacao.nfe.sefa.pr.gov.br/nfe/NFeInutilizacao4",
      statusServico: "https://homologacao.nfe.sefa.pr.gov.br/nfe/NFeStatusServico4",
      consultaProtocolo: "https://homologacao.nfe.sefa.pr.gov.br/nfe/NFeConsultaProtocolo4",
    },
    producao: {
      autorizacao: "https://nfe.sefa.pr.gov.br/nfe/NFeAutorizacao4",
      retAutorizacao: "https://nfe.sefa.pr.gov.br/nfe/NFeRetAutorizacao4",
      recepcaoEvento: "https://nfe.sefa.pr.gov.br/nfe/NFeRecepcaoEvento4",
      inutilizacao: "https://nfe.sefa.pr.gov.br/nfe/NFeInutilizacao4",
      statusServico: "https://nfe.sefa.pr.gov.br/nfe/NFeStatusServico4",
      consultaProtocolo: "https://nfe.sefa.pr.gov.br/nfe/NFeConsultaProtocolo4",
    },
  },
  MG: {
    homologacao: {
      autorizacao: "https://hnfe.fazenda.mg.gov.br/nfe2/services/NFeAutorizacao4",
      retAutorizacao: "https://hnfe.fazenda.mg.gov.br/nfe2/services/NFeRetAutorizacao4",
      recepcaoEvento: "https://hnfe.fazenda.mg.gov.br/nfe2/services/NFeRecepcaoEvento4",
      inutilizacao: "https://hnfe.fazenda.mg.gov.br/nfe2/services/NFeInutilizacao4",
      statusServico: "https://hnfe.fazenda.mg.gov.br/nfe2/services/NFeStatusServico4",
      consultaProtocolo: "https://hnfe.fazenda.mg.gov.br/nfe2/services/NFeConsultaProtocolo4",
    },
    producao: {
      autorizacao: "https://nfe.fazenda.mg.gov.br/nfe2/services/NFeAutorizacao4",
      retAutorizacao: "https://nfe.fazenda.mg.gov.br/nfe2/services/NFeRetAutorizacao4",
      recepcaoEvento: "https://nfe.fazenda.mg.gov.br/nfe2/services/NFeRecepcaoEvento4",
      inutilizacao: "https://nfe.fazenda.mg.gov.br/nfe2/services/NFeInutilizacao4",
      statusServico: "https://nfe.fazenda.mg.gov.br/nfe2/services/NFeStatusServico4",
      consultaProtocolo: "https://nfe.fazenda.mg.gov.br/nfe2/services/NFeConsultaProtocolo4",
    },
  },
  AM: {
    homologacao: {
      autorizacao: "https://homnfe.sefaz.am.gov.br/services2/services/NfeAutorizacao4",
      retAutorizacao: "https://homnfe.sefaz.am.gov.br/services2/services/NfeRetAutorizacao4",
      recepcaoEvento: "https://homnfe.sefaz.am.gov.br/services2/services/RecepcaoEvento4",
      inutilizacao: "https://homnfe.sefaz.am.gov.br/services2/services/NfeInutilizacao4",
      statusServico: "https://homnfe.sefaz.am.gov.br/services2/services/NfeStatusServico4",
      consultaProtocolo: "https://homnfe.sefaz.am.gov.br/services2/services/NfeConsulta4",
    },
    producao: {
      autorizacao: "https://nfe.sefaz.am.gov.br/services2/services/NfeAutorizacao4",
      retAutorizacao: "https://nfe.sefaz.am.gov.br/services2/services/NfeRetAutorizacao4",
      recepcaoEvento: "https://nfe.sefaz.am.gov.br/services2/services/RecepcaoEvento4",
      inutilizacao: "https://nfe.sefaz.am.gov.br/services2/services/NfeInutilizacao4",
      statusServico: "https://nfe.sefaz.am.gov.br/services2/services/NfeStatusServico4",
      consultaProtocolo: "https://nfe.sefaz.am.gov.br/services2/services/NfeConsulta4",
    },
  },
  BA: {
    homologacao: {
      autorizacao: "https://hnfe.sefaz.ba.gov.br/webservices/NFeAutorizacao4/NFeAutorizacao4.asmx",
      retAutorizacao: "https://hnfe.sefaz.ba.gov.br/webservices/NFeRetAutorizacao4/NFeRetAutorizacao4.asmx",
      recepcaoEvento: "https://hnfe.sefaz.ba.gov.br/webservices/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx",
      inutilizacao: "https://hnfe.sefaz.ba.gov.br/webservices/NFeInutilizacao4/NFeInutilizacao4.asmx",
      statusServico: "https://hnfe.sefaz.ba.gov.br/webservices/NFeStatusServico4/NFeStatusServico4.asmx",
      consultaProtocolo: "https://hnfe.sefaz.ba.gov.br/webservices/NFeConsultaProtocolo4/NFeConsultaProtocolo4.asmx",
    },
    producao: {
      autorizacao: "https://nfe.sefaz.ba.gov.br/webservices/NFeAutorizacao4/NFeAutorizacao4.asmx",
      retAutorizacao: "https://nfe.sefaz.ba.gov.br/webservices/NFeRetAutorizacao4/NFeRetAutorizacao4.asmx",
      recepcaoEvento: "https://nfe.sefaz.ba.gov.br/webservices/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx",
      inutilizacao: "https://nfe.sefaz.ba.gov.br/webservices/NFeInutilizacao4/NFeInutilizacao4.asmx",
      statusServico: "https://nfe.sefaz.ba.gov.br/webservices/NFeStatusServico4/NFeStatusServico4.asmx",
      consultaProtocolo: "https://nfe.sefaz.ba.gov.br/webservices/NFeConsultaProtocolo4/NFeConsultaProtocolo4.asmx",
    },
  },
  GO: {
    homologacao: {
      autorizacao: "https://homolog.sefaz.go.gov.br/nfe/services/NFeAutorizacao4",
      retAutorizacao: "https://homolog.sefaz.go.gov.br/nfe/services/NFeRetAutorizacao4",
      recepcaoEvento: "https://homolog.sefaz.go.gov.br/nfe/services/NFeRecepcaoEvento4",
      inutilizacao: "https://homolog.sefaz.go.gov.br/nfe/services/NFeInutilizacao4",
      statusServico: "https://homolog.sefaz.go.gov.br/nfe/services/NFeStatusServico4",
      consultaProtocolo: "https://homolog.sefaz.go.gov.br/nfe/services/NFeConsultaProtocolo4",
    },
    producao: {
      autorizacao: "https://nfe.sefaz.go.gov.br/nfe/services/NFeAutorizacao4",
      retAutorizacao: "https://nfe.sefaz.go.gov.br/nfe/services/NFeRetAutorizacao4",
      recepcaoEvento: "https://nfe.sefaz.go.gov.br/nfe/services/NFeRecepcaoEvento4",
      inutilizacao: "https://nfe.sefaz.go.gov.br/nfe/services/NFeInutilizacao4",
      statusServico: "https://nfe.sefaz.go.gov.br/nfe/services/NFeStatusServico4",
      consultaProtocolo: "https://nfe.sefaz.go.gov.br/nfe/services/NFeConsultaProtocolo4",
    },
  },
  MS: {
    homologacao: {
      autorizacao: "https://hom.nfe.sefaz.ms.gov.br/ws/NFeAutorizacao4",
      retAutorizacao: "https://hom.nfe.sefaz.ms.gov.br/ws/NFeRetAutorizacao4",
      recepcaoEvento: "https://hom.nfe.sefaz.ms.gov.br/ws/NFeRecepcaoEvento4",
      inutilizacao: "https://hom.nfe.sefaz.ms.gov.br/ws/NFeInutilizacao4",
      statusServico: "https://hom.nfe.sefaz.ms.gov.br/ws/NFeStatusServico4",
      consultaProtocolo: "https://hom.nfe.sefaz.ms.gov.br/ws/NFeConsultaProtocolo4",
    },
    producao: {
      autorizacao: "https://nfe.sefaz.ms.gov.br/ws/NFeAutorizacao4",
      retAutorizacao: "https://nfe.sefaz.ms.gov.br/ws/NFeRetAutorizacao4",
      recepcaoEvento: "https://nfe.sefaz.ms.gov.br/ws/NFeRecepcaoEvento4",
      inutilizacao: "https://nfe.sefaz.ms.gov.br/ws/NFeInutilizacao4",
      statusServico: "https://nfe.sefaz.ms.gov.br/ws/NFeStatusServico4",
      consultaProtocolo: "https://nfe.sefaz.ms.gov.br/ws/NFeConsultaProtocolo4",
    },
  },
  MT: {
    homologacao: {
      autorizacao: "https://homologacao.sefaz.mt.gov.br/nfews/v2/services/NfeAutorizacao4",
      retAutorizacao: "https://homologacao.sefaz.mt.gov.br/nfews/v2/services/NfeRetAutorizacao4",
      recepcaoEvento: "https://homologacao.sefaz.mt.gov.br/nfews/v2/services/RecepcaoEvento4",
      inutilizacao: "https://homologacao.sefaz.mt.gov.br/nfews/v2/services/NfeInutilizacao4",
      statusServico: "https://homologacao.sefaz.mt.gov.br/nfews/v2/services/NfeStatusServico4",
      consultaProtocolo: "https://homologacao.sefaz.mt.gov.br/nfews/v2/services/NfeConsulta4",
    },
    producao: {
      autorizacao: "https://nfe.sefaz.mt.gov.br/nfews/v2/services/NfeAutorizacao4",
      retAutorizacao: "https://nfe.sefaz.mt.gov.br/nfews/v2/services/NfeRetAutorizacao4",
      recepcaoEvento: "https://nfe.sefaz.mt.gov.br/nfews/v2/services/RecepcaoEvento4",
      inutilizacao: "https://nfe.sefaz.mt.gov.br/nfews/v2/services/NfeInutilizacao4",
      statusServico: "https://nfe.sefaz.mt.gov.br/nfews/v2/services/NfeStatusServico4",
      consultaProtocolo: "https://nfe.sefaz.mt.gov.br/nfews/v2/services/NfeConsulta4",
    },
  },
  PE: {
    homologacao: {
      autorizacao: "https://nfehomolog.sefaz.pe.gov.br/nfe-service/services/NFeAutorizacao4",
      retAutorizacao: "https://nfehomolog.sefaz.pe.gov.br/nfe-service/services/NFeRetAutorizacao4",
      recepcaoEvento: "https://nfehomolog.sefaz.pe.gov.br/nfe-service/services/NFeRecepcaoEvento4",
      inutilizacao: "https://nfehomolog.sefaz.pe.gov.br/nfe-service/services/NFeInutilizacao4",
      statusServico: "https://nfehomolog.sefaz.pe.gov.br/nfe-service/services/NFeStatusServico4",
      consultaProtocolo: "https://nfehomolog.sefaz.pe.gov.br/nfe-service/services/NFeConsultaProtocolo4",
    },
    producao: {
      autorizacao: "https://nfe.sefaz.pe.gov.br/nfe-service/services/NFeAutorizacao4",
      retAutorizacao: "https://nfe.sefaz.pe.gov.br/nfe-service/services/NFeRetAutorizacao4",
      recepcaoEvento: "https://nfe.sefaz.pe.gov.br/nfe-service/services/NFeRecepcaoEvento4",
      inutilizacao: "https://nfe.sefaz.pe.gov.br/nfe-service/services/NFeInutilizacao4",
      statusServico: "https://nfe.sefaz.pe.gov.br/nfe-service/services/NFeStatusServico4",
      consultaProtocolo: "https://nfe.sefaz.pe.gov.br/nfe-service/services/NFeConsultaProtocolo4",
    },
  },
  SVAN: {
    homologacao: {
      autorizacao: "https://hom.sefazvirtual.fazenda.gov.br/NFeAutorizacao4/NFeAutorizacao4.asmx",
      retAutorizacao: "https://hom.sefazvirtual.fazenda.gov.br/NFeRetAutorizacao4/NFeRetAutorizacao4.asmx",
      recepcaoEvento: "https://hom.sefazvirtual.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx",
      inutilizacao: "https://hom.sefazvirtual.fazenda.gov.br/NFeInutilizacao4/NFeInutilizacao4.asmx",
      statusServico: "https://hom.sefazvirtual.fazenda.gov.br/NFeStatusServico4/NFeStatusServico4.asmx",
      consultaProtocolo: "https://hom.sefazvirtual.fazenda.gov.br/NFeConsultaProtocolo4/NFeConsultaProtocolo4.asmx",
    },
    producao: {
      autorizacao: "https://www.sefazvirtual.fazenda.gov.br/NFeAutorizacao4/NFeAutorizacao4.asmx",
      retAutorizacao: "https://www.sefazvirtual.fazenda.gov.br/NFeRetAutorizacao4/NFeRetAutorizacao4.asmx",
      recepcaoEvento: "https://www.sefazvirtual.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx",
      inutilizacao: "https://www.sefazvirtual.fazenda.gov.br/NFeInutilizacao4/NFeInutilizacao4.asmx",
      statusServico: "https://www.sefazvirtual.fazenda.gov.br/NFeStatusServico4/NFeStatusServico4.asmx",
      consultaProtocolo: "https://www.sefazvirtual.fazenda.gov.br/NFeConsultaProtocolo4/NFeConsultaProtocolo4.asmx",
    },
  },
};

const ALLOWED_URLS = new Set<string>(
  Object.values(AUTHORIZER_ENDPOINTS).flatMap((table) => [
    ...Object.values(table.homologacao),
    ...Object.values(table.producao),
  ]),
);

export function getSefazEndpoint(
  uf: string,
  environment: SefazEnvironment,
  service: SefazService,
): { url: string; soapAction: string; authorizer: NfeAuthorizer } {
  const ufInfo = getUfInfo(uf);
  if (!ufInfo) {
    throw new Error(`UF não reconhecida para roteamento SEFAZ: ${uf}`);
  }
  const table = AUTHORIZER_ENDPOINTS[ufInfo.authorizer];
  const url = table?.[environment]?.[service];
  if (!url) {
    throw new Error(`Endpoint SEFAZ indisponível para ${ufInfo.code} (${environment}/${service}).`);
  }
  return {
    url,
    soapAction: SOAP_ACTIONS[service],
    authorizer: ufInfo.authorizer,
  };
}

export function isAllowedSefazUrl(url: string): boolean {
  return ALLOWED_URLS.has(url);
}
