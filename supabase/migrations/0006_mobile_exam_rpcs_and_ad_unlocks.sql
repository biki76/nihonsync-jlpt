-- 0006_mobile_exam_rpcs_and_ad_unlocks.sql
-- Adds server-authoritative exam lifecycle RPCs for native mobile clients
-- and 3-rewarded-ad 24-hour single-set unlocks without altering main web policies.

-- 1. Rewarded-Ad Single-Set Unlocks table
CREATE TABLE IF NOT EXISTS public.exam_ad_unlocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  exam_id uuid NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  ads_watched integer NOT NULL DEFAULT 0 CHECK (ads_watched >= 0 AND ads_watched <= 3),
  unlocked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, exam_id)
);

ALTER TABLE public.exam_ad_unlocks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read own exam_ad_unlocks" ON public.exam_ad_unlocks;
CREATE POLICY "Users can read own exam_ad_unlocks"
  ON public.exam_ad_unlocks
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- Revoke direct client writes; all ad-unlock mutations go through record_rewarded_ad_view()
REVOKE INSERT, UPDATE, DELETE ON public.exam_ad_unlocks FROM authenticated, anon;

-- 2. Access helper combining Free, Pro, and active 24h Ad Unlock
CREATE OR REPLACE FUNCTION public.has_exam_access(p_exam_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.exams e
    WHERE e.id = p_exam_id
      AND e.is_published = true
      AND (
        e.is_premium = false
        OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_pro = true AND (p.pro_expires_at IS NULL OR p.pro_expires_at > now()))
        OR EXISTS (
          SELECT 1
          FROM public.exam_ad_unlocks eau
          WHERE eau.user_id = auth.uid()
            AND eau.exam_id = e.id
            AND eau.unlocked_until > now()
        )
        OR EXISTS (
          SELECT 1
          FROM public.user_attempts ua
          WHERE ua.user_id = auth.uid()
            AND ua.exam_id = e.id
            AND ua.status = 'in_progress'
        )
      )
  );
$$;

GRANT EXECUTE ON FUNCTION public.has_exam_access(uuid) TO authenticated;

-- 3. Additive RLS policies so 24h ad-unlocked users can read mondai_groups & public_questions
DROP POLICY IF EXISTS "Ad-unlocked users can read mondai_groups" ON public.mondai_groups;
CREATE POLICY "Ad-unlocked users can read mondai_groups"
  ON public.mondai_groups
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.exam_sections es
      WHERE es.id = mondai_groups.section_id
        AND public.has_exam_access(es.exam_id)
    )
  );

DROP POLICY IF EXISTS "Ad-unlocked users can read questions via public view" ON public.questions;
CREATE POLICY "Ad-unlocked users can read questions via public view"
  ON public.questions
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.mondai_groups mg
      JOIN public.exam_sections es ON es.id = mg.section_id
      WHERE mg.id = questions.mondai_group_id
        AND public.has_exam_access(es.exam_id)
    )
  );

-- 4. RPC: Record one completed rewarded-ad view (3 ads = 24h unlock)
CREATE OR REPLACE FUNCTION public.record_rewarded_ad_view(p_exam_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.exam_ad_unlocks%ROWTYPE;
  v_next_count integer;
  v_unlocked_until timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.exams WHERE id = p_exam_id AND is_published = true AND is_premium = true
  ) THEN
    RAISE EXCEPTION 'Exam is not eligible for rewarded-ad unlock';
  END IF;

  INSERT INTO public.exam_ad_unlocks (user_id, exam_id, ads_watched, updated_at)
  VALUES (v_uid, p_exam_id, 0, now())
  ON CONFLICT (user_id, exam_id) DO NOTHING;

  SELECT * INTO v_row
  FROM public.exam_ad_unlocks
  WHERE user_id = v_uid AND exam_id = p_exam_id
  FOR UPDATE;

  IF v_row.unlocked_until IS NOT NULL AND v_row.unlocked_until > now() THEN
    RETURN jsonb_build_object(
      'ads_watched', 3,
      'required_ads', 3,
      'is_unlocked', true,
      'unlocked_until', v_row.unlocked_until
    );
  END IF;

  v_next_count := LEAST(v_row.ads_watched + 1, 3);

  IF v_next_count >= 3 THEN
    v_unlocked_until := now() + interval '24 hours';
    UPDATE public.exam_ad_unlocks
    SET ads_watched = 0,
        unlocked_until = v_unlocked_until,
        updated_at = now()
    WHERE id = v_row.id;

    RETURN jsonb_build_object(
      'ads_watched', 3,
      'required_ads', 3,
      'is_unlocked', true,
      'unlocked_until', v_unlocked_until
    );
  ELSE
    UPDATE public.exam_ad_unlocks
    SET ads_watched = v_next_count,
        updated_at = now()
    WHERE id = v_row.id;

    RETURN jsonb_build_object(
      'ads_watched', v_next_count,
      'required_ads', 3,
      'is_unlocked', false,
      'unlocked_until', null
    );
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.record_rewarded_ad_view(uuid) TO authenticated;

