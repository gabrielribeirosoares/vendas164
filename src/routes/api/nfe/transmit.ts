import { createFileRoute } from "@tanstack/react-router";
import { httpErrorStatus, requireNfeStoreOwner, sendSefazSoapRequest } from "@/lib/nfe/sefazClient.server";
import { getSefazEndpoint, type SefazEnvironment } from "@/lib/nfe/sefazEndpoints";
import {
  buildAutorizacaoSoapEnvelope,
  buildNFeProcXml,
  buildRetAutorizacaoSoapEnvelope,
  extractSefazHttpError,
  parseAutorizacaoResponse,
} from "@/lib/nfe/sefazSoap";
import { translateSefazStatus } from "@/lib/nfe/sefazStatusMap";
import { validateNFeXml } from "@/lib/nfe/xmlValidator";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const Route = createFileRoute("/api/nfe/transmit")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const body = (await request.json()) as {
            storeId?: string;
            nfeDocumentId?: string;
            signedXml?: string;
            pfxBase64?: string;
            passphrase?: string;
          };
          const storeId = String(body.storeId || "");
          const nfeDocumentId = String(body.nfeDocumentId || "");
          const signedXml = String(body.signedXml || "");
          const { admin, user } = await requireNfeStoreOwner(request, storeId);

          if (!/^[0-9a-f-]{36}$/i.test(nfeDocumentId)) {
            return Response.json({ error: "Documento NF-e inválido." }, { status: 400 });
          }

          const xmlCheck = validateNFeXml(signedXml, { requireSignature: true });
          if (!xmlCheck.valid || !xmlCheck.chNFe) {
            return Response.json(
              { error: xmlCheck.errors[0] || "XML assinado inválido." },
              { status: 400 },
            );
          }

          const [{ data: settings, error: settingsErr }, { data: doc, error: docErr }] = await Promise.all([
            admin.from("store_fiscal_settings").select("*").eq("store_id", storeId).maybeSingle(),
            admin
              .from("nfe_documents")
              .select("*")
              .eq("id", nfeDocumentId)
              .eq("store_id", storeId)
              .maybeSingle(),
          ]);
          if (settingsErr || !settings || !settings.enabled) {
            return Response.json({ error: "Emissão de NF-e não está ativa para esta loja." }, { status: 400 });
          }
          if (docErr || !doc) {
            return Response.json({ error: "Rascunho da NF-e não encontrado." }, { status: 404 });
          }
          if (doc.status === "authorized") {
            return Response.json({ error: "Esta NF-e já está autorizada na SEFAZ." }, { status: 409 });
          }
          if (doc.status === "cancelled" || doc.status === "inutilized") {
            return Response.json({ error: "Este documento já foi encerrado (cancelado/inutilizado)." }, { status: 409 });
          }

          const env: SefazEnvironment = doc.environment === "producao" ? "producao" : "homologacao";
          const tpAmb = env === "producao" ? "1" : "2";
          const endpoint = getSefazEndpoint(settings.uf, env, "autorizacao");
          const idLote = String(Date.now()).slice(-15);

          await admin
            .from("nfe_documents")
            .update({
              status: "sending",
              access_key: xmlCheck.chNFe,
              xml_signed: signedXml,
              updated_at: new Date().toISOString(),
            })
            .eq("id", nfeDocumentId)
            .eq("store_id", storeId);

          await admin.from("nfe_events").insert({
            nfe_document_id: nfeDocumentId,
            store_id: storeId,
            event_type: "transmitted",
            actor_user_id: user.id,
            message: `Enviando NF-e nº ${doc.number} (${env}) para ${endpoint.authorizer}.`,
          });

          const soapXml = buildAutorizacaoSoapEnvelope(signedXml, idLote, "1");
          const rawRes = await sendSefazSoapRequest({
            url: endpoint.url,
            soapAction: endpoint.soapAction,
            soapXml,
            pfxBase64: String(body.pfxBase64 || ""),
            passphrase: String(body.passphrase || ""),
          });

          let lastHttpStatus = rawRes.statusCode;
          let lastHttpBody = rawRes.body;
          let parsed = parseAutorizacaoResponse(rawRes.body);

          // If SEFAZ responds asynchronously (103 Lote recebido), poll NFeRetAutorizacao4 briefly
          if (parsed.cStat === "103" && parsed.nRec) {
            const receiptNumber = parsed.nRec;
            const retEndpoint = getSefazEndpoint(settings.uf, env, "retAutorizacao");
            for (let attempt = 0; attempt < 2; attempt++) {
              await sleep(1500);
              const retSoap = buildRetAutorizacaoSoapEnvelope(tpAmb, receiptNumber);
              const retRes = await sendSefazSoapRequest({
                url: retEndpoint.url,
                soapAction: retEndpoint.soapAction,
                soapXml: retSoap,
                pfxBase64: String(body.pfxBase64 || ""),
                passphrase: String(body.passphrase || ""),
              });
              lastHttpStatus = retRes.statusCode;
              lastHttpBody = retRes.body;
              const retParsed = parseAutorizacaoResponse(retRes.body);
              parsed = retParsed;
              if (retParsed.cStat !== "105" && retParsed.cStat !== "103") break;
            }
          }

          const httpDetail = parsed.cStat ? null : extractSefazHttpError(lastHttpStatus, lastHttpBody);
          const effectiveMotivo = httpDetail || parsed.xMotivo;
          const friendly = translateSefazStatus(parsed.cStat, effectiveMotivo);
          const nowIso = new Date().toISOString();

          if (parsed.cStat === "100" && parsed.protNFeXml) {
            const xmlAuthorized = buildNFeProcXml(signedXml, parsed.protNFeXml);
            await admin
              .from("nfe_documents")
              .update({
                status: "authorized",
                access_key: parsed.chNFe || xmlCheck.chNFe,
                protocol_number: parsed.nProt || null,
                authorized_at: parsed.dhRecbto || nowIso,
                xml_authorized: xmlAuthorized,
                sefaz_status_code: parsed.cStat,
                sefaz_status_message: parsed.xMotivo,
                sefaz_friendly_message: friendly.friendlyMessage,
                updated_at: nowIso,
              })
              .eq("id", nfeDocumentId)
              .eq("store_id", storeId);

            if (env === "homologacao" && !settings.homologacao_tested_at) {
              await admin
                .from("store_fiscal_settings")
                .update({ homologacao_tested_at: nowIso, updated_at: nowIso })
                .eq("store_id", storeId);
            }

            await admin.from("nfe_events").insert({
              nfe_document_id: nfeDocumentId,
              store_id: storeId,
              event_type: "authorized",
              actor_user_id: user.id,
              sefaz_code: parsed.cStat,
              message: `Autorizada — protocolo ${parsed.nProt || "N/D"}.`,
            });

            return Response.json({
              ok: true,
              status: "authorized",
              cStat: parsed.cStat,
              xMotivo: parsed.xMotivo,
              friendly,
              protocol: parsed.nProt || null,
              accessKey: parsed.chNFe || xmlCheck.chNFe,
              xmlAuthorized,
            });
          }

          // Rejected or pending — keep same number so user can fix and retry without burning sequence
          await admin
            .from("nfe_documents")
            .update({
              status: "rejected",
              sefaz_status_code: parsed.cStat || null,
              sefaz_status_message: effectiveMotivo || "Sem retorno válido da SEFAZ.",
              sefaz_friendly_message: friendly.friendlyMessage,
              updated_at: nowIso,
            })
            .eq("id", nfeDocumentId)
            .eq("store_id", storeId);

          await admin.from("nfe_events").insert({
            nfe_document_id: nfeDocumentId,
            store_id: storeId,
            event_type: "rejected",
            actor_user_id: user.id,
            sefaz_code: parsed.cStat || null,
            message: friendly.friendlyMessage,
          });

          return Response.json({
            ok: false,
            status: "rejected",
            httpStatus: lastHttpStatus,
            cStat: parsed.cStat,
            xMotivo: effectiveMotivo,
            friendly,
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : "Erro ao transmitir NF-e para a SEFAZ.";
          return Response.json({ error: message }, { status: httpErrorStatus(err) });
        }
      },
    },
  },
});
