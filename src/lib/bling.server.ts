import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import type { BlingProductItem } from './bling';
import {
  computeOrderBlingSyncAction,
  extractBlingBalanceRowStock,
  parseBlingStockWebhook,
  resolveDepositStock,
  verifyBlingWebhookSignature,
} from './blingStockSync';

type Tokens = { access_token: string; refresh_token: string; expires_in?: number };
type Connection = {
  store_id: string;
  encrypted_tokens: string | null;
  oauth_state: string | null;
  oauth_expires_at: string | null;
  bling_company_id?: string | null;
  default_deposit_id?: number | null;
  default_deposit_name?: string | null;
  stock_sync_enabled?: boolean;
  last_stock_sync_at?: string | null;
  last_stock_sync_error?: string | null;
};
export interface BlingDepositItem {
  id: number;
  descricao: string;
  padrao: boolean;
  situacao: number;
}
type BlingProductDetails = BlingProductItem & {
  midia?: {
    imagens?: {
      externas?: Array<{ link?: string }>;
      internas?: Array<{ link?: string; linkMiniatura?: string }>;
    };
  };
};

function getProductBrand(product?: BlingProductDetails) {
  const brand = product?.marca;
  const description = typeof brand === 'string' ? brand : brand?.descricao;
  return typeof description === 'string' && description.trim() ? description.trim() : null;
}
// This table is deliberately inaccessible to browser roles.
const db = () => supabaseAdmin as unknown as import('@supabase/supabase-js').SupabaseClient;
function config(storeId: string) {
  const platformCredentials = {
    clientId: process.env.BLING_CLIENT_ID || '',
    clientSecret: process.env.BLING_CLIENT_SECRET || '',
  };
  if (platformCredentials.clientId && platformCredentials.clientSecret) return platformCredentials;

  // Backwards compatibility while existing installations move to the single
  // Vendas 1:64 OAuth application.
  let stores: Record<string, { clientId: string; clientSecret: string }>;
  try { stores = JSON.parse(process.env.BLING_STORE_CREDENTIALS || '{}'); }
  catch { throw new Error('A integração precisa ser configurada pelo administrador.'); }
  const credentials = stores[storeId];
  if (!credentials?.clientId || !credentials?.clientSecret) throw new Error('A integração precisa ser configurada pelo administrador.');
  return credentials;
}
function collectConfiguredClientSecrets(): string[] {
  const secrets: string[] = [];
  if (process.env.BLING_CLIENT_SECRET) secrets.push(process.env.BLING_CLIENT_SECRET);
  if (process.env.BLING_WEBHOOK_SECRET) secrets.push(process.env.BLING_WEBHOOK_SECRET);
  try {
    const stores = JSON.parse(process.env.BLING_STORE_CREDENTIALS || '{}') as Record<string, { clientSecret?: string }>;
    for (const creds of Object.values(stores)) {
      if (creds?.clientSecret) secrets.push(creds.clientSecret);
    }
  } catch {
    /* ignore malformed legacy env */
  }
  return secrets;
}
function encryptionKey() {
  const key = Buffer.from(process.env.BLING_TOKEN_ENCRYPTION_KEY || '', 'base64');
  if (key.length !== 32) throw new Error('A integração precisa ser configurada pelo administrador.');
  return key;
}
function encrypt(storeId: string, tokens: Tokens) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(Buffer.from(storeId));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(tokens), 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), ciphertext].map(b => b.toString('base64')).join('.');
}
function decrypt(storeId: string, payload: string): Tokens {
  const [iv, tag, data] = payload.split('.').map(s => Buffer.from(s, 'base64'));
  const cipher = createDecipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(Buffer.from(storeId)); cipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([cipher.update(data), cipher.final()]).toString('utf8'));
}
async function connection(storeId: string): Promise<Connection | null> {
  const full = await db()
    .from('bling_connections')
    .select('store_id, encrypted_tokens, oauth_state, oauth_expires_at, bling_company_id, default_deposit_id, default_deposit_name, stock_sync_enabled, last_stock_sync_at, last_stock_sync_error')
    .eq('store_id', storeId)
    .maybeSingle();

  if (!full.error) return full.data;
  if (full.error.code === 'PGRST204' || full.error.code === '42703') {
    const basic = await db()
      .from('bling_connections')
      .select('store_id, encrypted_tokens, oauth_state, oauth_expires_at')
      .eq('store_id', storeId)
      .maybeSingle();
    if (basic.error) throw new Error('Não foi possível consultar a conexão da loja.');
    return basic.data;
  }
  throw new Error('Não foi possível consultar a conexão da loja.');
}
async function exchange(storeId: string, params: Record<string, string>): Promise<Tokens> {
  const creds = config(storeId);
  const response = await fetch('https://www.bling.com.br/Api/v3/oauth/token', {
    method: 'POST', signal: AbortSignal.timeout(15000),
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64')}`,
      'enable-jwt': '1',
    },
    body: new URLSearchParams(params),
  });
  if (!response.ok) throw new Error('Não foi possível autorizar o Bling. Reconecte a conta.');
  const tokens = await response.json() as Tokens;
  if (!tokens.access_token || !tokens.refresh_token) throw new Error('O Bling não retornou uma autorização válida.');
  return tokens;
}
export async function getConnectionStatus(storeId: string) {
  const row = await connection(storeId);
  let configured = false;
  try { config(storeId); encryptionKey(); configured = true; } catch { /* status only */ }

  let linkedProductsCount = 0;
  if (configured && row?.encrypted_tokens) {
    const countRes = await db()
      .from('products')
      .select('id', { count: 'exact', head: true })
      .eq('store_id', storeId)
      .not('bling_product_id', 'is', null);
    if (!countRes.error && typeof countRes.count === 'number') {
      linkedProductsCount = countRes.count;
    }
  }

  return {
    connected: configured && !!row?.encrypted_tokens,
    configured,
    stockSyncEnabled: row?.stock_sync_enabled !== false,
    defaultDepositId: row?.default_deposit_id ?? null,
    defaultDepositName: row?.default_deposit_name ?? null,
    lastStockSyncAt: row?.last_stock_sync_at ?? null,
    lastStockSyncError: row?.last_stock_sync_error ?? null,
    linkedProductsCount,
  };
}
export async function beginConnection(storeId: string) {
  const creds = config(storeId); encryptionKey();
  const state = randomBytes(32).toString('hex');
  const { error } = await db().from('bling_connections').upsert({ store_id: storeId, oauth_state: state, oauth_expires_at: new Date(Date.now() + 600000).toISOString() }, { onConflict: 'store_id' });
  if (error) throw new Error('Não foi possível iniciar a autorização.');
  const url = new URL('https://www.bling.com.br/Api/v3/oauth/authorize');
  url.search = new URLSearchParams({ response_type: 'code', client_id: creds.clientId, state }).toString();
  return { url: url.toString() };
}
export async function finishConnection(callbackUrl: string) {
  const url = new URL(callbackUrl);
  const code = url.searchParams.get('code'); const state = url.searchParams.get('state');
  if (url.searchParams.get('error')) throw new Error('A autorização foi cancelada ou recusada no Bling.');
  if (!code || !state) throw new Error('O Bling não retornou uma autorização válida.');
  // Consume state atomically so a callback cannot be replayed.
  const { data, error } = await db().from('bling_connections').update({ oauth_state: null, oauth_expires_at: null })
    .eq('oauth_state', state).gt('oauth_expires_at', new Date().toISOString()).select('store_id').maybeSingle();
  if (error || !data) throw new Error('A autorização expirou. Abra uma nova autorização no Bling.');
  const storeId = data.store_id as string;
  const tokens = await exchange(storeId, { grant_type: 'authorization_code', code });
  const saved = await db().from('bling_connections').update({ encrypted_tokens: encrypt(storeId, tokens), updated_at: new Date().toISOString() }).eq('store_id', storeId);
  if (saved.error) throw new Error('Não foi possível salvar a conexão. Autorize novamente.');
  return { connected: true, storeId };
}
export async function disconnectConnection(storeId: string) {
  const { error } = await db().from('bling_connections').update({
    encrypted_tokens: null,
    oauth_state: null,
    oauth_expires_at: null,
    refresh_lock_until: null,
    updated_at: new Date().toISOString(),
  }).eq('store_id', storeId);
  if (error) throw new Error('Não foi possível desconectar a conta do Bling.');
  return { disconnected: true };
}

