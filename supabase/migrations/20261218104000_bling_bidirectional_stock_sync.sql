BEGIN;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS bling_product_id BIGINT;

CREATE INDEX IF NOT EXISTS idx_products_store_bling_product_id
  ON public.products (store_id, bling_product_id)
  WHERE bling_product_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_products_bling_product_id
  ON public.products (bling_product_id)
  WHERE bling_product_id IS NOT NULL;

ALTER TABLE public.bling_connections
  ADD COLUMN IF NOT EXISTS bling_company_id TEXT,
  ADD COLUMN IF NOT EXISTS default_deposit_id BIGINT,
  ADD COLUMN IF NOT EXISTS default_deposit_name TEXT,
  ADD COLUMN IF NOT EXISTS stock_sync_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS last_stock_sync_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_stock_sync_error TEXT;

CREATE TABLE IF NOT EXISTS public.bling_stock_sync_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  bling_product_id BIGINT NOT NULL,
  order_id UUID,
  source TEXT NOT NULL CHECK (source IN ('vendas164_order', 'bling_webhook', 'bling_manual_sync')),
  operation TEXT NOT NULL CHECK (operation IN ('S', 'E', 'B')),
  quantity INTEGER NOT NULL DEFAULT 1,
  resulting_stock INTEGER,
  bling_event_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'applied')),
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_bling_sync_pending_order
  ON public.bling_stock_sync_events (order_id)
  WHERE order_id IS NOT NULL AND status = 'pending';

CREATE UNIQUE INDEX IF NOT EXISTS idx_bling_sync_event_id
  ON public.bling_stock_sync_events (bling_event_id)
  WHERE bling_event_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_bling_sync_order_lookup
  ON public.bling_stock_sync_events (order_id, source, status)
  WHERE order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_bling_sync_recent_outbound
  ON public.bling_stock_sync_events (store_id, bling_product_id, created_at DESC)
  WHERE source = 'vendas164_order';

ALTER TABLE public.bling_stock_sync_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bling_stock_sync_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.bling_stock_sync_events TO service_role;

COMMIT;
