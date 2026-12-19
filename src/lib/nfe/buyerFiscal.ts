import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { onlyDigits, validateBuyerFiscalProfile, type BuyerFiscalProfile } from "@/lib/nfe/fiscalValidation";

export async function checkStoresRequireBuyerFiscal(storeIds: string[]): Promise<boolean> {
  const cleanIds = [...new Set(storeIds.filter(Boolean))];
  if (cleanIds.length === 0) return false;
  try {
    const { data, error } = await supabase.rpc("get_stores_nfe_enabled", {
      _store_ids: cleanIds,
    });
    if (error || !Array.isArray(data)) return false;
    return data.some((row) => row?.enabled === true);
  } catch {
    return false;
  }
}

export async function fetchBuyerFiscalProfile(userId: string): Promise<BuyerFiscalProfile | null> {
  if (!userId) return null;
  try {
    const { data, error } = await supabase
      .from("buyer_fiscal_profiles")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();
    if (error || !data) return null;
    return {
      user_id: data.user_id,
      document_type: data.document_type === "CNPJ" ? "CNPJ" : "CPF",
      document_number: data.document_number,
      legal_name: data.legal_name,
      ie: data.ie,
      email: data.email,
      phone: data.phone,
      cep: data.cep,
      logradouro: data.logradouro,
      numero: data.numero,
      complemento: data.complemento,
      bairro: data.bairro,
      municipio: data.municipio,
      codigo_municipio_ibge: data.codigo_municipio_ibge,
      uf: data.uf,
    };
  } catch {
    return null;
  }
}

export async function saveBuyerFiscalProfile(userId: string, profile: BuyerFiscalProfile): Promise<BuyerFiscalProfile> {
  const digits = onlyDigits(profile.document_number);
  const clean: BuyerFiscalProfile = {
    user_id: userId,
    document_type: digits.length === 14 ? "CNPJ" : "CPF",
    document_number: digits,
    legal_name: profile.legal_name.trim(),
    ie: profile.ie?.trim() ? profile.ie.trim().toUpperCase() : null,
    email: profile.email?.trim() || null,
    phone: onlyDigits(profile.phone) || null,
    cep: onlyDigits(profile.cep),
    logradouro: profile.logradouro.trim(),
    numero: profile.numero.trim(),
    complemento: profile.complemento?.trim() || null,
    bairro: profile.bairro.trim(),
    municipio: profile.municipio.trim(),
    codigo_municipio_ibge: onlyDigits(profile.codigo_municipio_ibge),
    uf: profile.uf.trim().toUpperCase(),
  };

  const validation = validateBuyerFiscalProfile(clean);
  if (!validation.valid) {
    throw new Error(validation.errors[0]);
  }

  const { error } = await supabase.from("buyer_fiscal_profiles").upsert(
    {
      user_id: userId,
      document_type: clean.document_type,
      document_number: clean.document_number,
      legal_name: clean.legal_name,
      ie: clean.ie,
      email: clean.email,
      phone: clean.phone,
      cep: clean.cep,
      logradouro: clean.logradouro,
      numero: clean.numero,
      complemento: clean.complemento,
      bairro: clean.bairro,
      municipio: clean.municipio,
      codigo_municipio_ibge: clean.codigo_municipio_ibge,
      uf: clean.uf,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" },
  );
  if (error) throw error;
  return clean;
}

export async function attachBuyerFiscalSnapshot(orderIds: string[], profile: BuyerFiscalProfile): Promise<void> {
  const cleanIds = orderIds.filter(Boolean);
  if (cleanIds.length === 0) return;
  try {
    const snapshot: Json = {
      document_type: profile.document_type,
      document_number: onlyDigits(profile.document_number),
      legal_name: profile.legal_name.trim(),
      ie: profile.ie || null,
      email: profile.email || null,
      phone: onlyDigits(profile.phone) || null,
      cep: onlyDigits(profile.cep),
      logradouro: profile.logradouro,
      numero: profile.numero,
      complemento: profile.complemento || null,
      bairro: profile.bairro,
      municipio: profile.municipio,
      codigo_municipio_ibge: onlyDigits(profile.codigo_municipio_ibge),
      uf: profile.uf.toUpperCase(),
      captured_at: new Date().toISOString(),
    };
    await supabase.rpc("attach_buyer_fiscal_snapshot", {
      _order_ids: cleanIds,
      _snapshot: snapshot,
    });
  } catch (err) {
    console.error("Não foi possível anexar snapshot fiscal ao pedido:", err);
  }
}

export async function resolveBuyerFiscalForCheckout(
  userId: string,
  storeIds: string[],
  overrideProfile?: BuyerFiscalProfile | null,
): Promise<{ requiresDialog: boolean; profile: BuyerFiscalProfile | null }> {
  if (overrideProfile && validateBuyerFiscalProfile(overrideProfile).valid) {
    return { requiresDialog: false, profile: overrideProfile };
  }
  const requiresFiscal = await checkStoresRequireBuyerFiscal(storeIds);
  if (!requiresFiscal) {
    return { requiresDialog: false, profile: null };
  }
  const existing = await fetchBuyerFiscalProfile(userId);
  if (existing && validateBuyerFiscalProfile(existing).valid) {
    return { requiresDialog: false, profile: existing };
  }
  return { requiresDialog: true, profile: existing };
}