async function authorizedBlingRequest(
  storeId: string,
  path: string,
  init?: { method?: 'GET' | 'POST'; body?: unknown },
) {
  const row = await connection(storeId);
  if (!row?.encrypted_tokens) throw new Error('Conecte sua conta do Bling para sincronizar.');
  let tokens = decrypt(storeId, row.encrypted_tokens);
  const method = init?.method || 'GET';
  const serializedBody = init?.body !== undefined ? JSON.stringify(init.body) : undefined;
  const request = (token: string) =>
    fetch(`https://api.bling.com.br/Api/v3/${path}`, {
      method,
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'enable-jwt': '1',
        ...(serializedBody ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(serializedBody ? { body: serializedBody } : {}),
    });
  let response = await request(tokens.access_token);
  if (response.status === 401) {
    const now = new Date().toISOString();
    const lock = await db().from('bling_connections').update({ refresh_lock_until: new Date(Date.now() + 45000).toISOString() })
      .eq('store_id', storeId).or(`refresh_lock_until.is.null,refresh_lock_until.lt.${now}`).select('store_id').maybeSingle();
    if (lock.error || !lock.data) throw new Error('A conexão está sendo atualizada. Tente novamente em instantes.');
    try {
      // Another request may have renewed the token before we acquired the lease.
      const latest = await connection(storeId);
      if (latest?.encrypted_tokens !== row.encrypted_tokens && latest?.encrypted_tokens) {
        tokens = decrypt(storeId, latest.encrypted_tokens);
      } else {
        tokens = await exchange(storeId, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token });
        const saved = await db().from('bling_connections').update({ encrypted_tokens: encrypt(storeId, tokens), updated_at: now }).eq('store_id', storeId);
        if (saved.error) throw new Error('Não foi possível salvar a renovação da conexão.');
      }
      response = await request(tokens.access_token);
    } finally { await db().from('bling_connections').update({ refresh_lock_until: null }).eq('store_id', storeId); }
  }
  return response;
}

