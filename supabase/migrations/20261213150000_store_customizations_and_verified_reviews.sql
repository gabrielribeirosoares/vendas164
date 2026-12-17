BEGIN;

ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS banner_text text,
  ADD COLUMN IF NOT EXISTS stock_display_threshold integer CHECK (stock_display_threshold IS NULL OR stock_display_threshold > 0),
  ADD COLUMN IF NOT EXISTS custom_brands text[],
  ADD COLUMN IF NOT EXISTS whatsapp_template text;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS custom_badge text;

CREATE TABLE IF NOT EXISTS public.store_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  author_name text NOT NULL,
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.store_reviews
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS store_reviews_store_id_idx
  ON public.store_reviews(store_id);

CREATE UNIQUE INDEX IF NOT EXISTS store_reviews_store_user_uidx
  ON public.store_reviews(store_id, user_id)
  WHERE user_id IS NOT NULL;

ALTER TABLE public.store_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read store reviews" ON public.store_reviews;
CREATE POLICY "Public can read store reviews"
  ON public.store_reviews FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Verified buyers can insert store reviews" ON public.store_reviews;
CREATE POLICY "Verified buyers can insert store reviews"
  ON public.store_reviews FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.store_id = store_reviews.store_id
        AND o.user_id = auth.uid()
        AND o.payment_status <> 'cancelado'
        AND o.delivery_status <> 'cancelado'
    )
  );

GRANT SELECT ON public.store_reviews TO anon, authenticated;
GRANT INSERT ON public.store_reviews TO authenticated;
GRANT ALL ON public.store_reviews TO service_role;

COMMIT;
