# Mythseal v0.7.0 — Owner Action Cards (Single-Sitting Hand)

**Status:** `current` owner-prep runbook · drafted **2026-12-11** per [DEV-GROUP.md](DEV-GROUP.md) §Stays with the owner & §The backlog (Order #4).
**Authority:** This document prepares ready-to-run steps for actions that stay strictly with the owner (deploys, hosted migrations, secrets/logins, repo settings, real accounts, store publishing, and recorded sign-offs). Nothing below has been run on hosted services by agents; every deploy pins an explicit `<PINNED_MAIN_SHA>` verified to contain the Q1 fence (`7a7d03e`).

---

## Sitting Overview (Ordered Long-Lead First)

| Card | Action | Active Time | Wall-Clock Lead Time | Unblocks | Source of Record |
| --- | --- | :---: | :---: | --- | --- |
| **Card 1** | Lock `main` branch protection & merge rules | ~5 min | None | Mechanically enforces `--merge`, green `prototype`, and `7a7d03e` fence for all seats | [DEV-GROUP.md](DEV-GROUP.md#the-owners-settings) |
| **Card 2** | Staging Hyperdrive, LG10 SQL & 24h G-T accounts | ~40 min | **24 hours** (account age for G-T) | Staging `LG1–LG11` gate pass and next-day G-T owner trade rehearsal | [PHASE-T-HOSTING-AND-GATES.md](PHASE-T-HOSTING-AND-GATES.md#3-owner-run-staging-setup-hyperdrive-binding--lg10-promotion-flow), [STAGING-RUNBOOK.md](STAGING-RUNBOOK.md) |
| **Card 3** | Production G3 (deletion), G4 (controls) & G5 (native door) | ~50 min | After DPIA + Card 2 staging G1–G5 | Meets `OD4a` (production G3 before iOS submit) & enables `NATIVE_ENABLED` for App Review | [PLATFORM-AUTH-DESIGN-2026-12.md](PLATFORM-AUTH-DESIGN-2026-12.md#9-phased-plan-ios--web-first), [PRODUCTION-RESTORE-2026-12.md](PRODUCTION-RESTORE-2026-12.md#part-d--after-l1-not-needed-for-it) |
| **Card 4** | iOS v0.7.0 sign-offs, physical-iPhone G6 & submission | ~50 min | After Card 3 + counsel (OD6f) | App Store Connect v0.7.0 submission (`0.7.0`, `com.mythseal.game`) | [IOS-APP-STORE-V070.md](IOS-APP-STORE-V070.md), [GAME-DESIGN-V070.md](GAME-DESIGN-V070.md#3-v070-release-scope) |

**Common preflight before any deploy card (run in a clean checkout of `main`):**

```bash
git fetch origin main
PINNED_MAIN_SHA="$(git rev-parse origin/main)"
git merge-base --is-ancestor 7a7d03e "$PINNED_MAIN_SHA" && echo "fence-ok $PINNED_MAIN_SHA"
git checkout --detach "$PINNED_MAIN_SHA"
```

---

## Card 1 — Lock `main` Branch Protection & Merge Settings

- **Time needed:** ~5 minutes.
- **Lead time:** None (do first in the sitting).
- **Flags / env vars:** None (uses your authenticated `gh` CLI).
- **Unblocks:** Enforces the owner's 2026-12-11 `DEV-GROUP.md` settings mechanically on GitHub: merge commits only (no squash/rebase that could rewrite history), green `prototype` CI required even for admins, and no force-push or branch deletion on `main`.

```bash
# 1. Disable squash and rebase merges on the repository (keep merge commits only):
gh api --method PATCH repos/cambridgetcg/mythseal \
  -F allow_merge_commit=true \
  -F allow_squash_merge=false \
  -F allow_rebase_merge=false

# 2. Protect main: require green `prototype` check, include admins, block force-push & deletion:
gh api --method PUT repos/cambridgetcg/mythseal/branches/main/protection \
  --input - <<'JSON'
{
  "required_status_checks": {
    "strict": false,
    "contexts": ["prototype"]
  },
  "enforce_admins": true,
  "required_pull_request_reviews": null,
  "restrictions": null,
  "allow_force_pushes": false,
  "allow_deletions": false
}
JSON

# 3. Read back and verify settings:
gh api repos/cambridgetcg/mythseal \
  --jq '{allow_merge_commit, allow_squash_merge, allow_rebase_merge}'
gh api repos/cambridgetcg/mythseal/branches/main/protection \
  --jq '{contexts: .required_status_checks.contexts, enforce_admins: .enforce_admins.enabled, force_push: .allow_force_pushes.enabled, deletions: .allow_deletions.enabled}'
```

**Expected readback:** `allow_merge_commit: true`, `allow_squash_merge: false`, `allow_rebase_merge: false`, `contexts: ["prototype"]`, `enforce_admins: true`, `force_push: false`, `deletions: false`.

---

## Card 2 — Staging Hyperdrive, LG10 SQL Promotion & 24h G-T Accounts *(Long-Lead)*

- **Time needed:** ~40 minutes active + **24-hour wait** for G-T account age (Decision 3 (b)).
- **Pinned commit:** `<PINNED_MAIN_SHA>` (after verifying `7a7d03e` fence).
- **Prerequisites:**
  1. Confirm `mythseal-staging` (`ref = rhmteqszqzufendlqxtu`) is awake ([STAGING-RUNBOOK.md §0a](STAGING-RUNBOOK.md#0a-check-that-staging-is-awake-config-s5)).
  2. Complete [STAGING-RUNBOOK.md §§1–5](STAGING-RUNBOOK.md) first: account migrations `20261213000000`–`20261213000500`, staging Auth/Vault/Resend/mailer setup, and initial `npm run deploy:staging -- --require-supabase` (with `MARKET_BETA_ENABLED: "false"` and no Hyperdrive binding yet).
  3. Verify `G1–G6` account probe passes on staging:
     ```bash
     node tools/staging-smoke.mjs --origin https://staging.mythseal.com
     ```
- **Flags / Worker vars (`wrangler.staging.jsonc` only — never edit `wrangler.jsonc` here):**
  - PR 1: add `hyperdrive` binding (`binding: "HYPERDRIVE"`, `id: "<32-hex-staging-hyperdrive-id>"`) while keeping `"MARKET_BETA_ENABLED": "false"`.
  - PR 2 (after G1–G6 pass): set `"MARKET_BETA_ENABLED": "true"`, configure App Review sandbox (`"REVIEW_TRADER_COIN_CAP": "500"` in `vars` + `REVIEW_TRADER_COUNTERPARTY_ID` secret, **or** `"REVIEW_TRADING_SANDBOX": "off"` in `vars`), and leave `WALLET_SEAL_ENABLED` and `SERVER_MATCHES_ENABLED` unset (OFF).
- **Unblocks:** Staging `LG1–LG11` automated gate pass and next-day G-T owner-to-owner trade rehearsal (required before any production Trading Post promotion).

### 2.1 Apply Quarantined LG10 Ledger SQL to Staging & Set `game_api_worker` Password

```bash
# 1. Local dry-run preview of consolidated SQL:
node tools/export-phase-t-migration.mjs --out /tmp/phase-t-preview.sql

# 2. Read staging session-pooler URL without shell history (ref: rhmteqszqzufendlqxtu):
printf 'Staging DB URL: '; read -rs STAGING_DB_URL; echo

# 3. Generate consolidated migration strictly after 20261213000500 and apply via guarded wrapper:
node tools/export-phase-t-migration.mjs --promote --timestamp 20261220000000
npm run supabase -- db push --dry-run --up-to 20261220000000 --db-url "$STAGING_DB_URL"
npm run supabase -- db push --up-to 20261220000000 --db-url "$STAGING_DB_URL"
npm run supabase -- migration list --db-url "$STAGING_DB_URL"

# 4. Archive generated SQL outside the repo and keep supabase/migrations/ quarantined until G-T passes:
cp supabase/migrations/20261220000000_phase_t_trading_post.sql "$HOME/mythseal-phase-t-20261220000000.sql"
shasum -a 256 "$HOME/mythseal-phase-t-20261220000000.sql"
rm -f supabase/migrations/20261220000000_phase_t_trading_post.sql

# 5. Set game_api_worker password out-of-band via \password (NEVER plain ALTER ROLE DDL):
psql "$STAGING_DB_URL" -X -v ON_ERROR_STOP=1
# Inside psql:
#   \password game_api_worker
#   select rolname, rolcanlogin, rolinherit, rolbypassrls, rolsuper
#     from pg_roles where rolname in ('game_api', 'game_api_worker');
# Expect: login=t, inherit=f, bypassrls=f, super=f.
unset STAGING_DB_URL
```

### 2.2 Create & Verify Staging Hyperdrive Config (Port 5432, Caching Disabled)

```bash
npx wrangler login

# Read postgresql://game_api_worker:<url-encoded-pw>@db.rhmteqszqzufendlqxtu.supabase.co:5432/postgres
# (or session pooler on port 5432; NEVER transaction pooler port 6543):
printf 'Staging game_api_worker URL: '; read -rs STG_GAME_API_URL; echo

npx wrangler hyperdrive create mythseal-staging-trading \
  --connection-string "$STG_GAME_API_URL" \
  --caching-disabled \
  --sslmode require \
  --origin-connection-limit 5 \
  --no-update-config \
  --config wrangler.staging.jsonc

unset STG_GAME_API_URL

# Verify LG5 (origin.user = game_api_worker, caching.disabled = true), then log out:
npx wrangler hyperdrive get "<32-hex-staging-hyperdrive-id>" --config wrangler.staging.jsonc
npx wrangler logout
```

### 2.3 Deploy Staging After PR 1 + PR 2 Merge & Run LG1–LG11 Gates

```bash
# Deploy mythseal-staging from clean main at <PINNED_MAIN_SHA> and immediately log out (OD13):
npm run deploy:staging -- --require-supabase
npx wrangler logout && npx supabase logout

# Read staging secrets without shell history and run public + full LG1-LG11 gate probes:
printf 'Staging Management PAT (scoped to rhmteqszqzufendlqxtu): '; read -rs STG_MGMT_PAT; echo
printf 'Staging STEPUP_KEY: '; read -rs STG_STEPUP_KEY; echo
printf 'Staging NATIVE_SESSION_KEYS JSON: '; read -rs STG_NATIVE_SESSION_KEYS; echo
printf 'Staging MARKET_BETA_HEALTH_TOKEN: '; read -rs STG_HEALTH_TOKEN; echo

MARKET_BETA_HEALTH_TOKEN="$STG_HEALTH_TOKEN" \
  node tools/staging-trading-gates.mjs --origin https://staging.mythseal.com

MYTHSEAL_STAGING_PROJECT_REF="rhmteqszqzufendlqxtu" \
MYTHSEAL_MANAGEMENT_TOKEN="$STG_MGMT_PAT" \
MYTHSEAL_STAGING_STEPUP_KEY="$STG_STEPUP_KEY" \
NATIVE_SESSION_KEYS="$STG_NATIVE_SESSION_KEYS" \
NATIVE_SESSION_KID="stg-1" \
MARKET_BETA_HEALTH_TOKEN="$STG_HEALTH_TOKEN" \
  node tools/staging-trading-gates.mjs --mode full --origin https://staging.mythseal.com

unset STG_MGMT_PAT STG_STEPUP_KEY STG_NATIVE_SESSION_KEYS STG_HEALTH_TOKEN
```

Confirm zero `*_skipped_*` keys in `checks` (see [PHASE-T-HOSTING-AND-GATES.md §3.6](PHASE-T-HOSTING-AND-GATES.md#36-deploy-staging-log-out-and-run-the-staging-lg-gate-runner)).

### 2.4 Start the 24-Hour Clock for G-T Rehearsal Accounts

1. Create two owner test accounts on `https://staging.mythseal.com` (plus the App Review counterparty account if rehearsing OD9(b)), and claim the starter roster on each.
2. Wait at least **24 hours** (Decision 3 (b)), then run the daily claim (`POST /api/v1/ledger/daily-claim`), execute an owner-to-owner listing/buy/barter trade, verify polling via `GET /api/v1/ledger/market/events?after=<cursor>`, and record the G-T pass in [VALIDATION.md](VALIDATION.md).

---

## Card 3 — Production G3 (Deletion), G4 (Account Controls) & G5 (App Door)

- **Time needed:** ~50 minutes.
- **Lead time:** Run only after (a) the short UK AADC DPIA is written (Decision 9 (a) / OD15), (b) Card 2 staging `tools/staging-smoke.mjs --mode full` passes with zero skipped checks, and (c) [PRODUCTION-RESTORE-2026-12.md Part D1–D2](PRODUCTION-RESTORE-2026-12.md#part-d--after-l1-not-needed-for-it) key/settings hygiene is confirmed.
- **Pinned commit:** `<PINNED_MAIN_SHA>` (verified `7a7d03e` ancestor).
- **Flags / Worker vars (`wrangler.jsonc` — verify before deploy):**
  - Keep `"OTP_ENABLED": "true"`, `"JOURNEY_V3_ENABLED": "true"`, `"JOURNEY_V2_ENABLED": "false"`.
  - Promote Phase 3/4/5 switches in reviewed PRs matching applied migrations:
    - Phase 3 (G3): `ERASURE_LIST` KV binding + `AuthGuard` Durable Object + `mythseal-mailer` + Vault `RPC_PROOF_KEY` + `STEPUP_KEY`.
    - Phase 4 (G4): `"ACCOUNT_CONTROLS_ENABLED": "true"`, `"SESSION_REGISTRY_ENABLED": "true"`, `"ACCOUNT_PURGE_ENABLED": "true"` (after `20261212000000` + `20261213000200`–`20261213000500` are applied together per M10).
    - Phase 5 (G5): ship with `"NATIVE_ENABLED": "false"` first to verify zero impact on `/api/v1/*`, then flip `"NATIVE_ENABLED": "true"` in a reviewed PR before App Review (`I8`).
    - Keep `MARKET_BETA_ENABLED`, `WALLET_SEAL_ENABLED`, and `SERVER_MATCHES_ENABLED` unset/OFF in production until staging G-T passes and a separate production Trading Post promotion decision is made.
- **Unblocks:** Satisfies `OD4a` (web deletion G3 proven in production before iOS submission), verifies account controls (G4) and the native iOS carrier (G5), and unblocks Card 4.

### 3.1 Pre-Deploy Backup, Ordered Production Migrations & Deploy

```bash
# 1. Verify current live production state read-only first:
npm run verify:hosting -- --health

# 2. Take a fresh production dump and read back row counts before schema changes
#    (exact commands in docs/PRODUCTION-RESTORE-2026-12.md Part B).

# 3. Apply remaining account migrations 20261210000000..20261213000500 via the
#    owner apply-plan route (push 20261212000000 and 20261213000200 in the SAME run per M10).
#    NEVER apply supabase/ledger-migrations/ to production in this card.

# 4. Deploy production Worker from clean checkout at <PINNED_MAIN_SHA>, then log out immediately (OD13):
npx wrangler login
npm run deploy
npx wrangler logout && npx supabase logout

# 5. Re-verify public hosting & health read-only:
npm run verify:hosting -- --health
```

### 3.2 Production Gate Verification Checklist (`G3`, `G4`, `G5`)

- [ ] **G3 (Web Deletion — `OD4a`):** On `https://mythseal.com`, sign in with an owner-owned throwaway mailbox, complete in-game deletion in `旅程閣`, confirm the receipt carries zero personal data, confirm old cookies receive `401` and cannot refresh, confirm the deleted user ID is gone while every other T0 manifest ID remains intact, and confirm zero audit-log residue.
- [ ] **G4 (Web Account Controls):** Sign in with an owner account across two browsers/devices, verify the first-sign-in chooser shelves without overwriting silently, verify `帳戶與裝置` lists active sessions, verify JSON export contains all namespaces, and revoke one session to confirm immediate removal.
- [ ] **G5 (Native Carrier):** Verify `/api/v1/*` stays byte-identical while `NATIVE_ENABLED: "false"` (native routes return `503 native_unavailable` with CORS headers), then flip `NATIVE_ENABLED: "true"` before App Review and confirm `OPTIONS /api/native/v1/account` allows `capacitor://localhost`, rejects unknown origins (`403`), ignores cookies on native routes, and exposes `X-Mythseal-Session`.
- [ ] Record the deployed commit SHA, Apex version ID, and G3/G4/G5 receipts in [HOSTING.md](HOSTING.md) and [VALIDATION.md](VALIDATION.md).

---

## Card 4 — iOS App Store v0.7.0 Owner Sign-Off, Physical-iPhone G6 & Submission

- **Time needed:** ~50 minutes (plus Xcode Cloud archive processing time).
- **Lead time:** Run after Card 3 passes `G3–G5` (and after counsel OD6f answers arrive).
- **Pinned commit:** `<PINNED_MAIN_SHA>` (final `0.7.0` release candidate with `package.json` and iOS marketing version bumped to `0.7.0` per `OD4b`).
- **Flags / build target:** `npm run build:ios` (`--target ios --release-guard`, `apiOrigin === https://mythseal.com`, `LOCALE_SCOPE === 'store'`, Stage excluded, `IPHONEOS_DEPLOYMENT_TARGET = 16.2`).
- **Unblocks:** App Store Connect submission of Mythseal v0.7.0 (`com.mythseal.game`, iPhone portrait, `zh-Hant` UI + `English (U.K.)` / `Chinese (Traditional)` store listings per Decisions 27 (b), 28 (a), 29 (a)).

### 4.1 Recorded Owner & Counsel Sign-Offs

- [ ] **Art provenance sign-off (Decision 22 (b)):** Review the backfilled provenance records in [ART-ONBOARDING.md](ART-ONBOARDING.md) (8 live 2026-12-02 images), [ART-STUDIES.md](ART-STUDIES.md) (3 preview studies), and [ART-STAGE.md](ART-STAGE.md) (21 web-only Stage files) and record dated approval before store submission.
- [ ] **Counsel / App Store questionnaire sign-off (OD6f & Decision 9 (a)):** Confirm the open draft questions in [IOS-APP-STORE-V070.md §1.4 & §2](IOS-APP-STORE-V070.md):
  - `bk` per-install Keychain refresh-binding key vs App Privacy Device ID disclosure;
  - transient Cloudflare `request.cf.country` EU/EEA region check vs Coarse Location disclosure;
  - Age Rating live loot-box / random-item wording and Fantasy Violence tier;
  - short UK AADC DPIA completed and `https://mythseal.com/privacy.html` live with v0.7.0 text.
- [ ] **Version cut (`0.6.1` -> `0.7.0`):** Approve/merge the release-cut PR bumping `package.json` and iOS marketing version to `0.7.0` (`OD4b`) before cutting the final Xcode Cloud archive.

### 4.2 Generate & Visually Inspect Store-Build Screenshots (Local, Never Committed)

```bash
# Build the exact iOS store target and serve dist/ on a dedicated loopback port:
npm run build:ios
python3 -m http.server 4305 --bind 127.0.0.1 --directory dist &
SRV_PID=$!

# Capture 6 always-included opaque RGB portrait zh-Hant PNGs into gitignored test-results/:
GAME_URL=http://127.0.0.1:4305 node tools/capture-ios-screenshots.mjs \
  --size 6.9-1320 \
  --out test-results/ios-screenshots/6.9-1320

# Do NOT pass --include-trading-post for v0.7.0: Decision 36 (PR #136) leaves 萬象集市 out of --target ios,
# and tools/capture-ios-screenshots.mjs refuses --include-trading-post on v0.7.0 builds (0.7.1+ only;
# see docs/IOS-APP-STORE-V070.md §4.3).
kill "$SRV_PID"
```

Review the generated PNGs visually (and confirm exact dimensions against live App Store Connect requirements) before uploading. Conditional Shot 7 (`--include-trading-post`) applies only to a `0.7.1+` iOS build that actually ships `trading-post-ui.mjs`; see [IOS-APP-STORE-V070.md §4.3](IOS-APP-STORE-V070.md#43-reproducible-capture-script-c20).

### 4.3 Physical-iPhone G6 Verification & App Store Connect Submission

- [ ] **Staging TestFlight (`com.mythseal.game.staging`, `OD4c`) + Release RC (`com.mythseal.game`):**
  - Install both side by side on a physical iPhone and confirm separate Keychain items and journeys.
  - Confirm first launch makes zero network requests, `Capacitor.Plugins.MythsealSession` is present before the first account call, and airplane mode preserves full offline play.
  - Verify sign-in, upload, web ↔ iOS restore both ways, `409` conflict + shelf restore, survival across two 15-min staging JWT rotations, reinstall cleanup, and Face ID / Touch ID + code fallback deletion.
  - Confirm zero `ms1.` envelopes appear in Xcode debug logs and confirm `plutil -lint ios/App/App/PrivacyInfo.xcprivacy` passes.
  - *(Optional C23 baseline)* If evaluating Stage performance on physical iOS hardware before any future store inclusion, record real device telemetry alongside [tools/stage-frame-measure.mjs](../tools/stage-frame-measure.mjs).
- [ ] **OD9(b) App Review credentials:** Provision `REVIEW_EMAIL`, `REVIEW_CODE_HMAC`, and `REVIEW_PASSWORD` as production Worker secrets (set `REVIEW_CODE_HMAC` with `node tools/review-code-hmac.mjs --put`, never by piping the bare tool into wrangler; omit `REVIEW_TRADER_COUNTERPARTY_ID` for iOS `0.7.0` because Decision 36 / PR #136 leaves `萬象集市` out of `--target ios` — provision it only from `0.7.1` when Trading Post ships on iPhone, per [IOS-APP-STORE-V070.md §3.1](IOS-APP-STORE-V070.md#31-how-the-od9b-fixed-review-code-works-operator-reference)); paste the review email and fixed code **only** into App Store Connect Sign-In Information using the template in [IOS-APP-STORE-V070.md §3.2](IOS-APP-STORE-V070.md#32-draft-app-review-notes-copy-into-app-store-connect-substituting-placeholders-only-in-app-store-connect).
- [ ] **Submit:** Attach the G6-verified `0.7.0` Xcode Cloud build in App Store Connect, verify `NATIVE_ENABLED: "true"` is live on `https://mythseal.com`, and press **Add for Review**.