function safeHttpsUrl(value: unknown) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

const MAX_BLING_IMAGE_BYTES = 4 * 1024 * 1024;
const BLING_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

async function downloadInternalProductImage(value: unknown) {
  const imageUrl = safeHttpsUrl(value);
  if (!imageUrl) return null;

  const url = new URL(imageUrl);
  if (url.hostname !== 'orgbling.s3.amazonaws.com') return null;

  const response = await fetch(url, {
    method: 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
    headers: { Accept: 'image/jpeg,image/png,image/webp' },
  });
  if (!response.ok) throw new Error('A imagem original do Bling não pôde ser baixada.');

  const contentType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() || '';
  if (!BLING_IMAGE_TYPES.has(contentType)) throw new Error('O Bling retornou uma imagem em formato incompatível.');

  const declaredSize = Number(response.headers.get('content-length') || 0);
  if (declaredSize > MAX_BLING_IMAGE_BYTES) throw new Error('A imagem original do Bling excede 4 MB.');

  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_BLING_IMAGE_BYTES) {
    throw new Error('A imagem original do Bling está vazia ou excede 4 MB.');
  }

  return {
    imageData: Buffer.from(bytes).toString('base64'),
    contentType,
  };
}

export async function loadProducts(storeId: string, page: number) {
  const response = await authorizedBlingRequest(storeId, `produtos?limite=100&pagina=${page}`);
  if (!response.ok) throw new Error(response.status === 429 ? 'O Bling limitou as consultas. Tente novamente em instantes.' : 'Não foi possível carregar os produtos do Bling.');
  const payload = await response.json();
  const products = (payload.data ?? []) as BlingProductItem[];
  return { products, hasMore: products.length === 100 };
}

export async function loadProductImage(storeId: string, productId: number, fallbackUrl?: string) {
  const response = await authorizedBlingRequest(storeId, `produtos/${productId}`);
  if (!response.ok) {
    throw new Error(response.status === 429
      ? 'O Bling limitou as consultas. Tente novamente em instantes.'
      : 'Não foi possível consultar a imagem original do produto.');
  }

  const payload = await response.json() as { data?: BlingProductDetails };
  const product = payload.data;
  const brandName = getProductBrand(product);
  const externalImage = product?.midia?.imagens?.externas
    ?.map((image) => safeHttpsUrl(image.link))
    .find(Boolean);

  if (externalImage) return {
    imageUrl: externalImage,
    imageQuality: 'original' as const,
    imageData: null,
    contentType: null,
    brandName,
  };

  const internalImage = product?.midia?.imagens?.internas
    ?.map((image) => image.link)
    .find(Boolean);
  if (internalImage) {
    const downloaded = await downloadInternalProductImage(internalImage);
    if (downloaded) {
      return {
        imageUrl: null,
        imageQuality: 'original' as const,
        brandName,
        ...downloaded,
      };
    }
  }

  const thumbnail = safeHttpsUrl(product?.imagemURL)
    || product?.midia?.imagens?.internas?.map((image) => safeHttpsUrl(image.linkMiniatura)).find(Boolean)
    || safeHttpsUrl(fallbackUrl);

  return {
    imageUrl: thumbnail || null,
    imageQuality: thumbnail ? 'thumbnail' as const : 'missing' as const,
    imageData: null,
    contentType: null,
    brandName,
  };
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function loadBlingDeposits(storeId: string): Promise<BlingDepositItem[]> {
  const response = await authorizedBlingRequest(storeId, 'depositos?limite=100');
  if (!response.ok) {
    throw new Error(
      response.status === 429
        ? 'O Bling limitou as consultas. Tente novamente em instantes.'
        : 'Não foi possível consultar os depósitos do Bling. Verifique se o escopo de Depósitos/Estoques está autorizado.',
    );
  }
  const payload = await response.json() as { data?: Array<Record<string, any>> };
  return (payload.data ?? [])
    .map((d) => ({
      id: Number(d.id),
      descricao: String(d.descricao || `Depósito #${d.id}`),
      padrao: Boolean(d.padrao),
      situacao: Number(d.situacao ?? 1),
    }))
    .filter((d) => Number.isFinite(d.id) && d.id > 0);
}

export async function ensureDefaultDeposit(storeId: string): Promise<number> {
  const conn = await connection(storeId);
  if (conn?.default_deposit_id && conn.default_deposit_id > 0) {
    return conn.default_deposit_id;
  }

  const deposits = await loadBlingDeposits(storeId);
  const chosen = deposits.find((d) => d.padrao && d.situacao === 1)
    || deposits.find((d) => d.situacao === 1)
    || deposits[0];
  if (!chosen) {
    throw new Error('Nenhum depósito ativo encontrado na conta do Bling.');
  }

  await db()
    .from('bling_connections')
    .update({
      default_deposit_id: chosen.id,
      default_deposit_name: chosen.descricao,
      updated_at: new Date().toISOString(),
    })
    .eq('store_id', storeId);

  return chosen.id;
}

export async function saveBlingSyncSettings(
  storeId: string,
  input: {
    stockSyncEnabled?: boolean;
    defaultDepositId?: number | null;
    defaultDepositName?: string | null;
  },
) {
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof input.stockSyncEnabled === 'boolean') {
    patch.stock_sync_enabled = input.stockSyncEnabled;
  }
  if (input.defaultDepositId !== undefined) {
    patch.default_deposit_id = input.defaultDepositId;
  }
  if (input.defaultDepositName !== undefined) {
    patch.default_deposit_name = input.defaultDepositName;
  }

  const { error } = await db().from('bling_connections').update(patch).eq('store_id', storeId);
  if (error) throw new Error('Não foi possível salvar as configurações de sincronização do Bling.');
  return { saved: true };
}

