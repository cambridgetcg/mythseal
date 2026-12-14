# Mythseal Staging Setup & Smoke Test Runbook (Phases 1–6)

Owner-operated build sheet for standing up `https://staging.mythseal.com` and
rehearsing Phases 1–6 (`G1–G6`) without ever touching the production Supabase
project (`puiuevggytoxyyearkcq`) or production Workers (`mythseal` /
`mythseal-www`).

Authoritative architecture & invariants:
`docs/PLATFORM-AUTH-DESIGN-2026-12.md` (§6.1, §6.1a, §6.5, §9, `OD3a–OD3c`,
`OD13`, `OD13b`).

**Status (updated 2026-12-07).** First written 2026-12-04 (b3bb382); revised
after the Supabase configuration check of 2026-12-04 (findings U2–U5, W1, W2,
W6, S5, S6, A4, A7, D4, M8, M9) and for the fixes that land with this PR set.
What already exists, so the steps below check it instead of creating it again:

| Done | When and by whom | Still the owner's |
| --- | --- | --- |
| Supabase project `mythseal-staging`, ref `rhmteqszqzufendlqxtu`, London, Postgres 17.12.0.002 | 2026-12-04 15:07Z, an agent with the owner's Supabase login, approved by the owner afterwards (design header, PR #83) | It sits in the **Mythseal** organization next to production, not in its own Free organization as §1 recommends: decide OD3b (§1) |
| The 7 account migrations `20260921210000`–`20261212000000` and the allowlist SQL `supabase/staging/before-user-created.sql` | 2026-12-04, same agent | The 6 new `20261213*` files (§2); the allowlist rows and the hook (§2) |
| Vault secret `mythseal_rpc_proof_key` | 2026-12-04 17:42Z, same agent, before this runbook existed | Replace it with a key you generate (§3, config W1) |
| `SUPABASE_URL` in `wrangler.staging.jsonc` | 2026-12-04, PR #79 | — |

Not done yet: staging Auth still has site URL `http://localhost:3000`, no
custom SMTP, 8-digit codes valid for an hour, a 2-an-hour email limit and the
allowlist hook **off**; the allowlist has 0 rows; `mythseal-staging` and
`mythseal-mailer-staging` are not deployed; no `ERASURE_LIST` namespace exists.

---

## 0. Security & Credential Guardrails (`OD13` / `OD13b`)

- **Agents never run `supabase login`, `wrangler login`, or non-dry-run
  deploys.** The owner runs every console step, secret write, and Worker deploy
  from an owner terminal, then immediately runs:
  ```bash
  npx wrangler logout && npx supabase logout
  ```
- **Agents may push staging DB migrations** ONLY via `--db-url` using the
  staging project's own database password, through the wrapper:
  `npm run supabase -- <subcommand>` runs `node tools/supabase-safe.mjs <subcommand>`,
  so `npm run supabase -- db push --db-url …` is
  `node tools/supabase-safe.mjs db push --db-url …`. It is deny-by-default: it
  refuses the production ref in any form, `--linked`, `link`, `login`,
  `config push`, `--include-all`, `migration new`, any `--db-url` that is not
  staging or loopback, and any `--db-url` query key other than `sslmode` and
  `connect_timeout` (config M3, M5, M8, M9; review O1).
- **Never link a checkout** to any project (OD13b). Every database command
  names its target with `--db-url`.
- **PR0.2 Quarantine stays intact:** `supabase/migrations/` holds only
  account/journey migrations (the 7 applied on staging plus
  `20261213000000`–`20261213000500`). Trading Post SQL remains quarantined in
  `supabase/ledger-migrations/` until Phase T promotion
  (`docs/PHASE-T-HOSTING-AND-GATES.md`). New migration files are named by hand,
  later than the newest file and at or after `20261213000000`
  (`tests/migration-order.test.mjs`).
- **No staging secrets in git or `.env.local`:** generate keys in memory /
  password manager and pass them directly to `wrangler secret put` and Supabase
  Vault, always with `printf '%s'` so no trailing newline is stored.

### 0a. Check that staging is awake (config S5)

