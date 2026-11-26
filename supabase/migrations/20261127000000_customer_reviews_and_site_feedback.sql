ALTER TABLE public.deals
  ADD COLUMN IF NOT EXISTS rating numeric(3, 2);

CREATE TABLE IF NOT EXISTS public.reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_name text NOT NULL CHECK (length(trim(store_name)) > 0),
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  tags text[] NOT NULL DEFAULT '{}',
  comment text,
  sentiment text NOT NULL CHECK (sentiment IN ('positive', 'neutral', 'negative')),
  CHECK (
    (rating >= 4 AND sentiment = 'positive') OR
    (rating = 3 AND sentiment = 'neutral') OR
    (rating <= 2 AND sentiment = 'negative')
  ),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS reviews_store_name_idx
  ON public.reviews (lower(trim(store_name)));
CREATE INDEX IF NOT EXISTS reviews_created_at_idx
  ON public.reviews (created_at DESC);

ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
GRANT INSERT ON TABLE public.reviews TO anon, authenticated;
GRANT SELECT ON TABLE public.reviews TO authenticated;

DROP POLICY IF EXISTS reviews_insert_public ON public.reviews;
CREATE POLICY reviews_insert_public
  ON public.reviews
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS reviews_read_authenticated ON public.reviews;
CREATE POLICY reviews_read_authenticated
  ON public.reviews
  FOR SELECT
  TO authenticated
  USING (true);

CREATE OR REPLACE FUNCTION public.validate_customer_review_store()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.store_name := trim(NEW.store_name);

  IF NOT EXISTS (
    SELECT 1
    FROM public.deals AS deal
    WHERE lower(trim(deal.business)) = lower(NEW.store_name)
      AND deal.is_verified_merchant IS TRUE
      AND deal.is_active IS DISTINCT FROM FALSE
      AND (deal.expires_at IS NULL OR deal.expires_at::date >= current_date)
  ) THEN
    RAISE EXCEPTION 'Reviews can only be submitted for active verified shops';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.recalculate_store_review_rating()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  average_rating numeric(3, 2);
BEGIN
  SELECT round(avg(review.rating)::numeric, 2)
  INTO average_rating
  FROM public.reviews AS review
  WHERE lower(trim(review.store_name)) = lower(trim(NEW.store_name));

  UPDATE public.deals
  SET rating = average_rating
  WHERE lower(trim(business)) = lower(trim(NEW.store_name));

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS validate_customer_review_store ON public.reviews;
CREATE TRIGGER validate_customer_review_store
  BEFORE INSERT ON public.reviews
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_customer_review_store();

DROP TRIGGER IF EXISTS recalculate_store_review_rating ON public.reviews;
CREATE TRIGGER recalculate_store_review_rating
  AFTER INSERT ON public.reviews
  FOR EACH ROW
  EXECUTE FUNCTION public.recalculate_store_review_rating();

REVOKE ALL ON FUNCTION public.validate_customer_review_store() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.recalculate_store_review_rating() FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL CHECK (category IN ('Bug', 'Feature Request', 'UI/Experience')),
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  message text NOT NULL CHECK (length(trim(message)) > 0),
  language text NOT NULL CHECK (language IN ('EN', 'TA')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS feedback_category_created_at_idx
  ON public.feedback (category, created_at DESC);

ALTER TABLE public.feedback ENABLE ROW LEVEL SECURITY;
GRANT INSERT ON TABLE public.feedback TO anon, authenticated;
GRANT SELECT ON TABLE public.feedback TO authenticated;

DROP POLICY IF EXISTS feedback_insert_public ON public.feedback;
CREATE POLICY feedback_insert_public
  ON public.feedback
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS feedback_read_authenticated ON public.feedback;
CREATE POLICY feedback_read_authenticated
  ON public.feedback
  FOR SELECT
  TO authenticated
  USING (true);
