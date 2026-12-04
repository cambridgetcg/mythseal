# Mythseal Staging Setup & Smoke Test Runbook (Phases 1–6)

Owner-operated build sheet for standing up `https://staging.mythseal.com` and
rehearsing Phases 1–6 (`G1–G6`) without ever touching the production Supabase
project (`puiuevggytoxyyearkcq`) or production Workers (`mythseal` /
`mythseal-www`).

Authoritative architecture & invariants:
`docs/PLATFORM-AUTH-DESIGN-2026-12.md` (§6.1, §6.1a, §6.5, §9, `OD3a–OD3c`,
`OD13`, `OD13b`).

---

## 0. Security & Credential Guardrails (`OD13` / `OD13b`)

- **Agents never run `supabase login`, `wrangler login`, or non-dry-run
  deploys.** The owner runs every console step, secret write, and Worker deploy
  from an owner terminal, then immediately runs:
  ```bash
  npx wrangler logout && npx supabase logout
  ```
- **Agents may push staging DB migrations** ONLY via `--db-url` using the
  staging project's own database password (`node tools/supabase-safe.mjs`, which
  mechanically rejects the production ref from `wrangler.jsonc`).
- **PR0.2 Quarantine stays intact:** `supabase/migrations/` contains only the 7
  account/journey migrations (`20260921210000`–`20261212000000`). Trading Post
  SQL remains quarantined in `supabase/ledger-migrations/` until Phase T
  promotion (`docs/PHASE-T-HOSTING-AND-GATES.md`).
- **No staging secrets in git or `.env.local`:** generate keys in memory /
  password manager and pass them directly to `wrangler secret put` and Supabase
  Vault.

---

## 1. Provision `mythseal-staging` on Supabase (London `eu-west-2`)

1. In Supabase Dashboard, create a **separate Free organisation** (`$0/mo`,
   per `OD3b`) — or a Micro project in the Pro org only if pausing disrupts
   testing (counts toward the `$50/mo` cap under `OD2d`).
2. Create project **`mythseal-staging`** in **London (`eu-west-2`)**.
3. Record (outside git, in your password manager):
   - Staging Project Ref: `<STAGING_REF>` (20 lowercase alphanumeric chars)
   - Staging URL: `https://<STAGING_REF>.supabase.co`
   - Staging Publishable Key (`sb_publishable_...`)
   - Staging Direct Postgres URI (`STAGING_DB_URL`)

---

## 2. Apply Account Migrations & Staging Sign-Up Allowlist Hook

From the repo root (verifies non-production target before executing):

```bash
export STAGING_DB_URL="postgresql://postgres:<STAGING_DB_PASSWORD>@db.<STAGING_REF>.supabase.co:5432/postgres"

# 1. Dry-run first — must list ONLY the 7 account/journey migrations (zero game_ledger files):
node tools/supabase-safe.mjs db push --dry-run --db-url "$STAGING_DB_URL"

# 2. Apply the 7 account/journey migrations to staging:
node tools/supabase-safe.mjs db push --db-url "$STAGING_DB_URL"

# 3. Apply the staging-only Before User Created allowlist hook (intentionally outside supabase/migrations/):
psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -f supabase/staging/before-user-created.sql
```

Then in **Staging Supabase Dashboard → SQL Editor**, allowlist your founder /
tester email(s) (never commit tester emails to git):

```sql
insert into staging_gate.allowed_emails (email, note)
values ('you@yourdomain.com', 'founder')
on conflict (email) do nothing;
```

In **Staging Supabase Dashboard → Authentication → Hooks**:
- Enable **Before User Created** → Postgres Function →
  `staging_gate.before_user_created`.

---

## 3. Configure Staging Auth Settings & Vault Deletion Key

In **Staging Supabase Dashboard → Authentication**:

| Setting | Staging Value | Why |
|---|---|---|
| Site URL | `https://staging.mythseal.com` | Exact staging origin (`§6.1a`) |
| Custom SMTP | Resend staging sender (`noreply@staging.mythseal.com`) | Built-in SMTP limits 2/h and locks templates |
| JWT expiry | `300` seconds (5 min) | Enables `G6` multi-rotation rehearsal on iOS/Android |
| Secure email change | **ON** | Blocks stolen-session direct GoTrue email swap (`R4`) |
| Secure password change | **ON** | Requires reauth for password changes (`OD8b`) |
| Anonymous sign-ins | **OFF** | Guests stay local-only (`§3.4`) |
| Manual identity linking | **OFF** | Deferred until Phase 7 (`OD8c`) |

Generate the 4 isolated staging keys on your machine (keep in password manager;
NEVER reuse any production value):

```bash
export STG_STEPUP_KEY="$(openssl rand -hex 32)"
export STG_EMAIL_HMAC_KEY="$(openssl rand -hex 32)"
export STG_RPC_PROOF_KEY="$(openssl rand -hex 32)"
export STG_NATIVE_KEY_1="$(openssl rand -hex 32)"
export STG_NATIVE_SESSION_KEYS="{\"stg-1\":\"${STG_NATIVE_KEY_1}\"}"
```

