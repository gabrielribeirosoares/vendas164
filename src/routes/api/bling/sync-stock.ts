import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/bling/sync-stock")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env.BLING_SYNC_CRON_SECRET || process.env.SIGNAL_REMINDER_CRON_SECRET;
        const token = request.headers.get("authorization")?.replace(/^Bearer /, "") || "";
        if (!secret || secret.length < 32 || token.length !== secret.length) {
          return Response.json({ error: "unauthorized" }, { status: 401 });
        }

        const { timingSafeEqual } = await import("node:crypto");
        const expected = Buffer.from(secret);
        const actual = Buffer.from(token);
        if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
          return Response.json({ error: "unauthorized" }, { status: 401 });
        }

        try {
          const { syncAllConnectedStoresFromBling } = await import("@/lib/bling.server");
          const summary = await syncAllConnectedStoresFromBling();
          return Response.json(summary, {
            headers: { "Cache-Control": "no-store" },
          });
        } catch (error) {
          console.error("Bling batch stock sync failed:", error);
          return Response.json({ error: "bling_sync_failed" }, { status: 500 });
        }
      },
    },
  },
});
