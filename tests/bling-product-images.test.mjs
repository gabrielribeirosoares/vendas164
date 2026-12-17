import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Bling import prefers the original external product image", async () => {
  const [server, client, dialog] = await Promise.all([
    readFile(new URL("../src/lib/bling.server.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/lib/bling.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/components/vendedor/BlingIntegrationDialog.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(server, /produtos\/\$\{productId\}/);
  assert.match(server, /imagens\?\.externas/);
  assert.match(server, /imageQuality: 'original'/);
  assert.match(server, /linkMiniatura/);
  assert.match(server, /image\.link/);
  assert.match(server, /orgbling\.s3\.amazonaws\.com/);
  assert.match(server, /Buffer\.from\(bytes\)\.toString\('base64'\)/);
  assert.match(server, /MAX_BLING_IMAGE_BYTES/);
  assert.match(server, /brand\?\.descricao/);
  assert.match(server, /brandName/);
  assert.match(client, /fetchBlingProductImageServer/);
  assert.match(dialog, /imageQuality = image\.imageQuality/);
  assert.match(dialog, /officialBrand = image\.brandName \|\| officialBrand/);
  assert.match(dialog, /Marca do Bling/);
  assert.match(dialog, /persistResolvedBlingImage/);
  assert.match(dialog, /base64ToImageFile/);
  assert.match(dialog, /uploadImage\(data\.user\.id, file, "product"\)/);
  assert.match(dialog, /imageQuality !== "original"/);
  assert.match(dialog, /Corrigir imagens importadas/);
  assert.match(dialog, /retryBlingImage/);
  assert.match(dialog, /uploadReplacement/);
  assert.match(dialog, /saveReplacementUrl/);
});

test("Bling import clears deposit deadline fields for pronta entrega and syncs active tab mode", async () => {
  const [dialog, productManager] = await Promise.all([
    readFile(new URL("../src/components/vendedor/BlingIntegrationDialog.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/components/vendedor/ProductManager.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(dialog, /payment_deadline_hours:\s*isPreVenda \? 24 : 0/);
  assert.match(dialog, /payment_deadline_date:\s*null/);
  assert.match(dialog, /down_payment_amount:\s*null/);
  assert.match(dialog, /release_date:\s*isPreVenda/);
  assert.match(dialog, /saveProductCategory\(insertedProduct\.id, "pronta_entrega"\)/);
  assert.match(productManager, /defaultImportMode=\{mode === "pre_venda" \? "pre_venda" : "pronta_entrega"\}/);
});
