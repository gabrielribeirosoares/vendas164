import { createFileRoute } from "@tanstack/react-router";
import { processBlingStockWebhook } from "@/lib/bling.server";

export const Route = createFileRoute("/api/bling/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const rawBody = await request.text();
          const signature = request.headers.get("x-bling-signature-256");
          const result = await processBlingStockWebhook(rawBody, signature);
          return Response.json(result, {
            headers: { "Cache-Control": "no-store" },
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : "Erro ao processar webhook do Bling.";
          const isUnauthorized = message.includes("Assinatura");
          if (!isUnauthorized) {
            console.error("Erro no webhook do Bling:", error);
          }
          return Response.json(
            { ok: false, error: message },
            {
              status: isUnauthorized ? 401 : 400,
              headers: { "Cache-Control": "no-store" },
            },
          );
        }
      },
    },
  },
});
