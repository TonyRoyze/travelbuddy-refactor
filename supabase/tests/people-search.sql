-- Run only against the disposable travelbuddy_refactor_test database.
BEGIN;
DO $$ BEGIN IF current_database()<>'travelbuddy_refactor_test' THEN RAISE EXCEPTION 'Use the disposable database'; END IF; END $$;

INSERT INTO travelbuddy_backend.accounts(id,supabase_user_id,data,updated_at) VALUES
('c1111111-1111-4111-8111-111111111111','c1111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
 '{"displayName":"Search Buddy","roles":["provider"],"status":"active","onboarding":"completed","profileDetails":{"bio":"Ella mountain guide","homeBase":"Ella","currentLocation":"Ella","languages":"English, Sinhala","interests":"HiddenPrivate","travelStyle":"HiddenPrivate","specialties":"Hiking, Tea","yearsExperience":6}}',
 now()),
('c2222222-2222-4222-8222-222222222222','c2222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
 '{"displayName":"Search Traveler","roles":["traveler"],"status":"active","onboarding":"completed","profileDetails":{"bio":"Visiting Sri Lanka","homeBase":"Colombo","currentLocation":"Kandy","languages":"English, French","interests":"Tea, Wildlife","travelStyle":"Slow travel","specialties":"","yearsExperience":null}}',
 now()),
('c3333333-3333-4333-8333-333333333333','c3333333-cccc-4ccc-8ccc-cccccccccccc',
 '{"displayName":"Suspended User","roles":["traveler"],"status":"suspended","onboarding":"completed","profileDetails":{"bio":"Should stay hidden","homeBase":"Ella","languages":"English","interests":"Tea","travelStyle":"","specialties":"","yearsExperience":null}}',
 now()),
('c4444444-4444-4444-8444-444444444444','c4444444-dddd-4ddd-8ddd-dddddddddddd',
 '{"displayName":"Pending User","roles":["traveler"],"status":"active","onboarding":"pending","profileDetails":{"bio":"Not onboarded","homeBase":"Ella","languages":"English","interests":"Tea","travelStyle":"","specialties":"","yearsExperience":null}}',
 now());

INSERT INTO travelbuddy_private.provider_presence(provider_id, accepting, last_seen)
VALUES ('c1111111-1111-4111-8111-111111111111', true, clock_timestamp())
ON CONFLICT (provider_id) DO UPDATE SET accepting = excluded.accepting, last_seen = excluded.last_seen;

SET LOCAL ROLE anon;
DO $$ DECLARE res jsonb; b jsonb; t jsonb; BEGIN
 res := travelbuddy_api.search_people('{"role":"everyone","q":"Search"}');
 ASSERT (res->>'total')::int = 2, 'everyone filter matches active onboarded buddy and traveler';
 ASSERT (res->'counts'->>'everyone')::int = 2 AND (res->'counts'->>'buddies')::int = 1 AND (res->'counts'->>'travelers')::int = 1, 'counts match filtered audience';

 SELECT value INTO b FROM jsonb_array_elements(res->'items') WHERE value->>'id' = 'c1111111-1111-4111-8111-111111111111';
 SELECT value INTO t FROM jsonb_array_elements(res->'items') WHERE value->>'id' = 'c2222222-2222-4222-8222-222222222222';
 ASSERT b->>'roleKind' = 'buddy' AND (b->>'online')::boolean, 'buddy role and online state returned';
 ASSERT b->>'interests' = '' AND b->>'travelStyle' = '', 'buddy private traveler fields omitted';
 ASSERT NOT (b ?| ARRAY['email','revision','supabase_user_id','displayCurrency']), 'private account metadata omitted';
 ASSERT t->>'roleKind' = 'traveler' AND t->>'currentLocation' = 'Kandy', 'traveler role and current location returned';

 res := travelbuddy_api.search_people('{"role":"buddies","location":"Ella","language":"Sinhala"}');
 ASSERT (res->>'total')::int = 1 AND res->'items'->0->>'id' = 'c1111111-1111-4111-8111-111111111111', 'buddies filter narrows by location and language';

 res := travelbuddy_api.search_people('{"role":"travelers","location":"Kandy","language":"French"}');
 ASSERT (res->>'total')::int = 1 AND res->'items'->0->>'id' = 'c2222222-2222-4222-8222-222222222222', 'travelers filter matches currentLocation and language';

 res := travelbuddy_api.search_people('{"role":"everyone","q":"HiddenPrivate"}');
 ASSERT (res->>'total')::int = 0, 'hidden buddy fields not searchable';

 res := travelbuddy_api.search_people('{"role":"everyone","q":"Suspended User"}');
 ASSERT (res->>'total')::int = 0, 'suspended account excluded';

 res := travelbuddy_api.search_people('{"role":"everyone","q":"Pending User"}');
 ASSERT (res->>'total')::int = 0, 'pending onboarding account excluded';
END $$;
RESET ROLE;

ROLLBACK;
SELECT 'People search and role filtering checks passed';
