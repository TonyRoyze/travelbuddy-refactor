-- Allow any active conversation participant to share published experiences in chat
-- with rich server-built snapshots, and include attachments in keyset-paginated message pages.

CREATE OR REPLACE FUNCTION travelbuddy_private.send_chat_message(
  conversation_id uuid,
  body text,
  files jsonb DEFAULT '[]',
  package_id text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  a jsonb := travelbuddy_private.account();
  item jsonb;
  obj storage.objects;
  pack travelbuddy_backend.packages;
  snapshot jsonb;
  saved_files jsonb := '[]';
  result uuid;
BEGIN
  IF files IS NULL OR jsonb_typeof(files) <> 'array' THEN
    RAISE EXCEPTION 'Invalid attachments.';
  END IF;
  IF jsonb_array_length(files) > 4 THEN
    RAISE EXCEPTION 'Attach up to four files.';
  END IF;
  IF length(coalesce(body, '')) > 1000 THEN
    RAISE EXCEPTION 'Messages can have up to 1000 characters.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM travelbuddy_backend.conversations c
    WHERE c.id = conversation_id
      AND (a->>'id')::uuid IN (c.participant_one_id, c.participant_two_id)
  ) THEN
    RAISE EXCEPTION 'Conversation not found.' USING ERRCODE = '42501';
  END IF;

  FOR item IN SELECT value FROM jsonb_array_elements(files) LOOP
    IF jsonb_typeof(item) <> 'object'
      OR length(coalesce(item->>'name', '')) NOT BETWEEN 1 AND 255
      OR left(coalesce(item->>'path', ''), length(conversation_id::text || '/' || auth.uid()::text || '/'))
        <> conversation_id::text || '/' || auth.uid()::text || '/'
    THEN
      RAISE EXCEPTION 'Invalid attachment.' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO obj FROM storage.objects o
    WHERE o.bucket_id = 'chat-files' AND o.name = item->>'path';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Upload the attachment before sending.';
    END IF;
    saved_files := saved_files || jsonb_build_array(jsonb_build_object(
      'path', obj.name,
      'name', item->>'name',
      'type', obj.metadata->>'mimetype',
      'size', obj.metadata->'size'
    ));
  END LOOP;

  IF package_id IS NOT NULL THEN
    SELECT p.* INTO pack
    FROM travelbuddy_backend.packages p
    LEFT JOIN travelbuddy_backend.accounts owner_acc ON owner_acc.id = p.owner_id
    WHERE p.id = package_id
      AND p.published
      AND (p.owner_id IS NULL OR owner_acc.data->>'status' = 'active');
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Choose a published experience to share.' USING ERRCODE = '42501';
    END IF;
    snapshot := jsonb_build_object(
      'id', pack.id,
      'title', pack.title,
      'description', left(coalesce(pack.data->>'description', ''), 280),
      'price', pack.price,
      'currency', coalesce(pack.currency, 'LKR'),
      'image', coalesce(pack.data->>'image', '/brand/buddy-mark.svg'),
      'destination', pack.destination,
      'duration', pack.duration,
      'category', pack.category
    );
  END IF;

  IF length(trim(coalesce(body, ''))) = 0 AND saved_files = '[]' AND snapshot IS NULL THEN
    RAISE EXCEPTION 'Write a message or add an attachment.';
  END IF;

  result := travelbuddy_private.send_message(
    conversation_id,
    coalesce(
      nullif(trim(body), ''),
      CASE WHEN snapshot IS NOT NULL THEN 'Shared an experience' ELSE 'Shared attachments' END
    )
  );
  UPDATE travelbuddy_backend.messages
  SET attachments = saved_files, package = snapshot
  WHERE id = result;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION travelbuddy_private.message_page(
  conversation_id uuid,
  before_created_at timestamptz DEFAULT NULL,
  before_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  owner_id uuid := (travelbuddy_private.account()->>'id')::uuid;
  result jsonb;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM travelbuddy_backend.conversations c
    WHERE c.id = conversation_id AND owner_id IN (c.participant_one_id, c.participant_two_id)
  ) THEN
    RAISE EXCEPTION 'Conversation not found.' USING ERRCODE = '42501';
  END IF;
  IF (before_created_at IS NULL) <> (before_id IS NULL) THEN
    RAISE EXCEPTION 'Invalid message cursor.';
  END IF;
  WITH page AS MATERIALIZED (
    SELECT m.id, m.created_at, m.sender_id, m.body, m.package, m.attachments
    FROM travelbuddy_backend.messages m
    WHERE m.conversation_id = message_page.conversation_id
      AND (before_created_at IS NULL OR (m.created_at, m.id) < (before_created_at, before_id))
    ORDER BY m.created_at DESC, m.id DESC
    LIMIT 51
  ), numbered AS (
    SELECT *, row_number() OVER (ORDER BY created_at DESC, id DESC) AS position FROM page
  ), visible AS (
    SELECT * FROM numbered WHERE position <= 50
  )
  SELECT jsonb_build_object(
    'items', coalesce((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', id,
          'senderId', sender_id,
          'body', body,
          'package', package,
          'attachments', coalesce(attachments, '[]'::jsonb),
          'createdAt', created_at
        )
        ORDER BY created_at, id
      )
      FROM visible
    ), '[]'::jsonb),
    'hasMore', (SELECT count(*) > 50 FROM page),
    'nextBefore', CASE WHEN (SELECT count(*) > 50 FROM page) THEN (
      SELECT jsonb_build_object('createdAt', created_at, 'id', id)
      FROM visible ORDER BY created_at, id LIMIT 1
    ) ELSE NULL END
  ) INTO result;
  RETURN result;
END $$;

GRANT CREATE ON SCHEMA travelbuddy_private TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.send_chat_message(uuid, text, jsonb, text) OWNER TO travelbuddy_api_executor;
ALTER FUNCTION travelbuddy_private.message_page(uuid, timestamptz, uuid) OWNER TO travelbuddy_api_executor;
REVOKE CREATE ON SCHEMA travelbuddy_private FROM travelbuddy_api_executor;

REVOKE ALL ON FUNCTION travelbuddy_private.send_chat_message(uuid, text, jsonb, text), travelbuddy_api.send_chat_message(uuid, text, jsonb, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION travelbuddy_private.send_chat_message(uuid, text, jsonb, text), travelbuddy_api.send_chat_message(uuid, text, jsonb, text) TO authenticated;
REVOKE ALL ON FUNCTION travelbuddy_private.message_page(uuid, timestamptz, uuid), travelbuddy_api.message_page(uuid, timestamptz, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION travelbuddy_private.message_page(uuid, timestamptz, uuid), travelbuddy_api.message_page(uuid, timestamptz, uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