-- 5. RPC: Start or resume an exam attempt
CREATE OR REPLACE FUNCTION public.start_exam_attempt(p_exam_id uuid)
RETURNS public.user_attempts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_existing public.user_attempts%ROWTYPE;
  v_created public.user_attempts%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT public.has_exam_access(p_exam_id) THEN
    RAISE EXCEPTION 'Exam locked: requires NihonSync Pro or 24h rewarded-ad unlock';
  END IF;

  SELECT * INTO v_existing
  FROM public.user_attempts
  WHERE user_id = v_uid
    AND exam_id = p_exam_id
    AND status = 'in_progress'
  ORDER BY started_at DESC
  LIMIT 1;

  IF FOUND THEN
    RETURN v_existing;
  END IF;

  INSERT INTO public.user_attempts (
    user_id, exam_id, status, current_section, started_at, section_started_at
  )
  VALUES (
    v_uid, p_exam_id, 'in_progress', 1, now(), now()
  )
  RETURNING * INTO v_created;

  RETURN v_created;
END;
$$;

GRANT EXECUTE ON FUNCTION public.start_exam_attempt(uuid) TO authenticated;

-- 6. RPC: Grade and complete an attempt using dual-condition JLPT rules
CREATE OR REPLACE FUNCTION public.grade_and_complete_attempt(p_attempt_id uuid)
RETURNS public.user_attempts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_attempt public.user_attempts%ROWTYPE;
  v_exam public.exams%ROWTYPE;
  v_scores jsonb := '{}'::jsonb;
  v_total_score integer := 0;
  v_passed boolean := true;
  v_cat record;
  v_min_key text;
  v_min_val integer;
  v_cat_score integer;
  v_max_score integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_attempt
  FROM public.user_attempts
  WHERE id = p_attempt_id AND user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attempt not found';
  END IF;

  IF v_attempt.status = 'completed' THEN
    RETURN v_attempt;
  END IF;

  SELECT * INTO v_exam FROM public.exams WHERE id = v_attempt.exam_id;
  v_max_score := COALESCE(v_exam.max_total_score, 180);

  -- Mark correctness on all submitted answers
  UPDATE public.user_answers ua
  SET is_correct = (ua.selected_option = q.correct_option)
  FROM public.questions q
  WHERE ua.attempt_id = p_attempt_id
    AND ua.question_id = q.id;

  -- Compute scaled sectional scores per scoring_category
  FOR v_cat IN
    WITH cat_totals AS (
      SELECT
        es.scoring_category,
        COALESCE(SUM(q.points), 0)::numeric AS max_pts,
        COALESCE(SUM(CASE WHEN ua.selected_option = q.correct_option THEN q.points ELSE 0 END), 0)::numeric AS earned_pts
      FROM public.exam_sections es
      JOIN public.mondai_groups mg ON mg.section_id = es.id
      JOIN public.questions q ON q.mondai_group_id = mg.id
      LEFT JOIN public.user_answers ua
        ON ua.question_id = q.id AND ua.attempt_id = p_attempt_id
      WHERE es.exam_id = v_attempt.exam_id
      GROUP BY es.scoring_category
    ),
    exam_sum AS (
      SELECT NULLIF(SUM(max_pts), 0) AS all_max_pts FROM cat_totals
    )
    SELECT
      ct.scoring_category,
      CASE
        WHEN esum.all_max_pts IS NULL OR ct.max_pts = 0 THEN 0
        ELSE ROUND((ct.earned_pts / esum.all_max_pts) * v_max_score)::integer
      END AS scaled_score
    FROM cat_totals ct, exam_sum esum
  LOOP
    v_scores := v_scores || jsonb_build_object(v_cat.scoring_category, v_cat.scaled_score);
    v_total_score := v_total_score + v_cat.scaled_score;
  END LOOP;

  -- Dual-condition JLPT pass check: total_score AND every sectional minimum
  IF v_total_score < v_exam.total_score_required THEN
    v_passed := false;
  END IF;

  IF v_passed AND v_exam.sectional_minimums IS NOT NULL THEN
    FOR v_min_key, v_min_val IN
      SELECT key, value::integer FROM jsonb_each_text(v_exam.sectional_minimums)
    LOOP
      v_cat_score := COALESCE((v_scores ->> v_min_key)::integer, 0);
      IF v_cat_score < v_min_val THEN
        v_passed := false;
      END IF;
    END LOOP;
  END IF;

  UPDATE public.user_attempts
  SET status = 'completed',
      completed_at = now(),
      section_scores = v_scores,
      total_score = v_total_score,
      passed = v_passed
  WHERE id = p_attempt_id
  RETURNING * INTO v_attempt;

  RETURN v_attempt;
END;
$$;

GRANT EXECUTE ON FUNCTION public.grade_and_complete_attempt(uuid) TO authenticated;

-- 7. RPC: Submit current section (one-way advance or final grade)
CREATE OR REPLACE FUNCTION public.submit_current_section(p_attempt_id uuid)
RETURNS public.user_attempts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_attempt public.user_attempts%ROWTYPE;
  v_max_section integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_attempt
  FROM public.user_attempts
  WHERE id = p_attempt_id AND user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attempt not found';
  END IF;

  IF v_attempt.status = 'completed' THEN
    RETURN v_attempt;
  END IF;

  SELECT COALESCE(MAX(section_number), 3) INTO v_max_section
  FROM public.exam_sections
  WHERE exam_id = v_attempt.exam_id;

  IF v_attempt.current_section < v_max_section THEN
    UPDATE public.user_attempts
    SET current_section = v_attempt.current_section + 1,
        section_started_at = now()
    WHERE id = p_attempt_id
    RETURNING * INTO v_attempt;

    RETURN v_attempt;
  END IF;

  RETURN public.grade_and_complete_attempt(p_attempt_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.submit_current_section(uuid) TO authenticated;
