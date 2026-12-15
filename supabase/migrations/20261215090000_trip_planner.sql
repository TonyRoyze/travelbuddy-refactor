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
NOTIFY pgrst, 'reload schema';
