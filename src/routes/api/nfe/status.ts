import { createFileRoute } from "@tanstack/react-router";
import { getUfInfo } from "@/lib/nfe/fiscalValidation";
import { httpErrorStatus, requireNfeStoreOwner, sendSefazSoapRequest } from "@/lib/nfe/sefazClient.server";
import { getSefazEndpoint, type SefazEnvironment } from "@/lib/nfe/sefazEndpoints";
import { buildStatusServicoSoapEnvelope, extractSefazHttpError, parseStatusServicoResponse } from "@/lib/nfe/sefazSoap";
import { translateSefazStatus } from "@/lib/nfe/sefazStatusMap";

export const Route = createFileRoute("/api/nfe/status")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const body = (await request.json()) as {
            storeId?: string;
            pfxBase64?: string;
            passphrase?: string;
          };
          const storeId = String(body.storeId || "");
          const { admin } = await requireNfeStoreOwner(request, storeId);

          const { data: settings, error } = await admin
            .from("store_fiscal_settings")
            .select("uf, environment")
            .eq("store_id", storeId)
            .maybeSingle();
          if (error || !settings) {
            return Response.json({ error: "Configure os dados fiscais da loja primeiro." }, { status: 400 });
          }

          const env: SefazEnvironment = settings.environment === "producao" ? "producao" : "homologacao";
          const tpAmb = env === "producao" ? "1" : "2";
          const ufInfo = getUfInfo(settings.uf);
          if (!ufInfo) {
            return Response.json({ error: `UF inválida: ${settings.uf}` }, { status: 400 });
          }

          const endpoint = getSefazEndpoint(ufInfo.code, env, "statusServico");
          const soapXml = buildStatusServicoSoapEnvelope(ufInfo.cUF, tpAmb);
          const response = await sendSefazSoapRequest({
            url: endpoint.url,
            soapAction: endpoint.soapAction,
            soapXml,
            pfxBase64: String(body.pfxBase64 || ""),
            passphrase: String(body.passphrase || ""),
          });

          const parsed = parseStatusServicoResponse(response.body);
          const httpDetail = parsed.cStat ? null : extractSefazHttpError(response.statusCode, response.body);
          const effectiveMotivo = httpDetail || parsed.xMotivo;
          const friendly = translateSefazStatus(parsed.cStat, effectiveMotivo);

          return Response.json({
            ok: parsed.cStat === "107",
            httpStatus: response.statusCode,
            cStat: parsed.cStat,
            xMotivo: effectiveMotivo,
            tMed: parsed.tMed,
            dhRecbto: parsed.dhRecbto,
            friendly,
            authorizer: endpoint.authorizer,
            environment: env,
            endpoint: endpoint.url,
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : "Erro ao consultar status da SEFAZ.";
          return Response.json({ error: message }, { status: httpErrorStatus(err) });
        }
      },
    },
  },
});
