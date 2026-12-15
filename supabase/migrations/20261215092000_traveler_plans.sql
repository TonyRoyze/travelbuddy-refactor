-- Public trip requests, with writes restricted to the traveler who posted them.
CREATE TABLE travelbuddy_private.traveler_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  traveler_id uuid NOT NULL REFERENCES travelbuddy_backend.accounts(id) ON DELETE CASCADE,
  title varchar(160) NOT NULL,
  destination varchar(120) NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL CHECK (end_date >= start_date),
  travelers int NOT NULL DEFAULT 1 CHECK (travelers BETWEEN 1 AND 12),
  budget_lkr numeric(12,2) CHECK (budget_lkr IS NULL OR budget_lkr >= 0),
  interests text NOT NULL DEFAULT '',
  languages text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  status varchar(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'fulfilled', 'closed')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX traveler_plans_status_idx ON travelbuddy_private.traveler_plans (status, start_date, created_at DESC);
CREATE INDEX traveler_plans_owner_idx ON travelbuddy_private.traveler_plans (traveler_id, created_at DESC);

ALTER TABLE travelbuddy_private.traveler_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON travelbuddy_private.traveler_plans FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON travelbuddy_private.traveler_plans TO travelbuddy_api_executor;
CREATE POLICY traveler_plans_executor ON travelbuddy_private.traveler_plans
  TO travelbuddy_api_executor USING (true) WITH CHECK (true);

-- Use the same public fields for list items and mutation responses.
CREATE FUNCTION travelbuddy_private.traveler_plan_data(
  p travelbuddy_private.traveler_plans, profile jsonb, caller_id uuid
) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'id', p.id,
    'travelerId', p.traveler_id,
    'travelerName', profile->>'displayName',
    'travelerAvatarMediaId', profile->'avatarMediaId',
    'isOwner', coalesce(p.traveler_id = caller_id, false),
    'title', p.title,
    'destination', p.destination,
    'startDate', p.start_date,
    'endDate', p.end_date,
    'travelers', p.travelers,
    'budgetLkr', p.budget_lkr,
    'interests', p.interests,
    'languages', p.languages,
    'notes', p.notes,
    'status', p.status,
    'createdAt', p.created_at,
    'updatedAt', p.updated_at
  )
$$;

