export type AdminOwnerMode = "existing" | "new" | "demo";
export type AdminInitialPlan = "active" | "trial_14" | "trial_30" | "trial_custom";

const DEMO_EMAIL_REGEX = /@demo\.vendas164\.local$/i;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeAdminStoreSlug(input: string): string {
  return String(input ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function buildDemoStoreEmail(slug: string, suffix?: string): string {
  const cleanSlug = normalizeAdminStoreSlug(slug) || "loja";
  const shortSlug = cleanSlug.slice(0, 28);
  const rand = (suffix ?? Math.random().toString(36).slice(2, 8)).replace(/[^a-z0-9]/gi, "").toLowerCase() || "demo";
  return `demo-${shortSlug}-${rand}@demo.vendas164.local`;
}

export function isDemoEmail(email: string | null | undefined): boolean {
  return DEMO_EMAIL_REGEX.test(String(email ?? "").trim());
}

export function isValidUuid(value: string | null | undefined): boolean {
  return UUID_REGEX.test(String(value ?? "").trim());
}

export function computeInitialStoreStatus(
  plan: AdminInitialPlan,
  customDays = 14,
  nowMs = Date.now(),
): string {
  if (plan === "active") return "active";
  const days = plan === "trial_30" ? 30 : plan === "trial_custom" ? Math.max(1, Math.min(365, Math.trunc(customDays || 14))) : 14;
  const target = new Date(nowMs + days * 24 * 60 * 60 * 1000).toISOString().split("T")[0];
  return `trial:${target}`;
}
