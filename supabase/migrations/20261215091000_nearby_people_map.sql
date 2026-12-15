CREATE TABLE travelbuddy_private.account_map_pins (
  account_id uuid PRIMARY KEY REFERENCES travelbuddy_backend.accounts(id) ON DELETE CASCADE,
  area varchar(120) NOT NULL CHECK (length(trim(area)) BETWEEN 2 AND 120),
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  visible boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE travelbuddy_private.account_map_pins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON travelbuddy_private.account_map_pins FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON travelbuddy_private.account_map_pins TO travelbuddy_api_executor;
CREATE POLICY executor_account_map_pins ON travelbuddy_private.account_map_pins
  TO travelbuddy_api_executor USING (true) WITH CHECK (true);

CREATE FUNCTION travelbuddy_private.my_map_pin() RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'area', pin.area,
    'latitude', pin.latitude,
    'longitude', pin.longitude,
    'visible', pin.visible,
    'updatedAt', pin.updated_at
  )
  FROM travelbuddy_private.account_map_pins pin
  JOIN travelbuddy_backend.accounts a ON a.id = pin.account_id
  WHERE a.supabase_user_id = auth.uid()
$$;

CREATE FUNCTION travelbuddy_private.save_account_map_pin(input jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_account_id uuid;
  v_area text := trim(input->>'area');
  v_latitude numeric;
  v_longitude numeric;
  v_visible boolean;
BEGIN
  SELECT a.id INTO v_account_id
  FROM travelbuddy_backend.accounts a
  WHERE a.supabase_user_id = auth.uid()
    AND a.schema_version = 1
    AND a.data->>'status' = 'active'
    AND a.data->>'onboarding' = 'completed';

  IF v_account_id IS NULL THEN
    RAISE EXCEPTION 'Complete account setup to save an area pin.' USING ERRCODE = '42501';
  END IF;

  IF jsonb_typeof(input) IS DISTINCT FROM 'object'
    OR jsonb_typeof(input->'area') IS DISTINCT FROM 'string'
    OR length(v_area) NOT BETWEEN 2 AND 120
    OR jsonb_typeof(input->'latitude') IS DISTINCT FROM 'number'
    OR jsonb_typeof(input->'longitude') IS DISTINCT FROM 'number'
    OR (input ? 'visible' AND jsonb_typeof(input->'visible') IS DISTINCT FROM 'boolean')
  THEN
    RAISE EXCEPTION 'Check your area pin details.' USING ERRCODE = '22023';
  END IF;

  v_latitude := (input->>'latitude')::numeric;
  v_longitude := (input->>'longitude')::numeric;
  v_visible := coalesce((input->>'visible')::boolean, true);
  IF v_latitude NOT BETWEEN -90 AND 90 OR v_longitude NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Check your area pin coordinates.' USING ERRCODE = '22023';
  END IF;

  -- A two-decimal grid keeps shared pins at area-level precision.
  INSERT INTO travelbuddy_private.account_map_pins (account_id, area, latitude, longitude, visible)
  VALUES (v_account_id, v_area, round(v_latitude, 2), round(v_longitude, 2), v_visible)
  ON CONFLICT (account_id) DO UPDATE SET
    area = excluded.area,
    latitude = excluded.latitude,
    longitude = excluded.longitude,
    visible = excluded.visible,
    updated_at = clock_timestamp();

  RETURN travelbuddy_private.my_map_pin();
END $$;

CREATE FUNCTION travelbuddy_private.clear_account_map_pin() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  DELETE FROM travelbuddy_private.account_map_pins pin
  USING travelbuddy_backend.accounts a
  WHERE a.id = pin.account_id AND a.supabase_user_id = auth.uid()
$$;

CREATE FUNCTION travelbuddy_private.nearby_people(filters jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  safe_filters jsonb := coalesce(filters, '{}'::jsonb);
  v_role text := coalesce(nullif(trim(safe_filters->>'role'), ''), 'everyone');
  v_q text := lower(trim(coalesce(safe_filters->>'q', '')));
  v_location text := lower(trim(coalesce(safe_filters->>'location', '')));
  v_language text := lower(trim(coalesce(safe_filters->>'language', '')));
  result jsonb;
BEGIN
  IF jsonb_typeof(safe_filters) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid people filters.';
  END IF;
  IF v_role NOT IN ('everyone', 'buddies', 'travelers') THEN
    RAISE EXCEPTION 'Invalid people filter.';
  END IF;
  IF length(v_q) > 120 THEN
    RAISE EXCEPTION 'Invalid search query.';
  END IF;
  IF length(v_location) > 120 THEN
    RAISE EXCEPTION 'Invalid location filter.';
  END IF;
  IF length(v_language) > 60 THEN
    RAISE EXCEPTION 'Invalid language filter.';
  END IF;

  WITH candidates AS (
    SELECT
      a.id,
      a.updated_at,
      a.data->>'displayName' AS display_name,
      a.data->'avatarMediaId' AS avatar_media_id,
      (a.data->'roles' ?| ARRAY['provider', 'guide']) AS is_buddy,
      travelbuddy_private.profile_fields(a.data->'profileDetails') AS details
    FROM travelbuddy_backend.accounts a
    WHERE a.schema_version = 1
      AND a.data->>'status' = 'active'
      AND a.data->>'onboarding' = 'completed'
      AND a.data->'roles' ?| ARRAY['traveler', 'provider', 'guide']
  ), matches AS (
    SELECT
      c.*,
      coalesce(presence.accepting AND presence.last_seen > clock_timestamp() - interval '2 minutes', false) AS is_online,
      (
        SELECT count(*)::int FROM travelbuddy_backend.packages p
        WHERE p.owner_id = c.id AND p.published
      ) AS packages_count
    FROM candidates c
    LEFT JOIN travelbuddy_private.provider_presence presence ON presence.provider_id = c.id
    WHERE (v_role = 'everyone' OR (v_role = 'buddies' AND c.is_buddy) OR (v_role = 'travelers' AND NOT c.is_buddy))
      AND (
        v_q = '' OR strpos(lower(concat_ws(
          ' ',
          c.display_name,
          c.details->>'bio',
          c.details->>'homeBase',
          c.details->>'currentLocation',
          c.details->>'languages',
          CASE WHEN c.is_buddy THEN c.details->>'specialties' ELSE c.details->>'interests' END,
          CASE WHEN NOT c.is_buddy THEN c.details->>'travelStyle' END
        )), v_q) > 0
      )
      AND (
        v_location = '' OR strpos(
          lower(concat_ws(' ', c.details->>'homeBase', c.details->>'currentLocation')),
          v_location
        ) > 0
      )
      AND (v_language = '' OR strpos(lower(coalesce(c.details->>'languages', '')), v_language) > 0)
    ORDER BY is_online DESC, packages_count DESC, c.updated_at DESC, c.id
    LIMIT 100
  )
  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', a.id,
      'displayName', a.display_name,
      'roleKind', CASE WHEN a.is_buddy THEN 'buddy' ELSE 'traveler' END,
      'avatarMediaId', a.avatar_media_id,
      'homeBase', coalesce(a.details->>'homeBase', ''),
      'currentLocation', coalesce(a.details->>'currentLocation', ''),
      'languages', coalesce(a.details->>'languages', ''),
      'bio', coalesce(a.details->>'bio', ''),
      'interests', CASE WHEN NOT a.is_buddy THEN coalesce(a.details->>'interests', '') ELSE '' END,
      'travelStyle', CASE WHEN NOT a.is_buddy THEN coalesce(a.details->>'travelStyle', '') ELSE '' END,
      'specialties', CASE WHEN a.is_buddy THEN coalesce(a.details->>'specialties', '') ELSE '' END,
      'yearsExperience', CASE WHEN a.is_buddy THEN a.details->'yearsExperience' END,
      'online', a.is_online,
      'packagesCount', a.packages_count,
      'pin', CASE WHEN coalesce(pin.area, meeting.area) IS NOT NULL THEN jsonb_build_object(
        'area', coalesce(pin.area, meeting.area),
        'latitude', round(coalesce(pin.latitude, meeting.latitude)::numeric, 2),
        'longitude', round(coalesce(pin.longitude, meeting.longitude)::numeric, 2),
        'source', CASE WHEN pin.account_id IS NOT NULL THEN 'pin' ELSE 'meeting_point' END
      ) END
    )
    ORDER BY a.is_online DESC, a.packages_count DESC, a.updated_at DESC, a.id
  ), '[]'::jsonb) INTO result
  FROM matches a
  LEFT JOIN travelbuddy_private.account_map_pins pin ON pin.account_id = a.id AND pin.visible
  LEFT JOIN LATERAL (
    SELECT m.area, m.latitude, m.longitude
    FROM travelbuddy_private.meeting_points m
    JOIN travelbuddy_backend.packages p ON p.id = m.package_id
    WHERE a.is_buddy AND pin.account_id IS NULL AND p.owner_id = a.id AND p.published
    ORDER BY m.updated_at DESC, m.package_id
    LIMIT 1
  ) meeting ON true;

  RETURN result;
