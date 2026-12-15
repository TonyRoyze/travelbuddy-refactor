-- Combined Wave 2 migration covering all 5 Wave 2 features:
--   1. Trip Planner (trips, trip_items)
--   2. Interactive Nearby People Map (account_map_pins, nearby_people)
--   3. Traveler Plans / Requests Board (traveler_plans)
--   4. Optional Local Guides for Booked Packages (booking_guide_addons)
--   5. Supplier / Partner Management Tools (supplier_partners, package_partner_links)


-- ============================================================================
-- 1. Trip Planner
-- ============================================================================

CREATE TABLE travelbuddy_private.trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES travelbuddy_backend.accounts(id) ON DELETE CASCADE,
  title varchar(140) NOT NULL,
  destination varchar(120) NOT NULL DEFAULT '',
  start_date date,
  end_date date,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (end_date >= start_date)
);
CREATE TABLE travelbuddy_private.trip_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES travelbuddy_private.trips(id) ON DELETE CASCADE,
  package_id varchar(80) REFERENCES travelbuddy_backend.packages(id) ON DELETE SET NULL,
  item_kind varchar(24) NOT NULL DEFAULT 'activity' CHECK (item_kind IN ('activity','tour','transport','custom')),
  day_number int NOT NULL DEFAULT 1 CHECK (day_number BETWEEN 1 AND 30),
  position int NOT NULL DEFAULT 0,
  title varchar(200) NOT NULL,
  destination varchar(120) NOT NULL DEFAULT '',
  start_time varchar(10) NOT NULL DEFAULT '',
  estimated_price_lkr numeric(12,2) NOT NULL DEFAULT 0 CHECK (estimated_price_lkr >= 0),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX trips_by_owner ON travelbuddy_private.trips (owner_id, updated_at DESC);
CREATE INDEX trip_items_by_day ON travelbuddy_private.trip_items (trip_id, day_number, position);
ALTER TABLE travelbuddy_private.trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE travelbuddy_private.trip_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON travelbuddy_private.trips, travelbuddy_private.trip_items FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON travelbuddy_private.trips, travelbuddy_private.trip_items TO travelbuddy_api_executor;
CREATE POLICY executor_trips ON travelbuddy_private.trips TO travelbuddy_api_executor USING (true) WITH CHECK (true);
CREATE POLICY executor_trip_items ON travelbuddy_private.trip_items TO travelbuddy_api_executor USING (true) WITH CHECK (true);

-- Reads and mutation responses share the same projection. Only the executor
-- can read these views, and the RPCs below always restrict access by owner.
CREATE VIEW travelbuddy_private.trip_item_details WITH (security_invoker = true) AS
SELECT i.id, i.trip_id, i.day_number, i.position, i.created_at,
  jsonb_build_object(
    'id', i.id, 'tripId', i.trip_id, 'packageId', i.package_id, 'itemKind', i.item_kind,
    'dayNumber', i.day_number, 'position', i.position, 'title', i.title,
    'destination', coalesce(p.destination, i.destination), 'startTime', i.start_time,
    'estimatedPriceLkr', i.estimated_price_lkr, 'notes', i.notes, 'createdAt', i.created_at,
    'image', p.data->>'image', 'price', p.price, 'duration', p.data->>'duration'
  ) AS item
FROM travelbuddy_private.trip_items i
LEFT JOIN travelbuddy_backend.packages p ON p.id = i.package_id AND p.published;

CREATE VIEW travelbuddy_private.trip_details WITH (security_invoker = true) AS
SELECT t.id, t.owner_id, t.updated_at,
  jsonb_build_object(
    'id', t.id, 'title', t.title, 'destination', t.destination,
    'startDate', t.start_date, 'endDate', t.end_date, 'notes', t.notes,
    'createdAt', t.created_at, 'updatedAt', t.updated_at,
    'items', coalesce((
      SELECT jsonb_agg(d.item ORDER BY d.day_number, d.position, d.created_at)
      FROM travelbuddy_private.trip_item_details d WHERE d.trip_id = t.id
    ), '[]'::jsonb)
  ) AS trip
FROM travelbuddy_private.trips t;
REVOKE ALL ON travelbuddy_private.trip_details, travelbuddy_private.trip_item_details FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON travelbuddy_private.trip_details, travelbuddy_private.trip_item_details TO travelbuddy_api_executor;

CREATE FUNCTION travelbuddy_private.trips() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  caller uuid := (travelbuddy_private.account()->>'id')::uuid;
BEGIN
  RETURN (SELECT coalesce(jsonb_agg(d.trip ORDER BY d.updated_at DESC), '[]'::jsonb)
          FROM travelbuddy_private.trip_details d WHERE d.owner_id = caller);
END $$;

