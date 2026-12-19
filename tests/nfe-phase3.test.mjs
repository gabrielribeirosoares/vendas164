import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { UF_LIST } from "../src/lib/nfe/fiscalValidation.ts";
import { getSefazEndpoint, isAllowedSefazUrl } from "../src/lib/nfe/sefazEndpoints.ts";
import {
  buildAutorizacaoSoapEnvelope,
  buildInutilizacaoSoapEnvelope,
  buildNFeProcXml,
  buildProcEventoNFeXml,
  buildRecepcaoEventoSoapEnvelope,
  buildRetAutorizacaoSoapEnvelope,
  buildStatusServicoSoapEnvelope,
  extractSefazHttpError,
  parseAutorizacaoResponse,
  parseEventoResponse,
  parseInutilizacaoResponse,
  parseStatusServicoResponse,
} from "../src/lib/nfe/sefazSoap.ts";
import { translateSefazStatus } from "../src/lib/nfe/sefazStatusMap.ts";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("all 27 UFs resolve official HTTPS SEFAZ endpoints in homologacao and producao", () => {
  const services = [
    "autorizacao",
    "retAutorizacao",
    "recepcaoEvento",
    "inutilizacao",
    "statusServico",
    "consultaProtocolo",
  ];

  for (const uf of UF_LIST) {
    for (const env of ["homologacao", "producao"]) {
      for (const service of services) {
        const ep = getSefazEndpoint(uf.code, env, service);
        assert.match(ep.url, /^https:\/\/.+\.gov\.br\//, `${uf.code} ${env} ${service} must be HTTPS .gov.br`);
        assert.equal(isAllowedSefazUrl(ep.url), true);
        assert.ok(ep.soapAction.startsWith("http://www.portalfiscal.inf.br/nfe/wsdl/"));
      }
    }
  }

  // Exact SVRS URLs prioritized for SC/RJ/ES/DF
  assert.equal(
    getSefazEndpoint("SC", "homologacao", "autorizacao").url,
    "https://nfe-homologacao.svrs.rs.gov.br/ws/NfeAutorizacao/NFeAutorizacao4.asmx",
  );
  assert.equal(
    getSefazEndpoint("SC", "homologacao", "statusServico").url,
    "https://nfe-homologacao.svrs.rs.gov.br/ws/NfeStatusServico/NfeStatusServico4.asmx",
  );
  assert.equal(
    getSefazEndpoint("RJ", "producao", "recepcaoEvento").url,
    "https://nfe.svrs.rs.gov.br/ws/recepcaoevento/recepcaoevento4.asmx",
  );

  // SSRF guard rejects non-SEFAZ hosts
  assert.equal(isAllowedSefazUrl("https://evil.example.com/ws/NFeAutorizacao4.asmx"), false);
  assert.equal(isAllowedSefazUrl("http://127.0.0.1:8080/internal"), false);
});

test("SEFAZ status translator maps authorized, cancel, inut, status ok and rejections to clear Portuguese", () => {
  assert.equal(translateSefazStatus("100").category, "authorized");
  assert.equal(translateSefazStatus("101").category, "cancelled");
  assert.equal(translateSefazStatus("102").category, "inutilized");
  assert.equal(translateSefazStatus("107").category, "service_ok");
  assert.equal(translateSefazStatus("135").category, "cancelled");

  for (const code of ["204", "213", "215", "244", "280", "297", "539", "778", "938"]) {
    const tr = translateSefazStatus(code, "Mensagem SEFAZ");
    assert.equal(tr.category, "rejected");
    assert.ok(tr.title.length > 3);
    assert.ok(tr.friendlyMessage.includes("Mensagem SEFAZ"));
  }
});

test("SOAP 1.2 builders, parsers, and official protocol wrappers round-trip correctly", () => {
  const autEnv = buildAutorizacaoSoapEnvelope('<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe/></NFe>', "123456", "1");
  assert.match(autEnv, /soap12:Envelope/);
  assert.match(autEnv, /<enviNFe[^>]*><idLote>123456<\/idLote><indSinc>1<\/indSinc>/);

  const retEnv = buildRetAutorizacaoSoapEnvelope("2", "421000000123456");
  assert.match(retEnv, /<consReciNFe[^>]*><tpAmb>2<\/tpAmb><nRec>421000000123456<\/nRec><\/consReciNFe>/);

  const evtEnv = buildRecepcaoEventoSoapEnvelope("<evento/>", "999");
  assert.match(evtEnv, /<envEvento[^>]*><idLote>999<\/idLote><evento\/><\/envEvento>/);

  const inutEnv = buildInutilizacaoSoapEnvelope("<inutNFe/>");
  assert.match(inutEnv, /NFeInutilizacao4/);

  const statusEnv = buildStatusServicoSoapEnvelope("42", "2");
  assert.match(statusEnv, /<cUF>42<\/cUF><xServ>STATUS<\/xServ>/);

  // Authorized response parsing
  const mockAuthSoap = `
    <soap:Envelope><soap:Body><nfeResultMsg><retEnviNFe>
      <cStat>104</cStat><xMotivo>Lote processado</xMotivo>
      <protNFe versao="4.00"><infProt>
        <chNFe>42261211222333000181550010000000011123456789</chNFe>
        <dhRecbto>2026-12-19T13:00:00-03:00</dhRecbto>
        <nProt>142260000000123</nProt>
        <cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo>
      </infProt></protNFe>
    </retEnviNFe></nfeResultMsg></soap:Body></soap:Envelope>`;
  const parsedAuth = parseAutorizacaoResponse(mockAuthSoap);
  assert.equal(parsedAuth.cStat, "100");
  assert.equal(parsedAuth.nProt, "142260000000123");
  assert.ok(parsedAuth.protNFeXml?.includes("<protNFe"));

  const proc = buildNFeProcXml('<NFe xmlns="http://www.portalfiscal.inf.br/nfe"/>', parsedAuth.protNFeXml);
  assert.match(proc, /<nfeProc xmlns="http:\/\/www\.portalfiscal\.inf\.br\/nfe" versao="4\.00">/);

  // Async receipt response parsing
  const parsedAsync = parseAutorizacaoResponse("<retEnviNFe><cStat>103</cStat><xMotivo>Lote recebido</xMotivo><infRec><nRec>421000999</nRec></infRec></retEnviNFe>");
  assert.equal(parsedAsync.cStat, "103");
  assert.equal(parsedAsync.nRec, "421000999");

  // Cancel event response parsing
  const parsedCancel = parseEventoResponse("<retEvento><infEvento><cStat>135</cStat><xMotivo>Evento registrado</xMotivo><nProt>142260000000777</nProt></infEvento></retEvento>");
  assert.equal(parsedCancel.cStat, "135");
  const procEvt = buildProcEventoNFeXml("<evento/>", parsedCancel.retEventoXml);
  assert.match(procEvt, /<procEventoNFe/);

  // Inutilizacao & status parsing
  const parsedInut = parseInutilizacaoResponse("<retInutNFe><infInut><cStat>102</cStat><xMotivo>Inutilizacao homologada</xMotivo><nProt>142260000000555</nProt></infInut></retInutNFe>");
  assert.equal(parsedInut.cStat, "102");
  const parsedStatus = parseStatusServicoResponse("<retConsStatServ><cStat>107</cStat><xMotivo>Servico em Operacao</xMotivo><tMed>1</tMed></retConsStatServ>");
  assert.equal(parsedStatus.cStat, "107");
  assert.equal(parsedStatus.tMed, "1");

  // HTTP / SOAP Fault diagnostics
  const err403 = extractSefazHttpError(403, "<html><body>403.7 Client certificate required</body></html>");
  assert.match(err403, /HTTP 403/);
  assert.match(err403, /ICP-Brasil/);

  const errFault = extractSefazHttpError(
    500,
    "<soap:Envelope><soap:Body><soap:Fault><soap:Reason><soap:Text>Certificado invalido</soap:Text></soap:Reason></soap:Fault></soap:Body></soap:Envelope>",
  );
  assert.match(errFault, /Certificado invalido/);

  const err500 = extractSefazHttpError(500, "<html><body>Erro interno</body></html>");
  assert.match(err500, /HTTP 500/);
  assert.match(err500, /Erro interno/);

  assert.equal(extractSefazHttpError(200, "<retEnviNFe><cStat>100</cStat></retEnviNFe>"), null);
});

test("Phase 3 enforces ephemeral RAM mTLS wiping, SSRF allowlist, and wires UI & API routes", async () => {
  const [client, statusRoute, transmitRoute, cancelRoute, inutRoute, orderManager, orderDetails, fiscalTab] =
    await Promise.all([
      read("src/lib/nfe/sefazClient.server.ts"),
      read("src/routes/api/nfe/status.ts"),
      read("src/routes/api/nfe/transmit.ts"),
      read("src/routes/api/nfe/cancel.ts"),
      read("src/routes/api/nfe/inutilize.ts"),
      read("src/components/vendedor/OrderManager.tsx"),
      read("src/components/vendedor/SellerOrderDetailsDialog.tsx"),
      read("src/components/vendedor/FiscalSettingsTab.tsx"),
    ]);

  assert.match(client, /isAllowedSefazUrl/);
  assert.match(client, /pfxBuf\.fill\(0\)/);
  assert.doesNotMatch(client, /console\.log\([^)]*(pfx|passphrase)/i);

  assert.match(statusRoute, /\/api\/nfe\/status/);
  assert.match(transmitRoute, /\/api\/nfe\/transmit/);
  assert.match(transmitRoute, /homologacao_tested_at/);
  assert.match(cancelRoute, /\/api\/nfe\/cancel/);
  assert.match(inutRoute, /\/api\/nfe\/inutilize/);
  assert.match(inutRoute, /nfe_sequences/);

  assert.match(orderManager, /EmitNFeDialog/);
  assert.match(orderManager, /is_store_nfe_enabled/);
  assert.match(orderDetails, /onEmitNFe/);
  assert.match(fiscalTab, /NFeDocumentsPanel/);
});