async function resolveBlingProductIdBySku(storeId: string, sku: string): Promise<number | null> {
  const cleanSku = sku.trim();
  if (!cleanSku) return null;
  const response = await authorizedBlingRequest(storeId, `produtos?codigos[]=${encodeURIComponent(cleanSku)}&limite=10`);
  if (!response.ok) return null;
  const payload = await response.json() as { data?: BlingProductItem[] };
  const exact = (payload.data ?? []).find(
    (item) => typeof item.codigo === 'string' && item.codigo.trim().toLowerCase() === cleanSku.toLowerCase(),
  );
  return exact?.id ?? null;
}

export async function linkExistingBlingProductsBySku(storeId: string) {
  const { data: unlinked, error } = await db()
    .from('products')
    .select('id, sku')
    .eq('store_id', storeId)
    .is('bling_product_id', null)
    .not('sku', 'is', null);

  if (error) throw new Error('Não foi possível consultar os produtos da loja para vincular ao Bling.');

  const candidates = (unlinked ?? []).filter((p: any) => typeof p.sku === 'string' && p.sku.trim().length > 0);
  if (candidates.length === 0) {
    return { linkedCount: 0, unmatchedCount: 0 };
  }

  const skuToBlingId = new Map<string, number>();
  for (let page = 1; page <= 10; page += 1) {
    const { products, hasMore } = await loadProducts(storeId, page);
    for (const item of products) {
      if (typeof item.codigo === 'string' && item.codigo.trim()) {
        const key = item.codigo.trim().toLowerCase();
        if (!skuToBlingId.has(key)) skuToBlingId.set(key, item.id);
      }
    }
    if (!hasMore) break;
  }

  let linkedCount = 0;
  for (const prod of candidates) {
    const blingId = skuToBlingId.get(String(prod.sku).trim().toLowerCase());
    if (!blingId) continue;
    const { error: updateErr } = await db()
      .from('products')
      .update({ bling_product_id: blingId })
      .eq('id', prod.id)
      .eq('store_id', storeId);
    if (!updateErr) linkedCount += 1;
  }

  return { linkedCount, unmatchedCount: candidates.length - linkedCount };
}

