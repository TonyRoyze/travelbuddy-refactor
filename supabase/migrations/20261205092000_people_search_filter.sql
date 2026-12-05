-- Public search and filtering across active, completed accounts
-- supporting Everyone / Local Buddies / Travellers without leaking private fields.

CREATE FUNCTION travelbuddy_private.search_people(filters jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  safe_filters jsonb := coalesce(filters, '{}'::jsonb);
  v_role text;
  v_q text;
  v_location text;
  v_language text;
  v_page int;
  v_page_size int := 24;
  result jsonb;
BEGIN
  IF jsonb_typeof(safe_filters) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid people filters.';
  END IF;
  v_role := coalesce(nullif(trim(safe_filters->>'role'), ''), 'everyone');
  IF v_role NOT IN ('everyone', 'buddies', 'travelers') THEN
    RAISE EXCEPTION 'Invalid people filter.';
  END IF;
  v_q := trim(coalesce(safe_filters->>'q', ''));
  IF length(v_q) > 120 THEN
    RAISE EXCEPTION 'Invalid search query.';
  END IF;
  v_location := trim(coalesce(safe_filters->>'location', ''));
  IF length(v_location) > 120 THEN
    RAISE EXCEPTION 'Invalid location filter.';
  END IF;
  v_language := trim(coalesce(safe_filters->>'language', ''));
  IF length(v_language) > 60 THEN
    RAISE EXCEPTION 'Invalid language filter.';
  END IF;
  IF safe_filters ? 'page' AND safe_filters->>'page' IS NOT NULL AND trim(safe_filters->>'page') <> '' THEN
    IF trim(safe_filters->>'page') !~ '^[0-9]+$' THEN
      RAISE EXCEPTION 'Invalid page number.';
    END IF;
    v_page := (trim(safe_filters->>'page'))::int;
  ELSE
    v_page := 1;
  END IF;
  IF v_page NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'Invalid page number.';
  END IF;

  WITH base_matches AS (
    SELECT
      a.id,
      a.updated_at,
      a.data->>'displayName' AS display_name,
      a.data->'avatarMediaId' AS avatar_media_id,
      (a.data->'roles' ?| ARRAY['provider', 'guide']) AS is_buddy,
      CASE
        WHEN a.data->'roles' ?| ARRAY['provider', 'guide'] THEN 'buddy'
        ELSE 'traveler'
      END AS role_kind,
      travelbuddy_private.profile_fields(a.data->'profileDetails') AS details,
      coalesce((
        SELECT p.accepting AND p.last_seen > clock_timestamp() - interval '2 minutes'
        FROM travelbuddy_private.provider_presence p
        WHERE p.provider_id = a.id
      ), false) AS is_online,
      (
        SELECT count(*)::int
        FROM travelbuddy_backend.packages pkg
        WHERE pkg.owner_id = a.id AND pkg.published
      ) AS packages_count
    FROM travelbuddy_backend.accounts a
    WHERE a.schema_version = 1
      AND a.data->>'status' = 'active'
      AND a.data->>'onboarding' = 'completed'
      AND a.data->'roles' ?| ARRAY['traveler', 'provider', 'guide']
  ),
  filtered_base AS (
    SELECT *
    FROM base_matches m
    WHERE (
      v_q = '' OR strpos(lower(
        CASE
          WHEN m.is_buddy THEN concat_ws(
            ' ',
            m.display_name,
            m.details->>'bio',
            m.details->>'homeBase',
            m.details->>'currentLocation',
            m.details->>'languages',
            m.details->>'specialties'
          )
          ELSE concat_ws(
            ' ',
            m.display_name,
            m.details->>'bio',
            m.details->>'homeBase',
            m.details->>'currentLocation',
            m.details->>'languages',
            m.details->>'interests',
            m.details->>'travelStyle'
          )
        END
      ), lower(v_q)) > 0
    )
    AND (
      v_location = '' OR strpos(
        lower(concat_ws(' ', m.details->>'homeBase', m.details->>'currentLocation')),
        lower(v_location)
      ) > 0
    )
    AND (
      v_language = '' OR strpos(lower(coalesce(m.details->>'languages', '')), lower(v_language)) > 0
    )
  ),
  role_filtered AS (
    SELECT *
    FROM filtered_base m
    WHERE v_role = 'everyone'
      OR (v_role = 'buddies' AND m.role_kind = 'buddy')
      OR (v_role = 'travelers' AND m.role_kind = 'traveler')
  ),
  paged AS (
    SELECT *
    FROM role_filtered
    ORDER BY is_online DESC, packages_count DESC, updated_at DESC, id
    LIMIT v_page_size OFFSET (v_page - 1) * v_page_size
  )
  SELECT jsonb_build_object(
    'items', coalesce((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', m.id,
          'displayName', m.display_name,
          'roleKind', m.role_kind,
          'avatarMediaId', m.avatar_media_id,
          'homeBase', coalesce(m.details->>'homeBase', ''),
          'currentLocation', coalesce(m.details->>'currentLocation', ''),
          'languages', coalesce(m.details->>'languages', ''),
          'bio', coalesce(m.details->>'bio', ''),
          'interests', CASE WHEN m.role_kind = 'traveler' THEN coalesce(m.details->>'interests', '') ELSE '' END,
          'travelStyle', CASE WHEN m.role_kind = 'traveler' THEN coalesce(m.details->>'travelStyle', '') ELSE '' END,
          'specialties', CASE WHEN m.role_kind = 'buddy' THEN coalesce(m.details->>'specialties', '') ELSE '' END,
          'yearsExperience', CASE WHEN m.role_kind = 'buddy' THEN m.details->'yearsExperience' ELSE 'null'::jsonb END,
          'online', m.is_online,
          'packagesCount', m.packages_count
        )
        ORDER BY m.is_online DESC, m.packages_count DESC, m.updated_at DESC, m.id
      )
      FROM paged m
    ), '[]'::jsonb),
    'total', (SELECT count(*)::int FROM role_filtered),
    'counts', jsonb_build_object(
      'everyone', (SELECT count(*)::int FROM filtered_base),
      'buddies', (SELECT count(*)::int FROM filtered_base WHERE role_kind = 'buddy'),
      'travelers', (SELECT count(*)::int FROM filtered_base WHERE role_kind = 'traveler')
    ),
    'page', v_page,
    'pageSize', v_page_size
  ) INTO result;

  RETURN result;
END $$;

CREATE FUNCTION travelbuddy_api.search_people(filters jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT travelbuddy_private.search_people(filters)
$$;

GRANT CREATE ON SCHEMA travelbuddy_private TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.search_people(jsonb) OWNER TO travelbuddy_api_executor;
REVOKE CREATE ON SCHEMA travelbuddy_private FROM travelbuddy_api_executor;

REVOKE ALL ON FUNCTION travelbuddy_private.search_people(jsonb), travelbuddy_api.search_people(jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION travelbuddy_private.search_people(jsonb), travelbuddy_api.search_people(jsonb) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
