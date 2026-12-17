import { createFileRoute } from "@tanstack/react-router";
import { appBaseUrl, getInfinitePayAttemptReturnContext, verifyAndConfirmInfinitePay } from "@/lib/infinitePay.server";

function buildReturnUrl(storeSlug: string | null, orderIds: string[], infinitepayStatus: "confirmed" | "pending") {
  const base = appBaseUrl();
  const params = new URLSearchParams({ infinitepay: infinitepayStatus });
  if (storeSlug) {
    if (orderIds.length > 0) params.set("pedidos", orderIds.join(","));
    return `${base}/loja/${encodeURIComponent(storeSlug)}/pagar?${params.toString()}`;
  }
  return `${base}/painel?${params.toString()}`;
}

export const Route = createFileRoute("/api/infinitepay/return")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const orderNsu = url.searchParams.get("order_nsu") || "";
        const transactionNsu = url.searchParams.get("transaction_nsu") || "";
        const slug = url.searchParams.get("slug") || "";
        try {
          const result = await verifyAndConfirmInfinitePay(orderNsu, transactionNsu, slug);
          return Response.redirect(buildReturnUrl(result.storeSlug, result.orderIds, "confirmed"), 302);
        } catch (error) {
          console.error("Retorno InfinitePay não validado:", error);
          const context = await getInfinitePayAttemptReturnContext(orderNsu);
          return Response.redirect(buildReturnUrl(context.storeSlug, context.orderIds, "pending"), 302);
        }
      },
    },
  },
});