export async function reconcileOrdersStockWithBling(rawOrderIds: string[]) {
  const orderIds = Array.from(new Set(rawOrderIds.filter((id) => UUID_REGEX.test(id))));
  if (orderIds.length === 0) return { processed: 0 };

  const [{ data: orderRows }, { data: existingEvents }] = await Promise.all([
    db()
      .from('orders')
      .select('id, store_id, product_id, payment_status, delivery_status')
      .in('id', orderIds),
    db()
      .from('bling_stock_sync_events')
      .select('order_id, store_id, product_id, bling_product_id, operation, status')
      .in('order_id', orderIds)
      .eq('source', 'vendas164_order'),
  ]);

  const orderById = new Map<string, { id: string; store_id: string; product_id: string; payment_status: string; delivery_status: string }>(
    (orderRows ?? []).map((o: any) => [o.id, o]),
  );
  const eventsByOrderId = new Map<string, Array<{ store_id: string; product_id: string | null; bling_product_id: number; operation: string; status: string }>>();
  for (const ev of existingEvents ?? []) {
    const list = eventsByOrderId.get(ev.order_id) ?? [];
    list.push(ev);
    eventsByOrderId.set(ev.order_id, list);
  }

  const productIds = Array.from(
    new Set([
      ...(orderRows ?? []).map((o: any) => o.product_id),
      ...(existingEvents ?? []).map((e: any) => e.product_id),
    ].filter(Boolean)),
  ) as string[];

  const productById = new Map<string, { id: string; store_id: string; sku: string | null; bling_product_id: number | null }>();
  if (productIds.length > 0) {
    const { data: prods } = await db()
      .from('products')
      .select('id, store_id, sku, bling_product_id')
      .in('id', productIds);
    for (const p of prods ?? []) {
      productById.set(p.id, p);
    }
  }

  const storeIds = Array.from(
    new Set([
      ...(orderRows ?? []).map((o: any) => o.store_id),
      ...(existingEvents ?? []).map((e: any) => e.store_id),
    ].filter(Boolean)),
  ) as string[];

  const connByStore = new Map<string, Connection>();
  for (const storeId of storeIds) {
    const conn = await connection(storeId);
    if (conn?.encrypted_tokens && conn.stock_sync_enabled !== false) {
      connByStore.set(storeId, conn);
    }
  }

  if (connByStore.size === 0) return { processed: 0 };

  type SyncTaskGroup = {
    storeId: string;
    productId: string | null;
    blingProductId: number;
    operation: 'S' | 'E';
    orderIds: string[];
  };
  const groups = new Map<string, SyncTaskGroup>();

  for (const orderId of orderIds) {
    const order = orderById.get(orderId) ?? null;
    const history = eventsByOrderId.get(orderId) ?? [];
    const action = computeOrderBlingSyncAction(order, history);
    if (!action) continue;

    const storeId = order?.store_id ?? history[0]?.store_id;
    if (!storeId || !connByStore.has(storeId)) continue;

    const productId = order?.product_id ?? history[0]?.product_id ?? null;
    let blingProductId = (productId ? productById.get(productId)?.bling_product_id : null)
      ?? history[0]?.bling_product_id
      ?? null;

    if (!blingProductId && productId) {
      const prod = productById.get(productId);
      if (prod?.sku) {
        const matched = await resolveBlingProductIdBySku(storeId, prod.sku).catch(() => null);
        if (matched) {
          blingProductId = matched;
          prod.bling_product_id = matched;
          await db().from('products').update({ bling_product_id: matched }).eq('id', productId);
        }
      }
    }

    if (!blingProductId) continue;

    const groupKey = `${storeId}:${blingProductId}:${action}`;
    const existingGroup = groups.get(groupKey);
    if (existingGroup) {
      existingGroup.orderIds.push(orderId);
    } else {
      groups.set(groupKey, {
        storeId,
        productId,
        blingProductId,
        operation: action,
        orderIds: [orderId],
      });
    }
  }

  let processed = 0;

  for (const group of groups.values()) {
    const acquiredOrderIds: string[] = [];
    for (const orderId of group.orderIds) {
      const { error: insertErr } = await db()
        .from('bling_stock_sync_events')
        .insert({
          store_id: group.storeId,
          product_id: group.productId,
          bling_product_id: group.blingProductId,
          order_id: orderId,
          source: 'vendas164_order',
          operation: group.operation,
          quantity: 1,
          status: 'pending',
        });
      if (!insertErr) {
        acquiredOrderIds.push(orderId);
      }
    }

    if (acquiredOrderIds.length === 0) continue;

    const nowIso = new Date().toISOString();
    try {
      const depositId = await ensureDefaultDeposit(group.storeId);
      const obsLabel = group.operation === 'S'
        ? `Reserva Vendas 1:64 (${acquiredOrderIds.length} un.)`
        : `Estorno cancelamento Vendas 1:64 (${acquiredOrderIds.length} un.)`;

      const response = await authorizedBlingRequest(group.storeId, 'estoques', {
        method: 'POST',
        body: {
          produto: { id: group.blingProductId },
          deposito: { id: depositId },
          operacao: group.operation,
          quantidade: acquiredOrderIds.length,
          observacoes: obsLabel,
        },
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        throw new Error(`HTTP ${response.status}: ${errBody.slice(0, 180) || 'Falha ao atualizar estoque no Bling.'}`);
      }

      await Promise.all([
        db()
          .from('bling_stock_sync_events')
          .update({ status: 'sent', updated_at: nowIso })
          .in('order_id', acquiredOrderIds)
          .eq('status', 'pending'),
        db()
          .from('bling_connections')
          .update({ last_stock_sync_at: nowIso, last_stock_sync_error: null })
          .eq('store_id', group.storeId),
      ]);
      processed += acquiredOrderIds.length;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro desconhecido ao sincronizar com o Bling.';
      await Promise.all([
        db()
          .from('bling_stock_sync_events')
          .update({ status: 'failed', error_message: message.slice(0, 300), updated_at: nowIso })
          .in('order_id', acquiredOrderIds)
          .eq('status', 'pending'),
        db()
          .from('bling_connections')
          .update({ last_stock_sync_error: message.slice(0, 300) })
          .eq('store_id', group.storeId),
      ]);
    }
  }

  return { processed };
}

export async function syncStoreStockFromBling(
  storeId: string,
  options: { linkBySku?: boolean; retryFailedOutbound?: boolean } = {},
) {
  const conn = await connection(storeId);
  if (!conn?.encrypted_tokens) {
    throw new Error('Conecte sua conta do Bling para sincronizar o estoque.');
  }

  let linkedCount = 0;
  if (options.linkBySku !== false) {
    const linkResult = await linkExistingBlingProductsBySku(storeId);
    linkedCount = linkResult.linkedCount;
  }

  let retriedOrdersCount = 0;
  if (options.retryFailedOutbound) {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: failedRows } = await db()
      .from('bling_stock_sync_events')
      .select('order_id')
      .eq('store_id', storeId)
      .eq('source', 'vendas164_order')
      .eq('status', 'failed')
      .gte('created_at', since)
      .not('order_id', 'is', null)
      .limit(100);
    const failedOrderIds = (failedRows ?? []).map((r: any) => r.order_id).filter(Boolean);
    if (failedOrderIds.length > 0) {
      const retryRes = await reconcileOrdersStockWithBling(failedOrderIds);
      retriedOrdersCount = retryRes.processed;
    }
  }

  const { data: linkedProducts, error: prodsErr } = await db()
    .from('products')
    .select('id, stock, initial_stock, bling_product_id')
    .eq('store_id', storeId)
    .not('bling_product_id', 'is', null);

  if (prodsErr) throw new Error('Não foi possível consultar os produtos vinculados ao Bling.');

  const productsList = (linkedProducts ?? []) as Array<{
    id: string;
    stock: number;
    initial_stock?: number | null;
    bling_product_id: number;
  }>;
  if (productsList.length === 0) {
    return { linkedCount, checkedCount: 0, updatedCount: 0, retriedOrdersCount };
  }

  const pendingSince = new Date(Date.now() - 30 * 1000).toISOString();
  const { data: pendingOutbound } = await db()
    .from('bling_stock_sync_events')
    .select('bling_product_id')
    .eq('store_id', storeId)
    .eq('source', 'vendas164_order')
    .eq('status', 'pending')
    .gte('created_at', pendingSince);
  const inFlightBlingIds = new Set((pendingOutbound ?? []).map((r: any) => Number(r.bling_product_id)));

  const depositId = conn.default_deposit_id ?? null;
  const blingStockByProductId = new Map<number, number>();
  const uniqueBlingIds = Array.from(new Set(productsList.map((p) => Number(p.bling_product_id))));

  for (let offset = 0; offset < uniqueBlingIds.length; offset += 50) {
    const chunk = uniqueBlingIds.slice(offset, offset + 50);
    const params = new URLSearchParams();
    for (const id of chunk) params.append('idsProdutos[]', String(id));
    if (depositId) params.append('depositos[]', String(depositId));

    const response = await authorizedBlingRequest(storeId, `estoques/saldos?${params.toString()}`);
    if (!response.ok) {
      throw new Error(
        response.status === 429
          ? 'O Bling limitou as consultas. Tente novamente em instantes.'
          : 'Não foi possível consultar os saldos de estoque no Bling.',
      );
    }

    const payload = await response.json() as { data?: unknown[] };
    for (const row of payload.data ?? []) {
      const parsed = extractBlingBalanceRowStock(row, depositId);
      if (parsed) {
        blingStockByProductId.set(parsed.blingProductId, parsed.stock);
      }
    }
  }

  let updatedCount = 0;
  const nowIso = new Date().toISOString();

  for (const product of productsList) {
    const blingId = Number(product.bling_product_id);
    if (inFlightBlingIds.has(blingId)) continue;
    const targetStock = blingStockByProductId.get(blingId);
    if (targetStock === undefined || targetStock === product.stock) continue;

    const { error: updErr } = await updateProductStockFromBling(
      storeId,
      product.id,
      product.stock,
      product.initial_stock,
      targetStock,
    );

    if (!updErr) {
      updatedCount += 1;
      await db().from('bling_stock_sync_events').insert({
        store_id: storeId,
        product_id: product.id,
        bling_product_id: blingId,
        source: 'bling_manual_sync',
        operation: 'B',
        quantity: 0,
        resulting_stock: targetStock,
        status: 'applied',
      });
    }
  }

  await db()
    .from('bling_connections')
    .update({ last_stock_sync_at: nowIso, last_stock_sync_error: null })
    .eq('store_id', storeId);

  return {
    linkedCount,
    checkedCount: productsList.length,
    updatedCount,
    retriedOrdersCount,
  };
}