Do this before §2 and again before §6. On the Free plan staging pauses after
about 7 quiet days (around 2026-12-11 at the earliest; activity restarts the
clock). In the dashboard, read the project status; if it is paused, press
**Resume project** and wait for `ACTIVE_HEALTHY`. Data is kept. Staging stays on
Free in its own organization (OD3b, decided 2026-12-09), so this check stays
necessary.

---

## 1. `mythseal-staging` on Supabase (exists; decide where it lives)

1. **Do not create a second staging project.** It would use the second free
   project slot and could block a Free resume of production.
2. **Decide OD3b (config A4).** Staging sits in the **Mythseal** organization,
   next to production. A plan covers the whole organization, so the approved
   Pro upgrade (OD2a) makes staging a paid project: about +$10 a month, about
   $40 in total with Workers Paid, inside the `$50/mo` cap (`OD2d`); about $60
   if Resend Pro is added. Upsides: daily backups (§6d) and no pausing (§0a).
   The alternative is to transfer it to its own Free organization ($0; it
   pauses; a transfer keeps data, URL and keys and cannot be undone). Do not
   delay production's Pro upgrade for this. Record the outcome here:
   *OD3b: decided by the owner on 2026-12-09: staging was transferred to its own
   Free organization the same day (Decision 7 in
   [GAME-DESIGN-V070.md](GAME-DESIGN-V070.md)). Its ref and URL are unchanged.*
3. Record (outside git, in your password manager):
   - Staging Project Ref: `rhmteqszqzufendlqxtu`
   - Staging URL: `https://rhmteqszqzufendlqxtu.supabase.co`
   - Staging Publishable Key (`sb_publishable_...`)
   - Staging database password, and the session-pooler URI (`STAGING_DB_URL`, §2)

---

## 2. Account Migrations & Staging Sign-Up Allowlist Hook

`STAGING_DB_URL` uses the **session-mode pooler**, because the direct
`db.<ref>.supabase.co` host is IPv6-only without the paid IPv4 add-on, and the
agents' Mac has no IPv6 (config M8). Keep `sslmode=require` (config D4;
`verify-full` with Supabase's CA certificate is stronger). The URL holds the
password, so read it from your password manager without echo or shell history:

```bash
# Form: postgresql://postgres.rhmteqszqzufendlqxtu:<password>@aws-0-eu-west-2.pooler.supabase.com:5432/postgres?sslmode=require
# (IPv6 networks may use postgresql://postgres:<password>@db.rhmteqszqzufendlqxtu.supabase.co:5432/postgres?sslmode=require)
printf 'Staging DB URL: '; read -rs STAGING_DB_URL; echo; export STAGING_DB_URL
```

From the repo root (the wrapper verifies the staging target before executing):

```bash
# 1. Check what is applied: expect the 7 files up to 20261212000000.
npm run supabase -- migration list --db-url "$STAGING_DB_URL"

# 2. Dry run, then push the new files (20261213000000 to 20261213000500; zero game_ledger files):
npm run supabase -- db push --dry-run --db-url "$STAGING_DB_URL"
npm run supabase -- db push --db-url "$STAGING_DB_URL"

# 3. Read-only catalogue probe: every migration applied, no failing check row.
psql "$STAGING_DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/probes/account_catalogue.sql
```

- To stop at a version (rehearsing a staged order), add `--up-to <version>`:
  the wrapper pushes from a temporary folder holding only the files up to it.
- If a file fails it is rolled back and stays pending; fix the cause, do not
  add a later "fix-forward" file for it. Guarded undo files and their order are
  in [supabase/rollback/README.md](../supabase/rollback/README.md).