Store `STG_RPC_PROOF_KEY` in **Staging Supabase Vault** (SQL Editor, so
`public.mythseal_account_delete` can verify Worker-signed `rp1.` proofs):

```sql
select vault.create_secret('<PASTE_STG_RPC_PROOF_KEY>', 'mythseal_rpc_proof_key', 'Staging Phase 3 deletion RPC proof key');
```

---

## 4. Deploy Staging Mailer Worker (`mythseal-mailer-staging`)

`wrangler.staging.jsonc` binds `env.MAILER` to the route-less Worker
`mythseal-mailer-staging` (`wrangler.mailer.staging.jsonc`), so deploy the
mailer Worker **before** deploying `mythseal-staging`:

```bash
npx wrangler login

# 1. Deploy the isolated route-less staging mailer Worker:
npx wrangler deploy --config wrangler.mailer.staging.jsonc

# 2. Set its domain-scoped Resend sending-only API key:
npx wrangler secret put RESEND_SEND_KEY --config wrangler.mailer.staging.jsonc
```

*(Optional — Phase 3 restore erasure list):* create a staging KV namespace
`ERASURE_LIST` (`npx wrangler kv namespace create ERASURE_LIST`) and bind it in
`wrangler.staging.jsonc` if rehearsing `tools/erasure-reapply.mjs` on staging.

---

## 5. Wire `wrangler.staging.jsonc`, Put Secrets & Deploy `mythseal-staging`

1. Update `"SUPABASE_URL"` in `wrangler.staging.jsonc` from
   `"https://staging-unconfigured.supabase.co"` to
   `"https://<STAGING_REF>.supabase.co"` and commit it to `main` (remember
   `tools/deploy.mjs` requires a clean git tree containing Q1 fence `7a7d03e`).
2. Put all **5 required** staging Worker secrets (enforced by
   `tools/deploy.mjs` `§6.5` preflight before Cloudflare upload):

```bash
# Required by tools/deploy.mjs preflight (AUTH_GUARD DO + NATIVE_ENABLED=true):
printf '%s' "<STAGING_SUPABASE_PUBLISHABLE_KEY>" | npx wrangler secret put SUPABASE_PUBLISHABLE_KEY --config wrangler.staging.jsonc
printf '%s' "$STG_EMAIL_HMAC_KEY"                | npx wrangler secret put EMAIL_HMAC_KEY           --config wrangler.staging.jsonc
printf '%s' "$STG_STEPUP_KEY"                    | npx wrangler secret put STEPUP_KEY               --config wrangler.staging.jsonc
printf '%s' "$STG_RPC_PROOF_KEY"                 | npx wrangler secret put RPC_PROOF_KEY            --config wrangler.staging.jsonc
printf '%s' "$STG_NATIVE_SESSION_KEYS"           | npx wrangler secret put NATIVE_SESSION_KEYS      --config wrangler.staging.jsonc
```

*(Optional — `OD9(b)` App Review demo code path):* also put `REVIEW_EMAIL`,
`REVIEW_CODE_HMAC`, and `REVIEW_PASSWORD` when rehearsing App Review sign-in.

3. Deploy `mythseal-staging` (also automatically stamps `X-Robots-Tag: noindex`
   into `dist/_headers` and provisions `staging.mythseal.com` custom domain):

```bash
npm run deploy:staging
```

4. **Immediately clear owner CLI sessions (`OD13` / `OD13b`):**

```bash
npx wrangler logout && npx supabase logout
unset STAGING_DB_URL STG_STEPUP_KEY STG_EMAIL_HMAC_KEY STG_RPC_PROOF_KEY STG_NATIVE_KEY_1 STG_NATIVE_SESSION_KEYS
```

---

## 6. Run Automated & Cross-Platform Smoke Tests (`G1–G6`)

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

From an owner session with a staging-only management token (never production):

```bash
MYTHSEAL_STAGING_PROJECT_REF="<STAGING_REF>" \
MYTHSEAL_MANAGEMENT_TOKEN="<STAGING_ORG_TOKEN>" \
NATIVE_SESSION_KEYS="$STG_NATIVE_SESSION_KEYS" \
NATIVE_SESSION_KID="stg-1" \
  node tools/staging-smoke.mjs --mode full --origin https://staging.mythseal.com
```

Verifies: `staging_gate.before_user_created` rejects unlisted sign-ups, Web v3
upload/reread/`409` conflict, shelf put/list/delete, sessions list, account
export, native `ms1.` envelope read, strict `I1` carrier separation (cookies
ignored on native; bearer ignored on web), and zero synthetic users remaining.

### 6c. Real-Device Smoke Matrix (Web + Android + iOS)

1. **Web (`https://staging.mythseal.com`):**
   - Sign in with your allowlisted email code, back up v3 journey, open second
     browser/incognito, restore, verify `409` conflict + shelf chooser, check
     `帳戶與裝置` session list & export JSON, test in-game account deletion on
     a throwaway allowlisted alias (verifies RPC + Vault key + cascade!).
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
     confirm separate Keychain/journeys, verify token rotation across two 5-min
     JWT cycles, Face ID/Touch ID deletion, and zero `ms1.` tokens in Xcode
     console.
