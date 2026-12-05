-- Full traveler profile support: current/visiting location, public traveler profile RPC,
-- and public avatar reading for active, onboarded accounts.

CREATE OR REPLACE FUNCTION travelbuddy_private.profile_fields(raw jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT travelbuddy_private.profile_fields_without_currency(raw)
    || jsonb_build_object(
      'displayCurrency', coalesce(raw->>'displayCurrency', 'LKR'),
      'currentLocation', coalesce(raw->>'currentLocation', '')
    )
$$;

CREATE OR REPLACE FUNCTION travelbuddy_private.save_profile(input jsonb, expected_revision int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  a jsonb := travelbuddy_private.account();
  currency text;
  current_location text;
  details jsonb;
  result jsonb;
BEGIN
  IF jsonb_typeof(input) IS DISTINCT FROM 'object'
    OR jsonb_typeof(input->'profileDetails') IS DISTINCT FROM 'object'
  THEN
    RAISE EXCEPTION 'Check your profile details.';
  END IF;
  details := input->'profileDetails';
  currency := coalesce(details->>'displayCurrency', a->'profileDetails'->>'displayCurrency', 'LKR');
  IF currency NOT IN ('LKR','USD','EUR','GBP','AUD','CAD','INR','JPY','SGD','CNY','AED','CHF','NZD')
    OR (details ? 'displayCurrency' AND jsonb_typeof(details->'displayCurrency') IS DISTINCT FROM 'string')
  THEN
    RAISE EXCEPTION 'Choose a supported display currency.';
  END IF;
  IF details ? 'currentLocation' THEN
    IF jsonb_typeof(details->'currentLocation') IS DISTINCT FROM 'string'
      OR length(trim(details->>'currentLocation')) > 120
    THEN
      RAISE EXCEPTION 'Check the length and format of your current location.';
    END IF;
    current_location := trim(details->>'currentLocation');
  ELSE
    current_location := coalesce(a->'profileDetails'->>'currentLocation', '');
  END IF;
  result := travelbuddy_private.save_profile_without_currency(
    jsonb_set(input, '{profileDetails}', details - ARRAY['displayCurrency', 'currentLocation']),
    expected_revision
  );
  UPDATE travelbuddy_backend.accounts
  SET data = jsonb_set(
    jsonb_set(data, '{profileDetails,displayCurrency}', to_jsonb(currency)),
    '{profileDetails,currentLocation}',
    to_jsonb(current_location)
  )
  WHERE id = (result->>'id')::uuid;
  RETURN travelbuddy_private.account();
END $$;

CREATE FUNCTION travelbuddy_private.traveler_profile(profile_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  a travelbuddy_backend.accounts;
  details jsonb;
BEGIN
  SELECT * INTO a
  FROM travelbuddy_backend.accounts
  WHERE id = profile_id
    AND schema_version = 1
    AND data->>'status' = 'active'
    AND data->>'onboarding' = 'completed'
    AND data->'roles' ? 'traveler';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Traveler profile not found.' USING ERRCODE = 'P0002';
  END IF;
  details := travelbuddy_private.profile_fields(a.data->'profileDetails')
    - ARRAY['displayCurrency', 'specialties', 'yearsExperience'];
  RETURN jsonb_build_object(
    'id', a.id,
    'displayName', a.data->>'displayName',
    'avatarMediaId', a.data->'avatarMediaId',
    'isBuddy', coalesce(a.data->'roles' ?| ARRAY['provider', 'guide'], false),
    'profileDetails', details
  );
END $$;

CREATE FUNCTION travelbuddy_api.traveler_profile(profile_id uuid) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT travelbuddy_private.traveler_profile(profile_id)
$$;

CREATE OR REPLACE FUNCTION travelbuddy_private.media_path(media_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  asset travelbuddy_backend.media_assets;
  account_id uuid;
BEGIN
  SELECT id INTO account_id
  FROM travelbuddy_backend.accounts
  WHERE supabase_user_id = auth.uid() AND data->>'status' = 'active';
  SELECT * INTO asset FROM travelbuddy_backend.media_assets WHERE id = media_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Media not found.' USING ERRCODE = '42501';
  END IF;
  IF asset.owner_id = account_id
    OR EXISTS (
      SELECT 1 FROM travelbuddy_backend.packages p
      LEFT JOIN travelbuddy_backend.accounts a ON a.id = p.owner_id
      WHERE p.published AND (p.owner_id IS NULL OR a.data->>'status' = 'active')
        AND (p.data->'gallery' ? ('/api/media/' || media_id::text) OR p.data->'videoIds' ? media_id::text)
    )
    OR EXISTS (
      SELECT 1 FROM travelbuddy_backend.accounts a
      WHERE a.data->>'status' = 'active'
        AND a.data->>'onboarding' = 'completed'
        AND a.data->>'avatarMediaId' = media_id::text
    )
    OR EXISTS (
      SELECT 1 FROM travelbuddy_backend.accounts a
      WHERE a.data->>'status' = 'active'
        AND a.data->>'onboarding' = 'completed'
        AND a.data->'roles' ?| ARRAY['provider', 'guide']
        AND a.data->'profileVideoIds' ? media_id::text
    )
    OR EXISTS (
      SELECT 1 FROM travelbuddy_backend.scheduled_bookings b
      JOIN travelbuddy_backend.booking_orders o ON o.id = b.order_id
      WHERE o.traveler_id = account_id
        AND (b.snapshot->'gallery' ? ('/api/media/' || media_id::text) OR b.snapshot->'videoIds' ? media_id::text)
    )
  THEN
    RETURN asset.storage_path;
  END IF;
  RAISE EXCEPTION 'Media not found.' USING ERRCODE = '42501';
END $$;

GRANT CREATE ON SCHEMA travelbuddy_private TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.profile_fields(jsonb) OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.save_profile(jsonb, int) OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.traveler_profile(uuid) OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.media_path(uuid) OWNER TO travelbuddy_api_executor;
REVOKE CREATE ON SCHEMA travelbuddy_private FROM travelbuddy_api_executor;

REVOKE ALL ON FUNCTION travelbuddy_private.profile_fields(jsonb) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION travelbuddy_private.save_profile(jsonb, int) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION travelbuddy_private.save_profile(jsonb, int) TO authenticated;
REVOKE ALL ON FUNCTION travelbuddy_private.traveler_profile(uuid), travelbuddy_api.traveler_profile(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION travelbuddy_private.traveler_profile(uuid), travelbuddy_api.traveler_profile(uuid) TO anon, authenticated;
REVOKE ALL ON FUNCTION travelbuddy_private.media_path(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION travelbuddy_private.media_path(uuid) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