- After `20261213000400`, choose how the global retention purge runs on
  staging: set `"ACCOUNT_PURGE_ENABLED": "true"` (with
  `ACCOUNT_CONTROLS_ENABLED`) in `wrangler.staging.jsonc` in a reviewed PR, or
  enable pg_cron and run `select private_account.schedule_account_purge();`, or
  run `select private_account.purge_expired_rows('owner');` monthly
  ([HOSTING.md](HOSTING.md#retention-purge-and-disk-basis)).
- Staging is on Free unless OD3b moves it: set the disk-usage basis once
  (`insert into private_account.db_usage_limit (disk_bytes, note) values
  (524288000, 'Free plan: 500 MB database-size quota') on conflict (id) do update
  set disk_bytes = excluded.disk_bytes, note = excluded.note, updated_at = now();`).
- The allowlist SQL is already applied (2026-12-04). Only if it ever needs
  re-applying: `psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -f supabase/staging/before-user-created.sql`
  (intentionally outside `supabase/migrations/`).

**Allowlist and hook (owner, before §3's SMTP and before §5's deploy; config
U5).** Today the hook is off and sign-ups are open; strangers are kept out only
because there is no SMTP and no deployed Worker yet.

1. In **Staging Supabase Dashboard → SQL Editor**, allowlist your founder /
   tester email(s), lower-case (never commit tester emails to git):

   ```sql
   insert into staging_gate.allowed_emails (email, note)
   values ('you@yourdomain.com', 'founder')
   on conflict (email) do nothing;
   ```

2. In **Staging Supabase Dashboard → Authentication → Hooks**: enable
   **Before User Created** → Postgres Function →
   `staging_gate.before_user_created`
   (URI `pg-functions://postgres/staging_gate/before_user_created`).
3. Read it back. Until 1–3 are done, you can instead turn off
   **Allow new users to sign up**.

---

## 3. Configure Staging Auth Settings & Vault Deletion Key

In **Staging Supabase Dashboard → Authentication**, in this order, after the
hook (§2) and after the Resend domain and keys (§4, step 1):

| # | Setting | Staging value | Today (2026-12-04) | Why |
|---|---|---|---|---|
| 1 | Custom SMTP | `smtp.resend.com`, port `465`, user `resend`, password = the staging **SMTP** key from §4, sender `Mythseal Staging <noreply@staging.mythseal.com>` | none | The built-in sender refuses non-team addresses, sends 2/h and keeps the link templates (U3) |
| 2 | Rate Limits → emails sent per hour | at least `30` | `2` | Same floor as production (U1) |
| 3 | Email OTP length | `6` | `8` | The game, Worker and tools accept exactly 6 digits (U2) |
| 4 | Email OTP expiry | `600` seconds | `3600` | Matches `otp.html`'s promise and production (U2) |
| 5 | Templates "Confirm signup" and "Magic Link" | body = `supabase/templates/otp.html`, subject `Mythseal 萬象契 · 登入驗證碼` | English link-only defaults | Players need `{{ .Token }}` (U3) |
| 6 | Site URL and Redirect URLs | `https://staging.mythseal.com`, and the redirect list holding exactly that origin | `http://localhost:3000`, empty list | Exact staging origin (`§6.1a`, U3) |
| 7 | JWT expiry | `900` seconds (15 min) | `3600` | G6 still sees two rotations in about 45 minutes. **Not `300`:** a 300 s token was already "expiring" under the old fixed refresh margin; the account Worker's margin now scales with the token's lifetime, but the Trading Post gateway still uses a fixed 300 s (U4) |
| 8 | Secure email change | **ON** | on | Blocks stolen-session direct GoTrue email swap (`R4`) |
| 9 | Secure password change | **ON** | off | Requires reauth for password changes (`OD8b`, U6) |
| 10 | Password-changed and email-changed notifications | ON (zh-Hant text) | off | Recommended (U6) |
| 11 | MFA → TOTP enrol and verify | **OFF**, then check sign-in and deletion still work | on (Supabase default) | The game never uses it; a stolen session could enrol a factor silently (U7) |
| 12 | Password minimum length | `16` | `6` | Only the App Review account uses a password; generate it with 32+ random characters (U9) |
| 13 | Anonymous sign-ins | **OFF** | off | Guests stay local-only (`§3.4`) |
| 14 | Manual identity linking | **OFF** | off | Deferred until Phase 7 (`OD8c`) |
| 15 | Database → Enforce SSL | **ON** | off | Owner sessions use TLS (D4) |
| 16 | Session inactivity timeout | `30 days`, only if staging's organization is on Pro | 0 (Pro-only setting) | Sessions otherwise never expire on the server (U11) |
| 17 | Per-IP sign-in / verify / token limits | leave the defaults (30 / 30 / 150 per 5 min) until OD12 | defaults | All Auth calls come from the Worker's few addresses (U8; HOSTING.md) |

Then **read everything back**. The full smoke (§6b) checks rows 1, 3, 4, 5, 6
and the hook, and fails until they hold.

The dashboard is the default route, and the one the wrapper points to.
*Alternative for rows 3–9, 11, 13, 14 and the hook:* `supabase/config.toml`
holds production's intended Auth values with a `[remotes.staging]` overlay for
this ref (JWT 900, the staging origin, the hook). It does **not** cover row 12:
it still says `minimum_password_length = 6`, so a push writes 6 and undoes a
dashboard 16. It does not push SMTP or the email limit either. If you push,
do it after rows 1 and 2, in the table's order, then set rows 10, 12 and
15–17 in the dashboard, and do not push again until `config.toml` says 16.
Run it outside the wrapper (which refuses
`config push`), with your own CLI login, only from a terminal you opened
yourself, never one an agent opened or runs in, and never from a checkout
linked to production. In an agent-marked session the CLI switches to JSON
output, where its per-resource prompts (default yes) answer themselves;
`--agent no` turns that detection off:

```bash
npx --no-install supabase config diff --project-ref rhmteqszqzufendlqxtu --agent no   # read it all first
npx --no-install supabase config push --project-ref rhmteqszqzufendlqxtu --agent no
```

Besides the rows above, the diff turns TOTP off, secure password change on and
storage analytics off. The CLI has not been run against this file; read the
settings back either way.

Generate the 4 isolated staging keys on your machine (keep in password manager;
NEVER reuse any production value):

```bash
export STG_STEPUP_KEY="$(openssl rand -hex 32)"
export STG_EMAIL_HMAC_KEY="$(openssl rand -hex 32)"
export STG_RPC_PROOF_KEY="$(openssl rand -hex 32)"
export STG_NATIVE_KEY_1="$(openssl rand -hex 32)"
export STG_NATIVE_SESSION_KEYS="{\"stg-1\":\"${STG_NATIVE_KEY_1}\"}"
```

Store `STG_RPC_PROOF_KEY` in **Staging Supabase Vault** so
`public.mythseal_account_delete` can verify Worker-signed `rp1.` proofs. The
row **already exists** (an agent created it on 2026-12-04), so overwrite it
with your own key; `vault.create_secret` would fail on the unique name
(config W1):

```bash
printf '%s' "$STG_RPC_PROOF_KEY" | npm run supabase -- vault-rpc-proof-key --db-url "$STAGING_DB_URL"
```

It creates or updates `mythseal_rpc_proof_key`, reads it back, prints only
`created` or `updated` with `verified`, never prints the key, and can be re-run
on rotation. (SQL-editor fallback: `select vault.update_secret((select id from
vault.secrets where name = 'mythseal_rpc_proof_key'), '<key>');`.) The Worker's
`RPC_PROOF_KEY` (§5) must hold the same bytes: if they differ, deletion answers
`503 deletion_unavailable` and the `MythsealOps` counters show
`deletionProofRejected`.

---

## 4. Resend Domain, Deletion List & Staging Mailer Worker (`mythseal-mailer-staging`)

1. **Resend (config W2, U3).** Verify `staging.mythseal.com` as a sending
   domain in Resend and add its DNS records in Cloudflare. Then create two
   sending-only keys restricted to that domain: one for the staging **SMTP**
   password (§3 row 1) and one for the mailer's `RESEND_SEND_KEY` (below).
   Resend's Free plan allows 3 domains (`auth.mythseal.com` already uses one)
   and shares its 100-a-day quota with production.
2. **Erasure list (review D2).** Create a staging KV namespace with a name
   that says it is staging, pointing Wrangler at the staging config:

   ```bash
   npx wrangler kv namespace create mythseal-staging-erasure-list --config wrangler.staging.jsonc --no-update-config
   ```

   Never run it without `--config`: from the repo root Wrangler would read
   production's `wrangler.jsonc` and offer to add the binding there (default
   yes). `--no-update-config` writes no file; `--binding ERASURE_LIST` instead
   would write the given config without asking and reformat it. Send the
   printed id in a PR that adds
   `"kv_namespaces": [{ "binding": "ERASURE_LIST", "id": "<id>" }]` to
   `wrangler.staging.jsonc`. Until it is bound, staging account deletion
   answers `503 deletion_unavailable` on purpose, and `npm run deploy:staging`
   warns about it.
3. **Mailer.** `wrangler.staging.jsonc` binds `env.MAILER` to the route-less
   Worker `mythseal-mailer-staging` (`wrangler.mailer.staging.jsonc`, sender
   `noreply@staging.mythseal.com`), so deploy the mailer Worker **before**
   deploying `mythseal-staging`. The apex calls it only through
   `MAILER.fetch` (review D1 fix in this PR set):

```bash
npx wrangler login

# 1. Deploy the isolated route-less staging mailer Worker:
npx wrangler deploy --config wrangler.mailer.staging.jsonc

# 2. Set its domain-scoped Resend sending-only API key:
printf '%s' "$STG_RESEND_SEND_KEY" | npx wrangler secret put RESEND_SEND_KEY --config wrangler.mailer.staging.jsonc
```

---

## 5. Put Secrets & Deploy `mythseal-staging`

1. `SUPABASE_URL` in `wrangler.staging.jsonc` already points at
   `https://rhmteqszqzufendlqxtu.supabase.co` (PR #79). Deploy from a clean
   checkout of `main` (`tools/deploy.mjs` requires a clean git tree containing
   Q1 fence `7a7d03e`).
2. Put all **5 required** staging Worker secrets (enforced by
   `tools/deploy.mjs` `§6.5` preflight before Cloudflare upload):

```bash
# Required by tools/deploy.mjs preflight (AUTH_GUARD DO + NATIVE_ENABLED=true; MAILER needs STEPUP_KEY):
printf '%s' "<STAGING_SUPABASE_PUBLISHABLE_KEY>" | npx wrangler secret put SUPABASE_PUBLISHABLE_KEY --config wrangler.staging.jsonc
printf '%s' "$STG_EMAIL_HMAC_KEY"                | npx wrangler secret put EMAIL_HMAC_KEY           --config wrangler.staging.jsonc
printf '%s' "$STG_STEPUP_KEY"                    | npx wrangler secret put STEPUP_KEY               --config wrangler.staging.jsonc
printf '%s' "$STG_RPC_PROOF_KEY"                 | npx wrangler secret put RPC_PROOF_KEY            --config wrangler.staging.jsonc
printf '%s' "$STG_NATIVE_SESSION_KEYS"           | npx wrangler secret put NATIVE_SESSION_KEYS      --config wrangler.staging.jsonc
```

*(Optional — `OD9(b)` App Review sign-in, config W6, review S1):* the review
path now refuses to run without `AUTH_GUARD` (bound on staging). To rehearse it:
- In **Authentication → Users → Add user**, create the review user with its
  email **confirmed** and a password of 32+ random characters (U9). The
  allowlist hook does not block admin-created users.
- Set `REVIEW_EMAIL` and `REVIEW_PASSWORD` with `printf '%s' … | npx wrangler secret put …`.
- Set `REVIEW_CODE_HMAC` in the `<64-hex hmac>.<16-hex key check>` form that
  `formatReviewCodeSecret` in `server/auth-guard.mjs` builds from
  `EMAIL_HMAC_KEY`, the review address and the 6-digit code, in one step:
  `node tools/review-code-hmac.mjs --put --config wrangler.staging.jsonc`.
  It asks for the address, the code and the key with hidden input, refuses
  easily guessed codes, and runs `npx wrangler secret put REVIEW_CODE_HMAC`
  only after the value passes its self-check. Never pipe the bare tool into
  wrangler: a failed or cancelled run would store an empty value. Re-derive the value
  whenever `EMAIL_HMAC_KEY` rotates: a stale value now fails closed with
  `503 email_unavailable` and shows as `review_code_stale` in
  `MythsealOps.configCheck()`.
- Eight wrong review codes in 24 hours close the path for every IP
  (`429 code_window_closed`); rotate the code to reopen it.
- A Trading Post host on staging runs inside the same `mythseal-staging` apex
  Worker via Cloudflare Hyperdrive (`wrangler.staging.jsonc` omits the
  `hyperdrive` binding and keeps `MARKET_BETA_ENABLED: "false"` until §3 of
  [PHASE-T-HOSTING-AND-GATES.md](PHASE-T-HOSTING-AND-GATES.md) is completed,
  so this §5 deploy works before Hyperdrive exists and Trading Post fails
  closed). When enabling Phase T later on staging, set
  `"REVIEW_TRADING_SANDBOX": "off"` in `wrangler.staging.jsonc` `vars`, unless
  you rehearse the review account there; then put `REVIEW_TRADER_COIN_CAP` (and
  optional `REVIEW_TRADER_USER_ID`) in `vars` and set `REVIEW_EMAIL` and
  `REVIEW_TRADER_COUNTERPARTY_ID` as secrets on `mythseal-staging`
  ([PHASE-T-HOSTING-AND-GATES.md](PHASE-T-HOSTING-AND-GATES.md)).

3. Deploy `mythseal-staging` (also automatically stamps `X-Robots-Tag: noindex`
   into `dist/_headers` and provisions `staging.mythseal.com` custom domain):

```bash
npm run deploy:staging -- --require-supabase   # stops if Supabase does not answer; without "-- --require-supabase" it only warns
```

4. **Immediately clear owner CLI sessions (`OD13` / `OD13b`):**

```bash
npx wrangler logout && npx supabase logout
unset STAGING_DB_URL STG_STEPUP_KEY STG_EMAIL_HMAC_KEY STG_RPC_PROOF_KEY STG_NATIVE_KEY_1 STG_NATIVE_SESSION_KEYS STG_RESEND_SEND_KEY
```

---

## 6. Run Automated & Cross-Platform Smoke Tests (`G1–G6`)

First check that staging is awake (§0a).

### 6a. Zero-Credential Public & Native-CORS Live Probe (Run Immediately)

```bash
node tools/staging-smoke.mjs --origin https://staging.mythseal.com
```

Verifies: `/release.json` + `X-Robots-Tag: noindex`, `/api/v1/health`,
`/api/v1/account` (`journeyVersions: [1, 3]`, `emailEnabled: true`),
`OPTIONS /api/native/v1/account` for `capacitor://localhost` (iOS) &
`https://localhost` (Android), unknown origin `403`, cross-origin `text/plain`
`POST /api/native/v1/auth/otp` `403`, unauthenticated `/api/native/v1/journey`
`401` with CORS + `Access-Control-Expose-Headers: X-Mythseal-Session`, and
sessionless `/api/v1/account/delete/status`.

### 6b. Full Synthetic Phases 1–6 Staging Lifecycle (Optional, Staging Only)

From an owner session with a **personal access token scoped to project
`rhmteqszqzufendlqxtu` only** (Database read-only; API keys and API key secrets
read), never a legacy full-access token (config A4). The token must be able to
read key secrets (`/api-keys?reveal=true`). Export
`MYTHSEAL_STAGING_STEPUP_KEY` (the staging `STEPUP_KEY`) to include the deletion
round trip; without it the report marks that step skipped.

```bash
MYTHSEAL_STAGING_PROJECT_REF="rhmteqszqzufendlqxtu" \
MYTHSEAL_MANAGEMENT_TOKEN="<staging-scoped personal access token>" \
MYTHSEAL_STAGING_STEPUP_KEY="<staging STEPUP_KEY>" \
NATIVE_SESSION_KEYS="$STG_NATIVE_SESSION_KEYS" \
NATIVE_SESSION_KID="stg-1" \
  node tools/staging-smoke.mjs --mode full --origin https://staging.mythseal.com
```

Verifies: the Auth settings read back (OTP 6 digits and 600 s, the staging site
URL, custom SMTP, `{{ .Token }}` in both templates, the hook enabled with its
URI); `staging_gate.before_user_created` refuses an unlisted sign-up with its
own 403 and message (any other error fails, config S2); the security advisor
shows only the lints in `ACCEPTED_STAGING_ADVISOR_LINTS`
(`tools/staging-smoke.mjs`, config D8); the owner role's hosted privileges on
`auth.users`, `auth.sessions` and `vault.decrypted_secrets`; a session revoke
round trip that must return `pending: false` and remove the `auth.sessions`
row (config M7); with the step-up key, a deletion through the Worker whose
status reads `completed` with the same receipt (it stops at
`deletion_feature_off_on_worker` while the Worker reports deletion off, for
example before `ERASURE_LIST` is bound; with deletion on,
`deletion_refused_check_rpc_proof_key_and_vault` (503 `deletion_unavailable`)
means the Worker and Vault proof keys differ); Web v3 upload/reread/`409`
conflict, shelf put/list/delete,
sessions list, account export, native `ms1.` envelope read, strict `I1` carrier
separation (cookies ignored on native; bearer ignored on web), and zero
synthetic users remaining.

- Staging's `ACCOUNT_SENSITIVE` limiter allows 3 calls a minute and the full
  smoke makes exactly 3; wait a minute before re-running.
- After the `20261213*` migrations, the advisor shows new expected lints
  (`private_account.db_usage_limit` and `private_account.purge_state` with RLS
  and no policy; `mythseal_purge_expired` and `mythseal_session_end` executable
  by `authenticated`). Until `ACCEPTED_STAGING_ADVISOR_LINTS` lists them, the
  full smoke fails on `security_advisor_new_lints`.

### 6c. Real-Device Smoke Matrix (Web + Android + iOS)

1. **Web (`https://staging.mythseal.com`):**
   - Sign in with your allowlisted email code, back up v3 journey, open second
     browser/incognito, restore, verify `409` conflict + shelf chooser, check
     `帳戶與裝置` session list & export JSON, revoke one session and confirm it
     leaves the list (M7), test in-game account deletion on a throwaway
     allowlisted alias (verifies RPC + Vault key + cascade!).
2. **Android staging build (local USB/emulator):**
   ```bash
   npm run build:android:staging
   # Then build/install online staging bundle:
   # cd android && ./gradlew :app:assembleDebug -PmythsealAccounts=native -PmythsealStaging=true
   ```
   Verify Keystore/StrongBox sign-in, upload ↔ Web restore, biometric
   (`BiometricPrompt`) deletion, and `adb logcat` contains zero `ms1.` tokens.
3. **iOS staging build (`com.mythseal.game.staging`, `OD4c`):**
   - Build via Xcode / Xcode Cloud Staging workflow (`build:ios:staging`),
     install on physical iPhone alongside production (`com.mythseal.game`) to
     confirm separate Keychain/journeys, verify token rotation across two
     15-min (900 s) JWT cycles, Face ID/Touch ID deletion, and zero `ms1.`
     tokens in Xcode console.
4. **Hosted checks still owed after this PR set (G5 rerun):** native refresh
   with and without `X-Mythseal-Binding` near expiry against real GoTrue; the
   outage codes `auth_service_unavailable` and `account_service_unavailable`;
   the device list after "sign out other devices" once `20261213000500` is
   applied (this also proves the database owner can read `auth.sessions`).

### 6d. Restore rehearsal (G1, G3; config A7)

On the Free plan staging has no automatic backups and no dashboard restore.
- **Free:** a `pg_dump` (17 or newer) of staging plus a `psql` restore into a
  fresh project or a disposable database. This gives G3 "a restored staging
  project" and a timed restore, but not evidence for production's dashboard
  restore (design §6.4).
- **Pro** (if OD3b keeps staging in the Mythseal organization): the dashboard's
  daily-backup restore. A Pro "restore to a new project" from production times
  the real path but copies real player data: an owner decision.
- After any restore: re-run the Vault step (§3), re-enter the Auth settings
  (§3; a restore to a new project does not carry them or the API keys), and
  re-apply the erasure list with
  `node tools/erasure-reapply.mjs --kv-namespace-id <staging ERASURE_LIST id> --db-url "$STAGING_DB_URL" --dry-run`,
  then without `--dry-run`. It reads the remote namespace and refuses an empty
  list unless you pass `--allow-empty`.