CREATE FUNCTION travelbuddy_private.save_trip(input jsonb, trip_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  caller uuid := (travelbuddy_private.account()->>'id')::uuid;
  trip_title text := trim(input->>'title');
  place text := trim(coalesce(input->>'destination', ''));
  first_day text := nullif(input->>'startDate', '');
  last_day text := nullif(input->>'endDate', '');
  memo text := trim(coalesce(input->>'notes', ''));
  saved_id uuid;
BEGIN
  IF jsonb_typeof(input->'title') IS DISTINCT FROM 'string' OR length(trip_title) NOT BETWEEN 1 AND 140 THEN
    RAISE EXCEPTION 'Enter a trip name of 1 to 140 characters.';
  END IF;
  IF jsonb_typeof(input->'destination') <> 'string' OR length(place) > 120
    OR jsonb_typeof(input->'notes') <> 'string' OR length(memo) > 1500 THEN
    RAISE EXCEPTION 'Use up to 120 characters for the destination and 1500 for notes.';
  END IF;
  IF first_day !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR last_day !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
    RAISE EXCEPTION 'Enter dates in YYYY-MM-DD format.';
  END IF;
  IF last_day::date < first_day::date THEN
    RAISE EXCEPTION 'The end date cannot be before the start date.';
  END IF;
  IF trip_id IS NULL THEN
    INSERT INTO travelbuddy_private.trips (owner_id, title, destination, start_date, end_date, notes)
    VALUES (caller, trip_title, place, first_day::date, last_day::date, memo)
    RETURNING id INTO saved_id;
  ELSE
    UPDATE travelbuddy_private.trips SET title = trip_title, destination = place,
      start_date = first_day::date, end_date = last_day::date, notes = memo, updated_at = clock_timestamp()
    WHERE id = trip_id AND owner_id = caller RETURNING id INTO saved_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Trip not found.' USING ERRCODE = 'P0002'; END IF;
  END IF;
  RETURN (SELECT d.trip FROM travelbuddy_private.trip_details d WHERE d.id = saved_id AND d.owner_id = caller);
END $$;

CREATE FUNCTION travelbuddy_private.delete_trip(trip_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  caller uuid := (travelbuddy_private.account()->>'id')::uuid;
BEGIN
  DELETE FROM travelbuddy_private.trips WHERE id = trip_id AND owner_id = caller;
  IF NOT FOUND THEN RAISE EXCEPTION 'Trip not found.' USING ERRCODE = 'P0002'; END IF;
END $$;

CREATE FUNCTION travelbuddy_private.add_trip_item(trip_id uuid, input jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  caller uuid := (travelbuddy_private.account()->>'id')::uuid;
  kind text := coalesce(input->>'itemKind', 'activity');
  day_no int;
  package_key text := trim(input->>'packageId');
  pack travelbuddy_backend.packages;
  item_title text;
  place text;
  start_at text := coalesce(input->>'startTime', '');
  estimate numeric;
  memo text := trim(coalesce(input->>'notes', ''));
  next_position int;
  saved_id uuid;
BEGIN
  -- Serialize appends on the parent before computing the next position.
  PERFORM 1 FROM travelbuddy_private.trips t WHERE t.id = $1 AND t.owner_id = caller FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Trip not found.' USING ERRCODE = 'P0002'; END IF;
  IF jsonb_typeof(input) IS DISTINCT FROM 'object' OR kind NOT IN ('activity','tour','transport','custom')
    OR jsonb_typeof(input->'itemKind') <> 'string' THEN
    RAISE EXCEPTION 'Choose a valid stop type.';
  END IF;
  IF jsonb_typeof(input->'dayNumber') <> 'number' OR input->>'dayNumber' !~ '^([1-9]|[12][0-9]|30)$' THEN
    RAISE EXCEPTION 'Choose a day between 1 and 30.';
  END IF;
  day_no := coalesce((input->>'dayNumber')::int, 1);
  IF package_key IS NOT NULL THEN
    IF jsonb_typeof(input->'packageId') <> 'string' OR length(package_key) NOT BETWEEN 1 AND 80 THEN
      RAISE EXCEPTION 'Invalid experience.';
    END IF;
    SELECT p.* INTO pack FROM travelbuddy_backend.packages p WHERE p.id = package_key AND p.published;
    IF NOT FOUND THEN RAISE EXCEPTION 'Experience unavailable.' USING ERRCODE = 'P0002'; END IF;
  END IF;
  item_title := trim(coalesce(input->>'title', pack.title));
  place := trim(coalesce(input->>'destination', pack.destination, ''));
  IF jsonb_typeof(input->'title') <> 'string' OR item_title IS NULL OR length(item_title) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'Enter a stop name of 1 to 200 characters.';
  END IF;
  IF jsonb_typeof(input->'destination') <> 'string' OR length(place) > 120
    OR jsonb_typeof(input->'notes') <> 'string' OR length(memo) > 1500 THEN
    RAISE EXCEPTION 'Use up to 120 characters for the destination and 1500 for notes.';
  END IF;
  IF jsonb_typeof(input->'startTime') <> 'string' OR (start_at <> '' AND start_at !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') THEN
    RAISE EXCEPTION 'Enter a time in HH:MM format.';
  END IF;
  IF jsonb_typeof(input->'estimatedPriceLkr') <> 'number' THEN
    RAISE EXCEPTION 'Enter a numeric price.';
  END IF;
  estimate := coalesce((input->>'estimatedPriceLkr')::numeric, pack.price, 0);
  IF estimate NOT BETWEEN 0 AND 9999999999.99 OR estimate <> round(estimate, 2) THEN
    RAISE EXCEPTION 'Enter a non-negative price with up to two decimal places.';
  END IF;
  SELECT coalesce(max(i.position), -1) + 1 INTO next_position
  FROM travelbuddy_private.trip_items i WHERE i.trip_id = $1 AND i.day_number = day_no;
  INSERT INTO travelbuddy_private.trip_items
    (trip_id, package_id, item_kind, day_number, position, title, destination, start_time, estimated_price_lkr, notes)
  VALUES ($1, package_key, kind, day_no, next_position, item_title, place, start_at, estimate, memo)
  RETURNING id INTO saved_id;
  UPDATE travelbuddy_private.trips SET updated_at = clock_timestamp() WHERE id = $1 AND owner_id = caller;
  RETURN (SELECT d.item FROM travelbuddy_private.trip_item_details d WHERE d.id = saved_id);
END $$;

CREATE FUNCTION travelbuddy_private.remove_trip_item(item_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  caller uuid := (travelbuddy_private.account()->>'id')::uuid;
  parent_id uuid;
BEGIN
  SELECT t.id INTO parent_id FROM travelbuddy_private.trips t
  JOIN travelbuddy_private.trip_items i ON i.trip_id = t.id
  WHERE i.id = item_id AND t.owner_id = caller FOR UPDATE OF t;
  IF NOT FOUND THEN RAISE EXCEPTION 'Stop not found.' USING ERRCODE = 'P0002'; END IF;
  DELETE FROM travelbuddy_private.trip_items WHERE id = item_id AND trip_id = parent_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Stop not found.' USING ERRCODE = 'P0002'; END IF;
  UPDATE travelbuddy_private.trips SET updated_at = clock_timestamp() WHERE id = parent_id AND owner_id = caller;
END $$;

GRANT CREATE ON SCHEMA travelbuddy_private TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.trips() OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.save_trip(jsonb,uuid) OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.delete_trip(uuid) OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.add_trip_item(uuid,jsonb) OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.remove_trip_item(uuid) OWNER TO travelbuddy_api_executor;
REVOKE CREATE ON SCHEMA travelbuddy_private FROM travelbuddy_api_executor;

CREATE FUNCTION travelbuddy_api.trips() RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT travelbuddy_private.trips() $$;
CREATE FUNCTION travelbuddy_api.save_trip(input jsonb, trip_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT travelbuddy_private.save_trip(input, trip_id) $$;
CREATE FUNCTION travelbuddy_api.delete_trip(trip_id uuid) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT travelbuddy_private.delete_trip(trip_id) $$;
CREATE FUNCTION travelbuddy_api.add_trip_item(trip_id uuid, input jsonb) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT travelbuddy_private.add_trip_item(trip_id, input) $$;
CREATE FUNCTION travelbuddy_api.remove_trip_item(item_id uuid) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT travelbuddy_private.remove_trip_item(item_id) $$;

REVOKE EXECUTE ON FUNCTION
  travelbuddy_private.trips(), travelbuddy_private.save_trip(jsonb,uuid), travelbuddy_private.delete_trip(uuid),
  travelbuddy_private.add_trip_item(uuid,jsonb), travelbuddy_private.remove_trip_item(uuid),
  travelbuddy_api.trips(), travelbuddy_api.save_trip(jsonb,uuid), travelbuddy_api.delete_trip(uuid),
  travelbuddy_api.add_trip_item(uuid,jsonb), travelbuddy_api.remove_trip_item(uuid)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION
  travelbuddy_private.trips(), travelbuddy_private.save_trip(jsonb,uuid), travelbuddy_private.delete_trip(uuid),
  travelbuddy_private.add_trip_item(uuid,jsonb), travelbuddy_private.remove_trip_item(uuid),
  travelbuddy_api.trips(), travelbuddy_api.save_trip(jsonb,uuid), travelbuddy_api.delete_trip(uuid),
  travelbuddy_api.add_trip_item(uuid,jsonb), travelbuddy_api.remove_trip_item(uuid)
TO authenticated;

-- ============================================================================
-- 2. Interactive Nearby People Map
-- ============================================================================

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

-- ============================================================================
-- 3. Traveler Plans & Local Buddy Requests
-- ============================================================================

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

-- ============================================================================
-- 4. Optional Local Guides for Booked Packages
-- ============================================================================

CREATE TABLE travelbuddy_private.booking_guide_addons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL UNIQUE REFERENCES travelbuddy_backend.scheduled_bookings(id) ON DELETE CASCADE,
  traveler_id uuid NOT NULL REFERENCES travelbuddy_backend.accounts(id) ON DELETE CASCADE,
  guide_id uuid NOT NULL REFERENCES travelbuddy_backend.accounts(id) ON DELETE CASCADE,
  guide_name varchar(120) NOT NULL,
  guide_avatar_media_id uuid,
  guide_languages text NOT NULL DEFAULT '',
  guide_home_base varchar(120) NOT NULL DEFAULT '',
  daily_fee_lkr numeric(12,2) NOT NULL DEFAULT 8500 CHECK (daily_fee_lkr >= 0),
  notes text NOT NULL DEFAULT '',
  status varchar(20) NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'confirmed', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX booking_guide_addons_traveler_idx
  ON travelbuddy_private.booking_guide_addons (traveler_id, created_at DESC);
CREATE INDEX booking_guide_addons_guide_idx
  ON travelbuddy_private.booking_guide_addons (guide_id, status);

ALTER TABLE travelbuddy_private.booking_guide_addons ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON travelbuddy_private.booking_guide_addons FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON travelbuddy_private.booking_guide_addons TO travelbuddy_api_executor;
CREATE POLICY api_executor_access ON travelbuddy_private.booking_guide_addons
  TO travelbuddy_api_executor USING (true) WITH CHECK (true);

CREATE FUNCTION travelbuddy_private.local_guide_daily_fee(raw_fee text) RETURNS numeric
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE
    WHEN raw_fee ~ '^[0-9]+(\.[0-9]{1,2})?$'
      AND length(ltrim(split_part(raw_fee, '.', 1), '0')) <= 10
    THEN raw_fee::numeric(12,2)
    ELSE 8500
  END
$$;

CREATE FUNCTION travelbuddy_private.booking_guide_addon_data(addon travelbuddy_private.booking_guide_addons)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'id', addon.id,
    'bookingId', addon.booking_id,
    'guideId', addon.guide_id,
    'guideName', addon.guide_name,
    'guideAvatarMediaId', addon.guide_avatar_media_id,
    'guideLanguages', addon.guide_languages,
    'guideHomeBase', addon.guide_home_base,
    'dailyFeeLkr', addon.daily_fee_lkr,
    'notes', addon.notes,
    'status', addon.status,
    'createdAt', addon.created_at,
    'updatedAt', addon.updated_at
  )
$$;

CREATE FUNCTION travelbuddy_private.lock_upcoming_guide_booking(booking_id uuid, caller_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  booking travelbuddy_backend.scheduled_bookings;
BEGIN
  -- Serialize guide changes with one another and with booking cancellation.
  SELECT b.* INTO booking
  FROM travelbuddy_backend.scheduled_bookings b
  JOIN travelbuddy_backend.booking_orders o ON o.id = b.order_id
  WHERE b.id = booking_id AND o.traveler_id = caller_id
  FOR NO KEY UPDATE OF b;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found.' USING ERRCODE = '42501';
  END IF;
  IF travelbuddy_private.booking_data_core(booking)->>'status' IS DISTINCT FROM 'Upcoming' THEN
    RAISE EXCEPTION 'Local guides can only be changed on upcoming bookings.';
  END IF;
END $$;

CREATE FUNCTION travelbuddy_private.available_local_guides(destination text DEFAULT '') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  caller_id uuid := (travelbuddy_private.account()->>'id')::uuid;
  destination_search text := lower(trim(coalesce(destination, '')));
  result jsonb;
BEGIN
  WITH profiles AS (
    SELECT
      a.id,
      a.data->>'displayName' AS display_name,
      a.data->'avatarMediaId' AS avatar_media_id,
      travelbuddy_private.profile_fields(a.data->'profileDetails') AS details,
      travelbuddy_private.local_guide_daily_fee(a.data->'profileDetails'->>'guideDailyFeeLkr') AS daily_fee_lkr
    FROM travelbuddy_backend.accounts a
    WHERE a.id <> caller_id
      AND a.schema_version = 1
      AND a.data->>'status' = 'active'
      AND a.data->>'onboarding' = 'completed'
      AND a.data->'roles' ?| ARRAY['guide', 'provider']
  ), guides AS (
    SELECT
      profiles.*,
      CASE WHEN jsonb_typeof(details->'yearsExperience') = 'number'
        THEN (details->>'yearsExperience')::numeric
      END AS years_experience,
      destination_search <> '' AND (
        strpos(lower(details->>'homeBase'), destination_search) > 0
        OR strpos(lower(details->>'currentLocation'), destination_search) > 0
      ) AS matches_destination
    FROM profiles
  )
  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', id,
      'displayName', display_name,
      'avatarMediaId', avatar_media_id,
      'homeBase', details->>'homeBase',
      'currentLocation', details->>'currentLocation',
      'languages', details->>'languages',
      'specialties', details->>'specialties',
      'yearsExperience', years_experience,
      'bio', details->>'bio',
      'dailyFeeLkr', daily_fee_lkr,
      'matchesDestination', matches_destination
    ) ORDER BY matches_destination DESC, years_experience DESC NULLS LAST, display_name, id
  ), '[]'::jsonb) INTO result
  FROM guides;
  RETURN result;
END $$;

CREATE FUNCTION travelbuddy_private.booking_guide_addons() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  caller_id uuid := (travelbuddy_private.account()->>'id')::uuid;
BEGIN
  RETURN (
    SELECT coalesce(jsonb_agg(
      travelbuddy_private.booking_guide_addon_data(addon) ORDER BY addon.created_at DESC, addon.id
    ), '[]'::jsonb)
    FROM travelbuddy_private.booking_guide_addons addon
    WHERE addon.traveler_id = caller_id
  );
END $$;

CREATE FUNCTION travelbuddy_private.attach_booking_guide(booking_id uuid, guide_id uuid, notes text DEFAULT '')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  caller_id uuid := (travelbuddy_private.account()->>'id')::uuid;
  clean_notes text := trim(coalesce(notes, ''));
  guide jsonb;
  details jsonb;
  saved travelbuddy_private.booking_guide_addons;
BEGIN
  IF length(clean_notes) > 500 THEN
    RAISE EXCEPTION 'Keep guide notes to 500 characters or fewer.';
  END IF;

  PERFORM travelbuddy_private.lock_upcoming_guide_booking(booking_id, caller_id);

  SELECT a.data INTO guide FROM travelbuddy_backend.accounts a
  WHERE a.id = guide_id AND a.id <> caller_id
    AND a.schema_version = 1
    AND a.data->>'status' = 'active'
    AND a.data->>'onboarding' = 'completed'
    AND a.data->'roles' ?| ARRAY['guide', 'provider'];
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This local guide is unavailable.';
  END IF;

  details := travelbuddy_private.profile_fields(guide->'profileDetails');
  INSERT INTO travelbuddy_private.booking_guide_addons (
    booking_id, traveler_id, guide_id, guide_name, guide_avatar_media_id,
    guide_languages, guide_home_base, daily_fee_lkr, notes
  ) VALUES (
    booking_id, caller_id, guide_id, guide->>'displayName', nullif(guide->>'avatarMediaId', '')::uuid,
    details->>'languages', details->>'homeBase',
    travelbuddy_private.local_guide_daily_fee(guide->'profileDetails'->>'guideDailyFeeLkr'),
    clean_notes
  )
  ON CONFLICT ON CONSTRAINT booking_guide_addons_booking_id_key DO UPDATE SET
    guide_id = excluded.guide_id,
    guide_name = excluded.guide_name,
    guide_avatar_media_id = excluded.guide_avatar_media_id,
    guide_languages = excluded.guide_languages,
    guide_home_base = excluded.guide_home_base,
    daily_fee_lkr = excluded.daily_fee_lkr,
    notes = excluded.notes,
    status = 'requested',
    updated_at = clock_timestamp()
  RETURNING * INTO saved;

  RETURN travelbuddy_private.booking_guide_addon_data(saved);
END $$;

CREATE FUNCTION travelbuddy_private.remove_booking_guide(booking_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  caller_id uuid := (travelbuddy_private.account()->>'id')::uuid;
BEGIN
  PERFORM travelbuddy_private.lock_upcoming_guide_booking(booking_id, caller_id);

  DELETE FROM travelbuddy_private.booking_guide_addons addon
  WHERE addon.booking_id = remove_booking_guide.booking_id AND addon.traveler_id = caller_id;
END $$;

CREATE FUNCTION travelbuddy_api.available_local_guides(destination text DEFAULT '') RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT travelbuddy_private.available_local_guides(destination)
$$;

CREATE FUNCTION travelbuddy_api.booking_guide_addons() RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT travelbuddy_private.booking_guide_addons()
$$;

CREATE FUNCTION travelbuddy_api.attach_booking_guide(booking_id uuid, guide_id uuid, notes text DEFAULT '')
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT travelbuddy_private.attach_booking_guide(booking_id, guide_id, notes)
$$;

CREATE FUNCTION travelbuddy_api.remove_booking_guide(booking_id uuid) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT travelbuddy_private.remove_booking_guide(booking_id)
$$;

GRANT CREATE ON SCHEMA travelbuddy_private TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.local_guide_daily_fee(text) OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.booking_guide_addon_data(travelbuddy_private.booking_guide_addons) OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.lock_upcoming_guide_booking(uuid, uuid) OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.available_local_guides(text) OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.booking_guide_addons() OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.attach_booking_guide(uuid, uuid, text) OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.remove_booking_guide(uuid) OWNER TO travelbuddy_api_executor;
REVOKE CREATE ON SCHEMA travelbuddy_private FROM travelbuddy_api_executor;

REVOKE ALL ON FUNCTION
  travelbuddy_private.local_guide_daily_fee(text),
  travelbuddy_private.booking_guide_addon_data(travelbuddy_private.booking_guide_addons),
  travelbuddy_private.lock_upcoming_guide_booking(uuid, uuid),
  travelbuddy_private.available_local_guides(text), travelbuddy_api.available_local_guides(text),
  travelbuddy_private.booking_guide_addons(), travelbuddy_api.booking_guide_addons(),
  travelbuddy_private.attach_booking_guide(uuid, uuid, text), travelbuddy_api.attach_booking_guide(uuid, uuid, text),
  travelbuddy_private.remove_booking_guide(uuid), travelbuddy_api.remove_booking_guide(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
  travelbuddy_private.available_local_guides(text), travelbuddy_api.available_local_guides(text),
  travelbuddy_private.booking_guide_addons(), travelbuddy_api.booking_guide_addons(),
  travelbuddy_private.attach_booking_guide(uuid, uuid, text), travelbuddy_api.attach_booking_guide(uuid, uuid, text),
  travelbuddy_private.remove_booking_guide(uuid), travelbuddy_api.remove_booking_guide(uuid)
  TO authenticated;

-- ============================================================================
-- 5. Supplier / Partner Management Tools
-- ============================================================================

-- Partner directories are personal, even when an admin can assign any package.
CREATE TABLE travelbuddy_private.supplier_partners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES travelbuddy_backend.accounts(id) ON DELETE CASCADE,
  name varchar(160) NOT NULL,
  partner_type varchar(40) NOT NULL CHECK (partner_type IN ('transport', 'hotel', 'guide_agency', 'activity_operator', 'restaurant', 'other')),
  contact_name varchar(120) NOT NULL DEFAULT '',
  contact_email varchar(160) NOT NULL DEFAULT '',
  contact_phone varchar(40) NOT NULL DEFAULT '',
  location varchar(120) NOT NULL DEFAULT '',
  commission_rate numeric(5,2) NOT NULL DEFAULT 0 CHECK (commission_rate BETWEEN 0 AND 100),
  status varchar(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'archived')),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE travelbuddy_private.package_partner_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  package_id varchar(80) NOT NULL REFERENCES travelbuddy_backend.packages(id) ON DELETE CASCADE,
  partner_id uuid NOT NULL REFERENCES travelbuddy_private.supplier_partners(id) ON DELETE CASCADE,
  role_label varchar(120) NOT NULL DEFAULT '',
  cost_lkr numeric(12,2) NOT NULL DEFAULT 0 CHECK (cost_lkr >= 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT package_partner_pair UNIQUE (package_id, partner_id)
);

CREATE INDEX supplier_partners_owner_status_idx ON travelbuddy_private.supplier_partners (owner_id, status, updated_at DESC);
CREATE INDEX package_partner_links_partner_idx ON travelbuddy_private.package_partner_links (partner_id);
CREATE INDEX package_partner_links_package_idx ON travelbuddy_private.package_partner_links (package_id);

ALTER TABLE travelbuddy_private.supplier_partners ENABLE ROW LEVEL SECURITY;
ALTER TABLE travelbuddy_private.package_partner_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON travelbuddy_private.supplier_partners, travelbuddy_private.package_partner_links FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON travelbuddy_private.supplier_partners, travelbuddy_private.package_partner_links TO travelbuddy_api_executor;
CREATE POLICY supplier_partners_executor ON travelbuddy_private.supplier_partners
  TO travelbuddy_api_executor USING (true) WITH CHECK (true);
CREATE POLICY package_partner_links_executor ON travelbuddy_private.package_partner_links
  TO travelbuddy_api_executor USING (true) WITH CHECK (true);

CREATE FUNCTION travelbuddy_private.require_partner_manager() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor jsonb := travelbuddy_private.account();
BEGIN
  IF actor->>'onboarding' IS DISTINCT FROM 'completed'
     OR (actor->'roles' ?| ARRAY['provider','guide','admin']) IS NOT TRUE THEN
    RAISE EXCEPTION 'A Local Buddy or admin account is required.' USING ERRCODE = '42501';
  END IF;
  RETURN actor;
END $$;

CREATE FUNCTION travelbuddy_private.partner_json(p travelbuddy_private.supplier_partners) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'id', p.id, 'name', p.name, 'partnerType', p.partner_type,
    'contactName', p.contact_name, 'contactEmail', p.contact_email, 'contactPhone', p.contact_phone,
    'location', p.location, 'commissionRate', p.commission_rate, 'status', p.status,
    'notes', p.notes, 'createdAt', p.created_at, 'updatedAt', p.updated_at
  )
$$;

CREATE FUNCTION travelbuddy_private.partner_link_json(
  link travelbuddy_private.package_partner_links, partner_name text, package_title text
) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'id', link.id, 'partnerId', link.partner_id, 'partnerName', partner_name,
    'packageId', link.package_id, 'packageTitle', package_title,
    'roleLabel', link.role_label, 'costLkr', link.cost_lkr, 'createdAt', link.created_at
  )
$$;

CREATE FUNCTION travelbuddy_private.supplier_partners() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor jsonb := travelbuddy_private.require_partner_manager();
  actor_id uuid := (actor->>'id')::uuid;
BEGIN
  RETURN jsonb_build_object(
    'partners', coalesce((
      SELECT jsonb_agg(travelbuddy_private.partner_json(p) ORDER BY p.updated_at DESC, p.id)
      FROM travelbuddy_private.supplier_partners p WHERE p.owner_id = actor_id
    ), '[]'::jsonb),
    'links', coalesce((
      SELECT jsonb_agg(travelbuddy_private.partner_link_json(l, p.name, pkg.title) ORDER BY l.created_at DESC, l.id)
      FROM travelbuddy_private.package_partner_links l
      JOIN travelbuddy_private.supplier_partners p ON p.id = l.partner_id
      JOIN travelbuddy_backend.packages pkg ON pkg.id = l.package_id
      WHERE p.owner_id = actor_id
    ), '[]'::jsonb),
    'packages', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', pkg.id, 'title', pkg.title, 'destination', pkg.destination, 'published', pkg.published
      ) ORDER BY pkg.updated_at DESC, pkg.id)
      FROM travelbuddy_backend.packages pkg
      WHERE pkg.owner_id = actor_id OR actor->'roles' ? 'admin'
    ), '[]'::jsonb)
  );
