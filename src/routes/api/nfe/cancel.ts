import { createFileRoute } from "@tanstack/react-router";
import { httpErrorStatus, requireNfeStoreOwner, sendSefazSoapRequest } from "@/lib/nfe/sefazClient.server";
import { getSefazEndpoint, type SefazEnvironment } from "@/lib/nfe/sefazEndpoints";
import {
  buildProcEventoNFeXml,
  buildRecepcaoEventoSoapEnvelope,
  extractSefazHttpError,
  parseEventoResponse,
} from "@/lib/nfe/sefazSoap";
import { translateSefazStatus } from "@/lib/nfe/sefazStatusMap";
import { verifyXmlSignature } from "@/lib/nfe/xmlSigner";

export const Route = createFileRoute("/api/nfe/cancel")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const body = (await request.json()) as {
            storeId?: string;
            nfeDocumentId?: string;
            signedEventXml?: string;
            justification?: string;
            pfxBase64?: string;
            passphrase?: string;
          };
          const storeId = String(body.storeId || "");
          const nfeDocumentId = String(body.nfeDocumentId || "");
          const signedEventXml = String(body.signedEventXml || "");
          const justification = String(body.justification || "").trim();
          const { admin, user } = await requireNfeStoreOwner(request, storeId);

          if (justification.length < 15) {
            return Response.json(
              { error: "A justificativa de cancelamento deve ter no mínimo 15 caracteres." },
              { status: 400 },
            );
          }

          const sigCheck = verifyXmlSignature(signedEventXml, "infEvento");
          if (!sigCheck.valid) {
            return Response.json(
              { error: sigCheck.reason || "Assinatura do evento de cancelamento inválida." },
              { status: 400 },
            );
          }

          const [{ data: settings }, { data: doc }] = await Promise.all([
            admin.from("store_fiscal_settings").select("uf").eq("store_id", storeId).maybeSingle(),
            admin
              .from("nfe_documents")
              .select("id, status, environment, number")
              .eq("id", nfeDocumentId)
              .eq("store_id", storeId)
              .maybeSingle(),
          ]);

          if (!settings || !doc) {
            return Response.json({ error: "Documento ou configuração fiscal não encontrados." }, { status: 404 });
          }
          if (doc.status !== "authorized") {
            return Response.json({ error: "Apenas NF-e autorizadas podem ser canceladas." }, { status: 409 });
          }

          const env: SefazEnvironment = doc.environment === "producao" ? "producao" : "homologacao";
          const endpoint = getSefazEndpoint(settings.uf, env, "recepcaoEvento");
          const soapXml = buildRecepcaoEventoSoapEnvelope(signedEventXml, String(Date.now()).slice(-15));

          const rawRes = await sendSefazSoapRequest({
            url: endpoint.url,
            soapAction: endpoint.soapAction,
            soapXml,
            pfxBase64: String(body.pfxBase64 || ""),
            passphrase: String(body.passphrase || ""),
          });

          const parsed = parseEventoResponse(rawRes.body);
          const httpDetail = parsed.cStat ? null : extractSefazHttpError(rawRes.statusCode, rawRes.body);
          const effectiveMotivo = httpDetail || parsed.xMotivo;
          const friendly = translateSefazStatus(parsed.cStat, effectiveMotivo);
          const nowIso = new Date().toISOString();

          if (["101", "135", "155"].includes(parsed.cStat)) {
            const xmlCancel = parsed.retEventoXml
              ? buildProcEventoNFeXml(signedEventXml, parsed.retEventoXml)
              : signedEventXml;

            await admin
              .from("nfe_documents")
              .update({
                status: "cancelled",
                cancelled_at: parsed.dhRegEvento || nowIso,
                cancel_protocol: parsed.nProt || null,
                cancel_justification: justification,
                xml_cancel: xmlCancel,
                sefaz_status_code: parsed.cStat,
                sefaz_status_message: parsed.xMotivo,
                sefaz_friendly_message: friendly.friendlyMessage,
                updated_at: nowIso,
              })
              .eq("id", nfeDocumentId)
              .eq("store_id", storeId);

            await admin.from("nfe_events").insert({
              nfe_document_id: nfeDocumentId,
              store_id: storeId,
              event_type: "cancelled",
              actor_user_id: user.id,
              sefaz_code: parsed.cStat,
              message: `Cancelada (${justification}) — protocolo ${parsed.nProt || "N/D"}.`,
            });

            return Response.json({
              ok: true,
              cStat: parsed.cStat,
              xMotivo: parsed.xMotivo,
              friendly,
              protocol: parsed.nProt || null,
              xmlCancel,
            });
          }

          return Response.json({
            ok: false,
            httpStatus: rawRes.statusCode,
            cStat: parsed.cStat,
            xMotivo: effectiveMotivo,
            friendly,
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : "Erro ao cancelar NF-e na SEFAZ.";
          return Response.json({ error: message }, { status: httpErrorStatus(err) });
        }
      },
    },
  },
});
