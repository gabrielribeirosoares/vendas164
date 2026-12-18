// Helper module for Store Announcement Banner, Product Custom Badges, and Store Reviews

export function getStoreBanner(storeId: string, dbBanner?: string | null): string {
  if (typeof dbBanner === "string") return dbBanner.trim();
  if (!storeId) return "";
  try {
    return localStorage.getItem(`minipre_store_banner_${storeId}`) || "";
  } catch (e) {
    return "";
  }
}

export function saveStoreBanner(storeId: string, bannerText: string) {
  if (!storeId) return;
  try {
    localStorage.setItem(`minipre_store_banner_${storeId}`, bannerText.trim());
  } catch (e) {
    // ignore
  }
}

export function getStoreShowOutOfStock(storeId: string, dbValue?: boolean | null): boolean {
  if (typeof dbValue === "boolean") return dbValue;
  if (!storeId) return true;
  try {
    const raw = localStorage.getItem(`minipre_store_show_out_of_stock_${storeId}`);
    if (raw === "false") return false;
    if (raw === "true") return true;
    return true;
  } catch (e) {
    return true;
  }
}

export function saveStoreShowOutOfStock(storeId: string, showOutOfStock: boolean) {
  if (!storeId) return;
  try {
    localStorage.setItem(`minipre_store_show_out_of_stock_${storeId}`, String(showOutOfStock));
  } catch (e) {
    // ignore
  }
}

export function getProductBadge(productId: string, dbBadge?: string | null): string {
  if (typeof dbBadge === "string") return dbBadge.trim();
  if (!productId) return "";
  try {
    return localStorage.getItem(`minipre_product_badge_${productId}`) || "";
  } catch (e) {
    return "";
  }
}

export function saveProductBadge(productId: string, badge: string) {
  if (!productId) return;
  try {
    if (!badge) {
      localStorage.removeItem(`minipre_product_badge_${productId}`);
    } else {
      localStorage.setItem(`minipre_product_badge_${productId}`, badge);
    }
  } catch (e) {
    // ignore
  }
}

export function getProductCategory(productId: string): "pre_venda" | "pronta_entrega" {
  if (!productId) return "pre_venda";
  try {
    const val = localStorage.getItem(`minipre_product_category_${productId}`);
    if (val === "pronta_entrega") return "pronta_entrega";
  } catch (e) {
    // ignore
  }
  return "pre_venda";
}

export function saveProductCategory(productId: string, category: "pre_venda" | "pronta_entrega") {
  if (!productId) return;
  try {
    localStorage.setItem(`minipre_product_category_${productId}`, category);
  } catch (e) {
    // ignore
  }
}

export const PRESET_BADGES = [
  { label: "Nenhum", value: "" },
  { label: "⚡ Pronta Entrega", value: "Pronta Entrega" },
  { label: "🔥 Lançamento", value: "Lançamento" },
  { label: "⭐ Edição Limitada", value: "Edição Limitada" },
  { label: "💎 Destaque", value: "Destaque" },
  { label: "🏆 Exclusivo", value: "Exclusivo" },
  { label: "✈️ Chegada em Breve", value: "Chegada em Breve" },
];

export interface StoreReview {
  id: string;
  author_name: string;
  rating: number; // 1 to 5
  comment: string;
  created_at: string;
  verified_purchase?: boolean;
}

export const DEFAULT_STORE_REVIEWS: StoreReview[] = [];

import { supabase } from "@/integrations/supabase/client";

export function getStoreReviews(storeId: string): StoreReview[] {
  if (!storeId) return [];
  try {
    const stored = localStorage.getItem(`minipre_store_reviews_${storeId}`);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {
    // ignore
  }
  return [];
}

export function saveStoreReviews(storeId: string, reviews: StoreReview[]) {
  if (!storeId) return;
  try {
    localStorage.setItem(`minipre_store_reviews_${storeId}`, JSON.stringify(reviews));
  } catch (e) {
    // ignore
  }
}

export function addStoreReview(storeId: string, review: Omit<StoreReview, "id" | "created_at">) {
  const current = getStoreReviews(storeId);
  const newReview: StoreReview = {
    ...review,
    id: `rev-${Date.now()}`,
    created_at: "Hoje",
    verified_purchase: true,
  };
  const updated = [newReview, ...current];
  saveStoreReviews(storeId, updated);
  return updated;
}

export async function fetchStoreReviewsFromSupabase(storeId: string): Promise<StoreReview[]> {
  if (!storeId) return getStoreReviews(storeId);
  try {
    const { data, error } = await supabase
      .from("store_reviews" as any)
      .select("*")
      .eq("store_id", storeId)
      .order("created_at", { ascending: false });

    if (!error && data) {
      const formatted: StoreReview[] = data.map((r: any) => ({
        id: r.id || `rev-${Math.random()}`,
        author_name: r.author_name || r.name || "Cliente",
        rating: Number(r.rating || 5),
        comment: r.comment || r.content || "",
        created_at: r.created_at ? new Date(r.created_at).toLocaleDateString("pt-BR") : "Recente",
        verified_purchase: true,
      }));
      if (formatted.length > 0) {
        saveStoreReviews(storeId, formatted);
        return formatted;
      }
    }
  } catch (e) {
    // Fallback to local storage if table doesn't exist yet
  }
  return getStoreReviews(storeId);
}

export async function saveStoreReviewToSupabase(
  storeId: string,
  review: Omit<StoreReview, "id" | "created_at"> & { user_id?: string },
) {
  const payload: Record<string, unknown> = {
    store_id: storeId,
    author_name: review.author_name,
    rating: review.rating,
    comment: review.comment,
  };
  if (review.user_id) payload.user_id = review.user_id;

  let { error } = await supabase.from("store_reviews" as any).insert(payload);
  if (error && review.user_id && (error.code === "PGRST204" || error.message?.includes("user_id"))) {
    delete payload.user_id;
    const retry = await supabase.from("store_reviews" as any).insert(payload);
    error = retry.error;
  }

  if (error) {
    if (error.code === "23505") {
      throw new Error("Você já enviou uma avaliação para esta loja.");
    }
    if (error.code === "42501" || error.message?.toLowerCase().includes("row-level security")) {
      throw new Error("Apenas clientes com pedido na loja podem enviar uma avaliação.");
    }
    throw new Error("Não foi possível salvar sua avaliação agora. Tente novamente.");
  }

  return fetchStoreReviewsFromSupabase(storeId);
}

export function getReadableTextColor(backgroundColor?: string | null) {
  const raw = (backgroundColor || "").trim().replace(/^#/, "");
  const hex = raw.length === 3
    ? raw.split("").map((char) => char + char).join("")
    : raw;

  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return "#ffffff";

  const channels = [0, 2, 4].map((offset) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045
      ? value / 12.92
      : Math.pow((value + 0.055) / 1.055, 2.4);
  });
  const luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  const darkLuminance = 0.009;
  const contrastWithDark = (luminance + 0.05) / (darkLuminance + 0.05);
  const contrastWithWhite = 1.05 / (luminance + 0.05);

  return contrastWithDark >= contrastWithWhite ? "#111827" : "#ffffff";
}