async function updateProductStockFromBling(
  storeId: string,
  productId: string,
  currentStock: number,
  currentInitialStock: number | null | undefined,
  targetStock: number,
) {
  const newInitial = Math.max(Number(currentInitialStock ?? currentStock ?? 0), targetStock);
  const res = await db()
    .from('products')
    .update({ stock: targetStock, initial_stock: newInitial })
    .eq('id', productId)
    .eq('store_id', storeId);

  if (res.error && (res.error.code === 'PGRST204' || res.error.code === '42703')) {
    return db()
      .from('products')
      .update({ stock: targetStock })
      .eq('id', productId)
      .eq('store_id', storeId);
  }
  return res;
}

export async function fetchSingleProductStockFromBling(
  storeId: string,
  blingProductId: number,
  depositId?: number | null,
): Promise<number | null> {
  const params = new URLSearchParams();
  params.append('idsProdutos[]', String(blingProductId));
  if (depositId) params.append('depositos[]', String(depositId));

  const response = await authorizedBlingRequest(storeId, `estoques/saldos?${params.toString()}`);
  if (!response.ok) return null;

  const payload = (await response.json()) as { data?: unknown[] };
  for (const row of payload.data ?? []) {
    const parsed = extractBlingBalanceRowStock(row, depositId);
    if (parsed && parsed.blingProductId === blingProductId) {
      return parsed.stock;
    }
  }
  return null;
}

