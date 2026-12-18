import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import {
  computeOrderBlingSyncAction,
  extractBlingBalanceRowStock,
  parseBlingStockWebhook,
  resolveDepositStock,
  verifyBlingWebhookSignature,
} from "../src/lib/blingStockSync.ts";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("verifyBlingWebhookSignature validates HMAC-SHA256 with or without sha256= prefix", () => {
  const secret = "super-secret-bling-key";
  const body = JSON.stringify({ event: "stock.updated", data: { produto: { id: 123 } } });
  const digest = createHmac("sha256", secret).update(body, "utf8").digest("hex");

  assert.equal(verifyBlingWebhookSignature(body, `sha256=${digest}`, [secret]), true);
  assert.equal(verifyBlingWebhookSignature(body, digest, ["other", secret]), true);
  assert.equal(verifyBlingWebhookSignature(body, `sha256=${digest}`, ["wrong-secret"]), false);
  assert.equal(verifyBlingWebhookSignature(`${body} `, `sha256=${digest}`, [secret]), false);
  assert.equal(verifyBlingWebhookSignature(body, null, [secret]), false);
  assert.equal(verifyBlingWebhookSignature(body, "invalid-hex", [secret]), false);
});

test("parseBlingStockWebhook and resolveDepositStock handle v3 events, legacy retorno, preferred deposits and clamps", () => {
  const v3Payload = {
    eventId: "01945027-150e-72b4-e7cf-4943a042cd9c",
    event: "stock.updated",
    companyId: "99887766",
    data: {
      produto: { id: 55501, codigo: "KHMG243" },
      deposito: { id: 10, saldoFisico: 4, saldoVirtual: 3 },
      depositos: [
        { id: 10, saldoFisico: 4, saldoVirtual: 3 },
        { id: 20, saldoFisico: 12, saldoVirtual: 10 },
      ],
      saldoVirtualTotal: 13,
      saldoFisicoTotal: 16,
    },
  };

  const parsedV3 = parseBlingStockWebhook(v3Payload);
  assert.ok(parsedV3);
  assert.equal(parsedV3.blingProductId, 55501);
  assert.equal(parsedV3.sku, "KHMG243");
  assert.equal(parsedV3.companyId, "99887766");
  assert.equal(resolveDepositStock(parsedV3, 20), 10);
  assert.equal(resolveDepositStock(parsedV3, 10), 3);
  assert.equal(resolveDepositStock(parsedV3, null), 13);

  const virtualEvent = parseBlingStockWebhook({
    event: "virtual_stock.updated",
    data: { produto: { id: 42 }, saldoVirtualTotal: -3 },
  });
  assert.ok(virtualEvent);
  assert.equal(resolveDepositStock(virtualEvent), 0);

  const legacyPayload = {
    retorno: {
      tipo: "stock",
      acao: "updated",
      idEmpresa: 777,
      objeto: {
        id: 888,
        codigo: "MGT-01",
        estoqueAtual: 6,
        depositos: [{ deposito: { id: 99, saldo: 6, saldoVirtual: 5 } }],
      },
    },
  };
  const parsedLegacy = parseBlingStockWebhook(legacyPayload);
  assert.ok(parsedLegacy);
  assert.equal(parsedLegacy.blingProductId, 888);
  assert.equal(parsedLegacy.sku, "MGT-01");
  assert.equal(resolveDepositStock(parsedLegacy, 99), 5);
  assert.equal(resolveDepositStock(parsedLegacy), 6);

  assert.equal(parseBlingStockWebhook({ event: "product.updated", data: { id: 1 } }), null);

  const createdStockWithAtual = parseBlingStockWebhook({
    event: "stock.created",
    data: { produto: { id: 901, codigo: "SKU-901" }, estoqueAtual: 14 },
  });
  assert.ok(createdStockWithAtual);
  assert.equal(resolveDepositStock(createdStockWithAtual), 14);

  const createdWithoutBalance = parseBlingStockWebhook({
    event: "stock.created",
    data: { produto: { id: 902, codigo: "SKU-902" } },
  });
  assert.ok(createdWithoutBalance);
  assert.equal(resolveDepositStock(createdWithoutBalance), null);
});

test("extractBlingBalanceRowStock handles aggregated and flat saldos payloads", () => {
  assert.deepEqual(
    extractBlingBalanceRowStock({
      produto: { id: 101 },
      saldoVirtualTotal: 7,
      depositos: [{ deposito: { id: 5 }, saldoVirtual: 4, saldoFisico: 5 }],
    }, 5),
    { blingProductId: 101, stock: 4 },
  );

  assert.deepEqual(
    extractBlingBalanceRowStock({
      produto: { id: 102 },
      deposito: { id: 9 },
      saldoVirtual: 2,
      saldoFisico: 3,
    }, 9),
    { blingProductId: 102, stock: 2 },
  );
});