CREATE FUNCTION travelbuddy_private.traveler_plans(filters jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_q text := lower(trim(coalesce(filters->>'q', '')));
  v_destination text := lower(trim(coalesce(filters->>'destination', '')));
  v_status text := coalesce(filters->>'status', 'open');
  v_mine boolean := filters->'mineOnly' IS NOT DISTINCT FROM 'true'::jsonb;
  v_page int;
  v_page_size constant int := 20;
  caller_id uuid;
  result jsonb;
BEGIN
  IF jsonb_typeof(filters) IS DISTINCT FROM 'object'
    OR jsonb_typeof(filters->'q') <> 'string' OR length(v_q) > 120
    OR jsonb_typeof(filters->'destination') <> 'string' OR length(v_destination) > 120
    OR jsonb_typeof(filters->'mineOnly') <> 'boolean'
    OR jsonb_typeof(filters->'status') <> 'string'
    OR v_status NOT IN ('open', 'fulfilled', 'closed', 'all') THEN
    RAISE EXCEPTION 'Invalid trip plan filters.';
  END IF;
  IF filters ? 'page' AND coalesce(filters->>'page', '') !~ '^[1-9][0-9]{0,3}$' THEN
    RAISE EXCEPTION 'Invalid page number.';
  END IF;
  v_page := coalesce((filters->>'page')::int, 1);
  IF v_page NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'Invalid page number.';
  END IF;

  IF v_mine THEN
    caller_id := (travelbuddy_private.account()->>'id')::uuid;
  ELSIF auth.uid() IS NOT NULL THEN
    SELECT a.id INTO caller_id FROM travelbuddy_backend.accounts a
    WHERE a.supabase_user_id = auth.uid();
  END IF;

  -- Tab counts follow the search terms, independently of the selected tab.
  WITH matches AS (
    SELECT p AS plan, a.data->>'displayName' AS display_name,
      a.data->'avatarMediaId' AS avatar_media_id
    FROM travelbuddy_private.traveler_plans p
    JOIN travelbuddy_backend.accounts a ON a.id = p.traveler_id
    WHERE a.schema_version = 1 AND a.data->>'status' = 'active'
      AND a.data->>'onboarding' = 'completed'
      AND (v_destination = '' OR strpos(lower(p.destination), v_destination) > 0)
      AND (v_q = '' OR strpos(lower(concat_ws(' ', p.title, p.destination,
        p.interests, p.languages, p.notes, a.data->>'displayName')), v_q) > 0)
  ), filtered AS (
    SELECT * FROM matches
    WHERE (v_status = 'all' OR (plan).status = v_status)
      AND (NOT v_mine OR (plan).traveler_id = caller_id)
  ), paged AS (
    SELECT * FROM filtered
    ORDER BY (plan).start_date, (plan).created_at DESC, (plan).id
    LIMIT v_page_size OFFSET (v_page - 1) * v_page_size
  )
  SELECT jsonb_build_object(
    'items', coalesce((
      SELECT jsonb_agg(travelbuddy_private.traveler_plan_data(plan,
        jsonb_build_object('displayName', display_name, 'avatarMediaId', avatar_media_id), caller_id)
        ORDER BY (plan).start_date, (plan).created_at DESC, (plan).id)
      FROM paged
    ), '[]'::jsonb),
    'total', (SELECT count(*) FROM filtered),
    'counts', (SELECT jsonb_build_object(
      'open', count(*) FILTER (WHERE (plan).status = 'open'),
      'all', count(*),
      'mine', count(*) FILTER (WHERE (plan).traveler_id = caller_id)
    ) FROM matches),
    'page', v_page,
    'pageSize', v_page_size
  ) INTO result;
  RETURN result;
END $$;

CREATE FUNCTION travelbuddy_private.create_traveler_plan(input jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  caller jsonb := travelbuddy_private.account();
  caller_id uuid := (caller->>'id')::uuid;
  v_title text := trim(coalesce(input->>'title', ''));
  v_destination text := trim(coalesce(input->>'destination', ''));
  v_start date;
  v_end date;
  v_budget numeric;
  v_interests text := trim(coalesce(input->>'interests', ''));
  v_languages text := trim(coalesce(input->>'languages', ''));
  v_notes text := trim(coalesce(input->>'notes', ''));
  created travelbuddy_private.traveler_plans;
BEGIN
  IF caller->>'onboarding' IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION 'Complete your profile before posting a trip plan.' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(input) IS DISTINCT FROM 'object'
    OR jsonb_typeof(input->'title') <> 'string' OR length(v_title) NOT BETWEEN 3 AND 160
    OR jsonb_typeof(input->'destination') <> 'string' OR length(v_destination) NOT BETWEEN 2 AND 120 THEN
    RAISE EXCEPTION 'Check the trip title and destination.';
  END IF;
  IF coalesce(input->>'startDate', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    OR coalesce(input->>'endDate', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
    RAISE EXCEPTION 'Choose valid trip dates.';
  END IF;
  BEGIN
    v_start := (input->>'startDate')::date;
    v_end := (input->>'endDate')::date;
  EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
    RAISE EXCEPTION 'Choose valid trip dates.';
  END;
  IF v_end < v_start THEN
    RAISE EXCEPTION 'The end date must be on or after the start date.';
  END IF;
  IF jsonb_typeof(input->'travelers') IS DISTINCT FROM 'number'
    OR input->>'travelers' !~ '^([1-9]|1[0-2])$' THEN
    RAISE EXCEPTION 'Choose between 1 and 12 travelers.';
  END IF;
  IF jsonb_typeof(input->'budgetLkr') NOT IN ('number', 'null') THEN
    RAISE EXCEPTION 'Enter a valid budget in LKR.';
  END IF;
  v_budget := (input->>'budgetLkr')::numeric;
  IF v_budget < 0 OR v_budget > 9999999999.99 OR v_budget <> round(v_budget, 2) THEN
    RAISE EXCEPTION 'Enter a non-negative budget with up to two decimal places.';
  END IF;
  IF jsonb_typeof(input->'interests') <> 'string' OR length(v_interests) > 240
    OR jsonb_typeof(input->'languages') <> 'string' OR length(v_languages) > 160
    OR jsonb_typeof(input->'notes') <> 'string' OR length(v_notes) > 1500 THEN
    RAISE EXCEPTION 'Check the interests, languages and notes.';
  END IF;

  INSERT INTO travelbuddy_private.traveler_plans (
    traveler_id, title, destination, start_date, end_date, travelers, budget_lkr, interests, languages, notes
  ) VALUES (
    caller_id, v_title, v_destination, v_start, v_end, (input->>'travelers')::int,
    v_budget, v_interests, v_languages, v_notes
  ) RETURNING * INTO created;
  RETURN travelbuddy_private.traveler_plan_data(created, caller, caller_id);
END $$;

CREATE FUNCTION travelbuddy_private.update_traveler_plan_status(plan_id uuid, next_status text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  caller jsonb := travelbuddy_private.account();
  caller_id uuid := (caller->>'id')::uuid;
  changed travelbuddy_private.traveler_plans;
BEGIN
  IF next_status IS NULL OR next_status NOT IN ('open', 'fulfilled', 'closed') THEN
    RAISE EXCEPTION 'Invalid trip plan status.';
  END IF;
  UPDATE travelbuddy_private.traveler_plans
  SET status = next_status, updated_at = clock_timestamp()
  WHERE id = plan_id AND traveler_id = caller_id
  RETURNING * INTO changed;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Trip plan not found.' USING ERRCODE = 'P0002';
  END IF;
  RETURN travelbuddy_private.traveler_plan_data(changed, caller, caller_id);
END $$;

CREATE FUNCTION travelbuddy_private.delete_traveler_plan(plan_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  caller_id uuid := (travelbuddy_private.account()->>'id')::uuid;
BEGIN
  DELETE FROM travelbuddy_private.traveler_plans
  WHERE id = plan_id AND traveler_id = caller_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Trip plan not found.' USING ERRCODE = 'P0002';
  END IF;
END $$;

CREATE FUNCTION travelbuddy_api.traveler_plans(filters jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT travelbuddy_private.traveler_plans(filters)
$$;

CREATE FUNCTION travelbuddy_api.create_traveler_plan(input jsonb) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT travelbuddy_private.create_traveler_plan(input)
$$;

CREATE FUNCTION travelbuddy_api.update_traveler_plan_status(plan_id uuid, next_status text) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT travelbuddy_private.update_traveler_plan_status(plan_id, next_status)
$$;

CREATE FUNCTION travelbuddy_api.delete_traveler_plan(plan_id uuid) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT travelbuddy_private.delete_traveler_plan(plan_id)
$$;

GRANT CREATE ON SCHEMA travelbuddy_private TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.traveler_plan_data(travelbuddy_private.traveler_plans, jsonb, uuid) OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.traveler_plans(jsonb) OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.create_traveler_plan(jsonb) OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.update_traveler_plan_status(uuid, text) OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.delete_traveler_plan(uuid) OWNER TO travelbuddy_api_executor;
REVOKE CREATE ON SCHEMA travelbuddy_private FROM travelbuddy_api_executor;

REVOKE ALL ON FUNCTION travelbuddy_private.traveler_plan_data(travelbuddy_private.traveler_plans, jsonb, uuid),
  travelbuddy_private.traveler_plans(jsonb), travelbuddy_api.traveler_plans(jsonb),
  travelbuddy_private.create_traveler_plan(jsonb), travelbuddy_api.create_traveler_plan(jsonb),
  travelbuddy_private.update_traveler_plan_status(uuid, text), travelbuddy_api.update_traveler_plan_status(uuid, text),
  travelbuddy_private.delete_traveler_plan(uuid), travelbuddy_api.delete_traveler_plan(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION travelbuddy_private.traveler_plans(jsonb), travelbuddy_api.traveler_plans(jsonb)
  TO anon, authenticated;
GRANT EXECUTE ON FUNCTION travelbuddy_private.create_traveler_plan(jsonb), travelbuddy_api.create_traveler_plan(jsonb),
  travelbuddy_private.update_traveler_plan_status(uuid, text), travelbuddy_api.update_traveler_plan_status(uuid, text),
  travelbuddy_private.delete_traveler_plan(uuid), travelbuddy_api.delete_traveler_plan(uuid)
  TO authenticated;

NOTIFY pgrst, 'reload schema';
