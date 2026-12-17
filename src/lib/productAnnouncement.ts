import { brl, getProductInstallmentInfo, getProductSignalAmount, isProntaEntrega } from "@/lib/format";
import { getProductBadge } from "@/lib/storeCustomizations";
import { getStoreFullUrl } from "@/lib/subdomain";

type AnnouncementProduct = {
  id: string;
  slug?: string | null;
  brand?: string | null;
  model?: string | null;
  scale?: string | null;
  price?: number | null;
  down_payment_amount?: number | null;
  payment_deadline_hours?: number | null;
  payment_terms?: string | null;
  sale_type?: string | null;
  release_date?: string | null;
  max_installments?: number | null;
  installment_price?: number | null;
  price_2x?: number | null;
  has_installment_surcharge?: boolean | null;
  custom_badge?: string | null;
};

export function buildProductWhatsAppAnnouncement(
  product: AnnouncementProduct,
  storeSlug: string,
  storeName?: string | null,
): string {
  const baseUrl = getStoreFullUrl(storeSlug).replace(/\/$/, "");
  const productUrl = `${baseUrl}/${product.slug || product.id}`;
  const titleParts = [product.brand, product.model].filter(Boolean).join(" ").trim() || "Miniatura";
  const badge = getProductBadge(product.id, product.custom_badge);
  const pronta = isProntaEntrega(product);
  const signal = getProductSignalAmount(product, 1);
  const inst = getProductInstallmentInfo(product, 1);

  const lines: string[] = [];
  lines.push(`*${titleParts}*${product.scale ? ` (${product.scale})` : ""}${badge ? ` — ${badge}` : ""}`);

  if (pronta) {
    lines.push("Pronta entrega — envio imediato");
  } else {
    const releaseText = product.release_date
      ? ` · Previsão: ${new Date(`${product.release_date}T00:00:00`).toLocaleDateString("pt-BR", { month: "2-digit", year: "numeric" })}`
      : "";
    lines.push(`Pré-venda${releaseText}`);
  }

  let priceLine = `Valor: *${brl(Number(product.price || 0))}*`;
  if (inst && inst.maxInstallments > 1) {
    priceLine += ` (ou até ${inst.maxInstallments}x de ${brl(inst.installmentValue)})`;
  }
  lines.push(priceLine);

  if (!pronta) {
    if (signal.isSemSinal) {
      lines.push("Sem sinal — pague na chegada");
    } else {
      lines.push(`Sinal para reservar: *${brl(signal.amount)}*`);
    }
  }

  if (storeName) {
    lines.push(`Loja: ${storeName}`);
  }
  lines.push(`Reserve aqui: ${productUrl}`);

  return lines.join("\n");
}
