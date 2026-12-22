import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { getVariantPricingProduct } from "../src/lib/productVariants.ts";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

async function loadFormatModule() {
  const source = (await read("src/lib/format.ts")).replace(
    /import\s+\{[^}]+\}\s+from\s+"\.\/storeCustomizations";/,
    "const getProductCategory = () => null; const getProductBadge = () => '';",
  );
  const js = stripTypeScriptTypes(source);
  const encoded = Buffer.from(js, "utf8").toString("base64");
  return import(`data:text/javascript;base64,${encoded}`);
}

const { getProductBulkDiscountInfo } = await loadFormatModule();

test("getProductBulkDiscountInfo returns null for missing or invalid configurations", () => {
  assert.equal(getProductBulkDiscountInfo(null, 3), null);
  assert.equal(getProductBulkDiscountInfo({ price: 119 }, 3), null);
  assert.equal(getProductBulkDiscountInfo({ price: 119, bulk_discount_threshold: 1, bulk_discount_price: 100 }, 3), null);
  assert.equal(getProductBulkDiscountInfo({ price: 119, bulk_discount_threshold: 3, bulk_discount_price: null }, 3), null);
  assert.equal(getProductBulkDiscountInfo({ price: 119, bulk_discount_threshold: 3, bulk_discount_price: "" }, 3), null);
  assert.equal(getProductBulkDiscountInfo({ price: 119, bulk_discount_threshold: 3, bulk_discount_price: 119 }, 3), null);
  assert.equal(getProductBulkDiscountInfo({ price: 119, bulk_discount_threshold: 3, bulk_discount_price: 130 }, 3), null);
  assert.equal(getProductBulkDiscountInfo({ price: 0, bulk_discount_threshold: 3, bulk_discount_price: 0 }, 3), null);
  assert.equal(getProductBulkDiscountInfo({ price: 119, bulk_discount_threshold: 3, bulk_discount_price: -5 }, 3), null);
});

test("getProductBulkDiscountInfo computes discount details below and at threshold", () => {
  const product = { price: 119, bulk_discount_threshold: 3, bulk_discount_price: 110 };

  const below = getProductBulkDiscountInfo(product, 1);
  assert.deepEqual(below, {
    threshold: 3,
    unitPrice: 110,
    regularUnitPrice: 119,
    savingsPerUnit: 9,
    discountPercent: 8,
    isApplied: false,
    remainingToUnlock: 2,
    totalSavings: 0,
  });

  const applied = getProductBulkDiscountInfo(product, 3);
  assert.deepEqual(applied, {
    threshold: 3,
    unitPrice: 110,
    regularUnitPrice: 119,
    savingsPerUnit: 9,
    discountPercent: 8,
    isApplied: true,
    remainingToUnlock: 0,
    totalSavings: 27,
  });

  const above = getProductBulkDiscountInfo(product, 5);
  assert.equal(above.isApplied, true);
  assert.equal(above.remainingToUnlock, 0);
  assert.equal(above.totalSavings, 45);
});

test("getVariantPricingProduct disables bulk discount when variant overrides price", () => {
  const product = { price: 119, bulk_discount_threshold: 3, bulk_discount_price: 110 };
  const inherited = getVariantPricingProduct(product, { id: "v1", name: "Preto", stock: 5, image_url: null });
  const overridden = getVariantPricingProduct(product, { id: "v2", name: "Especial", stock: 5, image_url: null, price: 150 });

  assert.equal(getProductBulkDiscountInfo(inherited, 3)?.unitPrice, 110);
  assert.equal(getProductBulkDiscountInfo(overridden, 3), null);
});

test("product detail page displays quantity discount banner, quick button, and allows quantities above 10", async () => {
  const page = await read("src/routes/loja.$slug.$itemSlug.tsx");

  assert.match(page, /getProductBulkDiscountInfo\(pricingProduct, quantity\)/);
  assert.match(page, /Desconto por quantidade: a partir de/);
  assert.match(page, /Desconto por quantidade aplicado!/);
  assert.match(page, /Levar \{bulkDiscount\.threshold\} un\./);
  assert.match(page, /Economia de/);
  assert.match(page, /Desconto \(\{bulkDiscount\.threshold\}\+ un\.\)/);
  assert.match(page, /const maxQuantity = Math\.min\(availableStock, 100\)/);
  assert.doesNotMatch(page, /Math\.min\(availableStock, 10\)/);
  assert.doesNotMatch(page, /text-\[(?:10|11)px\]/);
});

test("store product card and cart drawer display quantity discount information", async () => {
  const [card, cart] = await Promise.all([
    read("src/components/store/StoreProductCard.tsx"),
    read("src/components/CartDrawer.tsx"),
  ]);

  assert.match(card, /getProductBulkDiscountInfo\(product\)/);
  assert.match(card, /\{bulkDiscount\.threshold\}\+ un\.:/);
  assert.doesNotMatch(card, /text-\[(?:9|10|11)px\]/);

  assert.match(cart, /getProductBulkDiscountInfo\(itemPricingProduct, item\.quantity\)/);
  assert.match(cart, /getVariantPricingProduct\(item\.pricingProduct, variant\)/);
  assert.match(cart, /Desconto por quantidade aplicado/);
  assert.match(cart, /Leve \{itemBulk\.threshold\}\+ un\. por/);
});
