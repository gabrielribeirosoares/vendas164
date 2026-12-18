import { getProductSignalAmount } from "@/lib/format";

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isGuestPayload(key?: string | null): boolean {
  return !key || key.startsWith("GUEST:") || key.startsWith("{");
}

export function isGuestOrderForOwner(order: any, userId: string): boolean {
  return (
    order?.stores?.owner_id === userId &&
    (order?.pix_key?.startsWith("GUEST:") || order?.pix_key?.startsWith('{"manual_guest":true'))
  );
}

export function getOrderPaymentInfo(order: any, qty: number = 1) {
  const isAguardando = order?.payment_status === "aguardando_sinal";
  const configuredSignal = Math.max(Number(order?.down_payment || 0), Number(order?.signal_amount || 0));
  const totalPrice = Number(order?.total_price || 0);
  let amount = 0;
  let type: "sinal" | "saldo" = "saldo";

  if (isAguardando) {
    if (configuredSignal > 0) {
      amount = configuredSignal * qty;
    } else {
      const signalInfo = getProductSignalAmount(order?.products, qty);
      amount = signalInfo.amount > 0 ? signalInfo.amount : totalPrice * qty;
    }
    type = "sinal";
  } else if (order?.payment_status === "sinal_pago") {
    const remaining = Number(order?.remaining_balance || 0);
    amount = remaining > 0
      ? remaining * qty
      : Math.max(0, totalPrice - configuredSignal) * qty;
    type = "saldo";
  } else if (Number(order?.remaining_balance || 0) > 0) {
    amount = Number(order.remaining_balance) * qty;
    type = "saldo";
  } else {
    amount = totalPrice * qty;
    type = "saldo";
  }

  amount = Math.round(amount * 100) / 100;

  const rawOrderPix = !isGuestPayload(order?.pix_key) ? order?.pix_key : null;
  const pixKey = rawOrderPix || order?.stores?.pix_key || "";

  const productName = `${order?.products?.brand || ""} ${order?.products?.model || ""}`.trim() || "Miniatura";
  const isPayable =
    order?.payment_status !== "quitado" &&
    order?.payment_status !== "cancelado" &&
    order?.delivery_status !== "cancelado" &&
    amount > 0;

  return {
    amount,
    type,
    pixKey,
    productName,
    isPayable,
  };
}

export function parseOrderIdsParam(raw?: string): string[] {
  if (!raw) return [];
  const unique = new Set<string>();
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (UUID_REGEX.test(trimmed)) {
      unique.add(trimmed);
      if (unique.size >= 25) break;
    }
  }
  return Array.from(unique);
}

export function buildStorePaymentUrl(storeSlug: string, orderIds?: string[]): string {
  const base = `/loja/${encodeURIComponent(storeSlug)}/pagar`;
  if (orderIds && orderIds.length > 0) {
    return `${base}?pedidos=${encodeURIComponent(orderIds.join(","))}`;
  }
  return base;
}

export interface StorePaymentPublicConfig {
  isConfigured: boolean;
  isSandbox: boolean;
  infinitePayEnabled: boolean;
}

export async function fetchStorePaymentConfig(storeId: string): Promise<StorePaymentPublicConfig> {
  const [mercadoPago, infinitePay] = await Promise.all([
    fetch(`/api/mercadopago/public-config?storeId=${encodeURIComponent(storeId)}`)
      .then((res) => (res.ok ? res.json() : { isConfigured: false, isSandbox: false }))
      .catch(() => ({ isConfigured: false, isSandbox: false })),
    fetch(`/api/infinitepay/public-config?storeId=${encodeURIComponent(storeId)}`)
      .then((res) => (res.ok ? res.json() : { enabled: false }))
      .catch(() => ({ enabled: false })),
  ]);

  return {
    isConfigured: Boolean(mercadoPago?.isConfigured),
    isSandbox: Boolean(mercadoPago?.isSandbox),
    infinitePayEnabled: Boolean(infinitePay?.enabled),
  };
}
