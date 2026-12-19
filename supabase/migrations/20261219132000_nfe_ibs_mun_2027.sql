BEGIN;

-- 2027 Reform compatibility: separate IBS Municipal rate (pIBSMun) from IBS UF rate (pIBSUF)
ALTER TABLE public.store_fiscal_settings
  ADD COLUMN IF NOT EXISTS default_ibs_mun_aliq NUMERIC(6,4);

COMMIT;
