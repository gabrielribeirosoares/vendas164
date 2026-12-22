import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  buildDemoStoreEmail,
  computeInitialStoreStatus,
  isDemoEmail,
  isValidUuid,
  normalizeAdminStoreSlug,
} from "../src/lib/adminStoreHelpers.ts";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("adminStoreHelpers normalizes slugs, builds demo emails, computes plans and validates UUIDs", () => {
  assert.equal(normalizeAdminStoreSlug("Garage 1:64 — São Paulo!"), "garage-1-64-sao-paulo");
  assert.equal(normalizeAdminStoreSlug("   ---Loja Teste---   "), "loja-teste");

  const demoEmail = buildDemoStoreEmail("Miniaturas 1:64", "abc123");
  assert.equal(demoEmail, "demo-miniaturas-1-64-abc123@demo.vendas164.local");
  assert.equal(isDemoEmail(demoEmail), true);
  assert.equal(isDemoEmail("cliente@gmail.com"), false);

  const fixedNow = Date.UTC(2026, 11, 21, 12, 0, 0);
  assert.equal(computeInitialStoreStatus("active", 14, fixedNow), "active");
  assert.equal(computeInitialStoreStatus("trial_14", 14, fixedNow), "trial:2027-01-04");
  assert.equal(computeInitialStoreStatus("trial_30", 30, fixedNow), "trial:2027-01-20");
  assert.equal(computeInitialStoreStatus("trial_custom", 45, fixedNow), "trial:2027-02-04");

  assert.equal(isValidUuid("20000000-0000-4000-8000-000000000001"), true);
  assert.equal(isValidUuid("not-a-uuid"), false);
});

test("admin create/transfer API routes enforce admin auth, single-store guard, and orphan user cleanup", async () => {
  const [serverHelper, createRoute, transferRoute] = await Promise.all([
    read("src/lib/adminStores.server.ts"),
    read("src/routes/api/admin/create-store.ts"),
    read("src/routes/api/admin/transfer-store.ts"),
  ]);

  assert.match(serverHelper, /is_platform_admin/);
  assert.match(serverHelper, /platform_admins/);
  assert.match(serverHelper, /existingStore\.id !== input\.excludeStoreId/);
  assert.match(serverHelper, /email_confirm:\s*true/);
  assert.match(serverHelper, /generateLink/);

  assert.match(createRoute, /requirePlatformAdmin/);
  assert.match(createRoute, /deleteUser\(owner\.ownerId\)/);
  assert.match(createRoute, /\/api\/admin\/create-store/);

  assert.match(transferRoute, /requirePlatformAdmin/);
  assert.match(transferRoute, /deleteUser\(owner\.ownerId\)/);
  assert.match(transferRoute, /\/api\/admin\/transfer-store/);
});

test("vendedor dashboard wires admin store creation, transfer, demo badge, and gated storeId management mode", async () => {
  const [vendedor, createDialog, transferDialog] = await Promise.all([
    read("src/routes/_authenticated/vendedor.tsx"),
    read("src/components/vendedor/AdminCreateStoreDialog.tsx"),
    read("src/components/vendedor/AdminTransferStoreDialog.tsx"),
  ]);

  assert.match(vendedor, /const managedStoreId = isAdmin && search\.storeId \? search\.storeId : undefined;/);
  assert.match(vendedor, /Modo Admin:/);
  assert.match(vendedor, /<AdminCreateStoreDialog/);
  assert.match(vendedor, /<AdminTransferStoreDialog/);
  assert.match(vendedor, /isDemoEmail/);
  assert.match(vendedor, /Criar nova loja/);
  assert.match(vendedor, /Abrir painel/);
  assert.match(vendedor, /Transferir dono/);

  assert.match(createDialog, /Novo usuário/);
  assert.match(createDialog, /Já cadastrado/);
  assert.match(createDialog, /Loja demo/);
  assert.match(createDialog, /Abrir painel desta loja/);

  assert.match(transferDialog, /adminTransferStore/);
  assert.match(transferDialog, /Transferir propriedade/);
});
