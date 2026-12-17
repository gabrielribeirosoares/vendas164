import { createClient } from "@supabase/supabase-js";
import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";

const BASE_URL = "https://vendas164.com.br";

interface SitemapEntry {
  path: string;
  changefreq?: "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";
  priority?: string;
  lastmod?: string;
}

function escapeXml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async () => {
        const entries: SitemapEntry[] = [
          { path: "/", changefreq: "daily", priority: "1.0" },
          { path: "/auth", changefreq: "monthly", priority: "0.4" },
          { path: "/termos", changefreq: "monthly", priority: "0.3", lastmod: "2026-07-26" },
          { path: "/privacidade", changefreq: "monthly", priority: "0.3", lastmod: "2026-07-26" },
        ];

        try {
          const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
          const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
          if (url && key) {
            const client = createClient(url, key, { auth: { persistSession: false } });
            const [{ data: stores }, { data: products }] = await Promise.all([
              client
                .from("stores")
                .select("slug, status, created_at")
                .not("status", "in", "(pending,rejected,suspended)")
                .limit(500),
              client
                .from("products")
                .select("id, slug, created_at, stores!inner(slug, status)")
                .eq("is_open", true)
                .not("stores.status", "in", "(pending,rejected,suspended)")
                .limit(2000),
            ]);

            for (const store of stores ?? []) {
              if (!store?.slug) continue;
              entries.push({
                path: `/loja/${encodeURIComponent(store.slug)}`,
                changefreq: "daily",
                priority: "0.8",
              });
            }

            for (const product of products ?? []) {
              const storeSlug = (product as any)?.stores?.slug;
              const itemSlug = product?.slug || product?.id;
              if (!storeSlug || !itemSlug) continue;
              entries.push({
                path: `/loja/${encodeURIComponent(storeSlug)}/${encodeURIComponent(itemSlug)}`,
                changefreq: "daily",
                priority: "0.7",
              });
            }
          }
        } catch {
          // Mantém as rotas estáticas se a consulta ao banco falhar.
        }

        const urls = entries.map((e) =>
          [
            `  <url>`,
            `    <loc>${escapeXml(`${BASE_URL}${e.path}`)}</loc>`,
            e.lastmod ? `    <lastmod>${escapeXml(e.lastmod)}</lastmod>` : null,
            e.changefreq ? `    <changefreq>${e.changefreq}</changefreq>` : null,
            e.priority ? `    <priority>${e.priority}</priority>` : null,
            `  </url>`,
          ]
            .filter(Boolean)
            .join("\n"),
        );

        const xml = [
          `<?xml version="1.0" encoding="UTF-8"?>`,
          `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
          ...urls,
          `</urlset>`,
        ].join("\n");

        return new Response(xml, {
          headers: {
            "Content-Type": "application/xml",
            "Cache-Control": "public, max-age=3600",
          },
        });
      },
    },
  },
});