END $$;

CREATE FUNCTION travelbuddy_private.save_supplier_partner(input jsonb, partner_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor_id uuid := (travelbuddy_private.require_partner_manager()->>'id')::uuid;
  partner travelbuddy_private.supplier_partners;
  rate numeric;
BEGIN
  IF jsonb_typeof(input) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Check the partner details.';
  END IF;
  partner.name := travelbuddy_private.editor_text(input->'name', 'partner name', 2, 160);
  partner.partner_type := travelbuddy_private.editor_text(input->'partnerType', 'partner type', 1, 40);
  partner.status := travelbuddy_private.editor_text(coalesce(input->'status', '"active"'), 'status', 1, 20);
  IF partner.partner_type NOT IN ('transport', 'hotel', 'guide_agency', 'activity_operator', 'restaurant', 'other')
     OR partner.status NOT IN ('active', 'paused', 'archived') THEN
    RAISE EXCEPTION 'Check the partner type and status.';
  END IF;
  partner.contact_name := travelbuddy_private.editor_text(coalesce(input->'contactName', '""'), 'contact name', 0, 120);
  partner.contact_email := travelbuddy_private.editor_text(coalesce(input->'contactEmail', '""'), 'contact email', 0, 160);
  partner.contact_phone := travelbuddy_private.editor_text(coalesce(input->'contactPhone', '""'), 'contact phone', 0, 40);
  partner.location := travelbuddy_private.editor_text(coalesce(input->'location', '""'), 'location', 0, 120);
  partner.notes := travelbuddy_private.editor_text(coalesce(input->'notes', '""'), 'notes', 0, 1500);
  rate := travelbuddy_private.editor_number(coalesce(input->'commissionRate', '0'), 'commission rate', 0, 100);
  IF rate <> round(rate, 2) THEN RAISE EXCEPTION 'Use up to two decimal places for commission.'; END IF;

  IF partner_id IS NULL THEN
    INSERT INTO travelbuddy_private.supplier_partners
      (owner_id, name, partner_type, contact_name, contact_email, contact_phone, location, commission_rate, status, notes)
    VALUES (actor_id, partner.name, partner.partner_type, partner.contact_name, partner.contact_email,
            partner.contact_phone, partner.location, rate, partner.status, partner.notes)
    RETURNING * INTO partner;
  ELSE
    UPDATE travelbuddy_private.supplier_partners p SET
      name = partner.name, partner_type = partner.partner_type, contact_name = partner.contact_name,
      contact_email = partner.contact_email, contact_phone = partner.contact_phone, location = partner.location,
      commission_rate = rate, status = partner.status, notes = partner.notes, updated_at = clock_timestamp()
    WHERE p.id = partner_id AND p.owner_id = actor_id
    RETURNING * INTO partner;
    IF NOT FOUND THEN RAISE EXCEPTION 'Partner not found.' USING ERRCODE = '42501'; END IF;
  END IF;
  RETURN travelbuddy_private.partner_json(partner);
END $$;

CREATE FUNCTION travelbuddy_private.delete_supplier_partner(partner_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor_id uuid := (travelbuddy_private.require_partner_manager()->>'id')::uuid;
BEGIN
  DELETE FROM travelbuddy_private.supplier_partners p WHERE p.id = partner_id AND p.owner_id = actor_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Partner not found.' USING ERRCODE = '42501'; END IF;
END $$;

CREATE FUNCTION travelbuddy_private.link_package_partner(
  package_id text, partner_id uuid, role_label text DEFAULT '', cost_lkr numeric DEFAULT 0
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor jsonb := travelbuddy_private.require_partner_manager();
  actor_id uuid := (actor->>'id')::uuid;
  partner_name text;
  package_title text;
  saved travelbuddy_private.package_partner_links;
BEGIN
  IF role_label IS NULL OR length(trim(role_label)) > 120 THEN
    RAISE EXCEPTION 'Use up to 120 characters for the role.';
  END IF;
  IF cost_lkr IS NULL OR cost_lkr NOT BETWEEN 0 AND 9999999999.99 OR cost_lkr <> round(cost_lkr, 2) THEN
    RAISE EXCEPTION 'Enter a valid non-negative LKR cost with up to two decimal places.';
  END IF;

  SELECT p.name INTO partner_name FROM travelbuddy_private.supplier_partners p
  WHERE p.id = partner_id AND p.owner_id = actor_id AND p.status = 'active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active partner.' USING ERRCODE = '42501'; END IF;
  SELECT pkg.title INTO package_title FROM travelbuddy_backend.packages pkg
  WHERE pkg.id = package_id AND (pkg.owner_id = actor_id OR actor->'roles' ? 'admin') FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Package not found.' USING ERRCODE = '42501'; END IF;

  INSERT INTO travelbuddy_private.package_partner_links (package_id, partner_id, role_label, cost_lkr)
  VALUES (package_id, partner_id, trim(role_label), cost_lkr)
  ON CONFLICT ON CONSTRAINT package_partner_pair DO UPDATE
    SET role_label = excluded.role_label, cost_lkr = excluded.cost_lkr
  RETURNING * INTO saved;
  RETURN travelbuddy_private.partner_link_json(saved, partner_name, package_title);
END $$;

CREATE FUNCTION travelbuddy_private.unlink_package_partner(link_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor_id uuid := (travelbuddy_private.require_partner_manager()->>'id')::uuid;
BEGIN
  DELETE FROM travelbuddy_private.package_partner_links l
  USING travelbuddy_private.supplier_partners p
  WHERE l.id = link_id AND l.partner_id = p.id AND p.owner_id = actor_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Assignment not found.' USING ERRCODE = '42501'; END IF;
END $$;

CREATE FUNCTION travelbuddy_api.supplier_partners() RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT travelbuddy_private.supplier_partners()
$$;
CREATE FUNCTION travelbuddy_api.save_supplier_partner(input jsonb, partner_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT travelbuddy_private.save_supplier_partner(input, partner_id)
$$;
CREATE FUNCTION travelbuddy_api.delete_supplier_partner(partner_id uuid) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT travelbuddy_private.delete_supplier_partner(partner_id)
$$;
CREATE FUNCTION travelbuddy_api.link_package_partner(
  package_id text, partner_id uuid, role_label text DEFAULT '', cost_lkr numeric DEFAULT 0
) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT travelbuddy_private.link_package_partner(package_id, partner_id, role_label, cost_lkr)
$$;
CREATE FUNCTION travelbuddy_api.unlink_package_partner(link_id uuid) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT travelbuddy_private.unlink_package_partner(link_id)
$$;

GRANT CREATE ON SCHEMA travelbuddy_private TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.require_partner_manager() OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.partner_json(travelbuddy_private.supplier_partners) OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.partner_link_json(travelbuddy_private.package_partner_links, text, text) OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.supplier_partners() OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.save_supplier_partner(jsonb, uuid) OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.delete_supplier_partner(uuid) OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.link_package_partner(text, uuid, text, numeric) OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.unlink_package_partner(uuid) OWNER TO travelbuddy_api_executor;
REVOKE CREATE ON SCHEMA travelbuddy_private FROM travelbuddy_api_executor;

REVOKE ALL ON FUNCTION
  travelbuddy_private.require_partner_manager(),
  travelbuddy_private.partner_json(travelbuddy_private.supplier_partners),
  travelbuddy_private.partner_link_json(travelbuddy_private.package_partner_links, text, text),
  travelbuddy_private.supplier_partners(), travelbuddy_api.supplier_partners(),
  travelbuddy_private.save_supplier_partner(jsonb, uuid), travelbuddy_api.save_supplier_partner(jsonb, uuid),
  travelbuddy_private.delete_supplier_partner(uuid), travelbuddy_api.delete_supplier_partner(uuid),
  travelbuddy_private.link_package_partner(text, uuid, text, numeric), travelbuddy_api.link_package_partner(text, uuid, text, numeric),
  travelbuddy_private.unlink_package_partner(uuid), travelbuddy_api.unlink_package_partner(uuid)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION
  travelbuddy_private.supplier_partners(), travelbuddy_api.supplier_partners(),
  travelbuddy_private.save_supplier_partner(jsonb, uuid), travelbuddy_api.save_supplier_partner(jsonb, uuid),
  travelbuddy_private.delete_supplier_partner(uuid), travelbuddy_api.delete_supplier_partner(uuid),
  travelbuddy_private.link_package_partner(text, uuid, text, numeric), travelbuddy_api.link_package_partner(text, uuid, text, numeric),
  travelbuddy_private.unlink_package_partner(uuid), travelbuddy_api.unlink_package_partner(uuid)
TO authenticated;

NOTIFY pgrst, 'reload schema';
