BEGIN;

-- 1. Store Fiscal Settings (per-store NF-e configuration & environment guardrails)
CREATE TABLE IF NOT EXISTS public.store_fiscal_settings (
  store_id UUID PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT false,
  cnpj TEXT NOT NULL DEFAULT '',
  razao_social TEXT NOT NULL DEFAULT '',
  nome_fantasia TEXT,
  inscricao_estadual TEXT NOT NULL DEFAULT '',
  inscricao_municipal TEXT,
  cnae TEXT,
  crt SMALLINT NOT NULL DEFAULT 1 CHECK (crt IN (1, 2, 3, 4)),
  cep TEXT NOT NULL DEFAULT '',
  logradouro TEXT NOT NULL DEFAULT '',
  numero TEXT NOT NULL DEFAULT '',
  complemento TEXT,
  bairro TEXT NOT NULL DEFAULT '',
  municipio TEXT NOT NULL DEFAULT '',
  codigo_municipio_ibge TEXT NOT NULL DEFAULT '',
  uf TEXT NOT NULL DEFAULT 'SC' CHECK (uf IN ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO')),
  telefone TEXT,
  environment TEXT NOT NULL DEFAULT 'homologacao' CHECK (environment IN ('homologacao', 'producao')),
  homologacao_tested_at TIMESTAMPTZ,
  production_confirmed_at TIMESTAMPTZ,
  nfe_series INTEGER NOT NULL DEFAULT 1 CHECK (nfe_series BETWEEN 1 AND 999),
  default_ncm TEXT NOT NULL DEFAULT '95030099',
  default_cfop_intra TEXT NOT NULL DEFAULT '5102',
  default_cfop_inter TEXT NOT NULL DEFAULT '6102',
  default_origem SMALLINT NOT NULL DEFAULT 0 CHECK (default_origem BETWEEN 0 AND 8),
  default_unidade TEXT NOT NULL DEFAULT 'UN',
  default_csosn TEXT NOT NULL DEFAULT '102',
  default_ibs_cbs_cst TEXT,
  default_ibs_cbs_cclasstrib TEXT,
  default_ibs_aliq NUMERIC(6,4),
  default_cbs_aliq NUMERIC(6,4),
  nat_op TEXT NOT NULL DEFAULT 'VENDA DE MERCADORIA',
  info_complementar TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT store_fiscal_prod_requires_homolog_and_confirm CHECK (
    environment <> 'producao' OR (homologacao_tested_at IS NOT NULL AND production_confirmed_at IS NOT NULL)
  )
);

ALTER TABLE public.store_fiscal_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.store_fiscal_settings FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.store_fiscal_settings TO authenticated, service_role;

DROP POLICY IF EXISTS "Store owner can select fiscal settings" ON public.store_fiscal_settings;
CREATE POLICY "Store owner can select fiscal settings" ON public.store_fiscal_settings
  FOR SELECT TO authenticated USING (public.is_store_owner(store_id));

DROP POLICY IF EXISTS "Store owner can insert fiscal settings" ON public.store_fiscal_settings;
CREATE POLICY "Store owner can insert fiscal settings" ON public.store_fiscal_settings
  FOR INSERT TO authenticated WITH CHECK (public.is_store_owner(store_id));

DROP POLICY IF EXISTS "Store owner can update fiscal settings" ON public.store_fiscal_settings;
CREATE POLICY "Store owner can update fiscal settings" ON public.store_fiscal_settings
  FOR UPDATE TO authenticated USING (public.is_store_owner(store_id)) WITH CHECK (public.is_store_owner(store_id));

DROP POLICY IF EXISTS "Store owner can delete fiscal settings" ON public.store_fiscal_settings;
CREATE POLICY "Store owner can delete fiscal settings" ON public.store_fiscal_settings
  FOR DELETE TO authenticated USING (public.is_store_owner(store_id));

CREATE OR REPLACE FUNCTION public.is_store_nfe_enabled(_store_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((SELECT enabled FROM public.store_fiscal_settings WHERE store_id = _store_id), false);
$$;

REVOKE ALL ON FUNCTION public.is_store_nfe_enabled(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_store_nfe_enabled(UUID) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_stores_nfe_enabled(_store_ids UUID[])
RETURNS TABLE (store_id UUID, enabled BOOLEAN)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.id AS store_id, COALESCE(f.enabled, false) AS enabled
  FROM unnest(COALESCE(_store_ids, ARRAY[]::UUID[])) AS u(id)
  JOIN public.stores s ON s.id = u.id
  LEFT JOIN public.store_fiscal_settings f ON f.store_id = s.id;
$$;

REVOKE ALL ON FUNCTION public.get_stores_nfe_enabled(UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_stores_nfe_enabled(UUID[]) TO anon, authenticated, service_role;

-- 2. Product fiscal fields (optional per-product overrides)
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS fiscal_ncm TEXT,
  ADD COLUMN IF NOT EXISTS fiscal_cfop TEXT,
  ADD COLUMN IF NOT EXISTS fiscal_origem SMALLINT,
  ADD COLUMN IF NOT EXISTS fiscal_unidade TEXT,
  ADD COLUMN IF NOT EXISTS fiscal_csosn TEXT,
  ADD COLUMN IF NOT EXISTS fiscal_cest TEXT,
  ADD COLUMN IF NOT EXISTS fiscal_ibs_cbs_cst TEXT,
  ADD COLUMN IF NOT EXISTS fiscal_ibs_cbs_cclasstrib TEXT;

DO $$
BEGIN
  ALTER TABLE public.products
    ADD CONSTRAINT products_fiscal_origem_range CHECK (fiscal_origem IS NULL OR (fiscal_origem BETWEEN 0 AND 8));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 3. Buyer fiscal profile & order snapshot
CREATE TABLE IF NOT EXISTS public.buyer_fiscal_profiles (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL DEFAULT 'CPF' CHECK (document_type IN ('CPF', 'CNPJ')),
  document_number TEXT NOT NULL,
  legal_name TEXT NOT NULL,
  ie TEXT,
  email TEXT,
  phone TEXT,
  cep TEXT NOT NULL,
  logradouro TEXT NOT NULL,
  numero TEXT NOT NULL,
  complemento TEXT,
  bairro TEXT NOT NULL,
  municipio TEXT NOT NULL,
  codigo_municipio_ibge TEXT NOT NULL,
  uf TEXT NOT NULL CHECK (length(uf) = 2),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.buyer_fiscal_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.buyer_fiscal_profiles FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.buyer_fiscal_profiles TO authenticated, service_role;

DROP POLICY IF EXISTS "Buyer can select own fiscal profile" ON public.buyer_fiscal_profiles;
CREATE POLICY "Buyer can select own fiscal profile" ON public.buyer_fiscal_profiles
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Buyer can insert own fiscal profile" ON public.buyer_fiscal_profiles;
CREATE POLICY "Buyer can insert own fiscal profile" ON public.buyer_fiscal_profiles
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Buyer can update own fiscal profile" ON public.buyer_fiscal_profiles;
CREATE POLICY "Buyer can update own fiscal profile" ON public.buyer_fiscal_profiles
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Store owner can read buyer fiscal profile for own orders" ON public.buyer_fiscal_profiles;
CREATE POLICY "Store owner can read buyer fiscal profile for own orders" ON public.buyer_fiscal_profiles
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.user_id = buyer_fiscal_profiles.user_id
        AND public.is_store_owner(o.store_id)
    )
  );

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS buyer_fiscal_snapshot JSONB;

CREATE OR REPLACE FUNCTION public.attach_buyer_fiscal_snapshot(_order_ids UUID[], _snapshot JSONB)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  updated_count INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  UPDATE public.orders
     SET buyer_fiscal_snapshot = _snapshot
   WHERE id = ANY(COALESCE(_order_ids, ARRAY[]::UUID[]))
     AND user_id = auth.uid();

  GET DIAGNOSTICS updated_count = ROW_COUNT;
  RETURN updated_count;
END;
$$;

REVOKE ALL ON FUNCTION public.attach_buyer_fiscal_snapshot(UUID[], JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.attach_buyer_fiscal_snapshot(UUID[], JSONB) TO authenticated, service_role;

-- 4. NF-e atomic sequential numbering, documents & immutable audit trail
CREATE TABLE IF NOT EXISTS public.nfe_sequences (
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  environment TEXT NOT NULL CHECK (environment IN ('homologacao', 'producao')),
  series INTEGER NOT NULL CHECK (series BETWEEN 1 AND 999),
  last_number INTEGER NOT NULL DEFAULT 0 CHECK (last_number >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (store_id, environment, series)
);

ALTER TABLE public.nfe_sequences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nfe_sequences FROM PUBLIC, anon;
GRANT SELECT ON public.nfe_sequences TO authenticated;
GRANT ALL ON public.nfe_sequences TO service_role;

DROP POLICY IF EXISTS "Store owner can read nfe sequences" ON public.nfe_sequences;
CREATE POLICY "Store owner can read nfe sequences" ON public.nfe_sequences
  FOR SELECT TO authenticated USING (public.is_store_owner(store_id));

CREATE TABLE IF NOT EXISTS public.nfe_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  environment TEXT NOT NULL CHECK (environment IN ('homologacao', 'producao')),
  series INTEGER NOT NULL CHECK (series BETWEEN 1 AND 999),
  number INTEGER CHECK (number IS NULL OR number >= 1),
  access_key TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'queued', 'sending', 'authorized', 'rejected', 'cancelled', 'inutilized')),
  sefaz_status_code TEXT,
  sefaz_status_message TEXT,
  sefaz_friendly_message TEXT,
  protocol_number TEXT,
  authorized_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  cancel_protocol TEXT,
  cancel_justification TEXT,
  xml_unsigned TEXT,
  xml_signed TEXT,
  xml_authorized TEXT,
  xml_cancel TEXT,
  danfe_storage_path TEXT,
  total_value NUMERIC(12,2) NOT NULL DEFAULT 0,
  payload_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  retention_until TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '5 years'),
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_nfe_documents_unique_number
  ON public.nfe_documents (store_id, environment, series, number)
  WHERE number IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_nfe_documents_one_active_per_order
  ON public.nfe_documents (order_id)
  WHERE status IN ('draft', 'queued', 'sending', 'authorized');

CREATE UNIQUE INDEX IF NOT EXISTS idx_nfe_documents_access_key
  ON public.nfe_documents (store_id, access_key)
  WHERE access_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_nfe_documents_store_created
  ON public.nfe_documents (store_id, created_at DESC);

ALTER TABLE public.nfe_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nfe_documents FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.nfe_documents TO authenticated;
GRANT ALL ON public.nfe_documents TO service_role;

DROP POLICY IF EXISTS "Store owner can select own nfe documents" ON public.nfe_documents;
CREATE POLICY "Store owner can select own nfe documents" ON public.nfe_documents
  FOR SELECT TO authenticated USING (public.is_store_owner(store_id));

DROP POLICY IF EXISTS "Store owner can insert own nfe documents" ON public.nfe_documents;
CREATE POLICY "Store owner can insert own nfe documents" ON public.nfe_documents
  FOR INSERT TO authenticated WITH CHECK (public.is_store_owner(store_id));

DROP POLICY IF EXISTS "Store owner can update own nfe documents" ON public.nfe_documents;
CREATE POLICY "Store owner can update own nfe documents" ON public.nfe_documents
  FOR UPDATE TO authenticated USING (public.is_store_owner(store_id)) WITH CHECK (public.is_store_owner(store_id));

DROP POLICY IF EXISTS "Buyer can read own authorized nfe documents" ON public.nfe_documents;
CREATE POLICY "Buyer can read own authorized nfe documents" ON public.nfe_documents
  FOR SELECT TO authenticated USING (auth.uid() = user_id AND status = 'authorized');

CREATE TABLE IF NOT EXISTS public.nfe_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nfe_document_id UUID NOT NULL REFERENCES public.nfe_documents(id) ON DELETE CASCADE,
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN ('created', 'queued', 'signed', 'transmitted', 'authorized', 'rejected', 'retry_prepared', 'cancelled', 'inutilized', 'delivered_buyer')),
  actor_user_id UUID REFERENCES auth.users(id),
  sefaz_code TEXT,
  message TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nfe_events_document_created
  ON public.nfe_events (nfe_document_id, created_at ASC);

ALTER TABLE public.nfe_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nfe_events FROM PUBLIC, anon;
GRANT SELECT, INSERT ON public.nfe_events TO authenticated;
GRANT ALL ON public.nfe_events TO service_role;

DROP POLICY IF EXISTS "Store owner can select own nfe events" ON public.nfe_events;
CREATE POLICY "Store owner can select own nfe events" ON public.nfe_events
  FOR SELECT TO authenticated USING (public.is_store_owner(store_id));

DROP POLICY IF EXISTS "Store owner can insert own nfe events" ON public.nfe_events;
CREATE POLICY "Store owner can insert own nfe events" ON public.nfe_events
  FOR INSERT TO authenticated WITH CHECK (public.is_store_owner(store_id));

-- Atomic transactional number reservation / idempotent retry RPC
CREATE OR REPLACE FUNCTION public.nfe_reserve_or_get_document(_store_id UUID, _order_id UUID)
RETURNS public.nfe_documents
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order RECORD;
  v_settings public.store_fiscal_settings%ROWTYPE;
  v_existing public.nfe_documents%ROWTYPE;
  v_created public.nfe_documents%ROWTYPE;
  v_next_number INTEGER;
BEGIN
  IF NOT public.is_store_owner(_store_id) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT id, store_id, user_id, total_price
    INTO v_order
    FROM public.orders
   WHERE id = _order_id
     AND store_id = _store_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found';
  END IF;

  SELECT *
    INTO v_settings
    FROM public.store_fiscal_settings
   WHERE store_id = _store_id;

  IF NOT FOUND OR NOT v_settings.enabled THEN
    RAISE EXCEPTION 'nfe_not_enabled';
  END IF;

  SELECT *
    INTO v_existing
    FROM public.nfe_documents
   WHERE order_id = _order_id
   ORDER BY created_at DESC
   LIMIT 1
   FOR UPDATE;

  IF FOUND THEN
    IF v_existing.status = 'authorized' THEN
      RAISE EXCEPTION 'order_already_has_authorized_nfe';
    END IF;

    IF v_existing.status IN ('draft', 'queued', 'sending') THEN
      RETURN v_existing;
    END IF;

    IF v_existing.status = 'rejected' THEN
      UPDATE public.nfe_documents
         SET status = 'draft',
             updated_at = now()
       WHERE id = v_existing.id
       RETURNING * INTO v_existing;

      INSERT INTO public.nfe_events (nfe_document_id, store_id, event_type, actor_user_id, message)
      VALUES (v_existing.id, _store_id, 'retry_prepared', auth.uid(), 'Rascunho reaberto reaproveitando o mesmo número.');

      RETURN v_existing;
    END IF;
  END IF;

  INSERT INTO public.nfe_sequences (store_id, environment, series, last_number)
  VALUES (_store_id, v_settings.environment, v_settings.nfe_series, 1)
  ON CONFLICT (store_id, environment, series)
  DO UPDATE SET last_number = public.nfe_sequences.last_number + 1, updated_at = now()
  RETURNING last_number INTO v_next_number;

  INSERT INTO public.nfe_documents (
    store_id,
    order_id,
    user_id,
    environment,
    series,
    number,
    status,
    total_value,
    created_by
  ) VALUES (
    _store_id,
    _order_id,
    v_order.user_id,
    v_settings.environment,
    v_settings.nfe_series,
    v_next_number,
    'draft',
    COALESCE(v_order.total_price, 0),
    auth.uid()
  )
  RETURNING * INTO v_created;

  INSERT INTO public.nfe_events (nfe_document_id, store_id, event_type, actor_user_id, message)
  VALUES (
    v_created.id,
    _store_id,
    'created',
    auth.uid(),
    format('NF-e nº %s série %s (%s) reservada.', v_created.number, v_created.series, v_created.environment)
  );

  RETURN v_created;
END;
$$;

REVOKE ALL ON FUNCTION public.nfe_reserve_or_get_document(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.nfe_reserve_or_get_document(UUID, UUID) TO authenticated, service_role;

COMMIT;
