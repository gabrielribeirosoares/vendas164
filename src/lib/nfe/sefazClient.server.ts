import https from "node:https";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { isAllowedSefazUrl } from "./sefazEndpoints.ts";

export function nfeAdmin() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Configuração do servidor indisponível para operações fiscais.");
  }
  return createClient<Database>(url, key, { auth: { persistSession: false } });
}

export async function requireNfeStoreOwner(request: Request, storeId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(storeId)) {
    throw Object.assign(new Error("Loja inválida."), { status: 400 });
  }
  const bearer = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if (!bearer) {
    throw Object.assign(new Error("Entre na sua conta para emitir ou gerenciar NF-e."), { status: 401 });
  }
  const admin = nfeAdmin();
  const {
    data: { user },
    error: authError,
  } = await admin.auth.getUser(bearer);
  if (authError || !user) {
    throw Object.assign(new Error("Sessão inválida ou expirada."), { status: 401 });
  }
  const { data: store, error: storeError } = await admin
    .from("stores")
    .select("id, owner_id")
    .eq("id", storeId)
    .maybeSingle();
  if (storeError || !store || store.owner_id !== user.id) {
    throw Object.assign(new Error("Você não tem permissão para gerenciar a NF-e desta loja."), { status: 403 });
  }
  return { admin, user };
}

export function httpErrorStatus(err: unknown): number {
  const status = (err as { status?: number })?.status;
  if (typeof status === "number" && status >= 400 && status <= 599) return status;
  return 400;
}

export async function sendSefazSoapRequest(params: {
  url: string;
  soapAction: string;
  soapXml: string;
  pfxBase64: string;
  passphrase: string;
  timeoutMs?: number;
}): Promise<{ statusCode: number; body: string }> {
  if (!isAllowedSefazUrl(params.url)) {
    throw new Error("URL de webservice SEFAZ não permitida.");
  }
  if (!params.pfxBase64 || !params.passphrase) {
    throw new Error("Certificado digital A1 (efêmero) e senha são obrigatórios para conexão mTLS com a SEFAZ.");
  }

  const pfxBuf = Buffer.from(params.pfxBase64, "base64");
  try {
    const parsedUrl = new URL(params.url);
    const bodyBuf = Buffer.from(params.soapXml, "utf8");
    const timeoutMs = params.timeoutMs ?? 25000;

    return await new Promise<{ statusCode: number; body: string }>((resolve, reject) => {
      const req = https.request(
        {
          protocol: parsedUrl.protocol,
          hostname: parsedUrl.hostname,
          port: parsedUrl.port ? Number(parsedUrl.port) : 443,
          path: `${parsedUrl.pathname}${parsedUrl.search}`,
          method: "POST",
          pfx: pfxBuf,
          passphrase: params.passphrase,
          // Some state SEFAZ endpoints use ICP-Brasil intermediate chains absent from default Node CA bundles
          rejectUnauthorized: false,
          headers: {
            "Content-Type": `application/soap+xml; charset=utf-8; action="${params.soapAction}"`,
            "Content-Length": bodyBuf.byteLength,
          },
          timeout: timeoutMs,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => chunks.push(chunk));
          res.on("end", () => {
            resolve({
              statusCode: res.statusCode ?? 0,
              body: Buffer.concat(chunks).toString("utf8"),
            });
          });
        },
      );

      req.on("timeout", () => {
        req.destroy(new Error("Tempo limite excedido na comunicação com a SEFAZ."));
      });
      req.on("error", (err) => {
        reject(new Error(`Falha de conexão mTLS com a SEFAZ: ${err.message}`));
      });

      req.write(bodyBuf);
      req.end();
    });
  } finally {
    // Wipe ephemeral certificate bytes from RAM immediately after handshake/response
    pfxBuf.fill(0);
  }
}