END $$;

CREATE FUNCTION travelbuddy_api.my_map_pin() RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT travelbuddy_private.my_map_pin()
$$;

CREATE FUNCTION travelbuddy_api.save_account_map_pin(input jsonb) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT travelbuddy_private.save_account_map_pin(input)
$$;

CREATE FUNCTION travelbuddy_api.clear_account_map_pin() RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT travelbuddy_private.clear_account_map_pin()
$$;

CREATE FUNCTION travelbuddy_api.nearby_people(filters jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT travelbuddy_private.nearby_people(filters)
$$;

GRANT CREATE ON SCHEMA travelbuddy_private TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.my_map_pin() OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.save_account_map_pin(jsonb) OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.clear_account_map_pin() OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.nearby_people(jsonb) OWNER TO travelbuddy_api_executor;
REVOKE CREATE ON SCHEMA travelbuddy_private FROM travelbuddy_api_executor;

REVOKE EXECUTE ON FUNCTION
  travelbuddy_private.my_map_pin(), travelbuddy_api.my_map_pin(),
  travelbuddy_private.save_account_map_pin(jsonb), travelbuddy_api.save_account_map_pin(jsonb),
  travelbuddy_private.clear_account_map_pin(), travelbuddy_api.clear_account_map_pin(),
  travelbuddy_private.nearby_people(jsonb), travelbuddy_api.nearby_people(jsonb)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
  travelbuddy_private.my_map_pin(), travelbuddy_api.my_map_pin(),
  travelbuddy_private.save_account_map_pin(jsonb), travelbuddy_api.save_account_map_pin(jsonb),
  travelbuddy_private.clear_account_map_pin(), travelbuddy_api.clear_account_map_pin()
TO authenticated;

GRANT EXECUTE ON FUNCTION travelbuddy_private.nearby_people(jsonb), travelbuddy_api.nearby_people(jsonb)
TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
