ALTER TABLE public.deals
  ADD COLUMN IF NOT EXISTS counter_pin text;

UPDATE public.deals
SET counter_pin = lpad(floor(random() * 10000)::integer::text, 4, '0')
WHERE counter_pin IS NULL OR counter_pin !~ '^[0-9]{4}$';

ALTER TABLE public.deals
  ALTER COLUMN counter_pin SET DEFAULT lpad(floor(random() * 10000)::integer::text, 4, '0'),
  ALTER COLUMN counter_pin SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.deals'::regclass
      AND conname = 'deals_counter_pin_format_check'
  ) THEN
    ALTER TABLE public.deals
      ADD CONSTRAINT deals_counter_pin_format_check
      CHECK (counter_pin ~ '^[0-9]{4}$');
  END IF;
END;
$$;

-- Ensure is_redeemed exists on voucher_claims
ALTER TABLE public.voucher_claims
  ADD COLUMN IF NOT EXISTS is_redeemed boolean NOT NULL DEFAULT false;

UPDATE public.voucher_claims
SET is_redeemed = true
WHERE redeemed_at IS NOT NULL AND is_redeemed IS FALSE;

CREATE TABLE IF NOT EXISTS public.counter_pin_attempts (
  deal_id uuid PRIMARY KEY REFERENCES public.deals(id) ON DELETE CASCADE,
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  locked_until timestamptz
);

ALTER TABLE public.counter_pin_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.counter_pin_attempts FROM PUBLIC, anon, authenticated;

DROP FUNCTION IF EXISTS public.get_merchant_counter_pins();
CREATE OR REPLACE FUNCTION public.get_merchant_counter_pins()
RETURNS TABLE (deal_id uuid, counter_pin text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT deal.id, deal.counter_pin
  FROM public.deals AS deal
  WHERE deal.user_id = auth.uid()
    AND auth.uid() IS NOT NULL;
$$;

REVOKE ALL ON FUNCTION public.get_merchant_counter_pins()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_merchant_counter_pins() TO authenticated;

CREATE OR REPLACE FUNCTION public.redeem_voucher_with_pin(
  p_voucher_code text,
  p_counter_pin text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  normalized_code text := upper(trim(p_voucher_code));
  voucher_deal_id uuid;
  voucher_redeemed_at timestamptz;
  voucher_is_redeemed boolean;
  saved_counter_pin text;
  remaining_vouchers integer;
  failed_attempts integer;
  locked_until_at timestamptz;
BEGIN
  IF normalized_code !~ '^LDH-[A-F0-9]{8}$' THEN
    RETURN 'not_found';
  END IF;

  SELECT
    claim.deal_id,
    claim.redeemed_at,
    claim.is_redeemed,
    deal.counter_pin,
    deal.vouchers_left
  INTO
    voucher_deal_id,
    voucher_redeemed_at,
    voucher_is_redeemed,
    saved_counter_pin,
    remaining_vouchers
  FROM public.voucher_claims AS claim
  JOIN public.deals AS deal ON deal.id = claim.deal_id
  WHERE claim.voucher_code = normalized_code
  FOR UPDATE OF claim, deal;

  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;

  IF voucher_redeemed_at IS NOT NULL OR voucher_is_redeemed IS TRUE THEN
    RETURN 'already_redeemed';
  END IF;

  INSERT INTO public.counter_pin_attempts (deal_id, attempt_count)
  VALUES (voucher_deal_id, 0)
  ON CONFLICT (deal_id) DO NOTHING;

  SELECT attempt.attempt_count, attempt.locked_until
  INTO failed_attempts, locked_until_at
  FROM public.counter_pin_attempts AS attempt
  WHERE attempt.deal_id = voucher_deal_id
  FOR UPDATE;

  IF locked_until_at IS NOT NULL AND locked_until_at > now() THEN
    RETURN 'pin_locked';
  END IF;

  IF p_counter_pin IS NULL OR p_counter_pin !~ '^[0-9]{4}$' OR p_counter_pin <> saved_counter_pin THEN
    failed_attempts := COALESCE(failed_attempts, 0) + 1;
    UPDATE public.counter_pin_attempts
    SET attempt_count = failed_attempts,
        locked_until = CASE
          WHEN failed_attempts >= 5 THEN now() + interval '15 minutes'
          ELSE NULL
        END
    WHERE deal_id = voucher_deal_id;
    RETURN CASE WHEN failed_attempts >= 5 THEN 'pin_locked' ELSE 'invalid_pin' END;
  END IF;

  IF remaining_vouchers IS NOT NULL AND remaining_vouchers <= 0 THEN
    RETURN 'sold_out';
  END IF;

  UPDATE public.counter_pin_attempts
  SET attempt_count = 0,
      locked_until = NULL
  WHERE deal_id = voucher_deal_id;

  UPDATE public.deals
  SET vouchers_left = CASE
    WHEN vouchers_left IS NULL THEN NULL
    ELSE vouchers_left - 1
  END
  WHERE id = voucher_deal_id
    AND (vouchers_left IS NULL OR vouchers_left > 0);

  IF NOT FOUND THEN
    RETURN 'sold_out';
  END IF;

  UPDATE public.voucher_claims
  SET redeemed_at = now(),
      is_redeemed = true
  WHERE voucher_code = normalized_code
    AND redeemed_at IS NULL
    AND is_redeemed IS FALSE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Voucher redemption state changed unexpectedly';
  END IF;

  RETURN 'redeemed';
END;
$$;

REVOKE ALL ON FUNCTION public.redeem_voucher_with_pin(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_voucher_with_pin(text, text) TO anon, authenticated;

DO $$
DECLARE
  safe_columns text;
BEGIN
  SELECT string_agg(format('%I', attribute.attname), ', ')
  INTO safe_columns
  FROM pg_attribute AS attribute
  WHERE attribute.attrelid = 'public.deals'::regclass
    AND attribute.attnum > 0
    AND NOT attribute.attisdropped
    AND attribute.attname NOT IN ('counter_pin', 'user_id');

  REVOKE SELECT ON TABLE public.deals FROM PUBLIC, anon, authenticated;
  EXECUTE format(
    'GRANT SELECT (%s) ON TABLE public.deals TO anon, authenticated',
    safe_columns
  );
  GRANT SELECT (user_id) ON TABLE public.deals TO authenticated;
END;
$$;

DROP POLICY IF EXISTS reviews_read_public ON public.reviews;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY reviews_read_public
  ON public.reviews
  FOR SELECT
  TO anon, authenticated
  USING (true);

REVOKE SELECT ON TABLE public.reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, store_name, rating, sentiment, tags, comment, created_at)
  ON TABLE public.reviews TO anon, authenticated;