export async function syncManualProductStockWithBling(
  storeId: string,
  productId: string,
  newStock: number,
  delta?: number,
) {
  const conn = await connection(storeId);
  if (!conn?.encrypted_tokens || conn.stock_sync_enabled === false) {
    return { synced: false };
  }

  const { data: prod, error: prodErr } = await db()
    .from('products')
    .select('id, store_id, sku, bling_product_id')
    .eq('id', productId)
    .eq('store_id', storeId)
    .maybeSingle();

  if (prodErr || !prod) return { synced: false };

  let blingProductId = prod.bling_product_id ? Number(prod.bling_product_id) : null;
  if (!blingProductId && prod.sku) {
    blingProductId = await resolveBlingProductIdBySku(storeId, prod.sku).catch(() => null);
    if (blingProductId) {
      await db()
        .from('products')
        .update({ bling_product_id: blingProductId })
        .eq('id', prod.id)
        .eq('store_id', storeId);
    }
  }

  if (!blingProductId) return { synced: false };

  const clampedStock = Math.max(0, Math.floor(newStock));
  const hasDelta = typeof delta === 'number' && Number.isFinite(delta) && delta !== 0;
  const operation: 'E' | 'S' | 'B' = hasDelta ? (delta! > 0 ? 'E' : 'S') : 'B';
  const quantity = hasDelta ? Math.abs(Math.trunc(delta!)) : clampedStock;
  const observacoes = hasDelta
    ? delta! > 0
      ? `Entrada manual (+${quantity}) via Vendas 1:64`
      : `Saída manual (-${quantity}) via Vendas 1:64`
    : 'Ajuste de estoque via Vendas 1:64';

  const nowIso = new Date().toISOString();
  const { data: insertedEvent } = await db()
    .from('bling_stock_sync_events')
    .insert({
      store_id: storeId,
      product_id: prod.id,
      bling_product_id: blingProductId,
      order_id: null,
      source: 'vendas164_order',
      operation,
      quantity,
      resulting_stock: clampedStock,
      status: 'pending',
    })
    .select('id')
    .maybeSingle();

  const eventRowId = insertedEvent?.id as string | undefined;

  try {
    const depositId = await ensureDefaultDeposit(storeId);
    const response = await authorizedBlingRequest(storeId, 'estoques', {
      method: 'POST',
      body: {
        produto: { id: blingProductId },
        deposito: { id: depositId },
        operacao: operation,
        quantidade: quantity,
        observacoes,
      },
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      throw new Error(`HTTP ${response.status}: ${errBody.slice(0, 180) || 'Falha ao atualizar estoque no Bling.'}`);
    }

    const doneIso = new Date().toISOString();
    await Promise.all([
      eventRowId
        ? db()
            .from('bling_stock_sync_events')
            .update({ status: 'sent', updated_at: doneIso })
            .eq('id', eventRowId)
        : Promise.resolve(),
      db()
        .from('bling_connections')
        .update({ last_stock_sync_at: doneIso, last_stock_sync_error: null })
        .eq('store_id', storeId),
    ]);
    return { synced: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro desconhecido ao enviar ajuste de estoque ao Bling.';
    await Promise.all([
      eventRowId
        ? db()
            .from('bling_stock_sync_events')
            .update({ status: 'failed', error_message: message.slice(0, 300), updated_at: nowIso })
            .eq('id', eventRowId)
        : Promise.resolve(),
      db()
        .from('bling_connections')
        .update({ last_stock_sync_error: message.slice(0, 300) })
        .eq('store_id', storeId),
    ]);
    return { synced: false, error: message };
  }
}

export async function processBlingStockWebhook(rawBody: string, signatureHeader: string | null) {
  const secrets = collectConfiguredClientSecrets();
  if (!verifyBlingWebhookSignature(rawBody, signatureHeader, secrets)) {
    throw new Error('Assinatura do webhook do Bling inválida.');
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    throw new Error('Payload JSON inválido.');
  }

  const parsed = parseBlingStockWebhook(payload);
  if (!parsed) {
    return { ok: true, ignored: true };
  }

  if (parsed.eventId) {
    const { data: existingEvent } = await db()
      .from('bling_stock_sync_events')
      .select('id')
      .eq('bling_event_id', parsed.eventId)
      .maybeSingle();
    if (existingEvent) {
      return { ok: true, deduplicated: true };
    }
  }

  let { data: matchedProducts } = await db()
    .from('products')
    .select('id, store_id, stock, initial_stock, bling_product_id')
    .eq('bling_product_id', parsed.blingProductId);

  if ((!matchedProducts || matchedProducts.length === 0) && parsed.sku) {
    const { data: skuMatches } = await db()
      .from('products')
      .select('id, store_id, stock, initial_stock, bling_product_id, sku')
      .ilike('sku', parsed.sku);
    if (skuMatches && skuMatches.length > 0) {
      matchedProducts = skuMatches;
    }
  }

  if (!matchedProducts || matchedProducts.length === 0) {
    return { ok: true, ignored: true, reason: 'product_not_linked' };
  }

  const storeIds = Array.from(new Set(matchedProducts.map((p: any) => p.store_id as string)));
  const { data: conns } = await db()
    .from('bling_connections')
    .select('store_id, encrypted_tokens, bling_company_id, default_deposit_id, stock_sync_enabled')
    .in('store_id', storeIds);

  const connByStore = new Map<string, Partial<Connection>>();
  for (const c of conns ?? []) {
    if (!c.encrypted_tokens || c.stock_sync_enabled === false) continue;
    if (parsed.companyId && c.bling_company_id && c.bling_company_id !== parsed.companyId) continue;
    connByStore.set(c.store_id, c);
  }

  const nowIso = new Date().toISOString();
  const pendingSince = new Date(Date.now() - 30 * 1000).toISOString();
  let updatedCount = 0;

  for (const prod of matchedProducts as Array<{
    id: string;
    store_id: string;
    stock: number;
    initial_stock?: number | null;
    bling_product_id: number | null;
  }>) {
    const conn = connByStore.get(prod.store_id);
    if (!conn) continue;

    if (parsed.companyId && !conn.bling_company_id) {
      await db()
        .from('bling_connections')
        .update({ bling_company_id: parsed.companyId })
        .eq('store_id', prod.store_id);
    }

    if (!prod.bling_product_id) {
      await db()
        .from('products')
        .update({ bling_product_id: parsed.blingProductId })
        .eq('id', prod.id);
    }

    const { data: activeOutbound } = await db()
      .from('bling_stock_sync_events')
      .select('id')
      .eq('store_id', prod.store_id)
      .eq('bling_product_id', parsed.blingProductId)
      .eq('source', 'vendas164_order')
      .eq('status', 'pending')
      .gte('created_at', pendingSince)
      .limit(1);

    if (activeOutbound && activeOutbound.length > 0) {
      continue;
    }

    let newStock = resolveDepositStock(parsed, conn.default_deposit_id);
    const missingDepositMatch =
      parsed.eventType.toLowerCase().includes('created') &&
      Boolean(conn.default_deposit_id) &&
      !parsed.depositBalances.some((entry) => entry.depositId === conn.default_deposit_id);

    if (newStock === null || missingDepositMatch) {
      const freshStock = await fetchSingleProductStockFromBling(
        prod.store_id,
        parsed.blingProductId,
        conn.default_deposit_id,
      ).catch(() => null);
      if (freshStock !== null) {
        newStock = freshStock;
      }
    }

    if (newStock === null) continue;

    if (newStock !== prod.stock) {
      const { error: updErr } = await updateProductStockFromBling(
        prod.store_id,
        prod.id,
        prod.stock,
        prod.initial_stock,
        newStock,
      );
      if (!updErr) updatedCount += 1;
    }

    await Promise.all([
      db().from('bling_stock_sync_events').insert({
        store_id: prod.store_id,
        product_id: prod.id,
        bling_product_id: parsed.blingProductId,
        source: 'bling_webhook',
        operation: 'B',
        quantity: 0,
        resulting_stock: newStock,
        bling_event_id: parsed.eventId,
        status: 'applied',
      }),
      db()
        .from('bling_connections')
        .update({ last_stock_sync_at: nowIso, last_stock_sync_error: null })
        .eq('store_id', prod.store_id),
    ]);
  }

  return { ok: true, updatedCount };
}

export async function syncAllConnectedStoresFromBling() {
  const { data: conns, error } = await db()
    .from('bling_connections')
    .select('store_id')
    .not('encrypted_tokens', 'is', null)
    .eq('stock_sync_enabled', true);

  if (error) throw new Error('Não foi possível listar lojas conectadas ao Bling.');

  const results: Array<{ storeId: string; updatedCount?: number; error?: string }> = [];
  for (const row of conns ?? []) {
    const storeId = row.store_id as string;
    try {
      const res = await syncStoreStockFromBling(storeId, { linkBySku: false, retryFailedOutbound: true });
      results.push({ storeId, updatedCount: res.updatedCount });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro desconhecido';
      await db()
        .from('bling_connections')
        .update({ last_stock_sync_error: message.slice(0, 300) })
        .eq('store_id', storeId);
      results.push({ storeId, error: message });
    }
  }

  return { storesProcessed: results.length, results };
}
