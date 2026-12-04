# Deployment and compatibility

## k3s namespace reset

The Vite app's namespace manifest is [k8s/namespace.yaml](../k8s/namespace.yaml). To replace the old `travelbuddy` namespace from a machine with authorized cluster access, delete and recreate it:

```sh
kubectl delete namespace travelbuddy
kubectl wait --for=delete namespace/travelbuddy --timeout=2m
kubectl apply -f k8s/namespace.yaml
```

Deleting a namespace removes all namespaced workloads, Secrets, PVCs, and other resources in it. Supabase is in the separate `supabase` namespace and is not included. This workspace has no configured kubectl context, so the reset has not been run.

## Personal server

Keep the existing self-hosted Supabase Docker deployment and its persisted database/storage volumes. The frontend builds to static files:

```sh
pnpm install --frozen-lockfile
PUBLIC_SITE_URL=https://travel.example.com VITE_SUPABASE_URL=https://supabase.example.com VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLIC_KEY pnpm build
```

Serve `dist/` through Caddy or Nginx over HTTPS with SPA fallback to `index.html` for non-file paths. For Nginx, use `try_files $uri $uri/ /index.html;`. Cache content-hashed assets for a year with `immutable`, and serve `index.html` with revalidation. Vite's development server is not a production web server. Public environment settings are compiled into the bundle; rebuild when the Supabase origin changes.

Apply SQL migrations with a Supabase administrator that can create roles and grant existing-table privileges before deploying frontend assets. Preserve the private backend schema and existing server application role. Never edit applied migration files: add a new migration. Keep the legacy Prisma migration history intact. This branch's additive migrations assume the existing application schema is already present; they do not bootstrap an empty Supabase database.

Expose `travelbuddy_api` through PostgREST, add the deployed app's exact callback URLs to Auth, and install the `media-url` Edge Function in the server's shared functions volume. Keep both app callback origins during migration. The Edge Function rewrites internal storage URLs to `SUPABASE_PUBLIC_URL`, so that value must match the externally reachable Supabase origin. Retain HTTPS, mail delivery configuration for password recovery, database backups, and Storage backups.

Run the Node media service with ffprobe and the Node payment service alongside the static site. Proxy `/profile-media/` and `/payments-api/` to their private ports. See [profile service deployment](profile-parity.md) and [PayHere/refund and Facebook configuration](vidura-marketplace-features.md).

## Single-node k3s deployment

The app can run as a stateless web/API pod on one k3s node. The existing Supabase/Postgres deployment remains the stateful system of record and must keep its own persistent volumes and backups. A single node has no node-level failover: a node or disk failure takes both the app and any colocated database offline, so this layout suits an internal pilot or low-traffic service with tested backups and restore steps.

The Deployment uses one replica and `maxSurge: 0` so an update fits on a resource-constrained node. It has startup, readiness and liveness probes, a graceful shutdown window, non-root execution, a read-only container filesystem, a bounded temporary volume, and explicit CPU/memory requests and limits. Readiness checks that the media and payment processes started; liveness checks the parent process without restarting it during a temporary database outage. This reduces bad rollouts and restart loops while respecting the node's resource budget.

Before applying `k8s/deployment.yaml`, replace the app hostname and image tag, and set the `travelbuddy-runtime` Secret in the `travelbuddy` namespace. The required keys are `SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY`; `SUPABASE_STORAGE_SECRET_KEY` is optional. Keep PayHere merchant credentials unset for browsing and pay-on-arrival only, or supply them as Kubernetes Secret keys after sandbox verification. Use an existing TLS ingress controller and expose HTTPS at the same origin entered in `MEDIA_ALLOWED_ORIGINS`, `PAYMENTS_SITE_URL` and `PAYMENTS_CALLBACK_URL`. Route `https://<app-host>/payments-api/notify` to the app service so PayHere can reach the callback. Restrict any ingress to the intended internal or public audience and allow the configured Supabase URL from the pod.

The publish workflow now runs dependency installation, type checking, lint, unit tests and a production build before it pushes the image. Configure repository variables `SUPABASE_PUBLISHABLE_KEY` and `PUBLIC_SITE_URL`. It publishes `ghcr.io/<owner>/<repository>:<commit-sha>`; the deployment image reference must use that exact repository and commit SHA. If the package is private, configure an image pull Secret. Apply database migrations as an administrator before deploying a frontend image that uses them. Migrations are additive and require the existing TravelBuddy Supabase schema; they do not initialize an empty database.

For a controlled rollout, build and push from the protected `dev` production branch, confirm the workflow checks pass, apply the additive migrations, then update the image and wait for `kubectl rollout status deployment/travelbuddy -n travelbuddy`. Check `/readyz`, the payment/media service logs, and a real sandbox payment and callback before enabling live payment credentials. A single replica has a brief interruption during image updates and does not protect against node failure. Do not run a namespace reset as part of application deployment.

