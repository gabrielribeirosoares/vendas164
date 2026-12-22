import { supabase } from "@/integrations/supabase/client";
import type { AdminInitialPlan, AdminOwnerMode } from "./adminStoreHelpers";

export interface AdminStoreActionResponse {
  ok: boolean;
  store: {
    id: string;
    name: string;
    slug: string;
    owner_id: string;
    status?: string | null;
  };
  owner: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    isDemo: boolean;
  };
  credentials: {
    email: string;
    tempPassword?: string;
    setupLink?: string;
  } | null;
}

async function authedAdminPost<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error("Sessão inválida. Entre novamente como administrador.");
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
    throw new Error(payload?.error || `Falha na operação administrativa (${res.status}).`);
  }
  return payload;
}

export function adminCreateStore(payload: {
  ownerMode: AdminOwnerMode;
  existingUserId?: string;
  ownerName?: string;
  ownerEmail?: string;
  ownerPhone?: string;
  ownerPassword?: string;
  storeName: string;
  slug?: string;
  description?: string;
  primaryColor?: string;
  whatsappNumber?: string;
  contactEmail?: string;
  contactInstagram?: string;
  initialPlan?: AdminInitialPlan;
  customTrialDays?: number;
  wheelsEnabled?: boolean;
}) {
  return authedAdminPost<AdminStoreActionResponse>("/api/admin/create-store", payload);
}

export function adminTransferStore(payload: {
  storeId: string;
  ownerMode: Extract<AdminOwnerMode, "existing" | "new">;
  existingUserId?: string;
  ownerName?: string;
  ownerEmail?: string;
  ownerPhone?: string;
  ownerPassword?: string;
  updateStoreContacts?: boolean;
}) {
  return authedAdminPost<AdminStoreActionResponse>("/api/admin/transfer-store", payload);
}
