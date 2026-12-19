import { createFileRoute } from "@tanstack/react-router";
import { httpErrorStatus, requireNfeStoreOwner, sendSefazSoapRequest } from "@/lib/nfe/sefazClient.server";
import { getSefazEndpoint, type SefazEnvironment } from "@/lib/nfe/sefazEndpoints";
import { buildInutilizacaoSoapEnvelope, extractSefazHttpError, parseInutilizacaoResponse } from "@/lib/nfe/sefazSoap";
import { translateSefazStatus } from "@/lib/nfe/sefazStatusMap";
import { verifyXmlSignature } from "@/lib/nfe/xmlSigner";

export const Route = createFileRoute("/api/nfe/inutilize")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const body = (await request.json()) as {
            storeId?: string;
            serie?: number;
            nNFIni?: number;
            nNFFin?: number;
            justification?: string;
            signedInutXml?: string;
            pfxBase64?: string;
            passphrase?: string;
          };
          const storeId = String(body.storeId || "");
          const serie = Math.trunc(Number(body.serie));
          const nNFIni = Math.trunc(Number(body.nNFIni));
          const nNFFin = Math.trunc(Number(body.nNFFin));
          const justification = String(body.justification || "").trim();
          const signedInutXml = String(body.signedInutXml || "");
          const { admin, user } = await requireNfeStoreOwner(request, storeId);

          if (justification.length < 15) {
            return Response.json(
              { error: "A justificativa de inutilização deve ter no mínimo 15 caracteres." },
              { status: 400 },
            );
          }
          if (!Number.isInteger(serie) || serie < 1 || serie > 999 || nNFIni < 1 || nNFFin < nNFIni) {
            return Response.json({ error: "Série ou intervalo de numeração inválido." }, { status: 400 });
          }

          const sigCheck = verifyXmlSignature(signedInutXml, "infInut");
          if (!sigCheck.valid) {
            return Response.json(
              { error: sigCheck.reason || "Assinatura da inutilização inválida." },
              { status: 400 },
            );
          }

          const { data: settings } = await admin
            .from("store_fiscal_settings")
            .select("uf, environment")
            .eq("store_id", storeId)
            .maybeSingle();
          if (!settings) {
            return Response.json({ error: "Configuração fiscal não encontrada." }, { status: 404 });
          }

          const env: SefazEnvironment = settings.environment === "producao" ? "producao" : "homologacao";
          const endpoint = getSefazEndpoint(settings.uf, env, "inutilizacao");
          const soapXml = buildInutilizacaoSoapEnvelope(signedInutXml);

          const rawRes = await sendSefazSoapRequest({
            url: endpoint.url,
            soapAction: endpoint.soapAction,
            soapXml,
            pfxBase64: String(body.pfxBase64 || ""),
            passphrase: String(body.passphrase || ""),
          });

          const parsed = parseInutilizacaoResponse(rawRes.body);
          const httpDetail = parsed.cStat ? null : extractSefazHttpError(rawRes.statusCode, rawRes.body);
          const effectiveMotivo = httpDetail || parsed.xMotivo;
          const friendly = translateSefazStatus(parsed.cStat, effectiveMotivo);
          const nowIso = new Date().toISOString();

          if (parsed.cStat === "102") {
            const { data: affected } = await admin
              .from("nfe_documents")
              .update({
                status: "inutilized",
                protocol_number: parsed.nProt || null,
                cancel_justification: justification,
                xml_cancel: parsed.retInutNFeXml || signedInutXml,
                sefaz_status_code: parsed.cStat,
                sefaz_status_message: parsed.xMotivo,
                sefaz_friendly_message: friendly.friendlyMessage,
                updated_at: nowIso,
              })
              .eq("store_id", storeId)
              .eq("environment", env)
              .eq("series", serie)
              .gte("number", nNFIni)
              .lte("number", nNFFin)
              .in("status", ["draft", "rejected"])
              .select("id");

            if (affected && affected.length > 0) {
              await admin.from("nfe_events").insert(
                affected.map((row) => ({
                  nfe_document_id: row.id,
                  store_id: storeId,
                  event_type: "inutilized",
                  actor_user_id: user.id,
                  sefaz_code: parsed.cStat,
                  message: `Faixa ${nNFIni}-${nNFFin} série ${serie} inutilizada (${justification}).`,
                })),
              );
            }

            // Advance sequence so inutilized numbers are never reused
            const { data: seqRow } = await admin
              .from("nfe_sequences")
              .select("last_number")
              .eq("store_id", storeId)
              .eq("environment", env)
              .eq("series", serie)
              .maybeSingle();
            const nextLast = Math.max(seqRow?.last_number ?? 0, nNFFin);
            await admin.from("nfe_sequences").upsert(
              {
                store_id: storeId,
                environment: env,
                series: serie,
                last_number: nextLast,
                updated_at: nowIso,
              },
              { onConflict: "store_id,environment,series" },
            );

            return Response.json({
              ok: true,
              cStat: parsed.cStat,
              xMotivo: parsed.xMotivo,
              friendly,
              protocol: parsed.nProt || null,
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
          const message = err instanceof Error ? err.message : "Erro ao inutilizar numeração na SEFAZ.";
          return Response.json({ error: message }, { status: httpErrorStatus(err) });
        }
      },
    },
  },
});
