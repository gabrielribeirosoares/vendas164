import { brl, hasNoSignalRequirement, isOrderProntaEntrega } from "./format";

export interface OrderWhatsAppInput {
  total_price: number | null;
  down_payment: number | null;
  signal_amount?: number | null;
  payment_status: string;
  delivery_status: string;
  variant_name?: string | null;
  tracking_code?: string | null;
  reservation_expires_at?: string | null;
  sale_type?: string | null;
  products?: {
    brand?: string | null;
    model?: string | null;
    down_payment_amount?: number | null;
    payment_deadline_date?: string | null;
    payment_deadline_hours?: number | null;
    release_date?: string | null;
    category?: string | null;
    id?: string | null;
  } | null;
  order_installments?: Array<{ amount?: number | string | null; status?: string | null }> | null;
}

export function getOrderRemainingBalance(o: OrderWhatsAppInput, quantity: number): number {
  if (
    o.payment_status === "quitado" ||
    o.payment_status === "cancelado" ||
    o.delivery_status === "cancelado"
  ) {
    return 0;
  }
  const total = Number(o.total_price || 0) * quantity;
  const paidSignal = ["sinal_pago", "quitado"].includes(o.payment_status)
    ? Number(o.down_payment || 0) * quantity
    : 0;
  const totalPaidInsts = (o.order_installments || [])
    .filter((i) => i?.status === "paid")
    .reduce((acc, curr) => acc + Number(curr?.amount || 0), 0);
  return Math.max(0, Math.round((total - paidSignal - totalPaidInsts) * 100) / 100);
}

export function getOrderExpectedSignal(o: OrderWhatsAppInput, quantity: number): number {
  const total = Number(o.total_price || 0) * quantity;
  const orderSignal = Math.max(Number(o.signal_amount || 0), Number(o.down_payment || 0));
  if (orderSignal > 0) {
    return Math.min(total, Math.round(orderSignal * quantity * 100) / 100);
  }
  if (
    o.payment_status === "sem_sinal" ||
    o.payment_status === "pagar_na_chegada" ||
    isOrderProntaEntrega(o)
  ) {
    return 0;
  }
  const customSignal = Number((o.products as { down_payment_amount?: number | null } | null)?.down_payment_amount || 0);
  const unitSignal =
    customSignal > 0
      ? customSignal
      : hasNoSignalRequirement(o.products)
        ? 0
        : Math.round(Number(o.total_price || 0) * 0.2 * 100) / 100;
  return Math.min(total, Math.round(unitSignal * quantity * 100) / 100);
}

export function getOrderSummaryMessage(
  o: OrderWhatsAppInput,
  quantity: number,
  displayName: string,
  paymentUrl?: string,
) {
  const modelName = `${o.products?.brand || ""} ${o.products?.model || "Miniatura"}${o.variant_name ? ` — ${o.variant_name}` : ""}`.trim();
  const total = Number(o.total_price || 0) * quantity;
  const expectedSignal = getOrderExpectedSignal(o, quantity);
  const isPronta = isOrderProntaEntrega(o);
  const isSemSinal =
    o.payment_status === "sem_sinal" ||
    o.payment_status === "pagar_na_chegada" ||
    isPronta;

  let msg = `Olá ${displayName},\n\nAqui é o resumo da sua reserva:\n- Miniatura: *${modelName}*\n`;
  if (quantity > 1) msg += `- Quantidade: ${quantity}x\n`;
  msg += `- Valor total: *${brl(total)}*\n`;

  if (o.payment_status === "aguardando_sinal") {
    if (expectedSignal > 0) {
      msg += `- Sinal a pagar: *${brl(expectedSignal)}*\n`;
    } else {
      msg += `- Saldo a pagar: *${brl(total)}*\n`;
    }
  } else if (o.payment_status === "sinal_pago") {
    const dynamicBalance = getOrderRemainingBalance(o, quantity);
    msg += `- Sinal pago: *${brl(Number(o.down_payment || 0) * quantity)}*\n- Saldo a pagar: *${brl(dynamicBalance)}*\n`;
  } else if (o.payment_status === "quitado") {
    msg += `- Status: *Totalmente Quitado*\n`;
  } else if (isPronta && isSemSinal) {
    msg += `- Status: *Pronta Entrega (Envio Imediato)*\n`;
  } else if (isSemSinal) {
    msg += `- Pagamento na chegada do produto.\n`;
  }

  if (
    paymentUrl &&
    o.payment_status !== "quitado" &&
    o.payment_status !== "cancelado" &&
    o.delivery_status !== "cancelado"
  ) {
    msg += `\n💳 *Pagar online com segurança:* ${paymentUrl}\n`;
  }

  msg += `\nAgradecemos a preferência!`;
  return msg;
}

export function getWhatsAppTemplates(
  o: OrderWhatsAppInput,
  quantity: number,
  displayName: string,
  storePixKey?: string,
  paymentUrl?: string,
) {
  const modelName = `${o.products?.brand || ""} ${o.products?.model || "Miniatura"}${o.variant_name ? ` — ${o.variant_name}` : ""}`.trim();
  const remaining = getOrderRemainingBalance(o, quantity);
  const expectedSignal = getOrderExpectedSignal(o, quantity);
  const signalForReminder = expectedSignal > 0 ? expectedSignal : remaining;
  const tracking = o.tracking_code?.trim();
  const trackingLink = tracking
    ? `https://rastreamento.correios.com.br/app/index.php?codigo=${encodeURIComponent(tracking)}`
    : "";
  const pixInfo = storePixKey ? `\n\n🔑 *Chave PIX da loja:* ${storePixKey}` : "";
  const paymentLinkInfo = paymentUrl ? `\n\n💳 *Pagar online com segurança:* ${paymentUrl}` : "";

  const summary = getOrderSummaryMessage(o, quantity, displayName, paymentUrl);

  const signalReminder = `Olá ${displayName}!\n\nPassando para lembrar da sua reserva da miniatura *${modelName}*${quantity > 1 ? ` (${quantity}x)` : ""}.\n\n📌 *Valor do Sinal:* ${brl(signalForReminder)}${o.reservation_expires_at ? `\n⏳ *Prazo de Validade:* ${new Date(o.reservation_expires_at).toLocaleDateString("pt-BR")}` : ""}${pixInfo}${paymentLinkInfo}\n\nAssim que efetuar o pagamento do sinal, nos envie o comprovante para confirmarmos sua reserva! Muito obrigado!`;

  const arrived = `Olá ${displayName}, ótimas notícias! 📦🎉\n\nA sua miniatura *${modelName}*${quantity > 1 ? ` (${quantity}x)` : ""} acabou de chegar em nosso estoque!\n\n💰 *Saldo a pagar:* ${brl(remaining)}${pixInfo}${paymentLinkInfo}\n\nPor favor, nos envie o comprovante e confirme seu endereço de entrega para realizarmos o despacho!`;

  const shipped = `Olá ${displayName}! 🚚💨\n\nSeu pedido da miniatura *${modelName}* foi postado e já está a caminho!\n\n📦 *Código de Rastreio:* ${tracking || "Em processamento"}${trackingLink ? `\n🔗 *Acompanhe pelo link:* ${trackingLink}` : ""}\n\nQualquer dúvida estamos à disposição!`;

  return {
    summary,
    signalReminder,
    arrived,
    shipped,
  };
}
