import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import {
  UF_LIST,
  getUfInfo,
  isValidCfop,
  isValidCnpj,
  isValidCpf,
  isValidCpfCnpj,
  isValidIbgeCode,
  isValidIe,
  isValidNcm,
  validateBuyerFiscalProfile,
  validateStoreFiscalReadiness,
} from "../src/lib/nfe/fiscalValidation.ts";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

const OWNER_A = "10000000-0000-4000-8000-000000000001";
const OWNER_B = "10000000-0000-4000-8000-000000000002";
const BUYER_1 = "10000000-0000-4000-8000-000000000003";
const BUYER_2 = "10000000-0000-4000-8000-000000000004";
const STORE_A = "20000000-0000-4000-8000-000000000001";
const STORE_B = "20000000-0000-4000-8000-000000000002";
const PROD_A = "30000000-0000-4000-8000-000000000001";
const ORDER_A1 = "40000000-0000-4000-8000-000000000001";
const ORDER_A2 = "40000000-0000-4000-8000-000000000002";
const ORDER_B1 = "40000000-0000-4000-8000-000000000003";

async function setupFiscalDb() {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY);
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
      LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('test.user_id', true), '')::uuid $$;

    CREATE TABLE public.stores (
      id uuid PRIMARY KEY,
      owner_id uuid NOT NULL REFERENCES auth.users(id),
      name text NOT NULL
    );

    CREATE TABLE public.products (
      id uuid PRIMARY KEY,
      store_id uuid NOT NULL REFERENCES public.stores(id),
      brand text NOT NULL,
      model text NOT NULL
    );

    CREATE TABLE public.orders (
      id uuid PRIMARY KEY,
      store_id uuid NOT NULL REFERENCES public.stores(id),
      product_id uuid NOT NULL REFERENCES public.products(id),
      user_id uuid NOT NULL REFERENCES auth.users(id),
      total_price numeric NOT NULL DEFAULT 100
    );

    CREATE OR REPLACE FUNCTION public.is_store_owner(_store_id uuid)
    RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
      SELECT EXISTS (
        SELECT 1 FROM public.stores s WHERE s.id = _store_id AND s.owner_id = auth.uid()
      );
    $$;

    INSERT INTO auth.users (id) VALUES ('${OWNER_A}'), ('${OWNER_B}'), ('${BUYER_1}'), ('${BUYER_2}');
    INSERT INTO public.stores (id, owner_id, name) VALUES
      ('${STORE_A}', '${OWNER_A}', 'Loja A'),
      ('${STORE_B}', '${OWNER_B}', 'Loja B');
    INSERT INTO public.products (id, store_id, brand, model) VALUES
      ('${PROD_A}', '${STORE_A}', 'Mini GT', 'Skyline R34');
    INSERT INTO public.orders (id, store_id, product_id, user_id, total_price) VALUES
      ('${ORDER_A1}', '${STORE_A}', '${PROD_A}', '${BUYER_1}', 199.90),
      ('${ORDER_A2}', '${STORE_A}', '${PROD_A}', '${BUYER_2}', 250.00),
      ('${ORDER_B1}', '${STORE_B}', '${PROD_A}', '${BUYER_2}', 150.00);
  `);

  const migrationSql = await read("supabase/migrations/20261218160000_nfe_phase1_foundation.sql");
  await db.exec(migrationSql);
  return db;
}

async function asUser(db, userId, fn) {
  await db.exec("BEGIN");
  try {
    await db.exec(`SET LOCAL ROLE authenticated; SELECT set_config('test.user_id', '${userId}', true);`);
    const result = await fn();
    await db.exec("COMMIT");
    return result;
  } catch (err) {
    await db.exec("ROLLBACK");
    throw err;
  }
}

test("NF-e Phase 1 DB enforces multi-store RLS isolation, production guardrails, atomic numbering, and idempotency", async () => {
  const db = await setupFiscalDb();
  try {
    await asUser(db, OWNER_A, async () => {
      await db.exec(`
        INSERT INTO public.store_fiscal_settings (store_id, enabled, cnpj, razao_social, uf)
        VALUES ('${STORE_A}', true, '11222333000181', 'Loja A LTDA', 'SC');
      `);
    });

    await asUser(db, OWNER_B, async () => {
      await db.exec(`
        INSERT INTO public.store_fiscal_settings (store_id, enabled, cnpj, razao_social, uf)
        VALUES ('${STORE_B}', true, '11222333000262', 'Loja B LTDA', 'SP');
      `);
    });

    // Store A owner must NOT see Store B settings
    const ownerBSettingsFromA = await asUser(db, OWNER_A, async () =>
      db.query(`SELECT store_id FROM public.store_fiscal_settings WHERE store_id = '${STORE_B}'`)
    );
    assert.equal(ownerBSettingsFromA.rows.length, 0);

    // Production guard blocks switching to 'producao' without homologation + explicit confirmation
    await assert.rejects(
      () =>
        asUser(db, OWNER_A, async () =>
          db.exec(`UPDATE public.store_fiscal_settings SET environment = 'producao' WHERE store_id = '${STORE_A}'`)
        ),
      /store_fiscal_prod_requires_homolog_and_confirm/
    );

    // Once both timestamps exist, production is allowed (then reset back to homologacao for sequence test)
    await asUser(db, OWNER_A, async () => {
      await db.exec(`
        UPDATE public.store_fiscal_settings
           SET homologacao_tested_at = now(),
               production_confirmed_at = now(),
               environment = 'producao'
         WHERE store_id = '${STORE_A}';
      `);
      await db.exec(`UPDATE public.store_fiscal_settings SET environment = 'homologacao' WHERE store_id = '${STORE_A}';`);
    });

    // Owner B cannot reserve a NF-e for Store A's order
    await assert.rejects(
      () =>
        asUser(db, OWNER_B, async () =>
          db.query(`SELECT * FROM public.nfe_reserve_or_get_document('${STORE_A}'::uuid, '${ORDER_A1}'::uuid)`)
        ),
      /forbidden/
    );

    // Atomic numbering & idempotency on Store A / Order A1
    const firstDoc = await asUser(db, OWNER_A, async () =>
      db.query(`SELECT id, number, series, environment, status FROM public.nfe_reserve_or_get_document('${STORE_A}'::uuid, '${ORDER_A1}'::uuid)`)
    );
    assert.equal(firstDoc.rows[0].number, 1);
    assert.equal(firstDoc.rows[0].series, 1);
    assert.equal(firstDoc.rows[0].environment, "homologacao");
    assert.equal(firstDoc.rows[0].status, "draft");

    // Calling again on draft returns the exact same document without advancing sequence
    const secondCall = await asUser(db, OWNER_A, async () =>
      db.query(`SELECT id, number FROM public.nfe_reserve_or_get_document('${STORE_A}'::uuid, '${ORDER_A1}'::uuid)`)
    );
    assert.equal(secondCall.rows[0].id, firstDoc.rows[0].id);
    assert.equal(secondCall.rows[0].number, 1);

    // Rejected document reuses the same number and opens a retry_prepared audit event
    await db.exec(`UPDATE public.nfe_documents SET status = 'rejected' WHERE id = '${firstDoc.rows[0].id}';`);
    const retryDoc = await asUser(db, OWNER_A, async () =>
      db.query(`SELECT id, number, status FROM public.nfe_reserve_or_get_document('${STORE_A}'::uuid, '${ORDER_A1}'::uuid)`)
    );
    assert.equal(retryDoc.rows[0].id, firstDoc.rows[0].id);
    assert.equal(retryDoc.rows[0].number, 1);
    assert.equal(retryDoc.rows[0].status, "draft");

    const retryEvents = await asUser(db, OWNER_A, async () =>
      db.query(`SELECT event_type FROM public.nfe_events WHERE nfe_document_id = '${firstDoc.rows[0].id}' ORDER BY created_at ASC`)
    );
    assert.deepEqual(retryEvents.rows.map((r) => r.event_type), ["created", "retry_prepared"]);

    // Store B sequence starts independently at 1
    const storeBDoc = await asUser(db, OWNER_B, async () =>
      db.query(`SELECT id, number FROM public.nfe_reserve_or_get_document('${STORE_B}'::uuid, '${ORDER_B1}'::uuid)`)
    );
    assert.equal(storeBDoc.rows[0].number, 1);

    // Buyer 1 CANNOT see draft NF-e
    const buyerDraftView = await asUser(db, BUYER_1, async () =>
      db.query(`SELECT id FROM public.nfe_documents WHERE order_id = '${ORDER_A1}'`)
    );
    assert.equal(buyerDraftView.rows.length, 0);

    // Once authorized, Buyer 1 sees ONLY their own authorized NF-e, Buyer 2 does NOT
    await db.exec(`UPDATE public.nfe_documents SET status = 'authorized', authorized_at = now() WHERE id = '${firstDoc.rows[0].id}';`);

    const buyer1AuthView = await asUser(db, BUYER_1, async () =>
      db.query(`SELECT id FROM public.nfe_documents WHERE order_id = '${ORDER_A1}'`)
    );
    assert.equal(buyer1AuthView.rows.length, 1);

    const buyer2ForeignView = await asUser(db, BUYER_2, async () =>
      db.query(`SELECT id FROM public.nfe_documents WHERE id = '${firstDoc.rows[0].id}'`)
    );
    assert.equal(buyer2ForeignView.rows.length, 0);

    // Store A owner cannot read Store B's NF-e documents
    const ownerACrossStore = await asUser(db, OWNER_A, async () =>
      db.query(`SELECT id FROM public.nfe_documents WHERE store_id = '${STORE_B}'`)
    );
    assert.equal(ownerACrossStore.rows.length, 0);

    // Authorized order cannot receive another NF-e
    await assert.rejects(
      () =>
        asUser(db, OWNER_A, async () =>
          db.query(`SELECT * FROM public.nfe_reserve_or_get_document('${STORE_A}'::uuid, '${ORDER_A1}'::uuid)`)
        ),
      /order_already_has_authorized_nfe/
    );

    // After cancellation, re-issuance advances sequence cleanly to 2
    await db.exec(`UPDATE public.nfe_documents SET status = 'cancelled', cancelled_at = now() WHERE id = '${firstDoc.rows[0].id}';`);
    const replacementDoc = await asUser(db, OWNER_A, async () =>
      db.query(`SELECT id, number, status FROM public.nfe_reserve_or_get_document('${STORE_A}'::uuid, '${ORDER_A1}'::uuid)`)
    );
    assert.notEqual(replacementDoc.rows[0].id, firstDoc.rows[0].id);
    assert.equal(replacementDoc.rows[0].number, 2);

    // attach_buyer_fiscal_snapshot only updates caller's own orders
    const snapCount = await asUser(db, BUYER_1, async () =>
      db.query(
        `SELECT public.attach_buyer_fiscal_snapshot(ARRAY['${ORDER_A1}'::uuid, '${ORDER_A2}'::uuid], '{"document_number":"52998224725"}'::jsonb) AS updated`
      )
    );
    assert.equal(snapCount.rows[0].updated, 1);

    const checkOrderA2 = await db.query(`SELECT buyer_fiscal_snapshot FROM public.orders WHERE id = '${ORDER_A2}'`);
    assert.equal(checkOrderA2.rows[0].buyer_fiscal_snapshot, null);
  } finally {
    await db.close();
  }
});

test("fiscalValidation covers all 27 UFs, CPF/CNPJ check digits, NCM/CFOP and readiness rules", () => {
  assert.equal(UF_LIST.length, 27);
  assert.equal(getUfInfo("sc")?.authorizer, "SVRS");
  assert.equal(getUfInfo("sp")?.authorizer, "SP");
  assert.equal(getUfInfo("rs")?.authorizer, "RS");

  assert.equal(isValidCpf("52998224725"), true);
  assert.equal(isValidCpf("11111111111"), false);
  assert.equal(isValidCpf("52998224720"), false);

  assert.equal(isValidCnpj("11.222.333/0001-81"), true);
  assert.equal(isValidCnpj("11.222.333/0001-82"), false);
  assert.equal(isValidCpfCnpj("52998224725"), true);
  assert.equal(isValidCpfCnpj("11222333000181"), true);
  assert.equal(isValidCpfCnpj("12345"), false);

  assert.equal(isValidNcm("95030099"), true);
  assert.equal(isValidNcm("9503"), false);
  assert.equal(isValidCfop("5102"), true);
  assert.equal(isValidCfop("6102"), true);
  assert.equal(isValidCfop("9102"), false);
  assert.equal(isValidIbgeCode("4205407"), true);
  assert.equal(isValidIe("ISENTO"), true);

  const incomplete = validateStoreFiscalReadiness({ cnpj: "123" });
  assert.equal(incomplete.readyForHomologacao, false);
  assert.equal(incomplete.readyForProducao, false);

  const readyHomolog = validateStoreFiscalReadiness({
    cnpj: "11222333000181",
    razao_social: "Miniaturas 1:64 LTDA",
    inscricao_estadual: "ISENTO",
    crt: 1,
    cep: "88015100",
    logradouro: "Rua Felipe Schmidt",
    numero: "100",
    bairro: "Centro",
    municipio: "Florianópolis",
    codigo_municipio_ibge: "4205407",
    uf: "SC",
    nfe_series: 1,
    default_ncm: "95030099",
    default_cfop_intra: "5102",
    default_cfop_inter: "6102",
    default_unidade: "UN",
    default_csosn: "102",
    nat_op: "VENDA DE MERCADORIA",
  });
  assert.equal(readyHomolog.readyForHomologacao, true);
  assert.equal(readyHomolog.readyForProducao, false);

  const buyerCheck = validateBuyerFiscalProfile({
    document_type: "CPF",
    document_number: "52998224725",
    legal_name: "Gabriel Teste",
    cep: "88015100",
    logradouro: "Rua Teste",
    numero: "10",
    bairro: "Centro",
    municipio: "Florianópolis",
    codigo_municipio_ibge: "4205407",
    uf: "SC",
  });
  assert.equal(buyerCheck.valid, true);
});

test("Phase 1 UI wires Fiscal/NF-e settings tab, product fiscal fields, and checkout buyer fiscal flow", async () => {
  const [nav, vendedor, fiscalTab, productManager, cartDrawer, itemRoute, editProfile] = await Promise.all([
    read("src/lib/sellerNavigation.ts"),
    read("src/routes/_authenticated/vendedor.tsx"),
    read("src/components/vendedor/FiscalSettingsTab.tsx"),
    read("src/components/vendedor/ProductManager.tsx"),
    read("src/components/CartDrawer.tsx"),
    read("src/routes/loja.$slug.$itemSlug.tsx"),
    read("src/components/EditProfileDialog.tsx"),
  ]);

  assert.match(nav, /fiscal:\s*\{[\s\S]*title:\s*"Fiscal \/ NF-e"/);
  assert.match(vendedor, /FiscalSettingsTab/);
  assert.match(vendedor, /<TabsContent value="fiscal"/);
  assert.match(fiscalTab, /Ativar ambiente de Produção da NF-e\?/);
  assert.match(fiscalTab, /Reforma Tributária — Campos IBS \/ CBS \(NT 2025\.002\)/);
  assert.match(fiscalTab, /Assinatura local, zero armazenamento/);
  assert.match(productManager, /ProductFiscalFieldsSection/);
  assert.match(productManager, /stripFiscalColumns/);
  assert.match(cartDrawer, /resolveBuyerFiscalForCheckout/);
  assert.match(cartDrawer, /attachBuyerFiscalSnapshot/);
  assert.match(cartDrawer, /<BuyerFiscalDialog/);
  assert.match(itemRoute, /resolveBuyerFiscalForCheckout/);
  assert.match(itemRoute, /attachBuyerFiscalSnapshot/);
  assert.match(itemRoute, /<BuyerFiscalDialog/);
  assert.match(editProfile, /<BuyerFiscalDialog/);
});