## Authorization model

The exposed schema contains security-invoker RPC wrappers and no tables. Private security-definer implementations run as a dedicated NOLOGIN, NOBYPASSRLS role with limited application-table privileges. Every private write checks the verified Supabase identity and relevant account, ownership, membership, or role constraints. They use fixed search paths and explicit execution grants. Browser metadata cannot grant roles. Direct private-table access remains revoked for anon/authenticated.

The new app uses normal browser-managed Supabase sessions and PKCE. The old app continues using its existing HttpOnly session cookies. Already issued JWTs retain Supabase's normal expiry behavior; account status is checked on protected RPC calls.

Booking mutations take the same package row locks, in the same sorted order, as the legacy server. A transaction-scoped advisory lock also serializes retries with the same traveler/idempotency key. The fingerprint reproduces the legacy checkout JSON serialization. Existing records, account revisions, conversation context keys, and booking snapshots remain compatible.

## Operational checks

Run the local test suite and disposable database suites before each API deployment. Inspect `docker compose logs rest auth functions` for API/auth/function failures. Never log access tokens or signing keys. The migration journal records deployed checksums. To roll back the frontend, serve its previous static build; additive schemas can remain while the old app continues running.

OAuth verification requires the provider's real browser flow; email recovery delivery requires working SMTP. Keep provider secrets and all database/storage administration credentials on the Supabase host only.

## Implementation verification — 16 October 2026

- Type checking, ESLint, formatting, 12 unit tests, and the Vite production build pass.
- Disposable-database tests cover anonymous access, private-table isolation, account status, onboarding/role protection, time-slot filtering, sold-out/closed dates, server pricing, checkout replay/conflicts, cancellation, and participant-only messages.
- Compatibility tests execute the original server implementation alongside the new SQL API: checkout fingerprints/retries, cancellation, a race for the final available places, thread reuse, and shared messages pass.
- Headless browser testing covers email registration, onboarding, signed listing media, pre-booking chat, the booking return link, checkout/reload, confirmation, cancellation, password update, token refresh, logout/login, search, and mobile/desktop layouts. The original HTTP bookings endpoint reads the new reservation successfully. Private historical media remains accessible to its booked traveler and is denied to anonymous users after unpublishing.
- Supabase's security advisor reports no issues. Both additive migrations are applied locally, and rerunning the migration runner skips them.
- Browser verification created unique temporary accounts, a package, messages, a booking, and an uploaded image; all those fixtures were removed. Existing records were preserved.

Google sign-in is configured and its button is visible, but completing the external Google login was not automated. Password-update and session flows were exercised; delivery of recovery email through SMTP was not verified.

## Chat Realtime

Apply `20261107091557_realtime_messages.sql` with `pnpm db:migrate` before rolling out the frontend. Supabase Realtime must be running and reachable through the gateway's WebSocket route. The migration uses the installed `realtime.send`, `realtime.topic`, and `realtime.messages` APIs; it does not expose the backend schema through PostgREST or Postgres Changes.

Message inserts and updates emit private `changed` broadcasts to `chat:<supabase-user-id>` for both conversation participants. Notifications carry only a conversation ID. A SELECT policy allows authenticated users to receive their own topic; the application does not grant clients broadcast INSERT access. Message content and attachments are fetched through the existing authorized RPCs. Inbox subscriptions refresh message history, conversation previews and unread counts; reconnecting refetches to recover missed notifications. The provider dashboard also listens for these notifications while retaining its booking refresh interval.

After migration, verify with two signed-in participants in separate sessions: incoming text, attachments and shared experiences should appear without refresh, unread counts should update, and a message sent during a disconnected session should appear after reconnection. A third user must be unable to subscribe to either participant's private topic. Database and WebSocket integration checks require a running Supabase instance.

## iPhone message push worker

The container runs `services/push/worker.ts` alongside the web, media and payment processes. Apply the push migration before rolling out this image. The worker is disabled if its APNs configuration is missing; the website continues to run. An enabled worker requires outbound HTTP/2 over TLS to Apple on port 443 and the same Supabase instance as the app.

Use [.env.push.example](../.env.push.example) for local configuration. In Kubernetes, add `APNS_KEY_ID` and `APNS_PRIVATE_KEY` to the existing `travelbuddy-runtime` Secret using your secret management process. `APNS_PRIVATE_KEY` contains the Apple `.p8` PEM. The deployment manifest reads these optional keys; `APNS_TEAM_ID` and `APNS_TOPIC` must match the Apple signing team and bundle identifier. Alternatively mount a read-only secret file and set `APNS_PRIVATE_KEY_PATH`. Never put the signing key in `VITE_*`, source control, or an image layer.

