import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

export interface BlingProductItem {
  id: number;
  nome: string;
  codigo?: string;
  preco: number;
  estoque?: { saldoVirtualTotal?: number };
  imagemURL?: string;
  descricaoCurta?: string;
  marca?: { id?: number; descricao?: string } | string;
}

const storeSchema = z.object({ storeId: z.string().uuid() });

async function assertOwner(supabase: import('@supabase/supabase-js').SupabaseClient, userId: string, storeId: string) {
  const { data, error } = await supabase.from('stores').select('id').eq('id', storeId).eq('owner_id', userId).maybeSingle();
  if (error || !data) throw new Error('Você não tem permissão para gerenciar esta integração.');
}

export const blingStatusServer = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => storeSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertOwner(context.supabase, context.userId, data.storeId);
    return (await import('./bling.server')).getConnectionStatus(data.storeId);
  });

export const beginBlingConnectionServer = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => storeSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertOwner(context.supabase, context.userId, data.storeId);
    return (await import('./bling.server')).beginConnection(data.storeId);
  });

export const disconnectBlingServer = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => storeSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertOwner(context.supabase, context.userId, data.storeId);
    return (await import('./bling.server')).disconnectConnection(data.storeId);
  });

export const fetchBlingProductsServer = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => storeSchema.extend({ page: z.number().int().min(1).max(10000).default(1) }).parse(data))
  .handler(async ({ data, context }) => {
    await assertOwner(context.supabase, context.userId, data.storeId);
    return (await import('./bling.server')).loadProducts(data.storeId, data.page);
  });

export const fetchBlingProductImageServer = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => storeSchema.extend({
    productId: z.number().int().positive(),
    fallbackUrl: z.string().url().max(4096).optional(),
  }).parse(data))
  .handler(async ({ data, context }) => {
    await assertOwner(context.supabase, context.userId, data.storeId);
    return (await import('./bling.server')).loadProductImage(data.storeId, data.productId, data.fallbackUrl);
  });

export const listBlingDepositsServer = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => storeSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertOwner(context.supabase, context.userId, data.storeId);
    return (await import('./bling.server')).loadBlingDeposits(data.storeId);
  });

export const saveBlingSyncSettingsServer = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => storeSchema.extend({
    stockSyncEnabled: z.boolean().optional(),
    defaultDepositId: z.number().int().positive().nullable().optional(),
    defaultDepositName: z.string().max(120).nullable().optional(),
  }).parse(data))
  .handler(async ({ data, context }) => {
    await assertOwner(context.supabase, context.userId, data.storeId);
    return (await import('./bling.server')).saveBlingSyncSettings(data.storeId, {
      stockSyncEnabled: data.stockSyncEnabled,
      defaultDepositId: data.defaultDepositId,
      defaultDepositName: data.defaultDepositName,
    });
  });

export const syncBlingStoreStockServer = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => storeSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertOwner(context.supabase, context.userId, data.storeId);
    return (await import('./bling.server')).syncStoreStockFromBling(data.storeId, {
      linkBySku: true,
      retryFailedOutbound: true,
    });
  });

export const syncBlingOrdersStockServer = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({
    orderIds: z.array(z.string().uuid()).min(1).max(100),
  }).parse(data))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const admin = supabaseAdmin as unknown as import('@supabase/supabase-js').SupabaseClient;

    const { data: ownedStores } = await admin
      .from('stores')
      .select('id')
      .eq('owner_id', context.userId);
    const ownedStoreIds = new Set((ownedStores ?? []).map((s: any) => s.id as string));

    const [{ data: orders }, { data: syncHistory }] = await Promise.all([
      admin.from('orders').select('id, user_id, store_id').in('id', data.orderIds),
      admin
        .from('bling_stock_sync_events')
        .select('order_id, store_id')
        .in('order_id', data.orderIds)
        .eq('source', 'vendas164_order'),
    ]);

    const authorizedIds = new Set<string>();
    for (const order of orders ?? []) {
      if (order.user_id === context.userId || ownedStoreIds.has(order.store_id)) {
        authorizedIds.add(order.id);
      }
    }
    for (const ev of syncHistory ?? []) {
      if (ev.order_id && ownedStoreIds.has(ev.store_id)) {
        authorizedIds.add(ev.order_id);
      }
    }

    if (authorizedIds.size === 0) return { processed: 0 };
    return (await import('./bling.server')).reconcileOrdersStockWithBling(Array.from(authorizedIds));
  });

export const syncBlingManualStockServer = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => storeSchema.extend({
    productId: z.string().uuid(),
    newStock: z.number().int().min(0),
    delta: z.number().int().optional(),
  }).parse(data))
  .handler(async ({ data, context }) => {
    await assertOwner(context.supabase, context.userId, data.storeId);
    return (await import('./bling.server')).syncManualProductStockWithBling(
      data.storeId,
      data.productId,
      data.newStock,
      data.delta,
    );
  });
