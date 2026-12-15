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
