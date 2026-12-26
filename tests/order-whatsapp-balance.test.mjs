import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const norm = (text) => text.replace(/\u00a0/g, " ");

async function loadModules() {
  const formatSource = (await read("src/lib/format.ts")).replace(
    /import\s+\{[^}]+\}\s+from\s+"\.\/storeCustomizations";/,
    "const getProductCategory = () => null; const getProductBadge = () => '';",
  );
  const formatUrl = `data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(formatSource), "utf8").toString("base64")}`;

  const waSource = (await read("src/lib/orderWhatsApp.ts")).replace(
    /from\s+"\.\/format";/,
    `from "${formatUrl}";`,
  );
  const waUrl = `data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(waSource), "utf8").toString("base64")}`;

  return import(waUrl);
}

const {
  getOrderRemainingBalance,
  getOrderExpectedSignal,
  getWhatsAppTemplates,
} = await loadModules();

const baseOrder = {
  total_price: 129.9,
  down_payment: 0,
  signal_amount: 0,
  payment_status: "sem_sinal",
  delivery_status: "pendente",
  products: {
    brand: "Kaido House",
    model: "Chevrolet Silverado Dually",
    down_payment_amount: null,
    release_date: "2026-12-01",
  },
  order_installments: [],
};

test("sem_sinal order without paid signal keeps full R$ 129,90 balance in arrival template", () => {
  assert.equal(getOrderRemainingBalance(baseOrder, 1), 129.9);
  assert.equal(getOrderExpectedSignal(baseOrder, 1), 0);

  const templates = getWhatsAppTemplates(baseOrder, 1, "Juliano Moraes");
  assert.match(norm(templates.arrived), /Saldo a pagar:\* R\$ 129,90/);
  assert.doesNotMatch(norm(templates.arrived), /103,92/);
});

test("pagar_na_chegada and pronta_entrega orders without paid signal keep full balance", () => {
  const pagarNaChegada = { ...baseOrder, payment_status: "pagar_na_chegada" };
  const pronta = {
    ...baseOrder,
    payment_status: "pronta_entrega",
    sale_type: "pronta_entrega",
    products: { ...baseOrder.products, category: "pronta_entrega", release_date: null },
  };

  assert.equal(getOrderRemainingBalance(pagarNaChegada, 1), 129.9);
  assert.equal(getOrderRemainingBalance(pronta, 1), 129.9);
  assert.equal(getOrderExpectedSignal(pagarNaChegada, 1), 0);
  assert.equal(getOrderExpectedSignal(pronta, 1), 0);
});

test("aguardando_sinal does not subtract unpaid signal from arrival balance", () => {
  const awaiting = {
    ...baseOrder,
    payment_status: "aguardando_sinal",
    signal_amount: 25.98,
    down_payment: 0,
  };
  assert.equal(getOrderRemainingBalance(awaiting, 1), 129.9);
  assert.equal(getOrderExpectedSignal(awaiting, 1), 25.98);
  const templates = getWhatsAppTemplates(awaiting, 1, "Cliente");
  assert.match(norm(templates.arrived), /Saldo a pagar:\* R\$ 129,90/);
  assert.match(norm(templates.signalReminder), /Valor do Sinal:\* R\$ 25,98/);
  assert.match(norm(templates.summary), /Sinal a pagar: \*R\$ 25,98\*/);

  const awaitingLegacyDownPayment = {
    ...baseOrder,
    payment_status: "aguardando_sinal",
    signal_amount: 0,
    down_payment: 25.98,
  };
  assert.equal(getOrderRemainingBalance(awaitingLegacyDownPayment, 1), 129.9);
  assert.equal(getOrderExpectedSignal(awaitingLegacyDownPayment, 1), 25.98);
});

test("sinal_pago subtracts paid signal and paid installments accurately", () => {
  const paidSignalOnly = {
    ...baseOrder,
    payment_status: "sinal_pago",
    down_payment: 25.98,
  };
  assert.equal(getOrderRemainingBalance(paidSignalOnly, 1), 103.92);
  assert.match(norm(getWhatsAppTemplates(paidSignalOnly, 1, "Cliente").arrived), /R\$ 103,92/);

  const multiUnitWithInstallment = {
    ...baseOrder,
    payment_status: "sinal_pago",
    down_payment: 30,
    order_installments: [
      { amount: 50, status: "paid" },
      { amount: 40, status: "pending" },
    ],
  };
  assert.equal(getOrderRemainingBalance(multiUnitWithInstallment, 2), 149.8);
});

test("quitado and cancelado orders return zero balance", () => {
  assert.equal(getOrderRemainingBalance({ ...baseOrder, payment_status: "quitado" }, 1), 0);
  assert.equal(getOrderRemainingBalance({ ...baseOrder, payment_status: "cancelado" }, 1), 0);
  assert.equal(getOrderRemainingBalance({ ...baseOrder, delivery_status: "cancelado" }, 1), 0);
});

test("OrderManager delegates WhatsApp templates and remaining balance to orderWhatsApp helper", async () => {
  const [orderManager, mpServer] = await Promise.all([
    read("src/components/vendedor/OrderManager.tsx"),
    read("src/lib/mercadoPago.server.ts"),
  ]);

  assert.match(orderManager, /from '@\/lib\/orderWhatsApp'/);
  assert.match(orderManager, /getWhatsAppTemplates\(/);
  assert.match(orderManager, /getOrderRemainingBalance\(o, quantity\)/);
  assert.doesNotMatch(orderManager, /function getWhatsAppTemplates\(/);
  assert.doesNotMatch(orderManager, /function getOrderSummaryMessage\(/);
  assert.match(mpServer, /case "pagar_na_chegada":/);
});
