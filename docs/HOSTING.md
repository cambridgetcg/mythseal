# Mythseal hosting

Site: [mythseal.com](https://mythseal.com). Source: [cambridgetcg/mythseal](https://github.com/cambridgetcg/mythseal), which GitHub lists as **public**. Deployment receipts below distinguish actual live versions from source changes.

## Current state · 2026-12-09

- **Live:** `main` at `250d17d`, clientVersion `0.6.1`, deployed by the owner on **2026-12-09** about 13:22Z with `JOURNEY_V3_ENABLED` on; every other account flag is off. Receipts: [2026-12-09 deployments](#deployment-records--2026-12-09).
- **Production Supabase is back:** the owner upgraded the Mythseal organization to Pro (Spend Cap on), resumed `mythseal-dev` and upgraded it to Postgres 17.12.0.002 on 2026-12-09. Pro daily backups exist from that day, and the owner holds a verified dump. Settings: [production settings record](#production-settings-record).
- **L1 is fixed:** migrations `20260922210000` (v2) and `20260923000000` (v3) were applied through `apply-plan` route a. `GET /api/v1/account` now reports `journeyVersions: [1,3]` and all four `accountFeatures` false. In the game, a v3 upload works, the v1 copy stays restorable as 較早的雲端備份, and cloud delete is enabled again.
- **Still answering 503 by design:** `/api/v1/health` and the Phase 3/4 routes, until `20261210000000` onward and `PUBLIC_IP` reach production ([runbook Part D](PRODUCTION-RESTORE-2026-12.md#part-d--after-l1-not-needed-for-it)).
- **Rollback:** the C6 target is apex version `1441b90f-1c3f-4812-82bf-7e1eb3b469fe` (`06b9d6e`, every flag off). Never roll back to v0.5.2 or v0.5.1 ([rollback](#verification-and-rollback)).
- Staging (`mythseal-staging`, created 2026-12-04) has no deployed Worker yet; see [STAGING-RUNBOOK.md](STAGING-RUNBOOK.md).

The v0.6.0 plan in [RELEASE-NEXT.md](RELEASE-NEXT.md) predates these events; its B3 migration step now points at the owner route used by the restore runbook.

## Topology and public boundary

- `mythseal`: Cloudflare Workers Static Assets at the apex custom domain. Only `/api/*` runs the account Worker first; static files retain asset-first delivery. The Worker uses Supabase Auth and account-private offline backup RPCs, never trusted game economy commands.
- `mythseal-www`: tiny Worker at `www.mythseal.com`, plus the scheme-specific `http://mythseal.com/*` route, returning permanent 308 redirects to HTTPS apex while preserving path and query. It serves no assets and has no secrets. HTTPS apex requests still go directly to static assets.
- `workers.dev` and version preview URLs are disabled in both configs. Unknown paths return 404; this UI does not need a catch-all SPA fallback.

Cloudflare manages the custom-domain DNS record and certificate in the existing active zone. This deployment does not change nameservers, mail records or another site's routes. The account ID in Wrangler config is a routing identifier, not a credential. [Custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/).

`npm run build` copies the runtime files listed in `hosting/public-assets.json` plus HTTP headers and a generated `release.json` into ignored `dist/`. The local Python server shares this allowlist. The build rejects symlinked inputs and discards stale output. Docs, server source, tests, credentials, player exports, source configuration and `.git` are excluded. Wrangler bundles the Worker separately for server execution. Regardless of repository visibility, a public static build delivers browser JavaScript and approved artwork publicly as part of the game.

Headers restrict scripts to the same origin, prevent framing and MIME sniffing, and revalidate assets whose filenames are not fingerprinted. Inline styles remain necessary for existing card rendering. The release manifest hashes each approved file; secrets and internal provenance are never part of that manifest. `_headers` configures responses and is not a downloadable runtime resource. [Static assets](https://developers.cloudflare.com/workers/static-assets/), [headers](https://developers.cloudflare.com/workers/static-assets/headers/).

Cloudflare's static `_redirects` format does not support domain-level redirects, hence the separate `www` Worker. Asset-first routing avoids running application code for static requests. [Redirect limitations](https://developers.cloudflare.com/workers/static-assets/redirects/), [Worker routing](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/).

## Build and deploy

Prerequisites: Node 22+, Git, and an authorized Wrangler login to the existing Mythseal Cloudflare account. `npm ci` installs **Wrangler 4.136.1** from the committed lockfile. It is a development/deployment dependency; the game runtime and asset builder use no npm dependencies. The deploy script checks the expected CLI version; upgrading it is a deliberate tooling change.

The runtime compatibility date is `2026-06-16`. It describes API behavior, not the release date. The older shared CLI first rejected a newer compatibility date, then its local preview returned a root-route 404 despite resolving other assets. The pinned project CLI fixes that preview failure; the shared installation is unchanged.

```sh
npm ci
npm test
npm run deploy -- --dry-run
```

The tracked helper invokes `node_modules/wrangler/bin/wrangler.js` directly with
the current Node executable, so a shared Wrangler on `PATH` cannot replace the
pinned CLI. A dry run builds the allowlisted assets and validates **both** Worker
bundles, including the apex `--keep-vars` flag. It permits uncommitted work and
makes no hosted identity or secret-list requests; it does not establish release
identity, binding availability or hosted retention. The helper selects the
top-level environment explicitly and skips implicit `.env`/`.env.local` loading.
Supply any intended CLI authentication through the existing native Wrangler
session or process environment. Both config files currently use strict JSON;
the helper rejects unreadable configuration before invoking Wrangler.

Review the changes, commit the selected release, push it and verify exact-source
GitHub CI. Use a clean checkout and confirm the intended Cloudflare account.
For an authorized release of both existing Workers, use:

```sh
npm run deploy
```

Before any deployment, the helper checks a clean worktree, the pinned CLI, both
configured Worker/account identities, authenticated access to Cloudflare account
`cf4198e651bf3009877d49f688c9d88e`, and existing apex secret **metadata** for
`SUPABASE_PUBLISHABLE_KEY`. It rejects conflicting account environment overrides.
It then builds, dry-runs both bundles and rechecks the worktree/source commit.
Missing access, missing binding metadata, invalid responses or a failed bundle
check stop the release before either Worker is deployed. Provider output and
error bodies are captured without printing them; Wrangler disk logs and telemetry
are disabled for these invocations. The helper never retrieves the binding value
or automatically retries a failed deployment command.

`SUPABASE_PUBLISHABLE_KEY` must already be present for this path. A missing
binding needs the selected project's publishable key provisioned through secure
owner setup; `--keep-vars` cannot create it. The pinned Wrangler 4.136.1 deployment
source retains omitted secret bindings with this flag while still sending the
explicit variables in `wrangler.jsonc`; it also retains other omitted dashboard
variables. This source inspection is not a hosted retention test. Verify account
readiness after the next release. A reviewed `--secrets-file` containing only the
publishable key is the alternative used for the recorded account releases; keep
it outside Git, mode `0600`, and remove the temporary file afterward.

The tracked helper now passes `--keep-vars` for the apex, without overriding the
declared production variables or supplying any key value. Local stub tests cover
the flag, wrong-account and missing-binding rejection, sanitized provider errors,
and the rule that both bundles pass before deployment begins. This is local
command/preflight evidence, **not a hosted binding-preservation test**. At the
next authorized release, verify the deployed source, existing secret metadata,
`/api/v1/account` readiness and intended OTP flag before recording preservation
as proven. A successful anonymous account check still does not prove delivered
mail or cross-device restore. Wrangler's documented behavior and the pinned
implementation are the basis for this approach: [deploy flags](https://developers.cloudflare.com/workers/wrangler/commands/workers/#deploy),
[identity command](https://developers.cloudflare.com/workers/wrangler/commands/general/#whoami).

Deploy the separate redirect Worker only when its code/config needs changing:

```sh
npx --no-install wrangler deploy --config wrangler.www.jsonc \
  --message "Mythseal redirect vX.Y.Z SOURCE_SHA"
```

The helper deploys both Workers; the explicit redirect command above is for an
already reviewed single-Worker release. The two Workers are independent, not an
atomic release. If one deployment fails, inspect provider state and retry only
the unresolved deployment. Never rerun the whole helper blindly after an
ambiguous failure. Never upload the repository root with `--assets .`.

Wrangler uses local OAuth. No OAuth token, API token or account secret is stored in Git or GitHub Actions. Existing CI runs deterministic tests, the allowlist build and syntax checks; it does **not** deploy production. A later Cloudflare Git integration or narrowly scoped deploy credential can automate a reviewed release path after preview/promotion is implemented. This release does not create unattended CD, staging or a public GitHub release.

## Verification and rollback

After deployment, check HTTPS, the correct title, JS MIME type, CSP, all images, `www` redirect, desktop/mobile browser navigation and a battle. Compare `/release.json` to the committed build. Confirm `/README.md`, `/docs/BACKEND-STACK.md`, `/.git/config`, `/package.json`, `/wrangler.jsonc` and `/_headers` return 404.

`npm run verify:hosting` checks the live manifest against local `dist/release.json`, hashes every public asset, checks security headers/JS MIME, probes 13 private paths, checks both `www` and HTTP-to-HTTPS redirects, and verifies anonymous account JSON and CSRF rejection. **The anonymous account check never touches Supabase**: it passed throughout the 2026-12-04 pause and still reports `emailEnabled: true`, so it does not prove account readiness. `npm run verify:hosting -- --health` adds `GET /api/v1/health`, which must answer 200 `{ok:true}`; it is the only check that proves the Worker reaches the database, and it answers 503 until migration `20261210000000` is applied and `PUBLIC_IP` is bound. `npm run verify:hosting -- --health-only` runs just that check, with no local build. Browser flow remains a separate check: run `tools/smoke.mjs` with `GAME_URL=https://mythseal.com` and a configured Playwright installation. `tools/account-smoke.mjs` exercises UI flows with intercepted API fixtures; it does not prove real email delivery.

The manifest comparison includes Git SHA. After documentation-only commits,
verify the unchanged live site from a separate worktree of its deployed tag;
building current `main` would correctly produce different source metadata. The
guest/browser and connected-preview setup for a new machine is in
[HANDOVER.md](HANDOVER.md). Neither that guide nor a documentation push deploys
the website.

To roll back, use Cloudflare deployment history for the affected Worker and restore its last known-good version. Keep apex and redirect version records separate; version IDs are not Git SHAs. `wrangler deployments list` and `wrangler rollback <version-id>` accept the applicable `--config` file. The first deployment has no earlier production version. Before a later rollback, check that the old client can read the existing save schema. [Cloudflare rollback](https://developers.cloudflare.com/workers/configuration/versions-and-deployments/rollbacks/).

**Since 2026-12-04 there is no safe rollback target older than `e04e740`.** v0.5.2 (`ae106786-…`) reads the older `shanhai.profile.v3` save slot and lacks the Q1 fence `7a7d03e`, so play since the 2026-12-04 deploy would vanish from view until a roll-forward; v0.5.1 (`f254ef87-…`) also removes the privacy page (design §6.7). `e04e740` itself is the floor: `npx wrangler rollback 6b9c134f-491e-4b70-89bb-16dbca641a60 --config wrangler.jsonc` returns to a fenced `main` build on the same save slot, offering `journeyVersions: [1]`, as long as no later merge changes the local save (the restore runbook's C6 uses it if the first deploy of the 2026-12-07 PR set misbehaves). Otherwise fix forward: a flag-only deploy (for v3 problems, `"JOURNEY_V3_ENABLED": "false"`, then check `journeyVersions: [1]`), or a forward redeploy of a fenced `main` build. `wrangler.jsonc` states every account flag explicitly, because the helper's `--keep-vars` keeps any dashboard variable the config omits.

Local progress belongs to the browser origin. The old `shanhai.*` keys remain intact, but `localhost`, apex and other hosts do not share them. Export remains available; the new journey archive provides explicit cloud backup/restore after email login is enabled. It creates a local recovery copy before replacing progress. No valuable ownership is inferred from local saves.

## Deploy checks, health and monitoring

These arrive with the 2026-12-07 PR set (ops branch); none has run against a hosted service yet.

- **`npm run deploy -- --require-supabase`** (staging: `npm run deploy:staging -- --require-supabase`; without the `--` npm keeps the flag for itself and the deploy only warns): a real deploy now runs a small probe that resolves the `SUPABASE_URL` host and requests `/auth/v1/health`, printing only whether it resolved, the status and whether a key was sent. An unresolved host, a failed request or an unexpected status is a **warning**; `--require-supabase` turns it into a stop before build or deploy. Dry runs stay offline. Without `SUPABASE_PUBLISHABLE_KEY` in the deploy environment a 401/403 counts as reachable, so set it for a definite answer.
- **Deploy preflight:** besides `SUPABASE_PUBLISHABLE_KEY`, a bound `AUTH_GUARD` needs `EMAIL_HMAC_KEY`, `STEPUP_KEY` and `RPC_PROOF_KEY`; a bound `MAILER` needs `STEPUP_KEY`; `NATIVE_ENABLED: "true"` needs `NATIVE_SESSION_KEYS` and its KID/ORIGINS vars; the review set `REVIEW_EMAIL`, `REVIEW_CODE_HMAC`, `REVIEW_PASSWORD` must be complete, with `EMAIL_HMAC_KEY`. Gaps that fail closed are warnings: `AUTH_GUARD` without `ERASURE_LIST`, `ACCOUNT_SENSITIVE` or `MAILER`; no `PUBLIC_IP`; a production journey or controls flag set to `"true"` (confirm its migration first). Production's current config still needs only the publishable key.
- **`npm run connections:check -- --live`** now reports `services.supabase.projects.production` and `.staging` as `{found, projectStatus, active}` (for example `INACTIVE` or `ACTIVE_HEALTHY`), plus `projectStatus` and `projectActive` for the selected project.
- **`node tools/erasure-reapply.mjs`** always lists the **remote** `ERASURE_LIST`, requires a 32-hex namespace id, prints the key count before deleting, and refuses an empty list unless `--allow-empty` is given (review D3).
- **`MythsealOps`** is a named entrypoint on the apex Worker (no route reaches it): `configCheck()` reports what is missing for email sign-in and each account feature and lists `problems`, and needs no binding; `counters()`, `ackAlerts()` and the deletion-intent methods expose AuthGuard's alert counters and need `AUTH_GUARD`, which production does not bind. Nothing calls it yet: the watcher below does not bind it. See [ACCOUNTS.md](ACCOUNTS.md#account-changes-in-the-2026-12-07-fix-set).

## mythseal-watch

A route-less cron Worker (`server/watch-worker.mjs`, `wrangler.watch.jsonc`, every 5 minutes). It probes each `WATCH_SITES` origin's `/release.json` and `/api/v1/health` and the production Supabase `/auth/v1/health`, confirms a change over 2 runs (`WATCH_CONFIRM_RUNS`), keeps state in a SQLite Durable Object (`WatchState`), and emails the owner through Resend from `watch@auth.mythseal.com` **only when a state changes**; a failed send keeps the old state and retries. It does not yet read the `MythsealOps` counters, disk usage or Resend bounces (design §6.6), and probes no staging origin by default. Until `PUBLIC_IP` is bound in production, its first confirmed run reports mythseal.com's health as down.

**Owner deploy** (agents never deploy it):

```sh
npx wrangler login
printf '%s' "$VALUE" | npx wrangler secret put WATCH_RESEND_KEY  --config wrangler.watch.jsonc   # a Resend sending-only key for auth.mythseal.com
printf '%s' "$VALUE" | npx wrangler secret put WATCH_ALERT_TO    --config wrangler.watch.jsonc   # your address
printf '%s' "$VALUE" | npx wrangler secret put WATCH_SUPABASE_URL --config wrangler.watch.jsonc  # production SUPABASE_URL from wrangler.jsonc
printf '%s' "$VALUE" | npx wrangler secret put WATCH_SUPABASE_KEY --config wrangler.watch.jsonc  # optional: the publishable key
npx wrangler deploy --config wrangler.watch.jsonc
npx wrangler logout
```

Without its secrets or Durable Object it sends nothing and logs a fixed code (`watch_mail_unconfigured`, `watch_state_unbound`). Add `https://staging.mythseal.com` to `WATCH_SITES` once the staging Worker is live. Its probes also count as database activity, which likely keeps a Free project awake. Separately, confirm which mailbox receives Supabase's own pause and usage emails for the Mythseal organization.

## Production settings record

What production is configured to do, as last read, and what the owner still sets. Read on **2026-12-04** through the Management API while the project was paused (Supabase configuration check), and updated from the owner's steps on **2026-12-09**; "owner" rows wait for the steps in [PRODUCTION-RESTORE-2026-12.md](PRODUCTION-RESTORE-2026-12.md). Record each new reading with its date.

| Setting | Production (`mythseal-dev`) | Staging (`mythseal-staging`) | Notes |
| --- | --- | --- | --- |
| Supabase plan | **Pro** since 2026-12-09 (organization Mythseal); project resumed the same day | **Free**, in its own organisation since 2026-12-09 (moved by the owner; OD3b, Decision 7) | OD2a and OD3b done. Free projects pause after about 7 quiet days: keep staging active, or unpause it before use (staging runbook) |
| Workers plan | **Workers Paid active: yes, 2026-12-09** (owner) | same account | Needed before v3 is on in production (config A6) |
| Postgres | **17.12.0.002** since 2026-12-09 (the resume kept 17.6.1.166; the owner then ran the dashboard upgrade); x86_64 | 17.12.0.002 (aarch64) | config S3: same version as staging |
| Auth (GoTrue) version | v2.199.0 (2026-12-09); PostgREST 14.17 | v2.199.0 | |
| Backups / PITR | Pro daily backups from 2026-12-09 (confirm the first is listed) / off; owner dump taken and read back 2026-12-09 (B4) | daily, under the same Pro organization | Pro keeps 7 daily backups (A2, A7) |
| Secrets rotated | Database password reset and Resend SMTP key replaced on 2026-12-09; old Resend keys revoked and the copies agents could read deleted | not yet (staging has no SMTP) | OD13 step 3, config W4. Both new values are kept only by the owner |
| Email plan | **Resend Pro** since 2026-12-09 (owner; OD2c, Decision 6): no 100-a-day ceiling | — | Monthly spend: Supabase Pro $25 + Workers Paid $5 + Resend Pro $20 = the approved $50 cap |
| Auth emails sent per hour | **30** since 2026-12-09 (owner; was 2); raise to 200 before iOS v0.7.0 (OD8d) | 2 | config U1. `config.toml` declares 30, but the CLI never pushes it, so set it in the dashboard |
| Per-IP Auth limits (sign-in / verify / token, per 5 min) | 30 / 30 / 150 | same | Every Auth call comes from the Worker, so all players likely share one bucket. After OD12, before iOS v0.7.0: verify 60, sign-in 30, token 150 in both projects; watch for Supabase 429s (config U8) |
| Email codes | 6 digits, 600 s, 60 s resend; both sign-in templates = `otp.html`, zh-Hant subject | 8 digits, 3600 s, default templates (owner fixes, staging runbook §3) | |
| Other Auth mail templates | email change, recovery and invite are Supabase's English link defaults | same | Unused by the game; zh-Hant recovery and email-change templates are still to write (config U10) |
| Site URL / redirects | `https://mythseal.com` / exactly that | `http://localhost:3000` / empty | |
| JWT expiry | 3600 s | 3600 s; set 900 (U4) | |
| Secure email change | on | on | |
| Secure password change | **off**; owner turns on after OD8 (U6) | off; on now | A push of `config.toml` would also turn it on |
| TOTP MFA enrol/verify | **on** (Supabase default); turn off (U7) | on; turn off | The game never uses it |
| Password policy | minimum 6, no leaked-password check | same | Only the App Review account has a password: generate 32+ random characters; set the minimum to 16; leaked-password protection after Pro (U9) |
| Server-side session lifetime | time-box 0, inactivity 0: sessions never expire on the server | same | Pro-only settings. The web cookie lasts 30 days but the Supabase session and refresh token live on. After Pro: inactivity timeout 30 days in both (U11) |
| Enforce SSL / network restrictions | unknown / open to all addresses | off / open | Turn on Enforce SSL; restrict addresses only with a lock-out plan (D4). Owner sessions use the session pooler with `sslmode=require` |
| Legacy `anon` / `service_role` keys, legacy HS256 secret | legacy keys not listed while paused (disabled or not: unknown); HS256 still trusted | legacy keys listed; HS256 still trusted | Rotation steps under [Credentials](#credentials-and-rotation) (W3) |
| Auth hooks | none (correct) | Before User Created allowlist, **off** until the owner enables it | |
| Disk-usage basis (`mythseal_db_usage`) | n/a until `20261210000000`; then 8 GiB default | 8 GiB default; set 500 MB while on Free | See [retention purge and disk basis](#retention-purge-and-disk-basis) (config D1) |
| Worker placement | none (runs near the player) | none | See [Worker placement](#worker-placement) (config X2) |

## Credentials and rotation

The design's OD13 steps, plus the credentials the 2026-12-04 configuration check added (W3, W4). Agents run as the owner's macOS user and could read any file the owner's account can, so anything that sat in a checkout is rotated.

| Credential | Status on 2026-12-07 | Owner step |
| --- | --- | --- |
| Supabase CLI login on the agents' Mac | logged out 2026-12-07 | Revoke the token in the dashboard (Account > Access Tokens); logout deletes only the local copy |
| Wrangler OAuth on the agents' Mac | logged out 2026-12-07 | Log out again after every owner session (OD13b) |
| Original checkout's CLI link to production | not confirmed removed | `supabase unlink` there, or delete its `supabase/.temp` (OD13 step 1) |
| Production database password | in that checkout's ignored `.env.local` | Move to the password manager, then rotate after the resume (OD13 step 3) |
| Production Resend SMTP key (`sending_access`, `auth.mythseal.com`) | a copy sits in that checkout's ignored `.runtime/` | New restricted key → set as the SMTP password in production Auth → revoke the old key in Resend → delete the local file → log out of the Resend CLI (W4) |
| Production secret API key (created 2026-09-21), legacy `anon` and `service_role` keys, legacy HS256 JWT secret | never rotated | After the resume: confirm the Worker uses an `sb_publishable_` key; disable the legacy keys; create a new secret key and delete the old one; revoke HS256. Revoking HS256 does not sign players out: live tokens are ES256 and last an hour (W3) |
| Staging Vault `mythseal_rpc_proof_key` | agent-created on 2026-12-04 | Replace with your own key and set the same bytes as the staging Worker's `RPC_PROOF_KEY` (W1; staging runbook §3) |
| Staging database password, staging keys | created with the project on 2026-12-04 | Keep in the password manager; same legacy-key steps once the staging tools use `reveal=true` keys (W5) |

**Phase 3 deletion keys in production (not now; config W1).** When deletion is enabled in production (after `20261211000000` and the Phase 3 bindings): generate a new production-only key on your own machine; in one owner session set it in production's Vault (`select vault.create_secret('<key>', 'mythseal_rpc_proof_key', 'Production deletion RPC proof key');` in an unsaved SQL-editor query, or `vault.update_secret` if the row exists; the wrapper's `vault-rpc-proof-key` verb refuses production) and as the Worker secret (`printf '%s' "$KEY" | npx wrangler secret put RPC_PROOF_KEY`); then delete a throwaway account on an owner-owned mailbox in the game and check that the status route reports `completed`. A mismatch answers `503 deletion_unavailable` and counts `deletionProofRejected`.

**App Review sign-in (OD9 b; config W6, review S1).** Before App Review on production: bind `AUTH_GUARD` (the review path refuses to run without it), create the review user in Supabase with its email confirmed and a 32+ character random password, then set `REVIEW_EMAIL`, `REVIEW_PASSWORD` and `REVIEW_CODE_HMAC` in the `<hmac>.<keycheck>` form (derive and set it in one step with `node tools/review-code-hmac.mjs --put`, which prompts with hidden input and runs `npx wrangler secret put REVIEW_CODE_HMAC` only after a successful self-check; never pipe the bare tool into wrangler, because a failed or cancelled run would store an empty value). Re-derive `REVIEW_CODE_HMAC` whenever `EMAIL_HMAC_KEY` rotates, and rotate the review code if the review window locks (8 wrong codes in 24 hours).

## Retention purge and disk basis

Migration `20261213000400_account_purge` (this PR set; applied nowhere hosted) adds a global purge of expired shelf copies (30 days), session rows idle more than 90 days and deletion receipts older than 2 years, as design §6.9 and the privacy page promise. Until one of these runs on a project, retention is enforced only per player:

1. **Worker:** set `"ACCOUNT_PURGE_ENABLED": "true"` together with `"ACCOUNT_CONTROLS_ENABLED": "true"` on that environment's Worker, only after `20261213000400` (and `20261212000000`) are applied there, staging first. A signed-in `GET /api/v1/account` then asks the database at most once per 15 minutes per isolate, and the database runs the purge at most once an hour.
2. **pg_cron:** available on staging but not enabled (config D6). Enable it (Dashboard > Integrations > Cron, or `create extension pg_cron with schema pg_catalog; grant usage on schema cron to postgres; grant all privileges on all tables in schema cron to postgres;`), then `select private_account.schedule_account_purge();` schedules `mythseal-account-purge` daily at `17 3 * * *`. A cron job runs only while the project is active.
3. **By hand, monthly:** `select private_account.purge_expired_rows('owner');`.

`private_account.purge_state` and the probe (`supabase/probes/account_catalogue.sql`) show the last run. Production sets neither flag until `20261212000000` and `20261213000400` are applied there. Before rolling back `20261213000400`, turn `ACCOUNT_PURGE_ENABLED` off and delete the `purge_state` row ([supabase/rollback/README.md](../supabase/rollback/README.md)).

**Disk basis.** `mythseal_db_usage()` (from `20261210000000`) divides the database size by 8 GiB, Pro's disk. On Free the planned 50% alert could never fire (config D1). After `20261213000300`, the basis is the owner setting `private_account.db_usage_limit`: on any project that stays on Free, run `insert into private_account.db_usage_limit (disk_bytes, note) values (524288000, 'Free plan: 500 MB database-size quota') on conflict (id) do update set disk_bytes = excluded.disk_bytes, note = excluded.note, updated_at = now();`; on Pro, `delete from private_account.db_usage_limit;` returns to 8 GiB. Record the basis per environment in the settings table.

## Worker placement

Neither `wrangler.jsonc` nor `wrangler.staging.jsonc` sets `placement`, so the Workers run near the player and call Supabase in London one request after another: two Auth calls for `GET /api/v1/account`, three or four for a journey read (config X2). Players may be in Asia; where they are is not recorded. **Not changed on 2026-12-07**, because Cloudflare's Smart Placement (`"placement": {"mode": "smart"}`) needs steady traffic from several locations before it moves a Worker, which beta and staging traffic may never reach, and a fixed `{"mode": "targeted", "region": …}` would also send signed-out checks, which never call Supabase, on a long trip. The next step is a measured trial on staging from an Asian vantage point before any production change; the cleaner design is an edge Worker plus a backend Worker joined by a service binding. Pinned Wrangler 4.136.1 accepts `mode` `smart` (with an optional `hint`) or `targeted` with `region`, `host` or `hostname`.

## Deployment records · 2026-12-09

The owner ran these deploys from a clean checkout of `main` with `npm run deploy -- --require-supabase` (runbook Part C). Each deployed `mythseal` and `mythseal-www`.

| Deployed (UTC) | Source | Apex Worker version | Checks |
| --- | --- | --- | --- |
| 12:58 | 0.6.1 `06b9d6e` (PR set #84–#88, privacy date #91), every flag off (C4a) | not captured | `journeyVersions: [1]`, `accountFeatures` all false, privacy page Effective 2026-12-09, `verify:hosting` passed (manifest `71fce492…`), owner sign-in and v1 restore |
| 13:20:52 | the same `06b9d6e`, redeployed before PR #92 merged (no change) | `1441b90f-1c3f-4812-82bf-7e1eb3b469fe` | the C6 rollback target |
| about 13:22 | 0.6.1 `250d17d` (PR #92: `JOURNEY_V3_ENABLED` on; C4b, the L1 fix) | not captured; read it with `wrangler deployments list` | `journeyVersions: [1,3]`, `accountFeatures` all false, `verify:hosting` passed, T0 manifest held, in-game v3 upload, v1 restore and cloud delete enabled (C5) |

Bindings are unchanged: `ASSETS`, `AUTH_RATE_LIMIT`, `BACKUP_RATE_LIMIT` and one secret, `SUPABASE_PUBLISHABLE_KEY`. The deploy helper warned that `PUBLIC_IP` is not bound (health route 503, expected).

## Deployment records · 2026-12-01 and 2026-12-04

From the apex Worker's deployment history, read through the owner's Wrangler login on 2026-12-04 during the Supabase configuration check. These are receipts of what was deployed, not `verify:hosting` runs.

| Deployed (UTC) | Source | Apex Worker version |
| --- | --- | --- |
| 2026-12-01 15:11:45 | v0.5.2 `ae33a79` (`release/v0.5.2-privacy`, privacy page) | `ae106786-9462-4c46-8d44-0d9cf3d5371f` |
| 2026-12-04 11:39:42 | 0.6.1 `45ba180` | `02f94f9e-e01c-4b70-9465-24edccb6d860` |
| 2026-12-04 11:48:41 | 0.6.1 `e04e740` (`main`, PR #75 merge) | `6b9c134f-491e-4b70-89bb-16dbca641a60` |

- The `e04e740` deploy was made by an agent; the owner confirmed approval on 2026-12-04 (design header, PR #83). Who ran the `45ba180` deploy nine minutes earlier is not recorded here. Bindings: `ASSETS`, `AUTH_RATE_LIMIT`, `BACKUP_RATE_LIMIT`; one secret, `SUPABASE_PUBLISHABLE_KEY`. No `PUBLIC_IP`, `ACCOUNT_SENSITIVE`, `AUTH_GUARD`, `MAILER` or `ERASURE_LIST`, so the Phase 3/4 routes answer 503 by design, and the health route answers 503.
- `wrangler.jsonc` at `e04e740` set no journey flag, so production offers `journeyVersions: [1]` and the format-3 web client cannot back up (L1). Whether the Supabase project was already paused at 11:48Z is unknown.
- `e04e740` is the rollback floor: see [verification and rollback](#verification-and-rollback).

## v0.5.1 email-login deployment record

Deployment completed **2026-09-21 21:24:31.875 UTC** from source/tag **v0.5.1**, commit `ea485586d14032bc145a993749a49d5c343ff5f8`. Apex Worker version: **`f254ef87-286c-4960-9888-4986b1a34f5b`**. Public `OTP_ENABLED=true`. The unchanged 19 browser assets retain manifest `7c18fcebe9d184987658caef56cbe4df9cac6ff6c8126aa80dd8d16541474e88`.

Only the apex Worker was redeployed. The redirect Worker stays at `c14a675f-3474-4d66-a341-5fa0d388108e`. SMTP credentials remain in Supabase and ignored mode-0600 local recovery storage; the Worker continues to receive only the Supabase publishable key. The ignored deployment helper required a clean versioned checkout and successful sender/pilot receipts, captured provider output privately, and removed its temporary secret file afterward.

- [Exact release CI](https://github.com/cambridgetcg/mythseal/actions/runs/35656826179) passed before deployment: Node/Python suites, disposable PostgreSQL security/concurrency checks, contract fixture, public build, syntax and both Worker dry runs.
- The owner confirmed receiving a six-digit email code and successful local-pilot browser login at **21:18:34.252 UTC**, after the domain and SMTP/templates verified. This is owner-reported mailbox evidence.
- `npm run verify:hosting` matched the live v0.5.1 commit/manifest, all **19 assets**, security headers/MIME, **13 private-path 404s**, canonical redirects, anonymous account JSON and CSRF rejection through normal DNS/TLS.
- At **21:24:47–21:24:50 UTC**, a separate synthetic account verified a generated six-digit code through the real HTTPS `/auth/verify` endpoint, received host-only Secure/HttpOnly/SameSite cookies, read the enabled account and empty private journey, then logged out and returned to guest state. This API check sent no email. Cleanup confirmed **zero matching fixture users** remaining; no owner journey was changed.
- The browser assets are identical to the previously tested v0.5.0 UI. A mailbox-delivered sign-in through the public browser origin and a physical cross-device restore were not independently exercised in this release check.

Ignored receipts: `test-results/otp-deploy.json`, `test-results/email-release-check.json`, `.runtime/resend-smtp-config.json` and `.runtime/owner-otp-pilot.json`. Later documentation commits do not change the deployed source/tag above. Reverting the apex to the v0.5.0 Worker closes public code login while retaining stored journeys; SMTP configuration is managed separately.

## v0.5.0 deployment record

Deployment completed **2026-09-21 20:30:58 UTC**. Source/tag: **v0.5.0**, commit `339e4f57979affe54fb705cde755552795ba7330`. Later validation/documentation commits do not imply another deployment.

| Artifact | Recorded identity |
| --- | --- |
| Apex Worker version | `a60b4dd0-761f-4f05-bf90-be780be8ddc6` |
| Redirect Worker version | `c14a675f-3474-4d66-a341-5fa0d388108e` |
| Public assets manifest SHA-256 | `7c18fcebe9d184987658caef56cbe4df9cac6ff6c8126aa80dd8d16541474e88` |
| Public email login | `OTP_ENABLED=false`; Resend connection/SMTP and delivered-code verification pending |

- [Deployed-source CI](https://github.com/cambridgetcg/mythseal/actions/runs/35651299770) passed: 172 Node tests, six Python tests, disposable PostgreSQL isolation/CAS/tombstone/parallel-race checks, the existing local contract fixture, syntax, build and both Worker dry runs.
- Normal DNS and TLS worked without edge overrides. `npm run verify:hosting` matched all **19 asset hashes**, the release manifest, security headers/JavaScript MIME, **13 private-path 404s**, canonical redirects, anonymous account JSON and cross-origin mutation rejection.
- Production browser smoke completed a four-round desktop match, deck persistence, collection/rules and mobile interactions without page/network errors or horizontal overflow.
- Nine account UI flow groups passed against deployed assets using isolated browsers and **intercepted API fixtures**. The 390px views included guest, long-email account and confirmation layouts. Screenshots are in ignored `test-results/live-account/`; this is UI evidence, not email delivery.
- At **20:32:22–20:32:27 UTC**, real authenticated HTTPS requests traversed the deployed Worker and Supabase: exact backups, account isolation, identity mismatch rejection, HTTP 409 conflicts, deletion tombstones, stale recreation rejection and logout passed. The checker injected valid synthetic sessions without sending mail. Its **2,000-card** snapshot was 486,009 compact bytes; PUT/GET took 734/178 ms wall time. This demonstrates that request, not a general CPU or latency guarantee. Cleanup independently found zero test users and backups remaining.
- The Worker receives only the Supabase **publishable** key. Elevated credentials for disposable test-user administration stayed in local process memory. No SMTP credential, wallet, paid upgrade, mint or public GitHub release was created.

Ignored deployment receipt: `test-results/account-deploy.json`. The database migrations remain separate from Cloudflare versions. A static rollback to v0.4.1 hides the archive UI while leaving backup rows intact; do not roll back the database merely to roll back the UI. The hosted checker lets Cloudflare supply its trusted client-IP header; a simulated header is used only in local-handler tests.

## First deployment record · v0.4.1

Final canonical-routing check: **2026-09-21 18:52:13 UTC**. Release tag **v0.4.1** points to deployed source commit `ff89b9a2b7144c015bc902c67cc03c128448915f`; later documentation-only commits do not imply another deployment.

| Artifact | Recorded identity |
| --- | --- |
| Current apex Worker version | `7ee307bb-7601-4d03-bb0d-38537260f8a1` |
| Current redirect Worker version | `de23c101-f710-43a9-8bab-39fbdd314964` |
| Public assets manifest SHA-256 | `fe448b3147b0cea2f6d57b941ff4da912da4b8e7722b5c2873d9114ca6705240` |
| Initial apex / redirect versions | `27118a67-35b6-402d-ad71-2ca0c605b5a2` / `ee12d625-daa5-44d1-a250-7ca2baaef460` |
| Initial source revision | `d9294bb9c9f16e0bb4d293890a7cd9555c103bb5` |

Completed checks:

- **110 Node tests passed**, including public-build exclusion, symlink rejection and canonical redirect behavior. Syntax, build and both Wrangler dry runs passed. [Initial CI](https://github.com/cambridgetcg/mythseal/actions/runs/35640483554) and [deployed revision CI](https://github.com/cambridgetcg/mythseal/actions/runs/35640949473) succeeded.
- Local pinned-Wrangler preview passed the desktop/mobile browser smoke and the public-hosting verification script. The earlier shared-CLI startup/root-routing failures were resolved before publishing.
- Production HTTPS returned 200 with valid certificate verification. All **15 runtime asset hashes** matched the local manifest; JavaScript MIME and security headers were checked; **nine private paths returned 404**.
- Production browser smoke passed a complete **four-round desktop match**, deck persistence, collection/rules and mobile-size interactions, with no page/network errors or horizontal overflow. These are Chrome desktop/emulated-mobile checks, not physical iOS/Android certification.
- `https://www.mythseal.com`, `http://www.mythseal.com` and `http://mythseal.com` returned **308** to HTTPS apex, retaining an escaped path and query. The final deployed `/release.json` matched the committed build. The second deployment changed the release manifest and HTTP route; all 15 game asset hashes stayed identical to the browser-tested first deployment.

**DNS propagation at check time:** Cloudflare's authoritative nameservers and public resolver `1.1.1.1` returned the new records (`104.21.51.73`, `172.67.177.62`). Local/system resolution and a later `8.8.8.8` query still returned negative answers. Therefore the ordinary-resolver production commands initially failed to resolve the new domain. Production checks above used `curl --resolve` and Chrome's process-local host-resolver mapping to a returned Cloudflare edge IP, retaining the real hostname/SNI and normal TLS verification. No system DNS, hosts file or certificate checks were changed. Allow cached negative answers to expire; these observations are a dated record, not a claim that every resolver worldwide already works.

The ignored local receipt is `test-results/hosting-edge-verification.json`; browser screenshots are under `test-results/`. Future checks should first use normal DNS and `npm run verify:hosting`. No paid plan, Supabase project, cloud economy, native app, IPFS upload or NFT issuance was created by this deployment.
