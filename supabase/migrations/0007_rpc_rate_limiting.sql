CREATE TABLE IF NOT EXISTS public.rpc_rate_limits (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action text NOT NULL,
  window_start timestamptz NOT NULL DEFAULT now(),
  hit_count integer NOT NULL DEFAULT 1,
  last_hit_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, action)
);

ALTER TABLE public.rpc_rate_limits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own rate limits" ON public.rpc_rate_limits;
CREATE POLICY "Users can view own rate limits"
  ON public.rpc_rate_limits FOR SELECT
  USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.enforce_rate_limit(
  p_user_id uuid,
  p_action text,
  p_max_hits integer,
  p_window interval,
  p_min_cooldown interval DEFAULT interval '0 seconds'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.rpc_rate_limits%ROWTYPE;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN;
  END IF;

  SELECT * INTO v_row
  FROM public.rpc_rate_limits
  WHERE user_id = p_user_id AND action = p_action
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.rpc_rate_limits (user_id, action, window_start, hit_count, last_hit_at)
    VALUES (p_user_id, p_action, now(), 1, now());
    RETURN;
  END IF;

  IF p_min_cooldown > interval '0 seconds' AND (now() - v_row.last_hit_at) < p_min_cooldown THEN
    RAISE EXCEPTION 'rate_limit_cooldown: Please wait a few seconds before trying again.';
  END IF;

  IF (now() - v_row.window_start) >= p_window THEN
    UPDATE public.rpc_rate_limits
    SET window_start = now(), hit_count = 1, last_hit_at = now()
    WHERE user_id = p_user_id AND action = p_action;
  ELSIF v_row.hit_count >= p_max_hits THEN
    RAISE EXCEPTION 'rate_limit_exceeded: Too many requests. Please try again later.';
  ELSE
    UPDATE public.rpc_rate_limits
    SET hit_count = v_row.hit_count + 1, last_hit_at = now()
    WHERE user_id = p_user_id AND action = p_action;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_rate_limit_attempts()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.enforce_rate_limit(NEW.user_id, 'start_exam_attempt', 20, interval '1 hour', interval '3 seconds');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS rate_limit_user_attempts ON public.user_attempts;
CREATE TRIGGER rate_limit_user_attempts
  BEFORE INSERT ON public.user_attempts
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_rate_limit_attempts();

CREATE OR REPLACE FUNCTION public.trg_rate_limit_ad_unlocks()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.enforce_rate_limit(NEW.user_id, 'rewarded_ad_view', 30, interval '1 hour', interval '10 seconds');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS rate_limit_exam_ad_unlocks ON public.exam_ad_unlocks;
CREATE TRIGGER rate_limit_exam_ad_unlocks
  BEFORE INSERT OR UPDATE ON public.exam_ad_unlocks
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_rate_limit_ad_unlocks();
