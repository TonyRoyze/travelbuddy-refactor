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

NOTIFY pgrst, 'reload schema';
