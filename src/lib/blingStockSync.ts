import { createHmac, timingSafeEqual } from 'node:crypto';

export interface BlingDepositBalance {
  depositId: number;
  virtualStock: number | null;
  physicalStock: number | null;
}

export interface ParsedBlingStockWebhook {
  eventId: string | null;
  eventType: string;
  companyId: string | null;
  blingProductId: number;
  sku: string | null;
  depositBalances: BlingDepositBalance[];
  totalVirtualStock: number | null;
  totalPhysicalStock: number | null;
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function toPositiveInt(value: unknown): number | null {
  const num = toFiniteNumber(value);
  if (num === null || num <= 0) return null;
  const truncated = Math.trunc(num);
  return truncated > 0 ? truncated : null;
}

function toNonEmptyString(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

function clampStock(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return Math.max(0, Math.floor(value));
}

export function verifyBlingWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  secrets: string[],
): boolean {
  if (!signatureHeader || !rawBody) return false;
  const normalized = signatureHeader.trim().replace(/^sha256=/i, '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalized)) return false;

  const actualBuffer = Buffer.from(normalized, 'hex');
  for (const rawSecret of secrets) {
    const secret = rawSecret?.trim();
    if (!secret) continue;
    const expectedHex = createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
    const expectedBuffer = Buffer.from(expectedHex, 'hex');
    if (actualBuffer.length === expectedBuffer.length && timingSafeEqual(actualBuffer, expectedBuffer)) {
      return true;
    }
  }
  return false;
}

function collectDepositBalances(rawDeposits: unknown): BlingDepositBalance[] {
  const entries = Array.isArray(rawDeposits) ? rawDeposits : rawDeposits ? [rawDeposits] : [];
  const balances: BlingDepositBalance[] = [];

  for (const item of entries) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, any>;
    const inner = record.deposito && typeof record.deposito === 'object'
      ? (record.deposito as Record<string, any>)
      : record;
    const depositId = toPositiveInt(inner.id);
    if (!depositId) continue;

    balances.push({
      depositId,
      virtualStock: toFiniteNumber(inner.saldoVirtual ?? record.saldoVirtual),
      physicalStock: toFiniteNumber(inner.saldoFisico ?? inner.saldo ?? record.saldoFisico ?? record.saldo),
    });
  }

  return balances;
}

export function parseBlingStockWebhook(payload: unknown): ParsedBlingStockWebhook | null {
  if (!payload || typeof payload !== 'object') return null;
  const root = payload as Record<string, any>;

  // Format 1: Bling API v3 standardized event payload ({ event, eventId, companyId, data })
  if (typeof root.event === 'string' && root.data && typeof root.data === 'object') {
    const eventLower = root.event.toLowerCase();
    if (!eventLower.includes('stock') && !eventLower.includes('estoque')) return null;

    const data = root.data as Record<string, any>;
    const blingProductId = toPositiveInt(data.produto?.id ?? data.idProduto ?? data.id);
    if (!blingProductId) return null;

    const depositBalances = [
      ...collectDepositBalances(data.deposito),
      ...collectDepositBalances(data.depositos),
    ];

    return {
      eventId: toNonEmptyString(root.eventId),
      eventType: root.event,
      companyId: toNonEmptyString(root.companyId),
      blingProductId,
      sku: toNonEmptyString(data.produto?.codigo ?? data.codigo),
      depositBalances,
      totalVirtualStock: toFiniteNumber(
        data.saldoVirtualTotal ?? data.saldoVirtual ?? data.deposito?.saldoVirtual ?? data.estoqueAtual,
      ),
      totalPhysicalStock: toFiniteNumber(
        data.saldoFisicoTotal ?? data.saldoFisico ?? data.deposito?.saldoFisico ?? data.deposito?.saldo ?? data.estoqueAtual,
      ),
    };
  }

  // Format 2: Legacy Bling v3 webhook envelope ({ retorno: { tipo: 'stock', objeto: ... } })
  if (root.retorno && typeof root.retorno === 'object') {
    const retorno = root.retorno as Record<string, any>;
    const tipo = String(retorno.tipo || '').toLowerCase();
    if (!tipo.includes('stock')) return null;

    const objeto = (retorno.objeto && typeof retorno.objeto === 'object' ? retorno.objeto : null) as Record<string, any> | null;
    if (!objeto) return null;

    const blingProductId = toPositiveInt(objeto.id ?? objeto.produto?.id);
    if (!blingProductId) return null;

    const depositBalances = [
      ...collectDepositBalances(objeto.deposito),
      ...collectDepositBalances(objeto.depositos),
    ];

    const fallbackStock = toFiniteNumber(objeto.estoqueAtual ?? objeto.saldoVirtualTotal);
    return {
      eventId: toNonEmptyString(retorno.eventId ?? root.eventId),
      eventType: `${retorno.tipo || 'stock'}.${retorno.acao || 'updated'}`,
      companyId: toNonEmptyString(retorno.idEmpresa ?? retorno.companyId),
      blingProductId,
      sku: toNonEmptyString(objeto.codigo ?? objeto.produto?.codigo),
      depositBalances,
      totalVirtualStock: toFiniteNumber(objeto.saldoVirtualTotal) ?? fallbackStock,
      totalPhysicalStock: toFiniteNumber(objeto.saldoFisicoTotal) ?? fallbackStock,
    };
  }

  return null;
}

export function resolveDepositStock(
  parsed: Pick<ParsedBlingStockWebhook, 'depositBalances' | 'totalVirtualStock' | 'totalPhysicalStock'>,
  preferredDepositId?: number | null,
): number | null {
  if (preferredDepositId && parsed.depositBalances.length > 0) {
    const match = parsed.depositBalances.find((entry) => entry.depositId === preferredDepositId);
    if (match) {
      return clampStock(match.virtualStock ?? match.physicalStock);
    }
  }

  const candidate =
    parsed.totalVirtualStock ??
    parsed.totalPhysicalStock ??
    parsed.depositBalances[0]?.virtualStock ??
    parsed.depositBalances[0]?.physicalStock ??
    null;

  return clampStock(candidate);
}

export function extractBlingBalanceRowStock(
  row: unknown,
  preferredDepositId?: number | null,
): { blingProductId: number; stock: number } | null {
  if (!row || typeof row !== 'object') return null;
  const record = row as Record<string, any>;
  const blingProductId = toPositiveInt(record.produto?.id ?? record.idProduto ?? record.id);
  if (!blingProductId) return null;

  const depositBalances = [
    ...collectDepositBalances(record.deposito ? { ...record.deposito, saldoVirtual: record.saldoVirtual ?? record.deposito?.saldoVirtual, saldoFisico: record.saldoFisico ?? record.deposito?.saldoFisico } : null),
    ...collectDepositBalances(record.depositos),
  ];

  const stock = resolveDepositStock(
    {
      depositBalances,
      totalVirtualStock: toFiniteNumber(record.saldoVirtualTotal ?? record.saldoVirtual),
      totalPhysicalStock: toFiniteNumber(record.saldoFisicoTotal ?? record.saldoFisico),
    },
    preferredDepositId,
  );

  if (stock === null) return null;
  return { blingProductId, stock };
}

export function computeOrderBlingSyncAction(
  order: { payment_status?: string | null; delivery_status?: string | null } | null,
  events: Array<{ operation: string; status: string }>,
): 'S' | 'E' | null {
  const isActive = Boolean(
    order &&
    order.payment_status !== 'cancelado' &&
    order.delivery_status !== 'cancelado',
  );

  const netDeducted = events
    .filter((event) => event.status === 'sent')
    .reduce((acc, event) => {
      if (event.operation === 'S') return acc + 1;
      if (event.operation === 'E') return acc - 1;
      return acc;
    }, 0);

  if (isActive && netDeducted <= 0) return 'S';
  if (!isActive && netDeducted > 0) return 'E';
  return null;
}
