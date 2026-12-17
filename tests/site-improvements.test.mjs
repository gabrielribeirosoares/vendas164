import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("store customizations migration persists settings and restricts reviews to real buyers", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE service_role;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
        LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('test.user_id', true), '')::uuid $$;
      CREATE TABLE public.stores(
        id uuid PRIMARY KEY,
        name text NOT NULL
      );
      CREATE TABLE public.products(
        id uuid PRIMARY KEY,
        store_id uuid NOT NULL REFERENCES public.stores(id)
      );
      CREATE TABLE public.orders(
        id uuid PRIMARY KEY,
        store_id uuid NOT NULL REFERENCES public.stores(id),
        user_id uuid NOT NULL REFERENCES auth.users(id),
        payment_status text NOT NULL,
        delivery_status text NOT NULL
      );
      INSERT INTO auth.users VALUES
        ('10000000-0000-4000-8000-000000000001'),
        ('10000000-0000-4000-8000-000000000002');
      INSERT INTO public.stores VALUES ('20000000-0000-4000-8000-000000000001', 'Zero51 Garage');
      INSERT INTO public.orders VALUES (
        '30000000-0000-4000-8000-000000000001',
        '20000000-0000-4000-8000-000000000001',
        '10000000-0000-4000-8000-000000000001',
        'aguardando_sinal',
        'pendente'
      );
      GRANT SELECT ON public.orders TO authenticated;
    `);

    const migration = await readFile(
      new URL("../supabase/migrations/20261213150000_store_customizations_and_verified_reviews.sql", import.meta.url),
      "utf8",
    );
    await db.exec(migration);

    const storeCols = (await db.query(
      "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='stores'",
    )).rows.map((r) => r.column_name);
    for (const col of ["banner_text", "stock_display_threshold", "custom_brands", "whatsapp_template"]) {
      assert.equal(storeCols.includes(col), true, `missing stores.${col}`);
    }
    const productCols = (await db.query(
      "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='products'",
    )).rows.map((r) => r.column_name);
    assert.equal(productCols.includes("custom_badge"), true);

    await db.exec("SET test.user_id = '10000000-0000-4000-8000-000000000001'; SET ROLE authenticated;");
    await db.query(
      "INSERT INTO public.store_reviews(store_id, user_id, author_name, rating, comment) VALUES($1, $2, 'Gabriel', 5, 'Excelente loja!')",
      ["20000000-0000-4000-8000-000000000001", "10000000-0000-4000-8000-000000000001"],
    );

    await assert.rejects(
      db.query(
        "INSERT INTO public.store_reviews(store_id, user_id, author_name, rating, comment) VALUES($1, $2, 'Gabriel', 4, 'Segunda avaliação')",
        ["20000000-0000-4000-8000-000000000001", "10000000-0000-4000-8000-000000000001"],
      ),
      /unique|duplicate/i,
    );

    await db.exec("RESET ROLE; SET test.user_id = '10000000-0000-4000-8000-000000000002'; SET ROLE authenticated;");
    await assert.rejects(
      db.query(
        "INSERT INTO public.store_reviews(store_id, user_id, author_name, rating, comment) VALUES($1, $2, 'Visitante', 5, 'Sem pedido')",
        ["20000000-0000-4000-8000-000000000001", "10000000-0000-4000-8000-000000000002"],
      ),
      /row-level security/i,
    );
  } finally {
    await db.close();
  }
});

test("product page branding, seller quick payment link, verified reviews and dynamic sitemap are wired", async () => {
  const [productPage, orderManager, reviews, sitemap, cartDrawer] = await Promise.all([
    readFile(new URL("../src/routes/loja.$slug.$itemSlug.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/components/vendedor/OrderManager.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/components/StoreReviewsSection.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/routes/sitemap[.]xml.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/components/CartDrawer.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(productPage, /logo_url, favicon_url/);
  assert.match(productPage, /storeSlug: product\.stores\?\.slug \|\| slug/);
  assert.match(productPage, /vendas164:open-cart/);
  assert.match(cartDrawer, /vendas164:open-cart/);

  assert.match(orderManager, /Copiar link de pagamento/);
  assert.match(orderManager, /\/pagar\?pedidos=/);
  assert.doesNotMatch(orderManager, /Saldo a pagar a pagar/);

  assert.match(reviews, /useSession/);
  assert.match(reviews, /can-review-store/);

  assert.match(sitemap, /\.from\("stores"\)/);
  assert.match(sitemap, /\.from\("products"\)/);
});

test("store header links back to store, product page supports zoom & store theme, panel filters & WhatsApp announcement exist", async () => {
  const [appHeader, productPage, painel, productManager, announcement] = await Promise.all([
    readFile(new URL("../src/components/AppHeader.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/routes/loja.$slug.$itemSlug.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/routes/_authenticated/painel.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/components/vendedor/ProductManager.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/lib/productAnnouncement.ts", import.meta.url), "utf8"),
  ]);

  assert.match(appHeader, /propStore\?\.slug/);
  assert.match(appHeader, /to="\/loja\/\$slug" params=\{\{ slug: propStore\.slug \}\}/);

  assert.match(productPage, /<AppHeader store=\{product\.stores\} \/>/);
  assert.match(productPage, /"--primary": themeColor/);
  assert.match(productPage, /lightboxOpen/);
  assert.match(productPage, /Ampliar foto da miniatura/);
  assert.match(productPage, /getProductBadge\(product\.id/);

  assert.match(painel, /ordersStatusFilter/);
  assert.match(painel, /ordersStoreFilter/);
  assert.match(painel, /Pendentes de pagamento/);

  assert.match(productManager, /buildProductWhatsAppAnnouncement/);
  assert.match(productManager, /Copiar anúncio p\/ WhatsApp/);

  assert.match(announcement, /export function buildProductWhatsAppAnnouncement/);
  assert.match(announcement, /Pronta entrega — envio imediato/);
  assert.match(announcement, /Sinal para reservar:/);
  assert.match(announcement, /Reserve aqui:/);
});

test("catalog bulk actions and 1-click buy now are wired", async () => {
  const [productManager, productPage] = await Promise.all([
    readFile(new URL("../src/components/vendedor/ProductManager.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/routes/loja.$slug.$itemSlug.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(productManager, /selectedProductIds/);
  assert.match(productManager, /handleBulkMoveMode/);
  assert.match(productManager, /handleBulkToggleOpen/);
  assert.match(productManager, /handleBulkDelete/);
  assert.match(productManager, /Mover p\/ Pronta Entrega/);
  assert.match(productManager, /Mover p\/ Pré-venda/);
  assert.match(productManager, /\.from\("orders"\)/);

  assert.match(productPage, /handleBuyNow/);
  assert.match(productPage, /checkoutCart\(/);
  assert.match(productPage, /notifySellerNewOrderServer/);
  assert.match(productPage, /to: "\/loja\/\$slug\/pagar"/);
  assert.match(productPage, /Reservar e pagar agora/);
  assert.match(productPage, /Comprar e pagar agora/);
});

test("payment navigation avoids blocking cache invalidation and waterfalls", async () => {
  const [productPage, cartDrawer, paymentPage] = await Promise.all([
    readFile(new URL("../src/routes/loja.$slug.$itemSlug.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/components/CartDrawer.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/routes/loja.$slug.pagar.tsx", import.meta.url), "utf8"),
  ]);

  const buyNowSection = productPage.slice(
    productPage.indexOf("async function handleBuyNow"),
    productPage.indexOf("function share()"),
  );
  assert.ok(buyNowSection.length > 0);
  assert.doesNotMatch(buyNowSection, /await queryClient\.invalidateQueries\(\)/);
  assert.doesNotMatch(cartDrawer, /await queryClient\.invalidateQueries\(\)/);
  assert.match(productPage, /fetchStorePaymentConfig/);
  assert.match(cartDrawer, /fetchStorePaymentConfig/);
  assert.match(productPage, /store-payment-config/);
  assert.match(cartDrawer, /store-payment-config/);

  assert.match(paymentPage, /typeof window !== "undefined"/);
  assert.match(paymentPage, /placeholderData: cachedStorePreview/);
  assert.match(paymentPage, /if \(storeLoading && !store\)/);
  assert.match(paymentPage, /fetchStorePaymentConfig/);
});
