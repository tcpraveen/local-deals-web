ALTER TABLE public.deals
  ADD COLUMN IF NOT EXISTS terms text;

CREATE OR REPLACE FUNCTION public.get_merchant_claim_count()
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT count(*)
  FROM public.voucher_claims AS claim
  JOIN public.deals AS deal ON deal.id = claim.deal_id
  WHERE deal.user_id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.get_merchant_claim_count()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_merchant_claim_count() TO authenticated;