test("computeOrderBlingSyncAction reconciles reservations, cancellations, reactivations and deletions idempotently", () => {
  const active = { payment_status: "aguardando_sinal", delivery_status: "pendente" };
  const cancelledPay = { payment_status: "cancelado", delivery_status: "pendente" };
  const cancelledDel = { payment_status: "quitado", delivery_status: "cancelado" };

  assert.equal(computeOrderBlingSyncAction(active, []), "S");
  assert.equal(computeOrderBlingSyncAction(active, [{ operation: "S", status: "sent" }]), null);
  assert.equal(computeOrderBlingSyncAction(active, [{ operation: "S", status: "failed" }]), "S");
  assert.equal(computeOrderBlingSyncAction(cancelledPay, [{ operation: "S", status: "sent" }]), "E");
  assert.equal(computeOrderBlingSyncAction(cancelledDel, [{ operation: "S", status: "sent" }]), "E");
  assert.equal(
    computeOrderBlingSyncAction(cancelledPay, [
      { operation: "S", status: "sent" },
      { operation: "E", status: "sent" },
    ]),
    null,
  );
  assert.equal(
    computeOrderBlingSyncAction(active, [
      { operation: "S", status: "sent" },
      { operation: "E", status: "sent" },
    ]),
    "S",
  );
  assert.equal(computeOrderBlingSyncAction(null, [{ operation: "S", status: "sent" }]), "E");
  assert.equal(computeOrderBlingSyncAction(null, []), null);
});

test("Bling bidirectional stock sync migration enforces constraints and locks down permissions", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE service_role;
      CREATE TABLE public.stores(id uuid PRIMARY KEY);
      CREATE TABLE public.products(id uuid PRIMARY KEY, store_id uuid NOT NULL REFERENCES public.stores(id));
      CREATE TABLE public.bling_connections(
        store_id UUID PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE,
        encrypted_tokens TEXT,
        oauth_state TEXT,
        oauth_expires_at TIMESTAMPTZ,
        refresh_lock_until TIMESTAMPTZ,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      INSERT INTO public.stores VALUES ('20000000-0000-4000-8000-000000000001');
      INSERT INTO public.products VALUES ('40000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001');
    `);

    const migration = await read("supabase/migrations/20261218104000_bling_bidirectional_stock_sync.sql");
    await db.exec(migration);

    await db.query(
      "INSERT INTO public.bling_stock_sync_events(store_id, product_id, bling_product_id, order_id, source, operation, status) VALUES ($1, $2, 9001, $3, 'vendas164_order', 'S', 'pending')",
      ["20000000-0000-4000-8000-000000000001", "40000000-0000-4000-8000-000000000001", "50000000-0000-4000-8000-000000000001"],
    );

    await assert.rejects(
      db.query(
        "INSERT INTO public.bling_stock_sync_events(store_id, product_id, bling_product_id, order_id, source, operation, status) VALUES ($1, $2, 9001, $3, 'vendas164_order', 'S', 'pending')",
        ["20000000-0000-4000-8000-000000000001", "40000000-0000-4000-8000-000000000001", "50000000-0000-4000-8000-000000000001"],
      ),
    );

    await assert.rejects(
      db.exec("SET ROLE authenticated; SELECT * FROM public.bling_stock_sync_events;"),
      /permission denied/i,
    );
  } finally {
    await db.close();
  }
});

test("bidirectional Bling sync is wired across checkout, manual reservations, quick +/-, product edits, cancellations, deletions, webhook and cron", async () => {
  const [reservations, manualDialog, orderManager, productManager, blingDialog, blingClient, blingServer, webhookRoute, syncRoute] = await Promise.all([
    read("src/lib/reservations.ts"),
    read("src/components/vendedor/ManualReservationDialog.tsx"),
    read("src/components/vendedor/OrderManager.tsx"),
    read("src/components/vendedor/ProductManager.tsx"),
    read("src/components/vendedor/BlingIntegrationDialog.tsx"),
    read("src/lib/bling.ts"),
    read("src/lib/bling.server.ts"),
    read("src/routes/api/bling/webhook.ts"),
    read("src/routes/api/bling/sync-stock.ts"),
  ]);

  assert.match(reservations, /syncBlingOrdersStockServer/);
  assert.match(manualDialog, /syncBlingOrdersStockServer/);
  assert.match(orderManager, /syncBlingOrdersStockServer/);
  assert.match(productManager, /syncBlingManualStockServer/);
  assert.match(blingClient, /syncBlingManualStockServer/);
  assert.match(blingServer, /syncManualProductStockWithBling/);
  assert.match(blingServer, /fetchSingleProductStockFromBling/);

  assert.match(blingDialog, /bling_product_id: item\.id/);
  assert.match(blingDialog, /Sincronizar estoque agora/);
  assert.match(blingDialog, /syncBlingStoreStockServer/);
  assert.doesNotMatch(blingDialog, /Configurar Webhook no painel do Bling/);
  assert.match(blingDialog, /bling-existing-products/);
  assert.match(blingDialog, /Já importado/);
  assert.match(blingDialog, /Ocultar já importados/);
  assert.match(blingDialog, /importableFilteredProducts/);
  assert.match(blingDialog, /!isImported\(p\)/);

  assert.match(webhookRoute, /x-bling-signature-256/);
  assert.match(webhookRoute, /processBlingStockWebhook/);
  assert.match(syncRoute, /syncAllConnectedStoresFromBling/);
  assert.match(syncRoute, /timingSafeEqual/);
});