The worker defaults to `APNS_ENVIRONMENT=production`. For development, set `APNS_ENVIRONMENT=sandbox` and use a key authorized for that environment. Only matching devices are claimed. To support both Debug and Release/TestFlight builds, run one worker per environment with its corresponding key. Multiple workers use database leases to avoid concurrently claiming the same job. Queue access is limited to `service_role`; authenticated clients can only register/revoke their own device tokens.

Rebuild and distribute the native app as well as rolling out the server image. Website/container updates do not update the installed iPhone bundle or provisioning profile. See [native push setup and physical-device verification](ios-capacitor.md#message-push-notifications).

## Buddy applications & automated verification

Apply the buddy application and verification automation migrations (`20261119090000_buddy_applications.sql`, `20261120120000_existing_buddy_face_review.sql`, and `20261128090000_buddy_verification_automation.sql`) with `pnpm db:migrate` before rolling out the app. The signup compresses large uploads client-side and sends images to the existing Supabase Data API in a single request. Allow at least 26 MiB per request on the Supabase gateway path for the maximum nine 2 MiB images after base64 encoding and JSON overhead. Test with sample documents through the deployed gateway before accepting real applications.

### Automated verification service (`services/verification/`)

The container and `pnpm dev` run `services/verification/server.ts` (port `5176`, proxied at `/verification-api/`) alongside `services/verification/worker.ts`.

- Copy [.env.verification.example](../.env.verification.example) to `.env.verification.local` for local configuration (the service uses local `tesseract` OCR bundled in the Docker image, so no Vision AI API keys are needed), and optionally populate `VERIFICATION_HMAC_PEPPER`, `AZURE_FACE_ENDPOINT`, and `AZURE_FACE_KEY` in the `travelbuddy-runtime` Kubernetes Secret.
- Apply the updated [k8s/deployment.yaml](../k8s/deployment.yaml) manifest (not just `kubectl set image`) so the pod receives the `VERIFICATION_*` environment variables and optional `travelbuddy-runtime` `secretKeyRef` mappings.
- When `AZURE_FACE_*` keys are unset or on-device liveness is unavailable, the worker still runs local OCR and Smart NIC barcode verification and safely routes unverified biometric checks to Amber (`manual_review`) rather than rejecting applicants.
- `VERIFICATION_MODE` supports `shadow` (runs all checks and logs results while routing every submission to `manual_review`), `assisted` (auto-routes Red `changes_requested` and holds Green/Amber for review), and `auto` (default; auto-approves clean Green passes, routes Amber to `manual_review`, and requests changes on Red).

### Administrator role & manual review console

Only `travelbuddy_api` should be exposed through PostgREST. Administrator queue/decision RPCs verify `travelbuddy_private.is_admin()` (`roles ? 'admin'`), and self-registration/profile edits never grant `admin`. Grant or revoke the `admin` role from a trusted operator machine with `DATABASE_URL`:

```sh
DATABASE_URL=<postgres-admin-url> node scripts/grant-admin.mjs --email <user-email>
# Or by TravelBuddy account UUID / revoke:
DATABASE_URL=<postgres-admin-url> node scripts/grant-admin.mjs --account-id <account-uuid> [--revoke]
```

Signed-in administrators see a **Verify** link in navigation and **Buddy verifications** on their Account page (`/admin/verifications`), where they can inspect automated rule outcomes, side-by-side face/document evidence, and DMT VehicleInfo lookup details, then **Approve**, **Request changes**, **Reject**, or **Re-run automation**:

- **Approve / Request changes / Reject (manual):** Immediately deletes raw images from `buddy_application_images` and strips private application details.
- **Reapplying after rejection or requested changes:** Both new applicants, completed travelers, and existing buddies whose applications were `rejected` or `changes_requested` can update their details/documents and reapply cleanly.
- **Appeals & retention sweep:** Automated Red (`changes_requested`) outcomes retain raw images temporarily (up to 14 days) so applicants can tap **Request human review**; `sweep_buddy_verification_maintenance()` purges expired images and pauses transport eligibility when driving licence, insurance, or revenue licence expires.

Direct SQL fallback (when needed from a trusted operator session):

```sql
SELECT account_id, submitted_at, details
FROM travelbuddy_private.buddy_applications
WHERE status IN ('pending', 'manual_review')
ORDER BY submitted_at;

SELECT travelbuddy_private.review_buddy_application(
  '<account UUID>', '<submitted_at>', true, '<operator identifier>'
);
```

### Azure Face comparison

For applicants who choose Azure Face comparison, a trusted database operator can compare the submitted ID portrait and selfie before recording the manual decision. Use an Azure Face resource approved for limited-access face verification. Keep the resource endpoint, key and database credentials on the operator machine. The command reads the two private images and prints the comparison and submission timestamp. A comparison does not change the application or determine its outcome. It does not test whether the selfie was taken live.

```sh
# Set DATABASE_URL, AZURE_FACE_ENDPOINT and AZURE_FACE_KEY in the operator environment first.
node scripts/check-buddy-face.mjs <account-uuid>
```
