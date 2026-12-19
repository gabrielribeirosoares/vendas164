import { supabase } from "@/integrations/supabase/client";
import type { SefazStatusTranslation } from "./sefazStatusMap";

async function authedPost<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error("Entre na sua conta para continuar.");
  }

  const res = await fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });

  const payload = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(payload?.error || `Falha na comunicação fiscal (${res.status}).`);
  }
  return payload;
}

export interface SefazStatusResponse {
  ok: boolean;
  cStat: string;
  xMotivo: string;
  tMed?: string;
  dhRecbto?: string;
  friendly: SefazStatusTranslation;
  authorizer: string;
  environment: "homologacao" | "producao";
  endpoint: string;
}

export interface SefazTransmitResponse {
  ok: boolean;
  status: "authorized" | "rejected";
  cStat: string;
  xMotivo: string;
  friendly: SefazStatusTranslation;
  protocol?: string | null;
  accessKey?: string;
  xmlAuthorized?: string;
}

export interface SefazCancelResponse {
  ok: boolean;
  cStat: string;
  xMotivo: string;
  friendly: SefazStatusTranslation;
  protocol?: string | null;
  xmlCancel?: string;
}

export interface SefazInutilizeResponse {
  ok: boolean;
  cStat: string;
  xMotivo: string;
  friendly: SefazStatusTranslation;
  protocol?: string | null;
}

export function checkSefazStatus(params: {
  storeId: string;
  pfxBase64: string;
  passphrase: string;
}) {
  return authedPost<SefazStatusResponse>("/api/nfe/status", params);
}

export function transmitNFe(params: {
  storeId: string;
  nfeDocumentId: string;
  signedXml: string;
  pfxBase64: string;
  passphrase: string;
}) {
  return authedPost<SefazTransmitResponse>("/api/nfe/transmit", params);
}

export function cancelNFe(params: {
  storeId: string;
  nfeDocumentId: string;
  signedEventXml: string;
  justification: string;
  pfxBase64: string;
  passphrase: string;
}) {
  return authedPost<SefazCancelResponse>("/api/nfe/cancel", params);
}

export function inutilizeNFeRange(params: {
  storeId: string;
  serie: number;
  nNFIni: number;
  nNFFin: number;
  justification: string;
  signedInutXml: string;
  pfxBase64: string;
  passphrase: string;
}) {
  return authedPost<SefazInutilizeResponse>("/api/nfe/inutilize", params);
}

export function downloadXmlFile(filename: string, xml: string) {
  const blob = new Blob([xml], { type: "application/xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
