# Mythseal platform design: accounts, player data, hosting and platforms (iOS + web first)

**Status:** Design of record for auth (the owner, 2026-12-03 14:12Z: "your design owns auth"). Written and revised the same day after an independent review and a completeness review. §10 lists what the owner has still to decide.
**Implementation (2026-12-04).** The pods built most of Phases 0–6 and T on main from a local draft of this document, in PRs #65, #67–#73 and #76–#78 (2026-12-03 and 12-04). Production ran main's Worker from `e04e740` from 2026-12-04 11:48Z (an agent deploy the owner approved), with L1 live, and its Supabase project was found paused on the Free plan at 21:23Z. On 2026-12-09 the owner moved to Pro, resumed and upgraded the project, applied only the v2 and v3 migrations, and deployed `main` `250d17d` with `JOURNEY_V3_ENABLED` on. That fixed L1. The Phase 3/4 routes still fail closed (503), because their migrations and bindings are not in production ([PRODUCTION-RESTORE-2026-12.md](PRODUCTION-RESTORE-2026-12.md)). No G-gate in §9 has run yet: staging was being provisioned on 2026-12-04. File and line references in this document point at `34993ed` and may have moved.
**Implementation (2026-12-07).** Still true on 2026-12-07: `release.json` shows 0.6.1 at `e04e740`; production is still paused (rechecked 16:21Z) and still on Free, with no backups or PITR (the Pro upgrade, OD2a, is not done); L1 is live (`journeyVersions: [1]`). Staging `mythseal-staging` (ref `rhmteqszqzufendlqxtu`, London, Postgres 17.12) holds all 7 account migrations, the allowlist SQL and a Vault proof key, but its Auth is unconfigured and no staging Worker or mailer is deployed. The owner logged the Supabase CLI and Wrangler out on the agents' Mac on 2026-12-07 (OD13 step 4). A Supabase configuration check (54 findings: 52 upheld, 1 plausible, 1 refuted) and an account code review (27 findings) on 2026-12-04 led to one PR set (account server and SQL, web client, ledger, ops tools, docs), which lands together; nothing in it is deployed or applied to a hosted project. Owner steps: [PRODUCTION-RESTORE-2026-12.md](PRODUCTION-RESTORE-2026-12.md) (resume, dumps, then **v2 and v3 only** for L1) and [STAGING-RUNBOOK.md](STAGING-RUNBOOK.md). The contract changes are listed in [ACCOUNTS.md](ACCOUNTS.md#account-changes-in-the-2026-12-07-fix-set); settings and credentials in [HOSTING.md](HOSTING.md#production-settings-record). Where the build now departs from the text below (the body is not rewritten; raise disagreements against it as usual):

- **§4.3, §4.5:** a native request must carry a valid `X-Mythseal-Binding` whenever a refresh may happen (within max(refresh margin, 120 s) of expiry, or no `exp`), and a rotation without a verified binding answers 401 `cleared`; the margin is min(300 s, half the token lifetime). The Trading Post gateway still uses the fixed 300 s and the older rule.
- **§6.1a, G6:** staging's JWT expiry is **900 s**, not 300 s; G6 sees two rotations in about 45 minutes (config U4). Staging Auth also needs 6-digit codes valid 600 s (it issues 8-digit codes valid an hour), both code templates, custom SMTP with an email limit of at least 30 an hour, the exact staging site URL and redirect, and the allowlist hook on before SMTP or a deploy (config U2, U3, U5; [STAGING-RUNBOOK §3](STAGING-RUNBOOK.md#3-configure-staging-auth-settings--vault-deletion-key)).
- **§4.4, §6.7, OD8e, OD13:** revoking the legacy HS256 secret does not sign players out (live tokens are ES256 and last an hour); OD13's credential steps now also cover the Resend SMTP key, the secret API key, the legacy anon and service_role keys and the HS256 secret (config W3, W4). Supabase sessions do not end at 30 days: the server-side time-box and inactivity timeout are Pro-only and 0 today (config U11). Only legacy full-access personal tokens span every organization; a token scoped to the staging project is possible (config A4).
- **§5.2:** on the first-sign-in chooser, "keep this device" shelves the account's v3 copy through `POST /api/v3/shelf` (reason `first_sign_in`) before the PUT, because the server now shelves only copies with a known writer session (migration `20261213000200`, config M10); "use the account copy" shelves the device copy when the shelf accepts it and otherwise keeps the local recovery copy; `shelf_full` stops only the chooser path.
- **§5.3:** the global retention purge is built (`20261213000400`: owner function, a throttled `mythseal_purge_expired` for signed-in callers, an optional pg_cron job, or the Worker flag `ACCOUNT_PURGE_ENABLED`); `mythseal_db_usage` divides by the owner setting `private_account.db_usage_limit` (default 8 GiB); direct v2 writes are revoked (`20261213000100`); hosted auto-expose defaults are removed (`20261213000000`).
- **§5.4a:** `GET account` always returns `accountFeatures {deletion, sessions, export, shelf}`; new codes `503 auth_service_unavailable` and `503 account_service_unavailable`; the Phase 4 RPCs run only behind `ACCOUNT_CONTROLS_ENABLED`, never because a client sends `Mythseal-Client`; `CAP_OFF_ACCOUNT_DELETION` is enforced; an RPC `42501` on delete answers `503 deletion_unavailable`, not 403.
- **§5.5, §5.5a:** the App Review path needs AuthGuard and has a `review` window (8 wrong codes per 24 h), with alerts `reviewLockouts` and `reviewConfigInvalid`; `MythsealOps` gains `configCheck()`, `ackAlerts`, `staleIntents` and `recoverIntent`, and an open-intent index (`sha256(d)`, 30 days); `closeIntent` takes the request hash only; the apex reaches the mailer through `MAILER.fetch` only. **Rotation (§6.7):** re-derive `REVIEW_CODE_HMAC` whenever `EMAIL_HMAC_KEY` rotates.
- **§6.1, OD3b:** staging was created in the Mythseal organization, not its own Free one; OD3b stays open, and the Pro upgrade would make staging a paid project (config A4). **§6.4, G1, G3:** on Free staging the restore rehearsal is a dump and psql restore ([STAGING-RUNBOOK §6d](STAGING-RUNBOOK.md#6d-restore-rehearsal-g1-g3-config-a7)).
- **§6.5:** the deploy preflight also requires `STEPUP_KEY` for a bound `MAILER` and complete review secret sets, and can probe Supabase (`--require-supabase`). **§6.6:** `mythseal-watch` is built and emails through Resend with owner-set secrets, not a `send_email` binding; it probes reachability only, and reading the `MythsealOps` counters, disk use and a staging origin is still to do.
- **§8 M2–M5b:** the guarded down-migrations (`supabase/rollback/`) and the read-only probe (`supabase/probes/account_catalogue.sql`) exist, run newest first with `migration repair --db-url`. Production's next step applies only v2 and v3 through `npm run supabase -- apply-plan` (the owner directory's dry run lists exactly those two). **§9 order:** the restore runbook proposes M3 (without the health file, which waits for staging) and M4 ahead of Phase 1's G1, because web players cannot back up (L1); it is the owner's choice. It keeps M1's first daily backup and the T0 manifest as gates, and splits M4 into a deploy of the merged code with every flag off and then the V3 flag, with `wrangler rollback` to `e04e740` as the floor. Later, `20261212000000` must go in the same push as `20261213000200`; six `20261213*` files now follow `20261212000000` and reach production only after staging.

**Owner decisions applied (2026-12-03 14:12Z).** (1) "feel free to include online accounts and the trading post in 0.7.0": v0.7.0, the first App Store release, ships email-code accounts in the iOS app and the T0 Trading Post, the Trading Post only after its gates (§5.6). This supersedes the offline-first plan (D5). (2) "your design owns auth": changes to identity, sign-in, sessions, the native door, deletion and auth hosting follow this document, and disagreements are raised against it.
**Owner decisions applied (2026-12-03 17:22Z).** The owner answered five questions: (1) spend: Supabase Pro and Workers Paid now, under a cap of $50 a month before VAT (OD2a, OD2b, OD2d); (2) credentials: agents hold no production credential and the owner runs every deploy, staging included (OD13, OD13b option a); (3) the owner is handling the ICO fee (OD6b), and the same question's other two items, the privacy notice's complaints lines (OD6c) and the inbox check (OD7a), stay open; (4) App Review signs in with a fixed review code, with a reviewer mailbox as the fallback (OD9 b, then a); (5) web and iOS are required for v0.7.0, and Android and Steam join it only if they pass the same gates by the release cut (OD16).
**Owner confirmation (2026-12-04 21:21Z).** Two agent acts on 2026-12-04 differed from OD13b (a). Asked about them, the owner answered "Yes I approved those". They were the production deploy of main `e04e740` at 11:48Z and the creation of the staging project with the owner's Supabase login. The staging project sits in the production project's organisation, not in its own org as Phase 1 specifies. This document reads the answer as approval of those two acts. OD13b (a) stays the standing rule until the owner changes it.
**Source commit:** origin/main `34993ed` (2026-12-03). The live site was checked the same day: mythseal.com serves v0.5.2 at `ae33a79`, built from `release/v0.5.2-privacy`.
**Audience:** the owner first, then the pods that build it. The repo is public, so this file holds no secrets and no personal names.

**Status labels.** Every factual claim carries one: **[deployed]** verified live on 2026-12-03 · **[merged-main]** on main at 34993ed, not necessarily live · **[branch-only]** on a branch, not main · **[external]** an Apple, vendor or regulator fact from the research and review lanes (sources in §12) · **[unknown]** not established · **[proposal]** a design document only.

Anything in §3–§9 without a label is this document's own design, so it is [proposal]. Dated design docs elsewhere in the repo are not evidence that a service runs.

**How this was made.** Three competing designs were written: A, evolve in place; B, player-first identity; C, one canonical core. Three judges scored them, on security and store compliance, on player experience and integrity, and on delivery, operations and cost. A scored highest overall and is the base. Ideas from B and C are grafted in where a judge showed they close a real gap. An independent review then checked this document against the repo, the vendors and the law; its findings are applied (§11.3).

## 0. One screen

**The shape of the answer.** Keep the one account system players already use: a Supabase email-code account behind the same-origin Worker on `https://mythseal.com`. Real players are not moved or re-keyed. We add only what is needed to (1) let an iPhone use that same account safely, (2) let any player delete their account inside the game, and (3) stop tests, tools and agents touching the database that holds real players.

**What players will see**

| | Web (mythseal.com) | iPhone |
|---|---|---|
| Today | Optional email-code sign-in and a private cloud backup in 旅程閣. Deleting the account means emailing us | Offline guest game: no account, no network |
| After this plan | The same sign-in. New: delete my account in the game, see and sign out my devices, download my data. Replacing a cloud backup written by another device asks first and keeps the replaced copy on a shelf for 30 days | v0.7.0, the first App Store release (the owner, 2026-12-03), adds the same optional email-code account: back up on the phone and continue on the web, or the other way round, and delete the account in the app with Face ID, the passcode or a code. The Trading Post arrives in the same release once its gates pass (§5.6) |
| Never | An account needed to play. A journey changed or merged without the player choosing | Same |

**What changes behind the scenes**
- **Production stops being the test bed.** A separate staging project and Worker take all tests, previews and internal staging TestFlight builds. The App Store candidate is tested internally against production with the owner's own account. Agents' checkouts are unlinked from production, agents hold only staging-only credentials, and the owner runs every deploy (OD13, OD13b). Production moves to a paid plan with daily backups.
- **The Worker gains a few pieces:** a second, cookie-free door for the app (`/api/native/*`), a deletion route whose proof is checked inside the database, an exact guard against code guessing and mail floods that also issues its own step-up codes, and a small session registry. The web contract does not change, and nobody is signed out.
- **Privacy work starts now.** Any emailed deletion requests are answered within the one-month legal limit under a verified-request rule (whether any have arrived is [unknown]: the owner checks the privacy inbox), and the ICO fee and the privacy notice's complaints lines are settled in Phase 0. A short children's DPIA comes before web deletion (OD15).
- **The Trading Post ships in v0.7.0, behind gates.** The owner put it in v0.7.0. Its ledger is unfinished: one route trusts the client's battle result, the client picks its own platform, and a trader cannot be deleted. So it reaches players only after the §5.6 gates pass on staging. Wallets, sealing and NFTs stay out of every store app.
- **v0.7.0 contents:** Phases 0–6 and the Trading Post phase T (§9). Sign in with Apple (Phase 7) and automatic sync (Phase 8) come later.

**What it costs.** **$30 a month plus VAT** is certain: Supabase Pro ($25) and Workers Paid ($5). Resend Pro ($20) is likely before iOS v0.7.0 if the account is on Resend's Free tier, which caps mail at 100 a day [tier unknown]. Staging is $0 in a separate Free organisation (recommended) or about $10 as a paid project. So **$30–60 plus VAT** [external, §6.3]. Point-in-time recovery (about $100 a month) is not recommended yet. The owner approved Supabase Pro and Workers Paid with a cap of **$50 a month before VAT** (2026-12-03). Resend Pro (OD2c, still open) would bring the total to exactly $50, with no room left for usage charges such as Workers observability; paid staging on top of Resend Pro would exceed the cap, so staging is recommended in a separate Free organisation (OD3b, still open), and spending above $50 needs the owner again. Vendor caps cover only part of this, so the owner reconciles invoices monthly (I5).

**What the owner must decide** (§10; OD2a, OD2b, OD2d, OD4a, OD4b, OD9, OD11, OD13, OD13b and OD16 were settled by the owner on 2026-12-03, and the owner is handling OD6b; the rest are split into checkable items). **Now, in Phase 0:** OD7a any emailed deletion requests; OD6c the privacy notice's complaints lines. **Owner steps now, already approved:** M1 and the Pro upgrade (OD2a), Workers Paid (OD2b), the cap and its alerts (OD2d), the ICO fee (OD6b), the four credential steps (OD13). **Before Phase 1:** OD3 staging, where it lives and who can reach it. **Then:** OD1 keep the current project as production; OD2c the Resend tier; OD2e point-in-time recovery (not yet; revisit at LG9); OD4c a separate staging app id; OD5 the deletion fallback; OD6 the rest of privacy and legal; OD7 owner-run steps on real-player data; OD8 Supabase console settings; OD10 the Apple console (Phase 7 only); OD12 Supabase's per-IP limits; OD14 CAPTCHA; OD15 children and age.

## 1. Where we are

### 1.1 Verified current state

| # | Fact | Status | Evidence |
|---|---|---|---|
| F1 | Live is clientVersion 0.5.2 at `ae33a79`, built from `release/v0.5.2-privacy`. That commit is not an ancestor of main, which says 0.6.1 | deployed; branch-only; merged-main | https://mythseal.com/release.json; `git merge-base --is-ancestor ae33a79 origin/main` fails; package.json:3 |
| F2 | The live Worker is v1-only. Anonymous `GET /api/v1/account` returns `{"authenticated":false,"user":null,"emailEnabled":true}` with no `journeyVersions`, and `/api/v2/journey` returns 404 | deployed | https://mythseal.com/api/v1/account; the field exists on main only (server/account-api.mjs:173) |
| F3 | Web sign-in is a 6-digit email code. The Worker calls `signInWithOtp({shouldCreateUser:true})`, then `verifyOtp(type 'email')`. Tokens live only in `__Host-mythseal-access` and `-refresh` cookies (HttpOnly, Secure, SameSite=Lax, 30-day Max-Age). HttpOnly hides them from page script only: the player, or anyone who steals the cookies, can read them | merged-main (same code at ae33a79) | server/account-api.mjs:7,55-61,193-220; docs/TRADING-ROUTE-2026-10.md:105 |
| F4 | Every authenticated request runs `setSession` then `getUser` and writes rotated tokens back. Logout revokes scope `local` only | merged-main | server/account-api.mjs:134-169,180 |
| F5 | The Worker refuses any request URL not on `https://mythseal.com` (every route) and any mutating request whose `Origin` is not `https://mythseal.com`. GETs are not Origin-checked; they rely on missing CORS headers and SameSite cookies. It sends no CORS headers. An unknown path gets 404 *before* the method check | merged-main | server/account-api.mjs:33,63-64,119-121,171-173,224-228 |
| F6 | `AUTH_RATE_LIMIT` allows 5 per 60 s per raw IP, shared by code request and verify. `BACKUP_RATE_LIMIT` allows 10 per 60 s per account. Both fail closed | merged-main | wrangler.jsonc:23-26; server/account-api.mjs:92-97,198-200 |
| F7 | The Worker calls Supabase with the publishable key plus the player's own tokens; it holds no privileged credential. The key is a Worker secret today, but Supabase designs it to be safe to expose, so it is not a security boundary. The browser bundle has no Supabase SDK | merged-main; external | server/account-api.mjs:126-133,154; tools/deploy.mjs:81; docs/ACCOUNTS.md:110-115; https://supabase.com/docs/guides/api/api-keys |
| F8 | Backup v1 is `private_backup.journeys`: one row per user, cascading from `auth.users`, RLS on, reachable only through three SECURITY DEFINER RPCs keyed on `auth.uid()`. Writes use compare-and-set (CAS) revisions, with PT409 on conflict. Delete leaves a tombstone. Snapshots are capped at 512 KiB | merged-main; hosted apply per docs; route answers 401 live | supabase/migrations/20260921210000_private_journey_backups.sql:6-96; 20260921210100_backup_conflict_http_status.sql:1-31; supabase/README.md:11 |
| F9 | Backup v2 and v3 (v3: 4 MiB, profile v5) and their flagged routes are on main, also cascading from `auth.users`. Not applied on the hosted project, and neither flag is set. Main's client uploads only when the server advertises v3. v3 writes serialise on advisory key 9232026; v1 uses 9212026 | merged-main; hosted unknown | 20260922210000_wx01_journey_v2.sql:27; 20260923000000_campaign_journey_v3.sql:8-34,71,103; 20260921210100:17; cloud-save.mjs:9-13 |
| F10 | No account deletion exists anywhere. The privacy page sends players to an email address | merged-main; deployed | server/account-api.mjs:8-16; privacy.html:29,37 |
| F11 | Every store build (iOS, Android, Steam) is the offline guest bundle. The build drops the account files and swaps in an inert controller, and app.mjs refuses the account screen in any native shell | merged-main | tools/build.mjs:22-46; app.mjs:196-197,502,1439,1589; account-offline.mjs:1-14 |
| F12 | The iOS app:<br>• runs at page origin `capacitor://localhost`;<br>• has CapacitorHttp and CapacitorCookies off;<br>• has no entitlements file and no `NSFaceIDUsageDescription`;<br>• its privacy manifest declares no data and only the FileTimestamp API reason;<br>• builds its root view controller in code;<br>• the native bundle has no CSP.<br>mythseal.com serves no apple-app-site-association (AASA) file | merged-main; deployed (404) | capacitor.config.json:6-13; ios/App/App/PrivacyInfo.xcprivacy:5-20; ios/App/App/SceneDelegate.swift:11; tools/build.mjs:128-129; GET https://mythseal.com/.well-known/apple-app-site-association |
| F13 | One Supabase project, `mythseal-dev` (ref `puiuevggytoxyyearkcq`, Free plan, London), holds real player accounts despite its name. The local preview and the live-check tool point at it too. There is no staging | merged-main (docs) | supabase/README.md:5-7; hosting/wrangler.preview.jsonc:20; tools/live-account-check.mjs:10 |
| F14 | Seven `game_ledger` and market migrations sit in `supabase/migrations/`. They are not wired into the Worker, and their hosted status is unknown. A `db push` would apply them along with v2 and v3, and CI applies every file in that folder | merged-main; unknown | supabase/migrations/2026120*; docs/RELEASE-NEXT.md:774-775; tools/test-backup-sql.sh:51 |
| F15 | The ledger has defects that must not reach players:<br>• one route grants XP and ribbons from a client-reported result;<br>• a legacy fill path skips the fee;<br>• platform comes from the request body;<br>• `game_api` is NOLOGIN with no member;<br>• its foreign keys would block deleting a player who has trade history | merged-main | server/ledger-api.mjs:279,486-501; server/ledger-postgres.mjs:554-716; 20261201220000_authoritative_ledger_v1.sql:8-13,80-81,120 |
| F16 | The apex sends no HSTS header. Plain HTTP now gets a 301 from Cloudflare's edge, while `verify:hosting` asserts the Worker's 308 | deployed; merged-main | curl 2026-12-03; tools/verify-hosting.mjs:31-32 |
| F17 | The repo configures no monitoring or alerting and holds no verified backup or spend record | merged-main | wrangler.jsonc (no observability block); docs/RELEASE-NEXT.md:760-773 |
| F18 | HOSTING.md has no v0.5.2 deploy record. Its rollback target, f254ef87 (v0.5.1), would remove the live privacy page | merged-main | docs/HOSTING.md:3,115-119; docs/RELEASE-NEXT.md:812-819 |
| F19 | Hosted Auth settings are not recorded: JWT expiry, rate limits, key type, custom-SMTP send rate, secure email and password change, audit-log storage, creation date. `config.toml` was never pushed; locally it has `secure_password_change = false`, `token_refresh = 150` per 5 min per IP | unknown (hosted); merged-main (local) | supabase/README.md:11; supabase/config.toml:203-208,223,227 |
| F20 | The owner's decision D5 (2026-12-01) fixed the first App Store flight as offline guest play with save export and import. On 2026-12-03 the owner superseded it: v0.7.0 ships accounts and the Trading Post. App Review had answered the offline 0.6.0 submission with a Guideline 2.1 "Information Needed", and it was not resubmitted | external (public orchard repo); told (studio journal, 2026-12-03) | https://github.com/cambridgetcg/orchard/blob/main/docs/DECISIONS.md (D5); the owner's 2026-12-03 message |
| F21 | The repo is public, but several docs still call it private | external (gh, 2026-12-03) | docs/HOSTING.md:3; docs/BACKEND-STACK.md:3 |
| F22 | The docs record the Supabase CLI in the owner's checkout as linked to the production ref, the database password in ignored `.env.local` and the management token in the Keychain. This worktree has no `supabase/.temp`, so today's state is not checked | merged-main (docs); unknown | supabase/README.md:5,9; docs/CONNECTIONS.md:65; docs/HANDOVER.md:1691-1693 |
| F23 | privacy.html offers no complaints route and does not mention the right to complain to the ICO | deployed; merged-main; branch-only (same) | https://mythseal.com/privacy.html; privacy.html |

### 1.2 Exists only as design
- **Proposals, not running services:** the trading route's account model (docs/TRADING-ROUTE-2026-10.md:104-141); native shared login (docs/CROSS-PLATFORM-TRADING.md:21-27, which labels itself "current"); staging options S1–S3 (docs/RELEASE-NEXT.md:1130-1143); the cost envelope (docs/BACKEND-STACK.md:159-172).
- **The studio charter.** It is agent-written (docs/STUDIO-GOVERNANCE.md). Its claims of delegated authority, ring dates and "account deletion validated against live traffic" have no evidence in the repo [unknown]. This plan treats it as the agents' coordination record, not as the owner's word.
- **Docs that disagree with the code or the live site:** "private" repo and "v0.5.1 is deployed" (docs/HOSTING.md:3); "the 19-file allowlist" (docs/ACCOUNTS.md:132; live has 20 files); "delete your cloud backup at any time" (privacy.html:37), when a tombstone row remains; "Not run in a WKWebView yet" (native-shell.mjs:18), which is stale.

## 2. Goals, non-goals and invariants

**Goals.** One account across web and iPhone, keyed on the same email. Account deletion inside the game wherever accounts exist: Apple 5.1.1(v) requires it in the iOS app [external]; on the web it is our choice. UK GDPR separately requires honouring an erasure request, made verbally or in writing, without undue delay and within one month [external, ICO]; the emailed route meets that today. Real players' data backed up and never used for tests. Small steps, each gated and reversible. Slots for Apple, passkeys, Android, Steam and wallets later, without redesigning identity.

**Non-goals in this programme.** Automatic merging of journeys; wallets, sealing or NFTs in any store app, and in production at all without a separate owner decision; the Trading Post before its §5.6 gates pass; Google, Discord or other social login; Supabase anonymous guests; iCloud or CloudKit save sync; any change to the iOS origin; enabling CapacitorHttp or CapacitorCookies; backup format v2 in production. Android and Steam use the same native door, but web and iOS lead (OD16).

| # | Invariant | How it is enforced |
|---|---|---|
| I1 | **Offline play always works.** First launch makes no request, and an account outage shows "accounts unavailable; offline play continues" | iOS gate G6 on a physical phone in airplane mode; `NATIVE_ENABLED=false` path test |
| I2 | **Local saves are never trusted ownership.** Journeys and backups are editable copies, and nothing on the server grants anything from them. Sign-in never uploads, merges or replaces | 20260921210000:1-2; server/authoritative-ledger.mjs:42-68; account-client.mjs:197-211 [merged-main]; client tests |
| I3 | **Store firewall.** No `server/` or `contracts/` code and no wallet, SIWE or chain code in any store dist. The T0 trading client ships only in builds cut after its gates pass (§5.6, G-T) | build-time exclusion per target plus tests (§7.4); server flags can only switch native features off |
| I4 | **No pay-to-win.** This plan sells nothing and adds no purchase path. Any in-app purchase is a separate design under Apple 3.1.1 [external] | review of every phase's scope |
| I5 | **The owner caps recurring spend.** No paid add-on without an owner decision | Supabase Spend Cap on, which caps usage overages only: compute, extra projects and PITR are billed regardless [external]. Cloudflare Budget alert and Workers and Durable Objects Spend Management alerts at owner-set dollar thresholds, alert-only [external]. Resend has no cap: monthly invoice check. The owner reconciles every invoice monthly against the cap (§6.6) |
| I6 | **The real-player project is never a test target** | tools refuse its ref; a CI check over code and config (PR0.3); no synthetic fixture is ever written there; agents hold no credential that reaches it (OD13, OD13b) |
| I7 | **No secret key in the public apex Worker** | config review; the deploy preflight lists the allowed secret names |
| I8 | **Nothing dormant in a store binary** (2.5.19 [external]). Each target ships a feature fully on or leaves it out | per-target build tests |
| I9 | **Platform is a label, never an input to authorisation** | a test that no route branches on `display_platform`; receipts take platform only from the Worker-signed proof |
| I10 | **Every restore goes through the strict restore, recovery copy first** | platform.mjs:147-174; profile-store.mjs:127-160 [merged-main] |
| I11 | **A raw session token alone never performs a step-up act** | step-up acts verify a Worker-signed proof inside SQL, or run in a route-less Worker; a test that a JWT calling the RPC directly is refused |

## 3. Identity model

### 3.1 The account and the canonical player id
- **One account is one Supabase `auth.users` row.** Its UUID is the canonical player id for this programme. Every backup table already keys on it [merged-main, F8, F9].
- **What never keys an account:** an email, an Apple `sub`, an install id or a hardware id. Apple ids are team-scoped and change when an app moves teams (TN3159 [external]).
- **The UUID is never public.** The unshipped ledger exposes it in listings (`sellerId: r.seller_id`, server/ledger-postgres.mjs:287; server/market-postgres.mjs:1820) and in the SIWE text (server/collectible-protocol.mjs:226) [merged-main]. Fixing that is a ledger gate (§5.6).
- **Not adopted now: a separate `core.players` id (design C).** Its benefits arrive only with the ledger or with Steam-only login: pseudonymous trade history after deletion, merging two logins, a Steam identity. Building it now would mean a new schema and a backfill on the real-player database. Instead, a separate player key becomes ledger gate LG1. The ledger has no live users, so re-keying it before its first hosted apply costs one migration.

### 3.2 Sign-in methods and linked identities

| Method | Today | Role | When | Notes |
|---|---|---|---|---|
| Email 6-digit code | live on web [deployed] | sign-up and sign-in | now; iOS from 1.1 | Mythseal's own account system, so Apple 4.8's exemption applies [external] |
| Sign in with Apple (SIWA) | not configured [merged-main config] | sign-in, or link from a signed-in account | Phase 7, only in the release that adds any third-party login | Worker exchanges the code, stores Apple's refresh token encrypted, revokes it on delete (§4.9) |
| Passkey | not configured | added to a confirmed account; never sign-up | later, gated | see the note below |
| Google | no | 4.8 covers any third-party login used to "set up or authenticate" the account, so SIWA ships with it [external] | later | never inside the iOS app without SIWA |
| Steam | no | link-only, from a signed-in account, desktop only (not offered in the iOS app, so no 4.8 trigger) | later | ticket checked server-side with `AuthenticateUserTicket` [external]. Supabase has no Steam provider [external] |
| Web wallet (SIWE) | code on main, not deployed [merged-main] | link-only, web-only | later, owner decision | gate LG7 |

**Passkeys, before their gate** [external]. Supabase passkeys are experimental (announced as a beta on 2026-05-28, changelog 46458; the docs say experimental). They need supabase-js 2.105+ with `auth.experimental.passkey: true`, or supabase-swift 2.48+, and the ceremonies run through the client SDK. That conflicts with §4.1, so the gate settles either a named exception or a Worker-relayed challenge and verify [unknown whether Supabase's endpoints allow it]. In the app the page origin is `capacitor://localhost`, so WebAuthn there cannot use RP ID `mythseal.com`: iOS passkeys need a native AuthenticationServices plugin and server verification of native assertions, besides `webcredentials:mythseal.com` and an AASA file. The RP ID is permanent once players enrol.

### 3.3 Devices and sessions
- **A session** is one Supabase session, identified by the `session_id` JWT claim [external]. Exactly one carrier holds it: the web cookie pair, or the native envelope (§4.3).
- **The session registry** (Phase 4) is `private_account.sessions`, one row per `session_id`: the user, `display_platform` (set by the Worker from the route), a device code from a fixed list (for example `safari-mac`, `iphone`), created and last-seen times, and `revoke_requested_at`. The UI maps the code to text; free text from a client is never stored or shown to another device.
- **When the row is touched:** only at sign-in and at token rotation, about hourly. So it adds no database round trip per request. **The install id** is a random UUID the client makes. It is a label, never a credential.
- **Why platform cannot authorise anything.** The registry RPC runs as the session itself, so a player could mislabel their own session. That is harmless because nothing authorises on platform (I9). This corrects design C, which let a client-supplied platform feed capabilities.

### 3.4 From guest to account
- **Guests stay local-only.** Supabase anonymous users are off in local config (supabase/config.toml:177 [merged-main]); the hosted value is [unknown] and read back in M0. Anonymous users would need CAPTCHA, cleanup, MAU billing and deletion handling [external], and would give a guest nothing a local journey doesn't already give.
- **The first sign-in on a device opens a decision screen** (Phase 4; the §5.2 diagram): back up when the cloud is empty; "Continue from iPhone, 2 h ago" when this device has no battles yet; side by side (`snapshotSummary`, cloud-save.mjs:211 [merged-main]) when both were played, with the copy not chosen kept on the shelf. Until Phase 4, the existing explicit backup and restore controls apply unchanged.

### 3.5 Linking rules and takeover defences

| Rule | Why |
|---|---|
| R1 A sign-in method is linked *manually* only from a signed-in session holding a fresh step-up proof (10 minutes, purpose `link`). Supabase also links identities that share an email automatically [external]; that path skips R1 and is governed by R3 | A stolen session cannot add the attacker's own login through our routes |
| R2 Two accounts are never merged automatically. A duplicate (an Apple hidden-relay email against a web email) is settled by choosing a journey and deleting the empty account | Merging two logins is the riskiest linking act |
| R3 Automatic same-email linking cannot be switched off [external]. Policy: accept it for Apple-verified emails, because Apple has proved control of that mailbox, the same proof an email code gives. Staging checks whether an unverified email is ever linked; if it is, Phase 7 does not ship | Linking unverified email is a takeover path |
| R4 Changing the email or setting a password needs step-up through our routes. But GoTrue's `PUT /auth/v1/user` is reachable directly with a copied session and the publishable key (F3, F7), so the Worker cannot guard it. OD8b turns on secure email change (both addresses confirm; local config:223) and secure password change (reauthentication unless recently signed in; local config:227 has it off) [external]. Residual risk, §11.1 | A stolen session cannot redirect the account or quietly add a password login |
| R5 Unlinking needs step-up and must leave at least one method | No account can be stranded |
| R6 There is no support override for a lost mailbox, for recovery or for deletion. An emailed request is acted on only when verified (§4.7) | Support overrides are the classic takeover route. The device journey and its export stay with the player |
| R7 A step-up code mints a proof bound to one purpose (`delete`, `link`, `unlink`, `email-change`). The 10-minute proof minted at sign-in counts for any purpose, because the player has just proved control of the mailbox. The deletion RPC additionally checks a Worker-signed proof in SQL (I11) | A proof for one act cannot be replayed for another, and a raw token cannot skip it |
| R8 Wallet links need: a server nonce bound to the account and an expiry; domain and URI from configuration; ERC-1271 and ERC-6492 support; no account id in the signed text; web only | Fixes the gaps in the code on main (§5.6) |

## 4. Auth flows on web and iOS

### 4.1 Principles
- **Supabase Auth is the only token authority.** Mythseal never mints an access token.
- **Two carriers, one handler.** Cookies serve `/api/v1…v3/*` on the web; a sealed envelope serves `/api/native/v1/*` in the app. Both feed the same `authenticate()`, which keeps `setSession` plus `getUser` on every request, so a deleted or revoked user fails at the Worker on the next call. Native routes have their own origin and body rules (§4.3), not `jsonBody`'s web check.
- **Carriers never mix.** Web routes ignore `Authorization`; native routes ignore `Cookie` and never set one. This rule is about which header each route reads; it does not bind a session to its carrier. The web's CSRF model stays exactly as it is.
- **Tokens are confined, not secret.** Raw tokens stay out of page script: HttpOnly cookies on the web, a sealed envelope in the app. But the player, or a cookie thief, can read the web cookies, and the publishable key is designed to be public (F3, F7). So anything granted to `authenticated`, and GoTrue itself (`/otp`, `/verify`, `/user`), is reachable around the Worker (docs/TRADING-ROUTE-2026-10.md:105 [merged-main]). Three consequences:
  1. No step-up act rests on a grant to `authenticated` alone: the deletion RPC verifies a Worker-signed proof in SQL (I11, §5.3).
  2. AuthGuard's limits hold only for traffic through the Worker. With the key, direct GoTrue calls meet only Supabase's per-IP limits, set from §6.10's load (OD12). A direct `/otp` call can probably also void a player's pending sign-in code [unknown; §4.7], so step-up codes are the Worker's own and never GoTrue's (§4.7).
  3. Email change and password setting are guarded by GoTrue's own settings (R4). The sealed envelope (design B) still matters: it keeps raw tokens out of the app's page script.

### 4.2 Web
- **Sign-in, verify, refresh and logout keep their exact contract** (F3, F4). Sign-up and sign-in stay one step: `shouldCreateUser:true` creates the account at the first verified code. A never-verified address leaves only an unconfirmed `auth.users` row, which M7 purges once.
- **Phase 2:** the shared IP limiter splits in two (§5.5), and new clients get the refresh margin (§4.5).
- **Phase 3:** the AuthGuard Durable Object counts sends and wrong codes exactly (§5.5). Each successful verify sets `__Host-mythseal-stepup`, a 10-minute step-up proof (HMAC with `STEPUP_KEY` over the user id, purpose `recent-sign-in` and expiry), and `__Host-mythseal-device`, a one-year device cookie that gives this browser its own AuthGuard bucket for that address.
- **Phase 4:** logout accepts `{scope: "this" | "others" | "all"}`, mapped to supabase-js `signOut` scopes `local | others | global` [external; verify on staging].

### 4.3 iOS: the native carrier
**Why it is needed.** A page at `capacitor://localhost` sends no `__Host-` SameSite=Lax cookies, gets no CORS headers so it cannot read any reply, and its mutating requests fail the Origin check (F3, F5); WKWebView also blocks third-party cookies [external]. **The origin stays fixed.** An origin change would empty the WebView's localStorage. The journey itself (profile v5) would come back from the Library mirror through the strict restore (native-shell.mjs:103-105; app.mjs:64,376-392 [merged-main]), but the recovery copy, save slots, oath, coach, locale and stats would not. There are no App Store installs yet, only internal TestFlight (docs/IOS-FIRST-FLIGHT.md:42-43 [merged-main]; the installed base is otherwise [unknown]). And a different `capacitor://` host would not fix the cookies or CORS anyway.

| Property | Design |
|---|---|
| Routes | `https://mythseal.com/api/native/v1/*`, already Worker-first under `run_worker_first: ["/api/*"]` (wrangler.jsonc:13) |
| CORS on every response | Every `/api/native/*` response, errors included (401 `cleared`, 409, 426, 503), carries `Access-Control-Allow-Origin` (the exact allowed origin), `Vary: Origin` and `Access-Control-Expose-Headers: X-Mythseal-Session`. The Fetch standard reads both from the actual response, never from the preflight [external]. Without them every native fetch fails, or the rotated envelope reads as null and the session dies at the next rotation (§4.5) |
| Preflight | `OPTIONS` is handled *before* the route lookup, because today an unknown path returns 404 at server/account-api.mjs:120. It answers 204 only for an exact origin in `NATIVE_ORIGINS` (`capacitor://localhost`), with `Allow-Origin`, `Vary: Origin`, methods `GET, POST, PUT, DELETE`, headers `Authorization, Content-Type, X-Mythseal-Account, X-Mythseal-Step-Up, X-Mythseal-Presence, X-Mythseal-Binding, Mythseal-Client` and `Max-Age: 600`. No `Allow-Credentials`, never a wildcard |
| Request rules | On every native route, authenticated or not: (1) an `Origin` that is present and not in `NATIVE_ORIGINS`, `null` included, gets 403; (2) bodies must be `application/json`, which forces a browser to preflight; (3) auth routes take at most 4 KiB. A text/plain POST needs no preflight and CORS only hides the reply, so without (1) and (2) any website could make its visitors' browsers request codes. The envelope stays the credential for authenticated routes |
| Credential | `Authorization: Mythseal ms1.<kid>.<iv>.<ciphertext>`. AES-256-GCM through WebCrypto, with AAD `mythseal-native\|<kid>`. Plaintext `{v:1, a: access JWT, r: refresh token, u: user id, p:"ios", dk: presence public key, bk: binding public key, iat, exp}`. At most 8 KiB |
| Lifetime | `exp = iat + 30 days`, re-sealed at every rotation, matching the web's sliding 30-day cookie (server/account-api.mjs:7) |
| Rotation | The response header `X-Mythseal-Session` carries a new envelope when tokens rotate, or `cleared` when the session is invalid or signed out. `cleared` removes the envelope only: the device keys stay, so a signed-out phone still signs `auth/otp` and `auth/verify` with `bk` and keeps its known-device bucket (§5.5) |
| Refresh binding | When the access token inside has expired, which is exactly when the Worker would refresh, the Worker requires `X-Mythseal-Binding`: a `bk` Secure Enclave signature in the §5.4a format, within 60 s. Without it, no refresh. An exfiltrated envelope therefore lasts only for its access token's remaining life (at most 1 h). It does not stop misuse by script running inside the app. With no Secure Enclave (Simulator) there is no `bk`, and refresh is unbound |
| Kill switch | **Envelopes stolen:** drop the kid from `NATIVE_SESSION_KEYS`; the tokens inside cannot be read without the key. **Key exposed:** drop the kid *and* end the Supabase sessions (§6.7), because a holder of the key and captured envelopes could replay the raw tokens as cookies. Local journeys are untouched. Optional, not adopted: an `origin_carrier` column written once at sign-in and checked by cookie routes, which would be a narrow exception to I9 |
| Outage switch | `NATIVE_ENABLED`. When `false`, native routes answer 503 `native_unavailable` and the app says accounts are unavailable while offline play continues. It must be `true` before App Review (I8) |

**On the device.** `MythsealSession` is a small in-repo Swift plugin in the App target (no new vendor) with `get`, `set`, `clear`, `deviceKeys`, `signPresence` and `signBinding`.
- **Storage:** one generic-password Keychain item, `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`, so it neither syncs nor restores to another device. A UserDefaults marker clears a stale item left by a previous install, since Keychain items may outlive app deletion [external, verify on device]. UserDefaults is a required-reason API: the App target's `PrivacyInfo.xcprivacy` must declare `NSPrivacyAccessedAPICategoryUserDefaults` with reason `CA92.1`, or App Store Connect refuses the upload (ITMS-91053) [external]. Today it declares only FileTimestamp (ios/App/App/PrivacyInfo.xcprivacy:11-20 [merged-main]).
- **Device keys:** two P-256 Secure Enclave keys. `dk` has `.userPresence` access control; `signPresence` signs a deletion request after Face ID or the passcode [external]. Face ID needs `NSFaceIDUsageDescription` in Info.plist (zh-Hant, matching `CFBundleDevelopmentRegion`) [external]; there is none today (F12). `bk` has no presence check and signs refresh bindings. With no passcode set, or in the Simulator, there is no `dk` and the app falls back to a code step-up. Device presence is a UX choice (no wait for email), not a compliance need (§4.7).
- **Bridge:** JS calls `window.Capacitor.Plugins.MythsealSession`, the same pattern as native-shell.mjs:1-17 [merged-main]. `cap sync` does not register a plugin that lives in the App target. Capacitor's documented route sets a `CAPBridgeViewController` subclass in Main.storyboard [external], but this app builds its root controller in code (`window?.rootViewController = CAPBridgeViewController()`, ios/App/App/SceneDelegate.swift:11 [merged-main]), so the storyboard change would do nothing. Instead SceneDelegate.swift instantiates `MythsealBridgeViewController`, which calls `registerPluginInstance` in `capacitorDidLoad()` [external, verify against Capacitor 8.5.3]. G6 checks the plugin exists before the first account call.

**Client transport.** `account-native-transport.mjs` is passed as `fetchImpl` to the unchanged `createAccountController` (account-client.mjs:57). It rewrites `/api/v3/journey` to `${API_ORIGIN}/api/native/v1/journey?format=3` (format 1 for legacy reads) and `/api/v1/<path>` to `/api/native/v1/<path>`, sets `credentials:'omit'`, and attaches the envelope and `Mythseal-Client: ios/<version>+<git7>`. It writes any `X-Mythseal-Session` to the Keychain *before* returning the Response; the client holds its Web Lock until the response is fully read (account-client.mjs:80-106), so rotation is serialised too. Conflict, restore and recovery-copy logic is the same code the web uses.
- **Lock, secure context, logs.** Without `navigator.locks` the client silently runs unlocked (account-client.mjs:50-54 [merged-main]), so the `ios` build passes its own in-memory queue as `withSessionLock` (account-client.mjs:57): the app is one WebView, one JS context, so a queue serialises fully. Whether `navigator.locks` exists and `isSecureContext` is true at `capacitor://localhost` is [unknown] and is on the Phase 5 spike; the app needs no WebCrypto, because `MythsealSession` computes every hash and signature. capacitor.config.json:5 sets `loggingBehavior: "debug"` [merged-main]; whether a debug build's bridge log prints plugin results, which would include the envelope from `get`, is [unknown], so the `ios` build sets `ios.loggingBehavior: "none"` [external; verify against Capacitor 8.5.3] and G6 greps a Debug run's console for `ms1.`.

**app.mjs must change too.** Today app.mjs never starts the account client in a Capacitor shell: `NATIVE_SHELL` selects the offline controller (app.mjs:196-197), the account screen is refused (:1439, :1446), account actions are dropped (:1589), the saves button replaces 旅程閣 (:502) and BroadcastChannel is off (:210) [merged-main; docs/IOS-FIRST-FLIGHT.md:123-148]. Phase 6 replaces that gating, and the cloud flags it passes to save-ui.mjs and scene-adapters.mjs, with the build-time `accounts` mode from `build-config.mjs` (ios: envelope client; native: offline). It is never a server flag (2.5.19).

```mermaid
sequenceDiagram
  autonumber
  participant A as iOS app (capacitor origin)
  participant K as Keychain (MythsealSession)
  participant W as Worker (mythseal.com/api/native/v1)
  participant G as AuthGuard (Durable Object)
  participant S as Supabase Auth (London)
  A->>W: OPTIONS auth/otp with Origin capacitor://localhost
  W-->>A: 204, exact Allow-Origin, no credentials
  A->>W: POST auth/otp with email (application/json), bk signature if this phone has keys
  W->>W: NATIVE_ENABLED (else 503 native_unavailable), Origin rule (else 403), JSON only, AUTH_OTP_IP limit
  W->>G: may this address get a code? key is HMAC of email, known device if the bk signature matches
  alt allowed
    G-->>W: yes, 60 s since last, under the daily and global budgets
    W->>S: signInWithOtp, shouldCreateUser true
    Note over A,S: 6-digit code arrives by email (Resend), valid 600 s
  else refused, or AuthGuard unreachable
    W-->>A: 429 rate_limited or code_daily_limit, 503 email_unavailable or guard_unavailable (CORS headers on every reply)
  end
  A->>W: POST auth/verify with email, code, device code, public keys dk and bk
  W->>G: verify allowed? under 8 wrong codes in this window
  W->>S: verifyOtp type email
  alt code accepted
    S-->>W: access JWT and single-use refresh token
    W->>G: success, counters reset, device recorded for this address
    W->>S: rpc mythseal_session_touch (ios, device code)
    W->>W: seal envelope with current kid, exp 30 days
    W-->>A: 200 user, formats, minClient, X-Mythseal-Session, 10-min step-up proof, CORS headers
    A->>K: set envelope (this device only)
  else wrong or expired code, or Supabase down
    W->>G: count the wrong code
    W-->>A: 400 invalid_code, 429 code_window_closed at the 8th, or 503 account_unavailable, nothing stored
  end
```

**A native backup write** takes the session lock, reads the envelope and sends `PUT …/journey?format=3` with `expectedRevision`, the snapshot and `X-Mythseal-Account`. The Worker unseals (kid, GCM tag, exp), caps the body at 4 MiB plus 16 KiB, checks the binding signature if a refresh is due, runs `setSession` and `getUser`, checks the uid header, `BACKUP_RATE_LIMIT` and the v3 validator, then calls `mythseal_backup_v3_replace` (§5.3; CAS, PT409 if stale). If tokens rotated it touches the registry and reseals; the app stores the new envelope before releasing the lock. A 409 re-reads once and blocks writes until the player reloads (account-client.mjs:151-169).

### 4.4 Token lifetimes and where each secret lives

| Item | Lifetime or value | Where it lives | Status |
|---|---|---|---|
| Email code | 6 digits, 600 s, 60 s resend | the player's mailbox | local config; hosted [unknown] |
| Step-up code (the Worker's own, §4.7) | 6 digits, 600 s, 60 s resend, 8 wrong tries | its HMAC in AuthGuard; the code in the player's mailbox | proposal |
| Supabase access JWT | 3600 s (Supabase advises not under 5 min [external]) | web: `__Host-` cookie, hidden from page script but readable by the player; app: inside the envelope | local config:164 [merged-main]; hosted read back in M0 |
| Supabase refresh token | single use, rotating, 10 s reuse window [external] | same as the access JWT | local config:170-173 |
| Web cookie | 30 days sliding (unchanged) | browser, HttpOnly | merged-main |
| Web device cookie | 1 year, set at a successful sign-in | browser, HttpOnly; keys AuthGuard's per-device bucket | proposal |
| Native envelope | 30 days sliding | Keychain, this device only | proposal |
| Step-up proof | 600 s, bound to the user and a purpose | web: `__Host-mythseal-stepup` cookie; app: memory only, sent as `X-Mythseal-Step-Up` | proposal |
| Deletion proof for SQL | 120 s, over uid, purpose `delete`, step-up method, platform, request hash | minted by the Worker per call with `RPC_PROOF_KEY`, verified in SQL | proposal |
| Device signatures | 120 s (presence) or 60 s (binding) window | made by the Secure Enclave on demand | proposal |
| Apple client-secret JWT (Phase 7) | minted per call, 5 min, so the 6-month manual rotation never applies [external] | privileged Worker memory | proposal |

| Secret | Lives in | Never in |
|---|---|---|
| `SUPABASE_PUBLISHABLE_KEY` (prod and staging differ) | apex Worker secret (exists today). Treated as exposed for threat modelling, because Supabase designs it to be public. M0 records whether it is a legacy anon JWT; if so, OD8e moves to a new-style publishable key, which can be rotated alone (rotating the legacy JWT secret signs every player out [external]) | git, the client bundle |
| `NATIVE_SESSION_KEYS` (JSON `{kid: 32-byte key}`; kids prefixed `prd-` or `stg-`); current kid in var `NATIVE_SESSION_KID` | apex Worker secrets, generated on the owner's machine, rotated yearly or on incident | git, logs, Actions |
| `STEPUP_KEY`, `EMAIL_HMAC_KEY` (32 bytes each). The erasure list needs no key (§5.5a) | apex Worker secrets | logs, the database |
| `RPC_PROOF_KEY` (32 bytes; separate, so `STEPUP_KEY` never enters the database) | apex Worker secret and Supabase Vault, read only by the definer function [external; Vault access from a definer function verified on staging] | logs, git, any table |
| Resend SMTP key | Supabase Auth settings (exists today); staging has its own | any Worker |
| `RESEND_SEND_KEY` (Phase 3; a sending-only key limited to the code-mail domain [external]) | `mythseal-mailer`, a route-less Worker the apex reaches by service binding; it sends one fixed step-up template | the apex Worker, Supabase |
| `RESEND_WEBHOOK_SECRET` | `mythseal-watch` secret | the apex Worker |
| `SUPABASE_SECRET_KEY` (only if OD5 or OD12 says yes) | isolated route-less Workers (`mythseal-account-deleter`) | the apex Worker, CI, docs |
| Apple `.p8` and `APPLE_TOKEN_KEYS` (Phase 7 only) | the isolated privileged Worker | the apex Worker, app bundle |
| App Review code (Phase 6, OD9 b): the review address, the code's HMAC and the review account's password | apex Worker secrets, set by the owner and rotated, with the account re-created, before every submission. The code itself is kept by the owner and given only in the App Review notes | git, logs, agent sessions; the password reaches Supabase only as the account's Auth hash |
| Database password | **Today**, per the docs: ignored `.env.local` in the owner's checkout (F22). **Target** (OD13): the owner's password manager, rotated once, typed at a prompt for owner-run applies and dumps | git, any file an agent can read |
| Supabase management token | owner's Keychain (docs). It alone lets the CLI create a temporary login role and run linked commands without the password [external], so the owner runs `supabase logout` after owner-run sessions (OD13) | agent sessions |
| Deploy credential | owner's Wrangler OAuth on the owner's machine (tools/deploy.mjs:9-14 [merged-main]). It reaches every Worker in the account, staging included (tools/deploy.mjs:72-77), so the owner runs `wrangler logout` after each owner session (OD13b) | CI, agent sessions |
| Watcher mail | a Cloudflare Email Routing `send_email` binding to a verified owner address: a binding, not a secret [external; verify] | — |

### 4.5 Refresh and failure modes
- **Refresh is in-band** on both carriers: the Worker refreshes inside `setSession` and returns the rotated pair (a cookie, or a new envelope).
- **Refresh margin.** The client aborts a request after 15 s (account-client.mjs:84), and the Worker refreshes inside the request before writing (server/account-api.mjs:225-228) [merged-main]. A reply lost after a refresh loses the rotated pair, and a later reuse past the 10 s window ends the session [external]. Only the first call after the hourly expiry is exposed, but a 4 MiB upload on a slow phone makes that likely. So for clients that announce support in `Mythseal-Client` (older web tabs keep today's behaviour): on PUT and DELETE, if the access token expires within 5 minutes, the Worker answers a retryable 401 `session_refresh_required` without touching the tokens. The client then calls GET account, where the Worker refreshes ahead within the same margin, stores the new carrier and retries the write. Both carriers.
- **If the app is killed between rotation and the Keychain write,** the next call presents the old refresh token. After the 10 s window Supabase revokes that whole session [external]. The player signs in again and the local journey is untouched. **If the Supabase upstream is down,** the Worker returns 503 and keeps the carrier. An explicit invalid-session error clears it, as today (server/account-api.mjs:22-25). Recent supabase-js may report `session_not_found` from `getUser` as `AuthSessionMissingError` with status 400 and no code; `invalidSession` must map that to 401 [unknown; checked against the pinned supabase-js 2.116.0, package.json:66].

### 4.6 Logout, sessions and recovery
- **Sign-out options:** this device, other devices, or everywhere (§4.2). A copied access JWT stays valid at Supabase until it expires, up to 1 h [external]. Our own API stops serving it at once, because every call runs `getUser`; direct PostgREST calls do not (§4.1).
- **Revoking one session from the device list** (Phase 4). `mythseal_session_revoke` deletes the caller's own `auth.sessions` row (`id = p_session_id and user_id = auth.uid()`), which removes its refresh tokens, so every Worker call with it fails at `getUser` at once [external; verify on staging alongside the `auth.users` delete privilege]. If that privilege is missing, the fallback sets `revoke_requested_at`, which the touch RPC reports at that session's next rotation (at most 1 h). Losing one phone no longer means signing out of everything.

| Situation | What the player does | Why it works |
|---|---|---|
| New phone or reinstall | Sign in with an email code and continue from the cloud copy | one account; the strict restore |
| iOS cleared WebView storage | nothing | the Library mirror restores the journey (native-shell.mjs:95-180 [merged-main]); other local keys such as save slots are lost; the Keychain session survives |
| Picked the wrong copy | Restore from the shelf (30 days) or the device recovery slot | the shelf and recovery copy (§5.2) |
| Lost the mailbox, still signed in | Keep playing; export the journey; on iOS, deletion works through device presence | the session lasts until it expires |
| Lost the mailbox, signed out | The account cannot be recovered, or deleted on request, by design (R6): nobody can prove control of it. The device journey and its export remain | no support override, because that is a takeover route |

### 4.7 Account deletion in the game (web Phase 3, iOS v0.7.0)
**What Apple requires** [external, https://developer.apple.com/support/offering-account-deletion-in-your-app/]: deletion starts in the app; it removes the whole account record, not just a deactivation; and outside regulated industries it must not send the player to a phone call, email or support flow. Apple also says, in its own words: "You may add steps to verify the identity of the person making the request … such as by entering a code from an email or phone number already associated with the account. However, apps that make it unnecessarily difficult for someone to delete their account will not pass review." So every step-up path below is allowed; Face ID on iOS is chosen for speed, not compliance.

| Step-up path | Platform | Proof | When |
|---|---|---|---|
| Recent sign-in | web, iOS | the 10-minute proof minted at verify | the player signed in just now |
| Device presence | iOS | a Secure Enclave signature checked against `dk` in the envelope. It is bound to this device, so a copied envelope alone cannot delete the account | default on iOS |
| Fresh code | web, iOS | the Worker's own 6-digit code (see below) for the verified session's email, never an address from the body, from AuthGuard's step-up bucket | otherwise |

**Step-up codes are the Worker's own, not GoTrue's.** Three reasons. (1) Anyone who knows a player's email can call GoTrue `/otp` directly with the public key every 60 s (supabase/config.toml:229 locally; hosted [unknown]). GoTrue appears to keep one live code per user and type, so each such call would void the code just sent [unknown: inferred from GoTrue's design, not checked in this pass; verify on staging]. An attacker could keep a player's step-up failing, and the step-up bucket would not help. (2) `verifyOtp` would mint a second Supabase session at every step-up, left alive for 30 days. (3) Step-up mail would reuse the sign-in subject 登入驗證碼 (supabase/config.toml:236,240 [merged-main]). So `account/step-up/otp` makes a random code. AuthGuard keeps its HMAC under the user's object, and `mythseal-mailer` sends it with the subject 「Mythseal 萬象契 · 帳戶操作確認碼」, naming the act (for example 刪除帳戶). `account/step-up/verify` checks it in AuthGuard and returns only the proof: no Supabase session is created, and nothing outside the Worker can void the code. G3 and G6 run an outsider calling GoTrue `/otp` for the player's address every 60 s during a step-up, and deletion must still succeed. If it does not, iOS keeps device presence, and the web falls back to a fresh sign-in for the recent-sign-in proof, which the same race can delay. The same outsider can still void *sign-in* codes: that residual is in §11.1.

**Emailed requests.** UK GDPR requires an answer within one month [external]. The owner acts on an emailed deletion request only when it comes from the account's own address *and* is confirmed by a reply to that address, or when a signed-in session starts it; a From header alone can be forged. A request that cannot be verified is refused with the reason: UK GDPR allows refusing when the person cannot be identified, and asking for more information (Art. 11(2), 12(2), 12(6)) [external; not legal advice]. privacy.html says so. Any requests already in the inbox are handled this way now (M6, Phase 0).

```mermaid
sequenceDiagram
  autonumber
  participant P as Player
  participant C as Client (web or iOS)
  participant W as Worker
  participant G as AuthGuard
  participant S as Supabase (Auth and Postgres)
  P->>C: Account, Delete account
  C->>P: Lists what goes and what stays, offers export first
  C->>C: new random request id d, saved as deletion pending
  alt iOS with a device key
    C->>C: Face ID or passcode, Secure Enclave signs method, path, body hash (holds d) and time (§5.4a)
  else signed in within the last 10 minutes
    C->>C: use the step-up proof from sign-in
  else otherwise
    C->>W: POST account/step-up/otp
    W->>G: issue a code for this uid (step-up bucket), mythseal-mailer sends it
    P->>C: types the code
    C->>W: POST account/step-up/verify
    W->>G: check the code
    W-->>C: step-up proof, purpose delete, 10 min, no new Supabase session
  end
  C->>W: POST account/delete with confirm "delete-account", d, and the proof or presence signature
  W->>S: setSession and getUser
  W->>W: step-up proof matches user and purpose, or the presence signature verifies against dk, ACCOUNT_SENSITIVE limit
  W->>G: record intent, hash of d to this uid
  Note over W: Phase 7 only, Apple linked: the privileged Worker revokes Apple's token first, failures go to the revoke queue
  W->>S: rpc mythseal_account_delete with a Worker-signed proof and hash of d
  S->>S: verify proof with the Vault key, write receipt, delete auth.users, cascade
  S-->>W: deleted, receipt id
  W->>G: add sha256 of uid to the erasure list (KV, 10 days), then close the intent
  W-->>C: 200 receipt, cookies cleared or X-Mythseal-Session cleared
  C->>P: Account deleted. This device's journey is kept. Keep playing as a guest
```

**Why it holds together**
- **Atomic on the RPC path.** The RPC (§5.3) writes a receipt and deletes the `auth.users` row in one transaction, and the existing `ON DELETE CASCADE` constraints remove every backup namespace, tombstones included, plus the shelf and registry (F8, F9). Atomicity holds only on this path.
- **A raw token cannot delete.** The RPC refuses without a fresh proof signed with `RPC_PROOF_KEY` (I11). It takes the step-up method and platform from that proof, so the receipt records what the Worker checked.
- **Idempotent.** The receipt is keyed by a hash of the client's request id `d`. If the 200 is lost, the client still holds "deletion pending d" and asks `GET account/delete/status?d=…`, which needs no session, until it is confirmed; only then does it run the opt-in device erase. Without this, a retry after a lost reply gets 401, and signing in "to check" would silently create a new empty account (`shouldCreateUser:true`, server/account-api.mjs:203).
- **The fallback is ordered and resumable** (OD5, not atomic). (1) The apex Worker records the intent in AuthGuard first. (2) The deleter Worker calls admin `deleteUser`, treating `user_not_found` as done. (3) It writes the receipt keyed by the hash of `d`. (4) It writes the erasure-list entry, and then the intent is closed. A retry carrying `d` with a dead token and a matching pending intent resumes from the failed step; the deleter reads the uid from the intent itself, never from the apex Worker's request. Optionally it re-checks the proof's purpose and expiry, which guards against apex logic bugs, not against a compromised apex Worker (which holds the key).
- **Apple (Phase 7).** Revocation runs before the delete. A failure first retries three times; then the encrypted token moves to `private_account.apple_revoke_queue` (no foreign key, no personal data: ciphertext and attempt count), retried with backoff until Apple returns 200, then deleted (TN3194 [external]).
- **Erasures survive a restore.** The receipt holds no user id and no email. A KV namespace outside the database keeps the sha256 of each erased uid for 10 days: the 7-day backups plus a margin, with owner dumps destroyed within 7 days (§6.4). After any restore, re-applying the list is a required runbook step, done with the owner-only tool in §5.5a.

**What outlives the delete, and for how long** [external unless marked]
- **Provider backups** roll off within 7 days; **owner dumps** are destroyed within 7 days (§6.4).
- **The Auth audit log.** `auth.audit_log_entries` has no foreign key to `auth.users`, and its payload holds the actor's id and email, so the cascade misses it. OD8a stops writing Auth audit logs to the project database, and the owner purges the existing rows once, rehearsed on staging. The toggle removes no stored rows, and Supabase's log storage keeps Auth events for the plan's retention. Only if the toggle stays on do the RPC and the deleter also delete rows where `payload->>'actor_id'` or `payload->'traits'->>'user_id'` is the uid, which needs the same unproven privilege as the `auth.users` delete [unknown]. The admin delete on the OD5 path writes its own `user_deleted` row [verify]. G3 checks for residue on both paths.
- **Supabase Auth and API logs** and **Resend send logs** expire within each vendor's stated retention (Resend's period [unknown]); privacy.html says so.

**What the player sees:** "This deletes your account, every cloud backup and the shelf now. Encrypted provider backups roll off within 7 days. Your journey on this device is not touched. Export it first if you want a copy." There is an opt-in tick box to also erase the device journey. It is off by default.

**Unknown, gated on staging.** It is not established that the hosted function owner may delete from `auth.users`, `auth.sessions` or `auth.audit_log_entries`, or read Vault [unknown]. If it may not, the fallback (OD5) is the separate `mythseal-account-deleter` Worker above: it holds the secret key, has no route (service binding only), re-runs `getUser(access token)` itself on a first attempt, and deletes only that id.

### 4.8 Abuse controls
The full table is in §5.5. Phase 3 adds the AuthGuard Durable Object because Cloudflare's rate-limit binding is approximate, counts per location and only allows 10 s or 60 s periods [external], so it cannot cap codes per day, count wrong guesses exactly or hold a global send budget. A per-code limit alone allows thousands of guesses a day against one address, because a new code can be requested every 60 s; design A's estimate missed this. **No CAPTCHA for now** (OD14). Turnstile needs a client widget and a CSP change. Supabase's own CAPTCHA is project-wide: once on, every sign-in, the Worker's own calls included, needs a widget token [external]. So neither is a switch to flip during an incident.

### 4.9 Sign in with Apple, held ready (Phase 7, conditional)
- **Trigger.** Apple 4.8 applies to any third-party or social login used "to set up or authenticate the user's primary account" [external]. Any linked third-party identity usable for sign-in inside the iOS app therefore triggers it, even one that never set the account up. SIWA ships on iOS **and** web in the same release as any such login, and never before.
- **iOS sign-in.** `MythsealSession.signInWithApple` uses AuthenticationServices with the `email` scope only and a hashed nonce (no AASA needed). It needs an `App.entitlements` file with `com.apple.developer.applesignin` (none exists, F12). The Worker passes the token to `signInWithIdToken({provider:'apple', token, nonce: raw})` [external].
- **Web sign-in.** With the email scope, Apple must use `response_mode=form_post`: a cross-site, form-encoded POST from appleid.apple.com [external]. `jsonBody` refuses that (Origin, content type), and SameSite=Lax cookies are not sent with it (server/account-api.mjs:60,64-65 [merged-main]). So `/start` stores state and the nonce hash in AuthGuard, bound to a random value in a short-lived `__Host-` Lax cookie. POST `/callback` is the one route exempt from the Origin and JSON checks: it accepts form-urlencoded bodies up to 16 KiB, consumes the state record once, holds the result under a one-time handle and 303-redirects to a same-site GET `/finish`. There the Lax cookies return, and the Worker checks the browser binding before finishing sign-in, or linking with the session and step-up. The id_token's nonce, iss, aud and exp are checked. Apple's POST may carry `Origin: null` [unknown], so the defence is the state binding, not the Origin.
- **Code exchange in an isolated, route-less privileged Worker** that re-verifies the caller's token itself. It exchanges the authorization code at `appleid.apple.com/auth/token` with a per-call client secret signed by the `.p8` key, using the bundle id as `client_id` for codes from the app and the Services ID for codes from the web (also for `/auth/revoke`). The Supabase Apple provider lists both as client IDs, because the id_token `aud` differs per platform [external]. Apple's refresh token is stored AES-GCM-encrypted in `private_account.apple_credentials` (cascading from `auth.users`). Deletion revokes through `/auth/revoke` with the retry queue of §4.7 [external, TN3194].
- **Server-to-server notifications.** Supabase has none [external], but Apple tells SIWA apps to use them [external]. The apex Worker accepts POST `/api/v1/auth/apple/notifications` and passes it by service binding to the privileged Worker, which verifies Apple's signed JWT and handles consent-revoked and account-delete events: it unlinks the Apple identity and deletes the stored refresh token.
- **Linking.** Apple-verified same-email accounts link automatically (R3). A hidden-relay address creates a new account, which the duplicate guard flags for the player to settle by R2. **Before launch:** register the sending domain with Apple's Private Email Relay with SPF and DKIM aligned [external]; register the Services ID's domains and return URLs; confirm Mindicraft Limited stays the Apple team.

### 4.10 Linking a second sign-in method (Phase 7 onwards)
Account › Sign-in methods. The player first gets a step-up proof with purpose `link` (R1, R7). Then they complete the provider flow: native AuthenticationServices for Apple, or later a Steam ticket. The Worker attaches the identity to the **current** user, either with Supabase manual linking (beta [external]; off in local config, supabase/config.toml:179 [merged-main]; hosted value [unknown], read back in M0) or, for Steam, as a row in a link table. If the identity already belongs to another account (`identity_already_exists` [external]), nothing is merged (R2): the player is told which account holds it. Unlinking needs step-up and must leave at least one method (R5).

## 5. Player-data backend

### 5.1 Data classes and who is authoritative

| Data | Where | Authority | Trust | Phase |
|---|---|---|---|---|
| Device journey (profile v5, iOS Library mirror, device-only command ledger, locale) | localStorage / Library file | the device | editable, untrusted | exists [merged-main] |
| Cloud backup (v1/v3; v2 stays off in production) | `private_backup.journeys*` | the server stores; the player decides what it holds | untrusted copy; CAS only | v1 live; v3 Phase 2 |
| Shelf (replaced copies, 30 days, byte budget) | `private_backup.journey_shelf` | server | untrusted copy | Phase 4 |
| Account record (email, created, last sign-in) | `auth.users` | Supabase Auth | authoritative | exists |
| Session registry | `private_account.sessions` | server (labels only) | display only | Phase 4 |
| Deletion receipts | `private_account.deletion_receipts` | server | no personal data | Phase 3 |
| AuthGuard counters, known devices, step-up codes, deletion intents | AuthGuard Durable Objects (§5.5a) | Worker | keyed hashes; intents hold a uid until closed | Phase 3 |
| Erasure list | KV `ERASURE_LIST` (§5.5a) | Worker writes, owner reads | sha256 of uid, 10 days | Phase 3 |
| Ledger and T0 Trading Post | `game_ledger.*` | server, authoritative | not in production until the §5.6 gates pass; then part of v0.7.0 | phase T (§5.6) |
| Wallet links, sealing | `game_ledger.*` (SIWE, outbox) | server | web only, never in a store app; a separate owner decision | later (LG7, LG8) |

### 5.2 Sync model and conflict handling
**Now: explicit, with safety nets.** The device stays the source of truth.
- **Backup and restore stay explicit.** Conflicts keep today's rule: a 409 re-reads once and blocks until the player reloads (account-client.mjs:151-169 [merged-main]).
- **Older copies stay reachable** (Phase 2). Every existing cloud copy is v1 (live is v1-only, F2). After a player's first v3 upload, `readCloud` never looks at older namespaces again (account-client.mjs:116-129), so the v1 copy, or a newer v1 written later by a stale 0.5.2 tab, would vanish from the UI (docs/RELEASE-NEXT.md:1092-1100 [merged-main]). From Phase 2, when a v3 row exists the restore screen also offers any non-null legacy row as "older backup, <date>", restore only.
- **Asking before a replace** (Phase 4). Today 備份此裝置 replaces the cloud copy in one tap (account-client.mjs:221-233). From Phase 4, if the cloud copy is not empty and differs from this device, the game first shows both summaries.
- **The shelf** (Phase 4). A v3 write that overwrites a non-null snapshot shelves the old one in the same transaction when that copy was written by a **different session** (another device, or this device before a new sign-in). Routine backups from the same session do not shelve. The chooser's decision always shelves the copy not chosen. A backup delete (tombstone) never shelves: deleting means deleting, so the UI confirms and offers export first. Retention is time-based: every shelved copy stays 30 days, nothing is evicted early, and if a new copy would exceed the player's 8 MiB shelf budget, the write that would shelve it is refused with "your shelf is full: restore or discard a shelved copy first". The shelf holds any supported format, so a v1 copy can be shelved too.
- **Writer labels.** v3 rows record the platform and device code of the last writer, so another device can say "iPhone, 14:02". This closes the gap in docs/ACCOUNTS.md:68-70. A write through an older Worker clears them, which the UI shows as "an older version". **Lost responses.** If a PUT's response is lost and the retry gets 409, the client re-reads. If the cloud fingerprint equals its own, it reports success, with no scary conflict (design C). Shelf puts carry a client idempotency key.
- **Formats stay separate.** The client keeps one revision per namespace and never writes with an older namespace's revision (account-client.mjs:116-129). A contract test pins this rule. A format newer than the client reads is handled by the format-skew rule (§5.4).

**First sign-in on a device** (Phase 4). The client reads format 3, plus any older-format copy, with its revision and writer label:

| Cloud and device | The client offers | On the player's choice |
|---|---|---|
| No cloud copy | "Back up this journey"; nothing happens until chosen | PUT with `expectedRevision` 0 |
| A cloud copy; this device has no battles yet | "Continue from iPhone, 2 h ago" | the strict restore, recovery copy saved first |
| Both were played | side by side: cards, coins, wins, date | **keep this device:** PUT with `expectedRevision r`; the cloud copy, written by another session, moves to the shelf. **Keep the account copy:** POST shelf with this device's journey and an idempotency key, then the strict restore |

**Later (Phase 8): automatic fast-forward sync,** as in design B. Fast-forward is the only automatic step; two moved devices get the chooser. Before it ships, two defects found by the judges must be fixed:
1. **Spurious "local change" on a new day.** `fingerprintProfile` covers the whole profile (cloud-save.mjs:221-223), and `render()` calls `refreshDaily` (app.mjs:807; progression.mjs:258-268). A device opened on a new day would look locally changed without any play. Sync must compare a played-state fingerprint that ignores daily and weekly rollover.
2. **Undo after a fast-forward.** Undo must shelve the cloud copy and turn the state into a fork. Otherwise the auto-push could put an older journey back over a newer one.

### 5.3 Schema changes (sketches; each a new migration)

```sql
-- 2026121X_account_deletion.sql (Phase 3, M5a)
create schema private_account;
revoke all on schema private_account from public, anon, authenticated;
create table private_account.deletion_receipts (
  receipt_id uuid primary key default gen_random_uuid(),
  request_hash text not null unique,                    -- sha256 of the client's random request id
  completed_at timestamptz not null default now(),
  display_platform text not null check (display_platform in ('web','ios','android','desktop')),  -- set by the Worker
  step_up text not null check (step_up in ('recent_sign_in','device_presence','email_code','passkey')),
  apple_revoked boolean);                               -- never a user id or an email
alter table private_account.deletion_receipts enable row level security;  -- no policies: definer RPCs only
create function public.mythseal_account_delete(p_proof text, p_request_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); claim jsonb; receipt uuid;
begin
  if actor is null then raise exception using errcode = '42501', message = 'Sign-in required'; end if;
  claim := private_account.verified_proof(p_proof);    -- pgcrypto HMAC with RPC_PROOF_KEY from Vault; null if bad
  if claim is null or claim->>'uid' is distinct from actor::text or claim->>'purpose' is distinct from 'delete'
     or claim->>'req' is distinct from p_request_hash or (claim->>'exp')::bigint < extract(epoch from now()) then
    raise exception using errcode = '42501', message = 'Step-up proof required';
  end if;
  insert into private_account.deletion_receipts (request_hash, display_platform, step_up)
    values (p_request_hash, claim->>'platform', claim->>'method') returning receipt_id into receipt;
  delete from auth.users where id = actor;   -- cascades journeys v1/v2/v3, shelf, registry, identities, sessions
  if not found then raise exception using errcode = 'PT404'; end if;
  return pg_catalog.jsonb_build_object('deleted', true, 'receipt', receipt);
end $$;
revoke all on function public.mythseal_account_delete(text, text) from public, anon, authenticated;
grant execute on function public.mythseal_account_delete(text, text) to authenticated;   -- useless without a proof (I11)
-- mythseal_deletion_status(p_request_hash) -> {completed, receipt}: to anon and authenticated; reveals nothing personal.
```

```sql
-- 2026121Y_account_controls.sql (Phase 4, M5b; applied before the Phase 4 Worker deploys)
create table private_account.sessions (
  session_id uuid primary key,                          -- the JWT session_id claim
  user_id uuid not null references auth.users(id) on delete cascade,
  display_platform text not null check (display_platform in ('web','ios','android','desktop')),
  device_code text not null check (device_code ~ '^[a-z0-9-]{1,24}$'),   -- from a fixed list; never free text
  created_at timestamptz not null default now(), last_seen_at timestamptz not null default now(),
  revoke_requested_at timestamptz);
alter table private_backup.journeys_v3
  add column writer_platform text check (writer_platform in ('web','ios','android','desktop')),
  add column writer_code text check (writer_code ~ '^[a-z0-9-]{1,24}$'),
  add column writer_session uuid;
create table private_backup.journey_shelf (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  format smallint not null check (format in (1, 3)),
  snapshot jsonb not null check (case format when 1 then private_backup.valid_snapshot(snapshot)
                                             else private_backup.valid_snapshot_v3(snapshot) end),
  bytes integer not null, reason text not null check (reason in ('replaced','chooser','first_sign_in')),
  client_key uuid, source_revision bigint, writer_code text,
  shelved_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  unique (user_id, client_key));
-- RLS on, everything revoked from public/anon/authenticated, as in 20260921210000:3-4,29-34.
-- create or replace private_backup.mutate_journey_v3(bigint, jsonb): SAME signature, so no overload and every
--   caller, older Workers included, gets the new body. Same advisory key 9232026 (not v1's 9212026). It sets
--   writer_session := (auth.jwt()->>'session_id')::uuid and clears writer_platform/writer_code. When both the
--   old and the new snapshot are non-null and the old writer_session is distinct from the current one, it
--   shelves the old snapshot (reason 'replaced') in the same transaction, refusing if the budget is full.
--   A null snapshot (tombstone) never shelves.
-- Definer RPCs (search_path '', actor = auth.uid(), session = (auth.jwt()->>'session_id')::uuid),
-- execute granted to authenticated only:
--   mythseal_backup_v3_replace(p_expected_revision, p_snapshot, p_writer_platform, p_writer_code)
--       calls mutate_journey_v3, then sets the writer columns in the same transaction. Web and native both use it.
--   mythseal_session_touch(p_platform, p_device_code) -> {revoked}   upserts only the caller's own session row
--   mythseal_session_list() / mythseal_session_revoke(p_session_id)   own rows only; revoke deletes auth.sessions
--   mythseal_shelf_put(p_format, p_snapshot, p_client_key, p_reason)   idempotent on (user_id, client_key),
--       under the same per-user advisory lock (9232026); 8 MiB shelf budget per user
--   mythseal_shelf_list() / _get(p_id) / _delete(p_id)   own, unexpired rows
--   mythseal_backup_formats() -> int[]   formats holding a non-null copy for the caller (format skew, §5.4)
-- Purge: a daily pg_cron job deletes expired shelf rows, registry rows idle for 90 days and receipts older
-- than 2 years (pg_cron on the plan [unknown]; fallback: purge on every shelf/registry RPC call plus a monthly
-- owner query).
```

- **Health, in its own file** (`2026121W_health.sql`, applied with M3 in Phase 2, staging first). `mythseal_health()` returns `{ok}`, with no player data and no sizes. `mythseal_db_usage()` returns the database size as a whole percent of the plan's disk. Both are granted to `anon`, because the Worker calls them with the publishable key and no session, so the percent is public by design and reveals only that; the watcher reads it through `MythsealOps` (§5.5a), never the public route.
- **Rights on the shelf and registry.** No grants go directly to the tables, matching the existing pattern.
- **Storage per account.** At most v1 0.5 MiB + v3 4 MiB + shelf 8 MiB = 12.5 MiB, with v2 off in production (§8 M4). Accounts created less than 24 h ago may store at most 1 MiB per snapshot, checked by the Worker from `getUser`'s `created_at`. A fresh v3 snapshot is 5,139 bytes, and each extra card adds about 181 bytes (measured 2026-12-03 at 34993ed: `createSnapshot(createProfile())`, cloud-save.mjs:189, progression.mjs:150; one card instance's JSON). Sizing is in §6.10.
- **Disk guard.** Pro includes an 8 GB disk; with the spend cap on it cannot grow past that, and at about 95% Supabase makes the project read-only, Auth included [external]. The watcher alerts at 50% (§6.6), and `CAP_OFF_BACKUP_WRITES:"true"` makes every backup and shelf write answer 503 while reads and restores continue. The same flag is the write freeze if one is ever needed during a migration.
- **Rolling these back.** While their tables are empty and unused, a down-migration drops them. Once a receipt exists, or the Phase 4 Worker uses the shelf and writer columns, they are forward-fix only: the Worker stops calling them and a new migration corrects them. Dropping receipts would destroy the 2-year record, and the ALTER is not a new object.
- **No new account-data RPC for export.** The Worker assembles the export from `getUser` and the existing read RPCs.
- **Where the files go.** These migrations sit in `supabase/migrations/` only after the ledger files have moved out (PR0.2).

### 5.4 API surface and versioning

| Route | Carrier | Methods | Phase | Status |
|---|---|---|---|---|
| `/api/v1/account`, `/api/v1/auth/{otp,verify,logout}`, `/api/v1/journey` | cookie | as today | — | deployed |
| `/api/v3/journey` (`/api/v2/journey` stays off) | cookie | GET PUT DELETE | 2 (V3 flag on) | merged-main |
| `/api/v1/health` | none | GET | 2 | proposal |
| `/api/v1/account/step-up/{otp,verify}`, `/api/v1/account/delete` | cookie | POST | 3 | proposal |
| `/api/v1/account/delete/status` | none (request id) | GET | 3 | proposal |
| `/api/v1/account/sessions` (GET), `/api/v1/account/sessions/revoke` (POST), logout with `scope` | cookie | as listed | 4 | proposal |
| `/api/v1/account/export` | cookie | GET (JSON download) | 4 | proposal |
| `/api/v3/shelf`, `/api/v3/shelf/:id` | cookie | GET POST / GET DELETE | 4 | proposal |
| `/api/native/v1/{account, auth/otp, auth/verify, auth/logout, account/step-up/*, account/delete, account/delete/status, account/sessions*, account/export, shelf*}` | envelope | as the web equivalents | 5 | proposal |
| `/api/native/v1/journey?format=1\|3` | envelope | GET for both; PUT and DELETE for format 3 only | 5 | proposal |
| `OPTIONS /api/native/*` | none | preflight | 5 | proposal |
| `/api/native/v1/auth/apple`, `/api/v1/auth/apple/{start,callback,finish,notifications}` | both | POST / GET, form POST, GET, POST | 7 (conditional) | proposal |

**Versioning rules.**
- **Web routes keep their paths.** Their path number mixes contract and data format, but the contract is live and there is no reason to churn it.
- **Native routes separate the two.** The contract version is in the path (`/api/native/v1`), and the journey format is a parameter. v1 only takes additive changes; a breaking change becomes `/api/native/v2`, run in parallel with v1.
- **Old builds can restore what they read.** Clients send `Mythseal-Client`, and the account reply includes `minClient` per platform. A client below the minimum gets 426 `client_upgrade_required` on **writes only**, so an old store build can still read and restore.
- **Format skew: web ahead of iOS.** The web deploys at once; iOS waits for review. `readCloud` takes the highest format the client knows and falls back only when that one is empty (account-client.mjs:116-129 [merged-main]). So once the web writes a format an older app cannot read, that app treats its stale copy as current and may restore or overwrite it. Rule: the journey GET reply carries `formatsWithData` (§5.4a). A client that sees a format above its own shows `newer_format` and turns off restore and backup. A new format reaches the web only after an iOS build that reads it is live in the App Store, or the same deploy raises `minClient` for writes. Web (Phase 4) and iOS v0.7.0 ship this check before any format 4 exists. G4 and G6 test two builds one format apart, with format 4 faked on staging.
- **Support window.** A native contract version stays up for at least 12 months after its successor is live in the App Store.
- **Not adopted: opaque format-tagged revision tokens** (design C). Format is already carried by the path or parameter, and §5.2 pins the namespace rule with a test. Reconsider in native v2.

### 5.4a Route contracts, error codes and signed formats
Every reply is JSON with `Cache-Control: no-store`. Errors keep today's shape `{error: {code, message}}` (server/account-api.mjs:258-259 [merged-main]), and the client shows its own zh-Hant text per code (account-client.mjs:3-26), never the server's message. Native routes take the same bodies under `/api/native/v1`; the step-up proof travels in `X-Mythseal-Step-Up` and device presence in `X-Mythseal-Presence`. Any route may also answer 401 `sign_in_required`, 429 `rate_limited` or 503 `account_unavailable`; native routes also 503 `native_unavailable`, and 426 `client_upgrade_required` on writes. A 401 `session_refresh_required` shows nothing: the client GETs account and retries once (§4.5). `X-Mythseal-Session: cleared` drops the envelope, keeps the device keys and shows today's `unauthenticated` text (account-client.mjs:5); a global-budget trip answers today's 503 `email_unavailable` (:16). Times are Unix seconds; `d` is 16 random bytes, base64url.

| Route (web path; native mirrors it) | Request | 200 reply | Route errors | Limiters |
|---|---|---|---|---|
| POST `account/step-up/otp` | `{purpose: "delete" \| "link" \| "unlink" \| "email-change"}` | `{sent: true, retryAfter: 60}` | 429 `step_up_budget`; 503 `email_unavailable`, `guard_unavailable` | `ACCOUNT_SENSITIVE`; AuthGuard step-up |
| POST `account/step-up/verify` | `{purpose, code: "NNNNNN"}` | `{stepUp: {purpose, exp}}`; the web also gets the `__Host-mythseal-stepup` cookie, native gets `proof: "su1…"` | 400 `invalid_code`; 429 `code_window_closed`; 503 `guard_unavailable` | as above |
| POST `account/delete` | `{d, confirm: "delete-account"}`. The client sends this fixed string once the player confirms a two-step dialog; nothing is typed (Apple: not "unnecessarily difficult") | `{deleted: true, receipt}`, with cookies cleared or `X-Mythseal-Session: cleared` | 400 `invalid_request`; 403 `step_up_required`; 409 `deletion_pending` (retry with the same `d`); 503 `deletion_unavailable`, `guard_unavailable` | `ACCOUNT_SENSITIVE` |
| GET `account/delete/status?d=` | no session | `{state: "completed" \| "pending" \| "unknown", receipt?}` | 400 `invalid_request` | `PUBLIC_IP` |
| GET `account/sessions` | — | `{sessions: [{id, platform, device, createdAt, lastSeenAt, current}]}` | — | — |
| POST `account/sessions/revoke` | `{sessionId}` | `{revoked: true, pending: false}`; `pending: true` on the §4.6 fallback | 404 `not_found` | `ACCOUNT_SENSITIVE` |
| POST `auth/logout` | `{scope: "this" \| "others" \| "all"}`; absent means `this` | `{authenticated: false}`, or `{signedOut: "others"}` | 503 `sign_out_incomplete` (exists, server/account-api.mjs:187) | — |
| GET `account/export` | — | attachment `mythseal-account-YYYYMMDD.json`: `{format: "mythseal.account-export", version: 1, exportedAt, account: {id, email, createdAt, lastSignInAt}, journeys: {"1": …, "3": …}, shelf: […], sessions: […]}` | — | `ACCOUNT_SENSITIVE` |
| `v3/shelf` GET, POST; `v3/shelf/:id` GET, DELETE | POST `{format, snapshot, clientKey, reason: "chooser" \| "first_sign_in"}` | list `{items: [{id, format, bytes, reason, writerCode, shelvedAt, expiresAt}], used, max}`; GET one adds `snapshot`; POST `{id, expiresAt}`; DELETE `{deleted: true}` | 400 `invalid_snapshot`; 404 `not_found`; 409 `shelf_full` | `BACKUP_RATE_LIMIT` on writes |
| GET `journey`, every format (Phase 4) | as today | as today, plus `formatsWithData: [1, 3]` | — | as today |
| GET `/api/v1/health` | none | `{ok: true}`, cached 30 s per location | 503 `{ok: false}` | `PUBLIC_IP` |

| Code | HTTP | The client | zh-Hant text |
|---|---|---|---|
| `client_upgrade_required` | 426 | turns backup off; restore stays | 請更新遊戲至最新版本才可備份。你仍可讀取及恢復雲端旅程。 |
| `native_unavailable` | 503 | hides account actions | 帳戶服務暫停。此裝置的旅程不受影響，可繼續離線遊玩。 |
| `guard_unavailable` | 503 | — | 暫時未能處理此要求，請稍後再試。此裝置的旅程不受影響，可繼續離線遊玩。 |
| `code_daily_limit` | 429 | — | 此電郵今日的驗證碼已達上限，請明天再試。已登入的裝置不受影響。 |
| `code_window_closed` | 429 | asks for a new code | 錯誤次數太多，請重新索取驗證碼。 |
| `step_up_budget` | 429 | offers Face ID, or signing in again | 今日的確認碼已達上限，請明天再試。 |
| `step_up_required` | 403 | opens the step-up choices | 請先確認是你本人。 |
| `deletion_pending` | 409 | polls the status route with `d` | 帳戶正在刪除，請稍候。 |
| `deletion_unavailable` | 503 | keeps `d`, offers a retry | 暫時未能完成刪除，請稍後再試。 |
| `shelf_full` | 409 | opens the shelf | 暫存架已滿：請先恢復或丟棄一份暫存旅程。 |
| `newer_format` (client-side) | — | turns restore and backup off | 雲端有較新版本的旅程備份，請先更新遊戲。 |

**Signed formats.** Payloads are JSON written by the Worker, sent base64url without padding; verifiers MAC the bytes received, never re-serialised JSON. MACs are HMAC-SHA256, hex.
- **Step-up proof** `su1.<p>.<m>`: `p` holds `{v: 1, uid, sid, purpose, method, platform, exp}`, where `sid` is the JWT `session_id`; `m` = HMAC(`STEPUP_KEY`, `"mythseal-stepup-v1." + p`). It is valid only for the same uid and session, until `exp` (600 s). Purpose `recent-sign-in` counts for any purpose (R7).
- **RPC proof** `rp1.<p>.<m>`, minted per call: `p` holds `{v: 1, uid, purpose: "delete", req, method, platform, iat, exp}`, with `req` the hex sha256 of `d` and `exp = iat + 120`; `m` = HMAC(`RPC_PROOF_KEY`, `"mythseal-rpc-v1." + p`). `private_account.verified_proof` reads the key from `vault.decrypted_secrets` (name `mythseal_rpc_proof_key`), recomputes it with pgcrypto `hmac(…, 'sha256')` [external], and returns the claim or null. It allows 30 s of clock skew on `iat` and `exp`.
- **Device signatures** (`dk` presence, `bk` binding): ECDSA P-256 with SHA-256, sent as raw r‖s (64 bytes; the plugin converts the Secure Enclave's DER [external]) in `X-Mythseal-Presence` or `X-Mythseal-Binding` as `v1.<ts>.<sig>`. Signed bytes, UTF-8: `mythseal-device-v1\n<presence|binding>\n<METHOD>\n<path?query>\n<ts>\n<hex sha256 of body>\n<hex sha256 of envelope, or ->`. The window is 120 s for presence and 60 s for binding. A presence signature covers the body, which holds `d`, so a replay can only repeat the same idempotent deletion.
- **Contract tests.** `tests/contracts/` holds JSON vectors: fixed keys, inputs, and the expected proofs, signatures and verdicts. Both Worker carriers run them; CI's postgres runs the RPC-proof vectors against `verified_proof` (tools/test-backup-sql.sh); and a test fails if a route can return a code that is missing from the client's message table.

### 5.5 Rate limits

| Limiter | Kind | Key | Limit | Covers | Phase |
|---|---|---|---|---|---|
| `AUTH_OTP_IP` (existing namespace 26092101) | binding | IPv4 address, or IPv6 /64 (today the raw IP, server/account-api.mjs:198-200) | 5/60 s | code requests, web and native | 2 (split) |
| `AUTH_VERIFY_IP` (26092103) | binding | as above | 10/60 s | code verification. Splitting stops one mistyped code locking out a whole school or carrier-NAT IP from requesting codes | 2 |
| `BACKUP_RATE_LIMIT` (26092102) | binding | account | 10/60 s | backup and shelf writes and deletes | exists |
| `ACCOUNT_SENSITIVE` (26092104) | binding | account | 3/60 s | delete, export, step-up, session revoke | 3 |
| `PUBLIC_IP` (26092105) | binding | IPv4 address, or IPv6 /64 | 20/60 s | the sessionless `/api/v1/health` (also cached 30 s) and `account/delete/status` | 2 |
| AuthGuard, per address | Durable Object, exact, global | HMAC(`EMAIL_HMAC_KEY`, lowercased email) | 1 code per 60 s; 10 per 24 h; 8 wrong codes end the current code window (no long lockout); reset on success | sign-in from devices that never signed in with that address | 3 |
| AuthGuard, per known device | Durable Object | the web device cookie, or on iOS a valid `bk` signature on the request (§5.4a) against the `bk` public key recorded at a successful sign-in for that address; never a bare key from the body | its own 10 codes a day and 8 wrong codes per window | sign-in from a device that has signed in with that address before | 3 |
| AuthGuard, step-up | Durable Object | HMAC of the user id | 5 codes a day, own wrong-code count | the Worker's own step-up codes (§4.7) | 3 |
| AuthGuard, global send budget | Durable Object | project, plus each IPv4 address and IPv6 /64 | below the SMTP and Resend rates: 25/h and 80 a day while Resend is Free; 150/h and 1,200 a day after Resend Pro (§6.10); 20 a day per address or /64; 20% reserved for step-up | every code mail | 3 |
| Supabase Auth per-IP limits | vendor | the client IP as Supabase sees it: the Worker's egress IP, and on Cloudflare-to-Cloudflare subrequests one fixed `CF-Connecting-IP` for every Worker [external]; whether supabase.co sits behind Cloudflare is [unknown]. So all players may share one bucket | 30 per 5 min for sign-in, 30 for verify, 150 for the token endpoint (refresh, ID-token and PKCE grants), which every authenticated Worker call can use [external; local config:203-208] | — | OD12 |
| Supabase custom-SMTP send rate | vendor | project | starts at 30/h [external] | all code mail | raise before iOS v0.7.0 (OD8d) |
| Resend sending quota | vendor | account | Free: 100 a day and 3,000 a month, received mail included [external]; tier [unknown] | all code mail | read in M0 (OD2c) |

- **When the global budget trips,** every send that does not come from a signed-in session is refused with "email temporarily unavailable; offline play continues", and the owner is alerted. Step-up codes keep their reserved share.
- **Lockout abuse.** Per-address limits can be re-triggered daily by anyone who knows the address, so they bind only unknown devices: a device that has signed in with that address before, and every step-up, has its own bucket. Repeated lockouts of one address alert the owner. Around the Worker, a direct GoTrue `/otp` call can probably void a pending *sign-in* code once per 60 s per address [unknown; verify on staging]. That cannot touch step-up or deletion (§4.7) or devices already signed in; it is the §11.1 residual.
- **Unconfirmed rows.** Each requested address creates an unconfirmed `auth.users` row (`shouldCreateUser:true`, server/account-api.mjs:203). M7 purges once; a scheduled purge is OD7d, the owner's call, not an agent default.
- **Bounces** hurt the sender's reputation. Resend's signed bounce webhooks go to `mythseal-watch`, which alerts above 5% of a day's sends [external; verify on the tier]; until verified, the owner checks weekly.
- **Key hygiene.** Limiter and Durable Object keys never use a raw email or a plain sha256 of an email, both of which can be reversed with a dictionary. They use an HMAC with a Worker secret. **Logs:** Worker logs, and the app's bridge logs (§4.3), never contain an email, token, envelope or user id.

### 5.5a AuthGuard: layout, expiry, failure and the erasure list
- **Objects.** One SQLite-backed class, `AuthGuard`, in the apex Worker. Its wrangler migration (`new_sqlite_classes: ["AuthGuard"]` [external]) is added to wrangler.jsonc and wrangler.staging.jsonc in Phase 3. Instances are named: `a:` + HMAC(email) per address (sends, wrong-code windows, the devices known for it); `u:` + HMAC(uid) per user (the step-up code and bucket); `i:` + sha256(`d`) per deletion intent; and one `global` (send budgets, per-IP and /64 counts, alert counters). At 150 code mails an hour or fewer, one global object is no hot spot [unknown; inferred, measured on staging].
- **Expiry.** Every row carries `expires_at`. Each object keeps one alarm at its earliest expiry: it deletes what is due, re-arms, and calls `deleteAll()` once empty [external]. Send and wrong-code counters last 24 h after the last event; known devices 400 days after last use; step-up codes 10 min; global and per-IP counters 48 h. An intent is deleted when closed; one still open alerts the owner at 7 days and is deleted at 30.
- **If AuthGuard fails.** Each call has a 2 s timeout. Code sends, verifies, step-up and deletion then fail closed with 503 `guard_unavailable`, before anything changes. Backup and restore never call AuthGuard, so they keep working, and offline play continues.
- **Other Workers.** The apex exports a `MythsealOps` WorkerEntrypoint with only `counters()` and `diskUsage()` for `mythseal-watch`, and `intent(reqHash)` and `closeIntent(reqHash, receipt)` for `mythseal-account-deleter`. Each binds with `services: [{binding, service: "mythseal", entrypoint: "MythsealOps"}]` [external]. No route reaches it.
- **The erasure list is KV, not AuthGuard,** because the owner must read it after a restore. KV namespace `ERASURE_LIST` holds key = hex sha256(uid), value = date, `expirationTtl` 10 days [external]. A uid has 122 random bits, so its plain hash cannot be reversed by guessing, unlike an email's, and no key is needed. The Worker writes the entry before it closes the intent, which holds the uid until then. After a restore, the owner runs `tools/erasure-reapply.mjs` (owner-only, never CI). It lists the keys with the owner's Wrangler login. Then, in the same owner session (`--db-url`, password typed at a prompt), it deletes every `auth.users` row whose `encode(extensions.digest(id::text, 'sha256'), 'hex')` is listed, and prints counts only. M6's Phase 0 records use the same hash. G3 rehearses it on staging.

### 5.6 Relationship to the existing ledger and market tables
**Quarantine first** (PR0.2): move the seven `game_ledger` and market migrations to `supabase/ledger-migrations/`; update tools/test-backup-sql.sh:51 and tools/test-ledger-sql.sh so CI still applies and tests both folders; add a test that `supabase/migrations/` holds only journey and account files.

After that, `db push` against production cannot reach the ledger. **The owner put the T0 Trading Post in v0.7.0 (2026-12-03).** It reaches players only when LG1–LG6 and LG9–LG11 pass on staging and G-T passes (§9). LG7 and LG8 cover wallets and sealing, which stay web-only and need their own owner decision. neon-android builds these gates. On 2026-12-03 the studio agreed the core four as: (a) server-settled battle XP = LG4; (b) server-derived platform = LG3; (c) trader-safe deletion = LG1; (d) staging with its own `game_api` login = Phase 1 plus LG5.

| Gate | Requirement |
|---|---|
| LG1 | Deleting a player who has trade and coin history succeeds. History moves to a separate player key (design C's `player_id`) and is pseudonymised; it no longer blocks the cascade (F15) |
| LG2 | A public player id; no auth UUID in public responses or in signed text |
| LG3 | Platform comes from the session or route, never from the body (server/ledger-api.mjs:279) |
| LG4 | The client-reported battle route (server/ledger-api.mjs:486-501) and the legacy no-fee listing and fill paths (server/ledger-postgres.mjs:554-716) are removed |
| LG5 | A LOGIN role is granted `game_api` (20261201220000:8-13), and ledger and market share one advisory-lock namespace |
| LG6 | A card-conservation audit sits alongside the coin audit (server/market-postgres.mjs:2574-2600 checks coins only) |
| LG7 | SIWE supports ERC-1271 and ERC-6492 (server/collectible-protocol.mjs:259-278 is EOA-only), plus step-up to link and unlink |
| LG8 | Sealing has adult, region, source and per-account cap gates (docs/TRADING-ROUTE-2026-10.md:232,345-346) |
| LG9 | The hosting choice is made: Workers with Hyperdrive (no LISTEN/NOTIFY [external]) or a Node host. A PITR decision is recorded |
| LG10 | Ledger SQL returns only as new, re-timestamped migrations written after LG1, never by moving the old files back. The old files (20261201220000–20261203093000) sort before the account migrations, so `db push` would refuse them, and `--include-all` would apply them out of sequence [external] |
| LG11 | Apple 1.2 (user-generated content) [external]: a store app shows no free text written by another player. So listing notes (`note`, server/ledger-api.mjs:272-284) are preset phrases or off in store builds, and display names come from a fixed or filtered set. Any free text in a store app needs filtering, report, block, a published contact and an operator queue first |

## 6. Hosting requirements

### 6.1 Environments

| | Production | Staging (new) | Local / CI |
|---|---|---|---|
| Supabase | Existing ref `puiuevggytoxyyearkcq`, London. Display name changed to `mythseal-prod`; the ref and URL stay the same [external, verify] | `mythseal-staging`, London. **Recommended:** a separate Free organisation at $0. Plans apply per organisation, and a Pro org adds no free slots; free projects count against a per-user limit of two across organisations where the user is Owner or Admin [external], checked in M0. It pauses after 7 quiet days [external], so the watcher's health probe doubles as a keep-alive [unknown whether it counts] and every G-gate runbook starts with "unpause staging". **Alternative** (OD3b): a Micro project in the Mythseal Pro org, about $10, outside Supabase's Spend Cap but counted in the owner's $50 cap (OD2d), never paused | `supabase start`; CI postgres:17 (.github/workflows/ci.yml:20-52) |
| Sign-ups | players | Only allowlisted tester addresses, enforced by a Before User Created hook (Free and Pro [external]; §6.1a) | fixtures |
| Agent access | none: no production credential is readable by an agent process (OD13, OD13b) | Postgres only, with `--db-url` and a staging-only password; never `supabase login`. Worker deploys are owner-run (`npm run deploy:staging`) | everything |
| Email | Resend, existing sender | Its own Resend sender on a staging subdomain. Resend Free allows 3 domains, but staging sends and received mail draw on the same account quota [external]. Without a sender, built-in SMTP sends 2 per hour to team members only, and new Free projects cannot edit templates on default SMTP [external] | none |
| Worker | `mythseal` and `mythseal-www` (unchanged) | `mythseal-staging` on the custom domain `staging.mythseal.com`. `wrangler deploy` is expected to create its DNS record and certificate, as it did for apex and www (wrangler.jsonc:17; wrangler.www.jsonc:9; docs/HOSTING.md:11) [inferred; external: Cloudflare Custom Domains]; the owner adds DNS only if the deploy reports a DNS error or the hostname already has a CNAME. Own limiter namespaces 26092111–15 and own keys with `stg-` kids (§6.1a) | `npm run preview`, repointed to staging |
| iOS | Xcode Cloud **Release** workflow, bundle `com.mythseal.game`: API origin `https://mythseal.com`; fails unless release.json's `apiOrigin` is production. The candidate is tested internally against production with the owner's own account, then promoted as the same build | Xcode Cloud **Staging** workflow, bundle `com.mythseal.game.staging` (OD4c): archive prepared as "TestFlight (Internal Testing Only)", which cannot be submitted for review [external] | Simulator against staging |

**Separating production from tests.** The real-player project keeps its ref. That keeps every UUID, cookie and backup intact, while all tooling moves to staging. Moving players to a new project was considered and rejected: it means migrating real identities and sessions, for no gain at this scale.
- **PR0.3.** `tools/live-account-check.mjs` and the preview config take their project from configuration, and refuse the production ref by comparing against the ref read from `wrangler.jsonc`, so the ref is not copied into more code. A CI check over code and config (`*.mjs`, `*.sh`, `*.toml`, `*.json`, `*.jsonc`, workflows) allows the ref only in `wrangler.jsonc`; documentation may mention it (8 tracked files carry it today, 5 of them docs). An npm wrapper refuses `supabase db push`, `db reset` and `migration repair` unless the target, whether the linked ref or the project ref in the `--db-url`, is staging.
- **No fixtures in production.** RELEASE-NEXT's B4 and C3 checker steps create and delete synthetic users in the real-player project (docs/RELEASE-NEXT.md:790-794,869-873). They run against staging in G1 instead; only accounts the owner creates ever touch production: the owner's own accounts (G3, G-T) and the App Review account (OD9).
- **Production credentials** (OD13, Phase 0, owner steps). (1) Unlink production from every working checkout (`supabase unlink`, or remove `supabase/.temp/project-ref`); agents' checkouts stay unlinked and reach staging with `--db-url` (OD13b). (2) Run production applies from a separate owner-only directory, or with `--db-url` and a password typed at a prompt. (3) Move `SUPABASE_DB_PASSWORD` from `.env.local` into the password manager and rotate it, since agents have had file access. (4) Run `supabase logout` after owner-run sessions: the management token alone lets the CLI run linked commands without the password [external]. Moving the password alone does not stop `db push --linked`.
- **Agent credentials** (OD13b, before Phase 1). Agents on the owner's Mac run as the same macOS user that owns the checkouts (checked for this design's agent session, 2026-12-03), so any CLI login the owner leaves open is agent-readable. tools/deploy.mjs:72-77 accepts any identity that can reach the one Mythseal Cloudflare account [merged-main], so a login that can deploy `mythseal-staging` can deploy `mythseal` and `mythseal-www` too. A Supabase personal token spans every organisation its user belongs to [external, not re-fetched]; whether a Cloudflare token can be limited to one Worker is [unknown]. So agents reach staging Postgres only with `--db-url` and staging's own database password, which opens nothing in production, and never run `supabase login` or `wrangler login`. The owner runs every deploy, staging included, and logs both CLIs out after each session; this replaces OD13 step 4's "after owner-run sessions" with "always". Agent deploys would be a new owner decision (OD13b option b, raised only if owner-run deploys slow the G-gates), and would also need a credential that is shown not to reach production: for example a Supabase user that belongs only to the staging org, or a separate Cloudflare account for staging on a `workers.dev` host (a custom domain needs its zone in the same account [external, not re-fetched]).

### 6.1a Phase 1 build sheet (staging)

| Item | Staging |
|---|---|
| Deploy mechanism | One file, `wrangler.staging.jsonc` (`name: "mythseal-staging"`, the same `main`, assets and `run_worker_first` as wrangler.jsonc, route `staging.mythseal.com`), and no Wrangler environments. tools/deploy.mjs forces `--env ''` and `CLOUDFLARE_ENV: ''`, takes no argument except `--dry-run` and hard-codes two targets (tools/deploy.mjs:11-14,25-27,42,56 [merged-main]). So `npm run deploy:staging` runs the same helper over a separate target list holding only this file; it refuses any config named `mythseal` or `mythseal-www`, and `npm run deploy` refuses `mythseal-staging`. Owner-run (OD13b) |
| Vars | `APP_ORIGIN` `https://staging.mythseal.com` (the Worker refuses any other request origin, server/account-api.mjs:28-34); `SUPABASE_URL` staging's URL; `OTP_ENABLED` `"true"`; `JOURNEY_V3_ENABLED` `"true"`; `JOURNEY_V2_ENABLED` `"false"`; no `ALLOW_INSECURE_LOCAL_AUTH`. From Phase 5: `NATIVE_ENABLED` `"true"`, `NATIVE_ORIGINS` `capacitor://localhost`, `NATIVE_SESSION_KID` `stg-1` |
| Secrets | staging's own `SUPABASE_PUBLISHABLE_KEY`, which the helper requires (tools/deploy.mjs:81). Phase 3: `STEPUP_KEY`, `EMAIL_HMAC_KEY`, `RPC_PROOF_KEY` (also in staging's Vault); `mythseal-mailer-staging` with its own Resend key. Phase 5: `NATIVE_SESSION_KEYS` with `stg-` kids. Never a production value |
| Limiters (production + 10) | 26092111 `AUTH_RATE_LIMIT`, renamed `AUTH_OTP_IP` in Phase 2 · 26092112 `BACKUP_RATE_LIMIT` · 26092113 `AUTH_VERIFY_IP` (Phase 2) · 26092114 `ACCOUNT_SENSITIVE` (Phase 3) · 26092115 `PUBLIC_IP` (Phase 2). Same limits as production |
| Database and Auth | In Phase 1, every file left in `supabase/migrations/` after PR0.2 (v1, its conflict status, v2, v3), applied with `db push --db-url`, so G1's v3 upload has its table, with V3 on and V2 off from the start; production's M3 stays in Phase 2. Auth: site URL the staging origin; custom SMTP through staging's own Resend sender; JWT expiry 300 s (for G6's rotation test); secure email and password change on; anonymous sign-in and manual linking off |
| Sign-up allowlist | A staging-only SQL file *outside* `supabase/migrations/` (`supabase/staging/before-user-created.sql`), so no `db push` can carry it to production. It creates `staging_gate.allowed_email(address)` and a hook function that refuses any address not in it, executable by `supabase_auth_admin` only [external, not re-fetched]. The owner enables the hook in the staging dashboard (config.toml:286 is commented out, and config.toml is never pushed, F19) and fills the table in staging's SQL editor. Tester addresses never enter git |
| Exposure (OD3c) and iOS | Public, so the staging iOS build can call it (Cloudflare Access would block requests from `capacitor://localhost`). The staging build adds `X-Robots-Tag: noindex` to `_headers`, and the hook keeps sign-ups closed. iOS: bundle `com.mythseal.game.staging` (OD4c) from a Staging build configuration; both configurations set `com.mythseal.game` today (ios/App/App.xcodeproj/project.pbxproj:317,339 [merged-main]) |

### 6.2 Regions and data location
- **Supabase** keeps the database, Auth and backups in London (eu-west-2). The region cannot change [external]. Its logs go to EU data centres, support staff work worldwide, and it transfers data to the US and Singapore under SCCs [external]. **Cloudflare** runs globally, and **Resend** processes mainly in the US [external]. None of this changes; privacy.html must state it (§6.9).

### 6.3 Plans and costs (planning ranges, not quotes; prices from vendor pages dated in §12)

| Item | Plan | Per month | Source | When |
|---|---|---|---|---|
| Supabase production org | Pro, Spend Cap on | $25 + VAT (a $10 compute credit, 7-day daily backups, never paused) | https://supabase.com/pricing | Phase 0 |
| Production compute | Nano → Micro, an announced owner step with up to about 2 minutes of downtime; or a recorded choice to stay on Nano | $0 extra: in paid orgs Nano is billed at the Micro price, and the credit covers Micro [external] | https://supabase.com/docs/guides/platform/compute-and-disk | Phase 0 (M1) |
| Supabase staging | separate Free org (recommended), or Micro in the Pro org | $0, or about $10, outside Supabase's Spend Cap but counted in the owner's $50 cap (OD2d) | pricing; compute-and-disk | Phase 1 |
| Cloudflare Workers | Paid | $5 (10M requests, 30M CPU-ms included) | https://developers.cloudflare.com/workers/platform/pricing/ | Phase 0 |
| AuthGuard Durable Object, `ERASURE_LIST` KV, mailer Worker | SQLite-backed; KV and Workers within the Paid allowances | about $0 at §6.10's load | https://developers.cloudflare.com/durable-objects/platform/pricing/ | Phase 3 |
| Workers observability | usage-based since 2026-12-01 | small [unknown] | Workers pricing | Phase 2 |
| Resend | tier [unknown] (docs/ACCOUNTS.md:151-152; no paid change was made, docs/CONNECTIONS.md:28). Free: 100 a day, 3,000 a month; Pro: $20 [external] | $0 or $20 | https://resend.com/pricing | read in M0; Pro before iOS v0.7.0 if Free |
| PITR | not now | about $100 (7 days) | https://supabase.com/docs/guides/platform/backups | revisit at LG9 |
| **Total new** | | **$30 certain; $50 with Resend Pro; $60 if staging is paid too; all + VAT.** Cap $50 before VAT, approved by the owner on 2026-12-03 (OD2d); $60 would exceed it and needs the owner again | | |

**Why Workers Paid.** v3 snapshot validation measured 22–121 ms locally (docs/RELEASE-NEXT.md:1111-1121 [merged-main]), and the Free plan allows 10 ms of CPU [external]. That alone justifies it. SQLite-backed Durable Objects also run on the Free plan, within free-tier limits [external], so Durable Objects are not a reason. Which plan the account is on today is [unknown].

### 6.4 Backups and point-in-time recovery
- **Daily backups.** Pro keeps 7 daily backups [external]. A restore replaces the whole project, makes it unavailable while it runs, rolls back every player's writes since the backup and brings back every account deleted since. So it is a last resort, and after any restore the owner re-applies the erasure list (§4.7). One restore is rehearsed (on staging, or as a Pro restore to a new project) so that the RTO has evidence.
- **Before every production migration** the owner takes the schema dump and the encrypted `private_backup` data dump, then reads them back (docs/RELEASE-NEXT.md:755-775). Those dumps leave out `auth.users` by design (:759-766), so the owner also records `auth.users` counts and the T0 manifest (§8). Contents are never recorded. **Dump retention.** Each dump, and its T0 manifest, is destroyed once a newer verified daily backup exists, and within 7 days at most. This sets the "set period" of docs/RELEASE-NEXT.md:764-765.
- **Targets:** RPO 24 h and RTO 4 h, assuming the owner is available; there is no second operator. PITR waits until the ledger holds earned value (LG9).

### 6.5 Secrets handling
- The secrets table is in §4.4. New keys are generated on the owner's machine and set with `wrangler secret put`; `RPC_PROOF_KEY` is also set in Supabase Vault in the same owner session.
- The deploy helper's metadata preflight (tools/deploy.mjs) is extended to require `NATIVE_SESSION_KEYS`, `STEPUP_KEY`, `EMAIL_HMAC_KEY` and `RPC_PROOF_KEY` when their features are on, and to refuse any secret name outside an allowlist (I7). Not secret and fine in the public repo: the Supabase URL and ref, the bundle id, rate-limit namespace ids.

### 6.6 Monitoring and alerting
- **`mythseal-watch`,** a small cron Worker, checks every 5 minutes `/release.json` and `/api/v1/health`. The health route calls `mythseal_health()` (cached 30 s, `{ok}` only), so a Supabase outage, a paused project or a revoked key shows up; anonymous `/api/v1/account` never touches Supabase (server/account-api.mjs:126,144,171-173). Disk use comes over the `MythsealOps` binding (§5.5a), never the public route. From Phase 5 it adds the `/api/native/v1/account` preflight. It checks the staging equivalents too, which doubles as staging's keep-alive. It emails the owner **only when a state changes**, through its `send_email` binding, and never opens public GitHub issues.
- **Alerts and what produces them.** AuthGuard counts code mails sent per day, lockouts, global-budget trips and upstream 429s; the watcher reads them over a service binding and emails on threshold crossings, including daily sends nearing the Resend quota. It also alerts when the database passes 50% of the 8 GB disk, when a deletion intent is still open after 7 days (§5.5a), and on Resend bounces (§5.5). The 5xx rate and account-GET latency are a weekly owner check of Workers observability (sampled, free of personal data) against §6.10's thresholds, until a Cloudflare notification for them is confirmed [unknown].
- **Spend** (I5). Supabase Spend Cap on, knowing it caps usage overages only. Cloudflare: a Budget alert on usage-based spend (subscriptions excluded) and Spend Management alerts for Workers and Durable Objects at owner-set dollar thresholds [external]; alert-only, because a blocking Durable Objects limit would stop AuthGuard and fail sign-in closed. Resend has no cap mechanism. Monthly, the owner reconciles every invoice against the cap. Supabase's usage and pause emails stay on.

### 6.7 Incident and rollback plan
All first actions are the owner's.

| Situation | First action |
|---|---|
| Native envelopes stolen | Drop the kid from `NATIVE_SESSION_KEYS`. Every native session must sign in again; local play is unaffected |
| `NATIVE_SESSION_KEYS` exposed | Drop the kid **and** end the Supabase sessions: delete the `auth.sessions` rows the registry lists as `ios` (owner step or definer RPC), or sign the affected users out globally [external; verify on staging] |
| Another Worker secret leaked | Rotate that key and accept its effect. `STEPUP_KEY`: outstanding proofs fail, players re-confirm. `EMAIL_HMAC_KEY`: AuthGuard counters reset, so tighten the global budget for a day. `RPC_PROOF_KEY`: Worker secret and Vault together; deletions pause in between. `RESEND_SEND_KEY`: revoke it in Resend; step-up codes pause, and recent sign-in and Face ID still work. The SMTP key in Supabase settings; the DB password in the dashboard and the password manager |
| Publishable key exposed or abused | Rotate it (a new-style key alone; a legacy anon JWT only by rotating the JWT secret, which signs everyone out [external]). Check direct GoTrue traffic. The per-IP limits raised under OD12 are the blast radius |
| Player data exposed | Contain, assess, report to the ICO within 72 hours if required [external], tell players if the risk to them is high, and keep a dated record outside git |
| Native API misbehaving | Deploy with `NATIVE_ENABLED:"false"` (explicit, because `--keep-vars` keeps old values, docs/RELEASE-NEXT.md:1154). The app shows "accounts unavailable" |
| v3 backup errors | Flag-only deploy with `JOURNEY_V3_ENABLED:"false"` (V2 stays `"false"`), then check that `journeyVersions` is `[1]`. New clients can restore v1 but cannot upload, and v3 rows are unreachable from the UI until V3 is back (docs/RELEASE-NEXT.md:1154) |
| A bad Worker release, **after M4** | Fix forward: a flag-only deploy, or a forward redeploy of a main-based build containing fence `7a7d03e`. Never roll back to v0.5.2: it lacks the fence (docs/RELEASE-NEXT.md:1153 allows only v0.5.1 or fence builds) and reads `shanhai.profile.v3`, so progress made on main vanishes from view and play in the window is orphaned on roll-forward (docs/RELEASE-NEXT.md:942-951). Never f254ef87 (v0.5.1) either, which also removes the privacy page |
| A bad Worker release, before M4 | `wrangler rollback` to the version id recorded **after PR0.4's deploy**. Never an older id: those lack the complaints lines, as f254ef87 lacks the privacy page (F18) |
| A bad migration | Fix forward. A whole-project restore is the last resort, followed by re-applying the erasure list |
| Code-email abuse | AuthGuard's global budget trips by itself. Tighten the per-IP and global budgets and check Resend bounces; per-address limits do not help |
| Disk filling | `CAP_OFF_BACKUP_WRITES:"true"`, find the largest accounts, act under the published policy |
| Supabase or Resend outage | Nothing to roll back: the game plays offline. Post status on the site |

### 6.8 Edge
- Add `Strict-Transport-Security: max-age=31536000` to hosting/_headers, no preload yet; update tools/verify-hosting.mjs:31-32 to accept the edge's 301 for HTTP.
- The web CSP is unchanged, because native traffic never comes from a web page. **Rate limiting** is in §5.5; every binding fails closed, as today (server/account-api.mjs:92-97).

### 6.9 Data-protection basics (not legal advice)
- **Controller.** Mindicraft Limited, as privacy.html already says. OD6a confirms this for app accounts. **Processors.** Supabase, Cloudflare and Resend, plus Apple from Phase 7. Each has a DPA covering UK GDPR through the ICO UK Addendum [external]. **Lawful basis** (OD6e): contract for the account and backups, legitimate interests for security logs.
- **ICO fee** (OD6b, Phase 0). Under the Data Protection (Charges and Information) Regulations 2018, an organisation that uses personal information must pay the ICO data protection fee unless it is exempt [external]. Web accounts already process players' emails, so the duty may apply now. docs/ANDROID-RELEASE.md:30 says the ICO line was "omitted until registered"; whether Mindicraft Limited already pays is [unknown].
- **Complaints** (OD6c, Phase 0, because the live notice lacks both, F23): (1) a complaints route to the controller, such as an email address, run as the Data (Use and Access) Act 2025 s.103 asks: acknowledge within 30 days, investigate without undue delay, report the outcome [external; in force since 19 June 2026; counsel confirms the details]; (2) the right to complain to the ICO, with its contact details (UK GDPR Art. 13(2)(d)) [external].
- **privacy.html must also change before** web deletion (Phase 3) and iOS v0.7.0. It must cover in-game deletion and what it removes; the verified-request rule for emailed requests; the tombstone; app accounts (today privacy.html:34 says "no accounts"); devices and sessions; the shelf; retention (shelf 30 days; idle session rows 90 days; receipts 2 years, no personal data; provider backups 7 days; owner dumps at most 7 days; the erasure list 10 days, as hashes of account ids; AuthGuard's keyed counters 24–48 h, known-device records 400 days after last use, open deletion intents at most 30 days; the web device cookie 1 year; Supabase Auth and API logs and Resend logs per vendor retention); processors and transfers; and the export route.
- **Children** (OD15). The ICO's Age Appropriate Design Code covers online services likely to be accessed by under-18s in the UK, even ones not made for them, and expects a DPIA [external, not re-fetched; already cited for trading at docs/TRADING-ROUTE-2026-10.md:347]. Until now only trading considered age (LG8), and nothing covers accounts. The design already collects little: an email, backups, no public profile, chat, ads or profiling. So the recommendation is a short DPIA before Phase 3, accounts open to children under these high-privacy defaults with no age question, a plain-language part of privacy.html for young players, and the App Store age-rating answers re-checked in Phase 6, with counsel's read under OD6f.
- **iOS v0.7.0 privacy labels.** `PrivacyInfo.xcprivacy` gains the UserDefaults reason (`CA92.1`) and three collected-data types (EmailAddress, UserID, GameplayContent: linked to the user, not tracking, app functionality); the App Privacy answers match.

### 6.10 Sizing and gate thresholds (planning case; the owner confirms it, and M0's counts replace it)
No player count, sign-in rate or backup-size distribution is recorded anywhere [unknown]. M0 adds the median and p95 snapshot sizes (`octet_length`, counts only, never contents). Until then:

| Quantity | Planning value | Basis |
|---|---|---|
| Launch load (iOS v0.7.0) | 2,000 accounts, or 3× M0's count if larger; code mails (sign-in plus step-up) typically 300 a day, 1,000 on launch day with 150 in the busiest hour; 300 sessions refreshing in that hour (hourly JWT) | assumptions for the owner to confirm |
| Snapshot size | 5,139 B fresh, +181 B a card (§5.3, measured). Planning median 300 cards ≈ 60 KB; p95 2,000 cards ≈ 370 KB, the scale of the 360 KB review-test saves in docs/LOCAL-COMMANDS.md:949 [merged-main] | measured base; assumed card counts |
| → AuthGuard global budget after Resend Pro | 150/h and 1,200 a day, 20% for step-up | the launch peak; 36,000 a month fits Resend Pro's 50,000 [external, not re-fetched] |
| → Custom-SMTP send rate (OD8d) | 200/h: sign-in codes only (step-up goes through the mailer), above AuthGuard's 120/h sign-in share, so AuthGuard trips first with a clear message | derived |
| → Supabase per-IP limits (OD12) | all players may share one bucket. Sign-in: 150/h ≈ 13 per 5 min against 30, kept. Verify: retries can double that, so 30 → 60 per 5 min. Token: 300/h ≈ 25 per 5 min against 150, kept | derived; every value recorded in HOSTING.md |
| → Disk | 2,000 accounts × (v1 + v3 + two shelf copies): about 0.5 GB at the median, 3 GB if every account were at p95, before compression. The 50% alert is 4 GB; the 12.5 MiB worst case would fill 8 GB at about 650 accounts, which is why new accounts start at 1 MiB | derived |
| Gate thresholds (G2, G5, G6) | 5xx under 0.5% of `/api/*` requests over 24 h; p95 of authenticated `GET /api/v1/account` under 1,000 ms; health probe green ≥ 99.5% over 30 days outside Supabase incidents. An internal target, not a promise to players | proposal; staging calibrates |

## 7. Multi-platform unification

### 7.1 One web build, a capability layer
**Build targets** (tools/build.mjs:22, today `['web', 'native']`):

| Target | Ships | Account mode |
|---|---|---|
| `web` | the web bundle, unchanged | cookie |
| `ios` (new) | the account client, UI, CSS and the native transport, fully on | native envelope |
| `native` | the offline bundle, unchanged, for Android and Steam until they join (OD16) | off (account files stripped, as today) |

- **Per-target lists and build config.** `NATIVE_EXCLUDED` and `NATIVE_EDITS` (tools/build.mjs:33-46) become per-target tables. Each build writes a generated `build-config.mjs` holding `{target, accounts, apiOrigin}`; release.json records the same `apiOrigin`.
- **Capability ceiling.** release.json's `enabledFeatures` and `runtimeGatedFeatures` (tools/build.mjs:136-144) record what each build ships. `server/capabilities.mjs` mirrors that list, and the server's policy can only remove from it. **Kill switches** are explicit `CAP_OFF_<NAME>:"true"` vars. Server flags never switch a native feature on (2.5.19 [external]).
- **Xcode Cloud.** ios/App/ci_scripts/ci_post_clone.sh always runs `build:native` today (:24) and keeps the `7a7d03e` fence (:14). Phase 6 branches it on `CI_WORKFLOW`: Release and Staging run `build:ios` with their API origin; `build:native` stays for Android and Steam until they join. The Staging workflow archives a Staging build configuration with bundle `com.mythseal.game.staging` and its own App Store Connect record (OD4c), so a tester phone never shares a container, Library mirror or Keychain between the two builds.
- **Version names.** The script stamps `MARKETING_VERSION` from package.json (:26-35), shared with the web [merged-main]. The release is v0.7.0 on every platform, so the store shows the shared version (OD4b settled).
- **`/stage.html`.** It is a sibling page in the same dist and origin, so it shares the local profile and, on the web, the session cookies. It reuses `account-client.mjs` with the same transport and session lock rather than opening its own session; on iOS it reads the one Keychain envelope through `MythsealSession`. Two pages refreshing at once would replay a single-use refresh token (§4.5), so only the holder of the session lock calls the API [inferred; tested in G6 by switching between the two pages across a token rotation].

| Capability | web | ios | android | steam |
|---|---|---|---|---|
| Offline guest play | always | always | always | always |
| Email-code account, deletion, sessions, export | P3–P4 | v0.7.0 (P6) | v0.7.0 or 0.7.x (OD16) | v0.7.0 or 0.7.x (OD16) |
| Journey backup and restore, shelf | v1 live; v3 at P2 | v0.7.0 | with accounts (OD16) | with accounts (OD16) |
| T0 Trading Post | v0.7.0 after G-T | v0.7.0 after G-T and the store checklist | with accounts (OD16) | with accounts (OD16) |
| Wallet link or seal | web only, owner decision | never | never | never |

### 7.2 How the iOS app reaches the API
- **Origin, API address, CORS.** `capacitor://localhost` stays fixed (§4.3). The API origin is absolute and baked in at build time: production for the Release workflow, which refuses any other, and staging for the Staging workflow. CORS headers go on every native response, plus an exact-origin preflight without credentials (§4.3). ATS's defaults (HTTPS only) already fit.
- **CSP.** A meta tag in the `ios` index.html, generated per build from the web header (hosting/_headers:6) with `connect-src` taken from `apiOrigin`: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' <apiOrigin>; object-src 'none'; base-uri 'none'; form-action 'none'`. The game draws card art with inline style attributes (app.mjs:489-490) and uses data: images (styles.css:4), so dropping those would blank the art. `frame-ancestors` is ignored in a meta tag. A build test asserts that `connect-src` equals `apiOrigin`. The native bundle has no CSP today (F12). Whether `'self'` matches `capacitor://localhost` scripts is [unknown]; a Simulator spike at the start of Phase 5 renders a battle, the backpack and the collection under the meta CSP.
- **Store-facing changes in v0.7.0** (Phase 6): no new Apple capability, entitlement or AASA. Info.plist gains `NSFaceIDUsageDescription`; `PrivacyInfo.xcprivacy` gains the UserDefaults reason and the collected-data types; the App Privacy answers change. A per-target build test fails if either file lacks its entry.

### 7.3 Slots for Android and Steam (designed, not built)
- **Android.** The same envelope API and endpoints. Its origin `https://localhost` (the Capacitor default [external]) joins `NATIVE_ORIGINS`; the INTERNET permission comes back (android/app/src/main/AndroidManifest.xml:3-4); the envelope is stored with Android Keystore; the Play Data safety answers are updated. Google sign-in only through Credential Manager, and never without SIWA on iOS.
- **Steam (Electron).** Email-code sign-in in the app on the same API; the envelope in Electron `safeStorage`; the desktop CSP (`connect-src 'none'`, desktop/src/protocol.mjs:18) and request blocker (desktop/src/main.mjs:231) opened to https://mythseal.com only. The Origin header Electron sends is [unknown]. Steam identity is link-only, through a server-checked ticket.
- **Both:** in-app deletion ships in the same build as login. Receipts already accept `android` and `desktop`; a CI test checks that every platform in `NATIVE_ORIGINS` or the capability table can complete a deletion.

### 7.4 Keeping the store firewall mechanical
Build-time exclusion is the real enforcement; the server's capability check is a second layer.

**Per-target tests**, extending tests/native-build.test.mjs and tests/collectible-ledger.test.mjs:557: every store dist has no `server/` or `contracts/` file and no wallet, SIWE or chain code; the `native` dist has no account or trading files and constructs `account-offline`; the `ios` dist constructs the real client with `account-native-transport`, with no dormant switch-offs beyond the outage path, and holds the T0 trading client only in a build cut after G-T passed. The owner's 2026-12-03 decision is the unlock the charter's Tier-0 firewall asks for (docs/STUDIO-GOVERNANCE.md:93); wallets stay excluded.

**The deploy helper** refuses any build that lacks the `7a7d03e` fence; it has no such check today (tools/deploy.mjs [merged-main]). The check lands in Phase 2 with M4, after PR0.4's v0.5.2-based deploy, which lacks the fence (§6.7).

## 8. Migrating existing real accounts and backups

**Nothing about identity migrates.** The project, the `auth.users` rows, email codes, cookie names and formats all stay as they are, so no signed-in player is signed out. Every production step below is run by the owner from a runbook, after staging, from a directory no agent's CLI is linked from (OD13). Agents never touch production.

**Checks that hold while the site stays open.** Real players keep signing up and writing v1 backups during every step, so whole-database before/after counts would fail on normal traffic or teach the owner to waive them. M1 keeps RELEASE-NEXT's dump bracket (docs/RELEASE-NEXT.md:739-752: counts just before and after the dump; retake, never waive, on a mismatch). Every other step takes a **T0 manifest** just before it: `(user_id, revision, updated_at, md5(snapshot))` for each backup table, plus the `auth.users` id list. Afterwards, every T0 row still exists and is either unchanged or has a higher revision and a later `updated_at`, and no T0 user id has vanished except those on a recorded deletion list. The manifest is encrypted and destroyed with the dumps (§6.4).

| Step | Action | Verification | Rollback |
|---|---|---|---|
| M0 | Read-only inventory. **Counts:** `auth.users` (confirmed and unconfirmed); `private_backup.journeys` rows and tombstones; median and p95 snapshot `octet_length`, for §6.10. **Settings read back:** JWT expiry; Auth limits, the token endpoint included; key type (legacy anon keys are deprecated in early 2027 [external]); secure email and password change; anonymous sign-in; manual linking; audit-log storage; creation date; `migration list`. **Elsewhere:** the Resend tier, the Cloudflare plan, the free-project count for staging | Figures recorded in HOSTING.md as counts only. If any `game_ledger` object is present, stop and design its deletion first | none needed |
| M1 | Upgrade to Pro. Announce and run the Nano→Micro compute change (up to about 2 minutes of downtime [external]), or record the choice to stay on Nano. Wait for the first daily backup; take the dumps of §6.4 and read them back | Counts equal within the dump bracket | — |
| M2 | PR0.2 quarantines the ledger files | The owner runs `db push --dry-run --db-url` (password typed at a prompt, no link, OD13), and it lists exactly v2 and v3 | revert the PR |
| M3 | Apply v2 and v3 to production (staging has had v1–v3 since Phase 1), plus the separate health file 2026121W, on staging first | Grants checked with the owner's own account; T0 manifest holds | down-migration while the tables are empty (docs/RELEASE-NEXT.md table B3) |
| M4 | Deploy main with `JOURNEY_V3_ENABLED` explicitly `"true"` and `JOURNEY_V2_ENABLED` explicitly `"false"`. No v2 row was ever written in production, and this matches docs/RELEASE-NEXT.md:407-408. **Never set a flag before its migration** | Anonymous `/api/v1/account` shows `journeyVersions:[1,3]` (docs/RELEASE-NEXT.md:833); a v1 restore still works; the live 0.5.2 bundle's v1 calls still pass; T0 manifest holds | flag-only deploy (V3 `"false"` gives `[1]`) or a forward fix. From here a v0.5.2 rollback is not save-neutral and is not used (§6.7) |
| M5a | Apply the Phase 3 deletion migration (staging first) | T0 manifest holds; receipts table empty | down-migration while no receipt exists; afterwards forward fix only |
| M5b | Apply the Phase 4 migrations (staging first), **before** the Phase 4 Worker deploys, which would otherwise answer 503 on every v3 write | T0 manifest holds; a write through the older Worker still shelves across sessions | forward fix only once the shelf or writer columns are in use |
| M6 | **Now (Phase 0).** The owner checks the privacy inbox and answers any emailed deletion requests, each within one month of receipt [external]; whether any exist is [unknown], under the verified-request rule (§4.7), following the M6 runbook below. Any request near or past the limit is handled at once | A dated record outside git; audit residue checked | — |
| M7 | Optional one-time purge (OD7c) of never-verified users older than 30 days with no backup rows. Candidate ids exported first; dry run on staging; only after M1; never by an unattended job | Before/after counts of the candidates | none needed: these users hold nothing but an unconfirmed address. Never a restore |

- **The migration never rewrites v1 rows.** Stale 0.5.2 tabs may still write them after M4; the restore screen offers any legacy copy (§5.2). **Tombstones stay** until account deletion. **iOS installs keep their local journeys:** nothing uploads until the player chooses.

**M6 runbook** (owner only, Phase 0; no deletion route exists until Phase 3; not legal advice):
1. **Verify.** Write from the owner's mailbox to the account's address and ask the requester to confirm by reply; ask for nothing more. When more information is needed to identify the requester, the ICO's guidance starts the month when it arrives [external, ICO right-to-erasure page, not re-fetched]. A request already near its month is verified and handled the same day. **Unconfirmed requests:** send one reminder after 14 days. With no confirmation a month after the request, close it as unverified, with a short note saying how to ask again: a reply from the account's own address or, from Phase 3, deletion in the game.
2. **Delete,** in the owner's own Supabase dashboard session: Authentication, then delete the user. The cascade removes every backup row and tombstone (F8, F9); M0 must first show no `game_ledger` object, whose foreign keys would block it (F15).
3. **Audit residue.** Staging does not exist yet, so rehearse on a local `supabase start` stack first. Then, in the dashboard's SQL editor, delete the `auth.audit_log_entries` rows whose payload names the uid (`actor_id`, `traits.user_id`) or the address, including the `user_deleted` row the delete just wrote [field names checked in the rehearsal]. If the hosted role may not delete there [unknown], record that the residue stays until OD8a's purge.
4. **Record and reply.** Outside git and without the email: the dates received, verified or closed, and done; whether residue was purged; and the uid's hex sha256 for the 10-day re-apply window (§5.5a), destroyed after it. The request mail itself is kept or deleted under OD6d. **Reply** in zh-Hant and English: "Your Mythseal account and its cloud backups were deleted on <date>. Copies in our provider's encrypted backups roll off within 7 days. The journey on your own devices is not affected."

## 9. Phased plan (iOS + web first)

**Who owns which files.** The pod zones come from the agent charter. They are used here for coordination only; they grant no authority over production.
- **neon-android:** `server/` and `supabase/migrations/` (docs/STUDIO-GOVERNANCE.md:47). **orchard-ios:** `ios/` and `docs/IOS-*.md` (:44).
- **Files no pod owns** (the new tools/erasure-reapply.mjs, supabase/staging/ and tests/contracts/ join this list): tools/build.mjs (orchard-ios's role table names it, :29, but its zone does not), supabase/config.toml, supabase/README.md, supabase/tests/, supabase/templates/, the new supabase/ledger-migrations/, account-client.mjs, account-ui.mjs, account-offline.mjs, the new account-native-transport.mjs, cloud-save.mjs, save-ui.mjs, scene-adapters.mjs, wrangler*.jsonc, hosting/_headers, hosting/wrangler.preview.jsonc, privacy.html, tools/deploy.mjs, tools/live-account-check.mjs, tools/verify-hosting.mjs, tools/test-*-sql.sh, docs/ACCOUNTS.md, docs/HOSTING.md. For this programme tools/build.mjs goes to **orchard-ios**, and the rest to **neon-android as accounts lead**; orchard-ios reviews anything that ships in the iOS bundle.
- **Shared files** follow the charter's shared-file notice (:50): app.mjs, index.html, styles.css, package.json, hosting/public-assets.json, .github/workflows/ci.yml. **The owner** runs every console step, every production apply and every deploy, staging included (OD13b).

| Phase | Scope | Zones | Acceptance gates (environment) | Does NOT do |
|---|---|---|---|---|
| **0 Ground truth and safety net** | PR0.1: merge `release/v0.5.2-privacy` into main (merge commit); record the v0.5.2 deploy and its apex version id, as history; fix verify-hosting. PR0.2: quarantine the ledger files, CI reads both folders. PR0.3: tools refuse the production ref, the scoped CI check, the CLI wrapper. PR0.4: privacy.html gains the complaints route and the ICO line, deployed as a static-only v0.5.2 patch and merged to main; the version id of *that* deploy becomes the rollback target (§6.7). The helper's fence check waits for Phase 2, because this build lacks the fence. **Owner:** M0; M1 (Pro, compute); Workers Paid; Cloudflare spend alerts; M6 deletion backlog (runbook in §8); ICO fee; OD13 credential steps; OD8e key type | neon-android; unowned files; ci.yml | G0 (production, read-only): dumps read back with equal counts; `migration list` recorded; PR0.3 tests pass; PR0.4's version id recorded as the rollback target; no working checkout is linked to production; the M6 record is dated, every request answered, refused or closed, and audit residue purged or its reason recorded. Six owner checks, each a yes or no in HOSTING.md: Pro active with its first daily backup listed; Workers Paid active; Spend Cap on and the OD2d alerts set; the ICO fee paid or an exemption recorded; the key type recorded, and moved if legacy; https://mythseal.com/privacy.html shows the complaints route and the ICO line | No schema change; no player-visible change beyond privacy.html |
| **1 Staging** | The §6.1a build sheet: `wrangler.staging.jsonc` and an owner-run `npm run deploy:staging` that refuses production names; the staging project in its own org with v1–v3 applied (V3 on, V2 off); its sender; the allowlist hook outside `supabase/migrations/`; `staging.mythseal.com`, public and noindexed (OD3c); agents on staging-only credentials (OD13b) | unowned files; owner | G1 (staging): from an agent session, `supabase projects list` and `wrangler whoami` reach neither the production project nor the Mythseal Workers; a non-allowlisted address cannot sign up; push (agent, `--db-url`), deploy (owner), real-mailbox sign-in, v1 restore, v3 upload, 409 conflict and flag-only rollback all pass; RELEASE-NEXT's B4 and C3 checker runs here; a deploy, play, roll back, roll forward rehearsal shows which save is visible; one restore is rehearsed and timed; zero fixture users left | Nothing in production |
| **2 Web v3 release** | RELEASE-NEXT B3–C3 (M3, M4) without its production checker steps; V2 off; split IP limiters and `PUBLIC_IP`; HSTS; personal-data-free observability; explicit flags; `/api/v1/health` with its own migration; `mythseal-watch` (no native probe yet); `CAP_OFF_BACKUP_WRITES`; the refresh margin; the restore screen offers legacy copies; the deploy helper's fence check, landed with M4 | neon-android; unowned files; app.mjs (notice) | G2 (production): `journeyVersions:[1,3]`; T0 manifest holds; the owner signs in with a real mailbox on the public origin and restores on a second physical device (never verified before, docs/ACCOUNTS.md:173-177); a write on a throttled network near the 15 s limit keeps the session; 24 h within §6.10's thresholds (5xx under 0.5%, account GET p95 under 1,000 ms) | No new account features |
| **3 Web deletion and step-up** | The OD15 DPIA first; M5a; proof-checked deletion RPC, Vault key and status route; step-up routes with the Worker's own codes and `mythseal-mailer`; AuthGuard as §5.5a (per-address, per-device, step-up and global budgets; intents; alarms; `MythsealOps`); `ERASURE_LIST` and tools/erasure-reapply.mjs; `ACCOUNT_SENSITIVE`; the §5.4a contract and its vectors; 旅程閣 delete UI; OD8a audit-log setting and purge; privacy.html rewrite | neon-android; unowned files; app.mjs (notice) | G3 (staging, then production): the RPC deletes on staging, or the OD5 fallback is used and resumes after a forced failure at each step; a raw JWT calling the RPC directly is refused; a lost 200 resolves through the status route; an old cookie gets 401 and refresh fails; the receipt holds no personal data; no audit-log residue on either path; AuthGuard tests, including a global-budget trip and a locked-out address that a known device can still use; an outsider calling GoTrue `/otp` for the player's address every 60 s does not stop step-up or deletion; with AuthGuard unreachable, code routes fail closed with `guard_unavailable` while backups keep working; the erasure list is re-applied to a restored staging project; in production the owner deletes an account on an owner-owned mailbox, its id is gone and every other T0 id remains | No native routes |
| **4 Web account controls** | M5b; session registry and list; sign-out scopes; per-session revoke; export; shelf; the new `mutate_journey_v3` body and replace RPC; ask-before-replace; writer labels; first-sign-in screen; `formatsWithData` and the `newer_format` check (§5.4) | as Phase 3 | G4 (staging, then production): two builds one format apart (format 4 faked on staging) show `newer_format` and write nothing; a revoked session fails at once (or at its next rotation on the fallback); export holds every namespace; a replace from another session shelves and a same-session backup does not; a chooser copy survives three later backups; a retried shelf put adds one row; a write through an older Worker still shelves; first-sign-in cases tested in Node and on two browsers; in production the owner's account goes through the chooser on two devices and the T0 manifest holds | No auto-sync |
| **5 Native channel, server only** | Carrier abstraction, `/api/native/v1/*`, CORS on every response, native request rules, sealing, refresh binding, `NATIVE_ENABLED`, `minClient`; a Simulator spike for the CSP, `navigator.locks`, `isSecureContext` and the bridge log at `capacitor://localhost` (§4.3) | neon-android; orchard-ios (spike) | G5 (staging): the §5.4a vectors pass on both carriers; cookies ignored on native routes and `Authorization` on web routes; an unknown origin gets no CORS; a cross-origin text/plain POST to `auth/otp` gets 403 and sends no email; every native response, 401 `cleared`, 409, 426 and 503 included, carries Allow-Origin and Expose-Headers; a tampered, expired or wrong-kid envelope gets 401 and `cleared`; a refresh without a binding signature is refused; rotation reseals; dropping a kid revokes; production `/api/v1/*` byte-identical apart from new routes; production ships with `NATIVE_ENABLED:"false"` | No app change. Can run in parallel with Phase 4 |
| **6 iOS v0.7.0 with accounts** | `MythsealSession` plugin, registered from SceneDelegate; `ios` build target; app.mjs gating replaced by the build-time accounts mode; transport; generated CSP; `NSFaceIDUsageDescription`; manifest UserDefaults reason and data types; App Privacy answers; Xcode Cloud workflows on `CI_WORKFLOW` with the internal-only staging archive under `com.mythseal.game.staging` (OD4c) and the Release origin guard; `ios.loggingBehavior: "none"`; review access (OD9); the age-rating answers (OD15); owner sets `NATIVE_ENABLED:"true"` | orchard-ios; unowned files; app.mjs (notice); owner | G6 (physical iPhone; staging TestFlight, then the Release candidate tested internally against production with the owner's account and promoted as the same build):<br>• first launch makes no request;<br>• `Capacitor.Plugins.MythsealSession` exists before the first account call;<br>• sign-in, upload, web↔iOS restore both ways, 409 review and a shelf restore all work;<br>• one session survives at least two token rotations (staging JWT expiry 5 min);<br>• a throttled network near the 15 s limit keeps the session;<br>• deletion works with Face ID, with Touch ID and with biometry locked out, and the code step-up still works while an outsider calls GoTrue `/otp` every 60 s;<br>• a signed-out phone keeps its known-device bucket;<br>• the staging and Release builds installed side by side keep separate journeys;<br>• no `ms1.` envelope in a Debug run's console;<br>• reinstall leaves no stale session;<br>• airplane mode does not affect play;<br>• a kid rotation forces only re-sign-in;<br>• the build tests for Info.plist, the manifest and the CSP pass, and the `native` dist, which Android and Steam ship until they join (OD16), holds no account files;<br>• an older build one format behind shows `newer_format`;<br>• the Resend tier covers AuthGuard's 1,200-a-day budget (§6.10), and the G2 thresholds hold | No SIWA, no entitlements, no AASA |
| **T Trading Post (v0.7.0)** | LG1–LG6 and LG9–LG11 (§5.6): a separate player key with pseudonymised history; a public player id; platform from the route; the client-reported battle route and the no-fee paths removed; a LOGIN role for `game_api`; the card-conservation audit; the hosting choice (Hyperdrive or a Node host); no other-player free text in store apps; ledger SQL re-timestamped into `supabase/migrations/` after LG1; the trading client in the `web` and `ios` targets, with no wallet UI; the App Review account (OD9) trades only with an owner-run counterparty, under a coin cap | neon-android (server, SQL, the gates); orchard-ios (store checklist, `ios` UI); app.mjs (notice) | G-T (staging, then production): the App Review account cannot trade with any account except the owner-run counterparty, or past its coin cap; deleting a player with listings, trades and coin history succeeds and leaves counterparties' history intact; a client-supplied platform or battle result changes nothing; coin and card conservation audits pass after the economy simulator's run; no auth UUID in any public response; store dists hold no wallet, SIWE or chain code; the owner trades between two owner accounts in production and the T0 manifest holds | No wallets, sealing or cash-out |
| **7 SIWA** (only with a third-party login) | §4.9: entitlement file, Services ID with domains and return URLs, both client IDs in Supabase, per-client token exchange and revoke, the web callback route class, server-to-server notifications, the revoke queue | as Phase 6, plus the privileged Worker | Relay delivery and the `/auth/revoke` 200 tested on a device; a forced revoke failure is retried from the queue; a consent-revoked notification unlinks; a login-CSRF test (a state started by an attacker and replayed in a victim's browser is refused); staging shows how automatic linking treats unverified emails | — |
| **8 Continuity** | Automatic fast-forward sync with the two fixes in §5.2 | unowned files; app.mjs | A case matrix covering daily rollover, undo, two tabs, open battle and an old device-backup restore | No merging |
| **Later** | Email change with double confirmation (R4); passkeys behind their gate (§3.2); Android and Steam accounts if not in v0.7.0 (OD16); wallets and sealing only after LG7, LG8 and an owner decision | — | Each with its own store forms and deletion | — |

## 10. Owner decisions

Each line is one checkable decision. "Now" means Phase 0.

| # | Decision | Recommendation | Why |
|---|---|---|---|
| OD1 | Production project: keep ref `puiuevggytoxyyearkcq` and rename it `mythseal-prod`, or a new project with players migrated | **Keep** | Real players' ids, sessions and backups stay as they are. A move risks them for no gain |
| OD2a | Supabase Pro for the Mythseal org, with the announced Nano→Micro step | **Approved by the owner, 2026-12-03:** now, before M1; the owner makes the upgrade | Daily backups and no pausing for real players; Nano is billed at the Micro price anyway |
| OD2b | Workers Paid ($5) | **Approved by the owner, 2026-12-03:** now; the owner makes the change | v3 validation CPU (22–121 ms) is above Free's 10 ms |
| OD2c | Resend: read the tier in M0; Pro ($20) if it is Free | **Decided by the owner, 2026-12-09: Resend Pro.** Recommended: **Pro before iOS v0.7.0 if Free.** With Pro and Workers Paid it reaches the approved $50 cap exactly | 100 mails a day would cap sign-ins and step-ups |
| OD2d | Spend cap and its alerts | **Approved by the owner, 2026-12-03: $50/month before VAT.** Spending more, for example paid staging on top of Resend Pro, needs the owner again. The §6.6 console settings; a monthly invoice reconciliation | Vendor caps cover only part of the spend (I5) |
| OD2e | PITR (~$100) | **Decided by the owner, 2026-12-09: not in T0; daily backups only.** Recommended: **Not yet** | Revisit at LG9 |
| OD3a | A staging project and `staging.mythseal.com` with its own Resend sender | **Yes** | Tests and TestFlight builds must not touch real players |
| OD3b | Where staging lives | **Decided by the owner, 2026-12-09: a separate Free org (staging to be transferred out of the Pro organisation).** Recommended: **A separate Free org ($0, with the keep-alive and unpause step); a Micro project in the Pro org (~$10) only if pausing disrupts testing, and with Resend Pro that needs a higher cap from the owner (OD2d)** | Keeps the spend under the cap |
| OD3c | Who can reach `staging.mythseal.com`: public, noindexed, or behind Cloudflare Access | **Public with `X-Robots-Tag: noindex`; sign-ups closed by the allowlist hook (§6.1a)** | Access would block the staging iOS build's API calls from `capacitor://localhost` |
| OD4a | iOS sequencing | **Decided by the owner, 2026-12-03:** v0.7.0, the first App Store release, ships accounts and the Trading Post (D5 superseded). Web deletion passes G3 in production before the iOS submission | Deletion is proven on the web first, without a fixed soak |
| OD4b | iOS version names | **Settled by OD4a:** the store shows the shared version, v0.7.0 | — |
| OD4c | Staging app id: a separate `com.mythseal.game.staging` with its own App Store Connect record, internal TestFlight only; or the same bundle id with a written "delete the app before switching builds" step and a G6 check | **Separate bundle id** | Both Xcode configurations build `com.mythseal.game` (ios/App/App.xcodeproj/project.pbxproj:317,339). With one id, a journey played against staging becomes the local journey the production build offers to back up into the real-player project (I6) |
| OD5 | Deletion fallback if the RPC cannot delete `auth.users` on hosted Supabase: an isolated deleter Worker holding the secret key; or no in-app deletion | **Approve conditionally** | Without it, Apple 5.1.1(v) cannot be met. It amends I7 for one route-less Worker only |
| OD6a | Mindicraft Limited as controller for web and app accounts | **Confirm** | privacy.html names it today |
| OD6b | ICO data protection fee | **The owner is handling it (2026-12-03).** G0 records it paid, or an exemption | A legal duty unless exempt; web accounts already process emails |
| OD6c | privacy.html complaints route and ICO line (PR0.4) | **Now** | The live notice lacks both (F23) |
| OD6d | The retention list in §6.9 | **Approve before Phase 3** | Erasure and disclosures depend on it |
| OD6e | Lawful basis: contract for accounts and backups, legitimate interests for security logs | **Approve** | — |
| OD6f | Counsel's read of privacy.html, the DUAA details, the App Privacy answers and the OD15 points on children | **Before Phase 3** | This document is not legal advice |
| OD7a | Emailed deletion requests, if any have arrived [unknown] | **Now: check the privacy inbox; answer each under the verified-request rule and the M6 runbook (§8), within one month** | A legal deadline, if any request exists |
| OD7b | Owner-run M3–M5b after staging | **Yes** | Each step is additive or guarded, and backed up first |
| OD7c | One-time purge of never-verified users over 30 days old (after M1) | **Yes** | They hold nothing but an unconfirmed address |
| OD7d | A scheduled purge of users who never confirmed, never signed in, are over 30 days old and have no backup rows, logging counts only | **Not now; the owner's call** | It would reverse the "never an unattended job" rule |
| OD8a | Stop writing Auth audit logs to the project database, and purge the stored rows once (rehearsed on staging) | **Yes, before Phase 3** | Those rows keep emails after deletion |
| OD8b | Secure email change on; secure password change on | **Yes** | Direct GoTrue calls bypass the Worker's step-up (R4) |
| OD8c | JWT expiry 3600; anonymous sign-in off; manual linking off until Phase 7; read everything back | **Confirm** | Local config is not the hosted state |
| OD8d | Custom-SMTP send rate | **Raise to 200/h before iOS v0.7.0, above AuthGuard's sign-in share (§6.10)** | 30/h would cap sign-ins at launch |
| OD8e | If the key is a legacy anon JWT, move to a new-style publishable key | **Yes, now** | It can then be rotated without signing everyone out |
| OD9 | App Review access: (a) a reviewer mailbox on a provider with no new-device or captcha challenge, tested from an outside network before each submission, with step-by-step notes, exempt from AuthGuard's daily cap, lockouts and global trip (60 s limit kept), alerting on each use; (b) a fixed code for one review address, matched by HMAC and compared in constant time, then `signInWithPassword` with a password set on that account only, all held as Worker secrets, with a test that no other address can take this path and the account re-created and code rotated before every submission; (c) no account-gated review, not viable because deletion must be reviewable | **Decided by the owner, 2026-12-03:** (b) for the v0.7.0 submission, with (a) as the fallback | This app already drew a 2.1 "Information Needed" on 0.6.0, and the reviewer must now test deletion and trading, so sign-in must not depend on a third-party mailbox accepting a new device. (b) is the common vendor-documented route. It needs re-creating after every deletion, and the review account trades only with an owner-run counterparty under a coin cap, so a leaked code moves no player's value |
| OD10 | Apple console, Phase 7 only: SIWA, a Services ID with domains and return URLs, a `.p8` key, relay registration; Mindicraft Limited stays the Apple team | **Defer until a third-party login is planned** | 4.8 does not require it for email-only login; SIWA ids are team-scoped [external] |
| OD11 | Governance: does the agent-written charter bind this work? May the iOS binary ship the account client? | **Decided by the owner, 2026-12-03:** "your design owns auth", and v0.7.0 ships accounts and the Trading Post. The pods' write zones still organise the build (§9) | The firewall keeps server, contract and wallet code out |
| OD12 | Supabase's per-IP limits, which may see one IP for all players: (a) forward player IPs with `Sb-Forwarded-For` through a route-less secret-key relay Worker (enabled per project) [external]; (b) accept shared buckets and set the limits from §6.10's load | **(b): verify 30 → 60 per 5 min, sign-in 30 and token 150 kept, each value recorded; (a) if Supabase 429s appear** | (a) puts a secret key on every auth call's path; raising limits widens the bucket a key holder could use |
| OD13 | Production credentials on the owner's machine (§6.1, four steps) | **Approved by the owner, 2026-12-03:** now; the owner runs the four steps | Today a working checkout is linked to the real-player database (F22) |
| OD13b | Which credentials agents may hold: (a) staging Postgres only, by `--db-url` with staging's own password, never `supabase login` or `wrangler login`, with the owner running every deploy and logging both CLIs out after each session; (b) also a Supabase user that belongs only to the staging org, or a separate Cloudflare account for staging on `workers.dev`, so agents can deploy staging | **Decided by the owner, 2026-12-03: (a)**, in place before Phase 1. (b) would be a new owner decision, raised only if owner-run deploys slow the G-gates. On 2026-12-04 the owner approved two agent acts outside (a): a production deploy and the creation of the staging project with the owner's Supabase login (header note) | Any login that reaches the Mythseal Cloudflare account deploys all three Workers (tools/deploy.mjs:72-77), and agents on this Mac run as the owner's user (§6.1) |
| OD14 | Turnstile or Supabase CAPTCHA | **Not now** | Each needs a client widget and a CSP change |
| OD15 | Children and age: a DPIA; a minimum self-declared age, or accounts open to children under high-privacy defaults; privacy.html for young players; the App Store age-rating answers | **Decided by the owner, 2026-12-09, as recommended:** **A short DPIA before Phase 3; no age question, high-privacy defaults; a young players' section in privacy.html; age rating re-checked in Phase 6; counsel under OD6f** | The ICO's code covers services likely to be used by under-18s and expects a DPIA [external, not re-fetched] (§6.9). Only sealing has an age gate (LG8) |
| OD16 | Android and Steam in v0.7.0: accounts and the Trading Post on all four platforms, or web and iOS first | **Decided by the owner, 2026-12-03:** web and iOS are required for v0.7.0. Android and Steam ship them in v0.7.0 only if their builds pass the same gates (G6 on their own devices, deletion, store forms) by the release cut; otherwise their v0.7.0 stays offline and they follow in 0.7.x | The owner asked for iOS and web first; one late platform should not hold the release |

**Decided here, not by the owner:** carriers and envelope; limiter values; the Worker's own step-up codes; AuthGuard's layout and the KV erasure list; route contracts and error codes; schema shapes; v2 off in production; shelving only across sessions; phase order; pod mapping; HSTS; merging the v0.5.2 branch; forward-only fixes after M4; Android and Steam joining through the same native door (when they join is the owner's decision, OD16).

## 11. Risks, unknowns and corrections

### 11.1 Top risks

| Risk | Impact | Mitigation |
|---|---|---|
| An accidental `db push` from a checkout linked to production | ledger tables reach players, or untested migrations skip staging | PR0.2 quarantine; OD13 unlink; OD13b: no agent holds a CLI login; the CLI wrapper; exact dry-run list |
| v3 ordering: flag before migration gives 503; deploy without the flag silently stops uploads for v5 players | lost backups | M3 before M4; explicit flags; G1 rehearsal |
| The hosted function owner cannot delete `auth.users` or read Vault [unknown] | no compliant in-app deletion | staging test in Phase 3; OD5 fallback, ordered and resumable |
| Real players stay on Free until the owner's Pro upgrade (OD2a, approved 2026-12-03, not yet made) (no backups, pausing after 7 quiet days [external]) | data loss | Phase 0 first; the dump before any change |
| A raw JWT, or the publishable key, in an attacker's hands | direct PostgREST and GoTrue calls bypass the Worker's checks | the deletion proof in SQL (I11); secure email and password change (R4); per-IP limits raised only to need; key rotation runbook |
| A stolen web session inside the recent-login window sets a password | a lasting second login | OD8b; a staging test of the window; password sign-in stays on, because the App Review account signs in with a password (OD9 b) |
| A restore brings erased accounts back | an erasure undone | the 10-day erasure list, re-applied after any restore |
| Sign-ups fill the 8 GB disk | read-only project, Auth included | per-account budget; 1 MiB for new accounts; disk alert; `CAP_OFF_BACKUP_WRITES`; the global send budget |
| App Review cannot sign in with an email code, or finds deletion difficult | rejection of v0.7.0 | OD9; Apple explicitly allows a code step-up; an `ios` target with no dormant code (2.5.19, docs/IOS-FIRST-FLIGHT.md:140-148) |
| Envelope read by script in the WebView | session theft | generated CSP with `base-uri` and `form-action`; device codes, never free text; the refresh binding limits a stolen envelope to 1 h; kid kill plus session deletion; deletion needs device presence |
| Supabase sees one IP for all players | project-wide 429s at busy times | AuthGuard first; OD12; alert on 429s |
| Per-address lockouts are re-triggered daily against a victim; or GoTrue `/otp` is called directly every 60 s to void the victim's sign-in codes [unknown] | a renewable lockout of sign-in from new devices | known-device and step-up buckets; lockouts end the code window only; alerts on repeated lockouts. The direct-call variant bypasses the Worker: signed-in devices, step-up and deletion are unaffected (§4.7), and it is bounded only by Supabase's 60 s and per-IP limits. Supabase CAPTCHA (OD14) is the lever if it is seen |
| Code mail throughput: 30/h on custom SMTP, 100 a day on Resend Free [external] | sign-in blocked at the iOS launch | OD8d; OD2c; the global budget; a G6 quota check |
| Big jump from live v0.5.2 to main (20 files to 134, unapplied migrations) | release faults; a rollback is not save-neutral | PR0.1 lineage; staging rehearsal; fix forward after M4 |

### 11.2 Unknowns and not verified
- **Hosted Supabase settings and migration list (F19):** read back in M0.
- **Supabase behaviours to test on staging:** a definer function deleting from `auth.users`, `auth.sessions` and `auth.audit_log_entries` and reading Vault; audit-log residue after both deletion paths; the supabase-js `signOut` scopes; automatic linking with unverified emails; the `session_id` claim; pg_cron on the plan; secure password change's recent window; how supabase-js 2.116.0 reports `session_not_found`; whether a new email code voids the previous one; the Before User Created hook's grant and reply shape.
- **Plans and vendors:** the free-project count for staging and whether the keep-alive counts as activity; the current Workers plan; whether a Cloudflare token can be limited to one Worker; the Resend tier, Pro's monthly quota, log retention, bounce webhooks and domain-limited sending keys; every §6.10 planning value, until M0 and the owner replace it; whether supabase.co sits behind Cloudflare; a Cloudflare notification for the 5xx rate; the `send_email` binding to an owner address.
- **iOS facts to test on a device or in the Simulator:** CORS on actual responses with `Expose-Headers` from `capacitor://localhost`; CSP `'self'` under Capacitor; `navigator.locks`, `isSecureContext` and what a debug build's bridge log prints; whether Keychain items survive app deletion; both Secure Enclave keys without a passcode; registering an in-target plugin from SceneDelegate in Capacitor 8.5.3; whether Supabase passkeys accept native assertions.
- **Apple:** the `Origin` of the form_post callback. **The installed base** beyond internal TestFlight; **Electron's Origin header** and Android behaviour (deferred platforms).

### 11.3 Corrections to the proposals
- **Citations and Apple.** The fetchImpl citation is account-client.mjs:57, not :59; the firewall test starts at tests/collectible-ledger.test.mjs:557, not :561. "Apple says deletion must not require an email or support flow" is wrong: that rule is about sending players to customer service, and Apple's page explicitly allows identity checks such as an emailed code, unless they make deletion unnecessarily difficult [external].
- **The proposals' errors.** The OTP bound "about 50 attempts per code, 5×10⁻⁵" ignored that codes can be re-issued every 60 s and that bindings count per location; AuthGuard replaces it. "OPTIONS returns 405 today" holds only for known paths: unknown paths get 404 first (server/account-api.mjs:120). Design C's `register_session(p_platform …)` let a client choose a platform that fed capabilities (here it is display-only, I9), its `core` RPCs were uncallable because USAGE on the schema was revoked, and its "JWT `iat` ≤ 300 s" re-authentication test fails because a refresh also issues a fresh `iat`. Design B's silent fast-forward of an old device backup is wrong: the daily rollover changes the fingerprint (§5.2). Moving the ledger files needs a CI edit (tools/test-backup-sql.sh:51), and none of the proposals noticed that staging cannot send real codes on default SMTP (§6.1).
- **This document's first draft** was corrected by the independent review on these main points: tokens are confined, not secret, so step-up is checked in SQL (§4.1); CORS headers belong on every native response; v2 stays off and the rollback check is `[1]`; the shelf is time-based and shelves only across sessions; rollback after M4 is forward-only; checks tolerate live traffic; deletion is idempotent and survives restores; Phase 0 carries the deletion backlog, the ICO fee and the complaints lines; costs include Resend and staging honestly. A completeness review then added: agents' staging-only credentials (OD13b); the Phase 1 build sheet (§6.1a); the M6 runbook and G0's owner checks; step-up codes the Worker issues itself, since direct GoTrue calls could void GoTrue's; route contracts and signed formats (§5.4a); AuthGuard's layout and a KV erasure list the owner can re-apply (§5.5a); sizing and gate thresholds (§6.10); a separate staging app id (OD4c); children and age (OD15); the format-skew rule; and a health route the anon key can actually call.

## 12. Sources

**Repo** (origin/main 34993ed, read 2026-12-03): server/account-api.mjs, server/README.md, server/ledger-api.mjs, server/ledger-postgres.mjs, server/market-postgres.mjs, server/collectible-protocol.mjs, server/authoritative-ledger.mjs; account-client.mjs, account-ui.mjs, account-offline.mjs, cloud-save.mjs, native-shell.mjs, platform.mjs, profile-store.mjs, progression.mjs, app.mjs, styles.css; tools/build.mjs, tools/deploy.mjs, tools/verify-hosting.mjs, tools/live-account-check.mjs, tools/test-backup-sql.sh, tools/test-ledger-sql.sh; wrangler.jsonc, wrangler.www.jsonc, hosting/_headers, hosting/wrangler.preview.jsonc, hosting/public-assets.json, capacitor.config.json; ios/App/App/{PrivacyInfo.xcprivacy, Info.plist, SceneDelegate.swift}, ios/App/ci_scripts/ci_post_clone.sh, android/app/src/main/AndroidManifest.xml, desktop/src/protocol.mjs, desktop/src/main.mjs; supabase/config.toml, supabase/README.md, supabase/migrations/*, .github/workflows/ci.yml; tests/native-build.test.mjs, tests/collectible-ledger.test.mjs; privacy.html, package.json; docs/ACCOUNTS.md, docs/HOSTING.md, docs/HANDOVER.md, docs/CONNECTIONS.md, docs/RELEASE-NEXT.md, docs/BACKEND-STACK.md, docs/IOS-FIRST-FLIGHT.md, docs/MOBILE-FIELD-NOTES.md, docs/TRADING-ROUTE-2026-10.md, docs/CROSS-PLATFORM-TRADING.md, docs/STUDIO-GOVERNANCE.md, docs/ANDROID-RELEASE.md, docs/LOCAL-COMMANDS.md; ios/App/App.xcodeproj/project.pbxproj. **Measured** (Node 26, 2026-12-03): the fresh-snapshot and per-card sizes in §5.3.

**Live checks** (plain GET/HEAD, generic User-Agent, 2026-12-03): https://mythseal.com/release.json; /api/v1/account, /api/v2/journey, /api/v1/journey, /api/v1/ledger/*; /privacy.html; /.well-known/apple-app-site-association; https://www.mythseal.com/ and http://mythseal.com/.

**External** (fetched by the research and review lanes on 2026-12-03; not re-fetched for this document):
- Apple: https://developer.apple.com/app-store/review/guidelines/ (updated 16 Oct 2026) · https://developer.apple.com/support/offering-account-deletion-in-your-app/ · https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple · https://developer.apple.com/documentation/technotes/tn3159-migrating-sign-in-with-apple-users-for-an-app-transfer · https://developer.apple.com/documentation/authenticationservices/supporting-passkeys · https://developer.apple.com/documentation/xcode/supporting-associated-domains · https://developer.apple.com/help/account/capabilities/configure-private-email-relay-service · https://developer.apple.com/documentation/bundleresources/information-property-list/nsfaceidusagedescription · https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api · https://developer.apple.com/documentation/signinwithapplerestapi/request-an-authorization-to-the-sign-in-with-apple-server · https://developer.apple.com/forums/thread/121760 · https://developer.apple.com/help/app-store-connect/reference/app-review-information
- Supabase: https://supabase.com/pricing · https://supabase.com/docs/guides/platform/backups · https://supabase.com/docs/guides/platform/regions · https://supabase.com/docs/guides/platform/compute-and-disk · https://supabase.com/docs/guides/platform/cost-control · https://supabase.com/docs/guides/platform/billing-on-supabase · https://supabase.com/docs/guides/platform/database-size · https://supabase.com/docs/guides/api/api-keys · https://supabase.com/docs/guides/auth/sessions · https://supabase.com/docs/guides/auth/rate-limits · https://supabase.com/docs/guides/auth/auth-smtp · https://supabase.com/docs/guides/auth/auth-identity-linking · https://supabase.com/docs/guides/auth/auth-anonymous · https://supabase.com/docs/guides/auth/auth-captcha · https://supabase.com/docs/guides/auth/audit-logs · https://supabase.com/docs/guides/auth/passkeys · https://supabase.com/changelog/46458-passkeys-for-supabase-auth-beta · https://supabase.com/docs/guides/auth/social-login/auth-apple · https://supabase.com/docs/guides/auth/managing-user-data · https://supabase.com/docs/guides/auth/auth-hooks · https://supabase.com/legal/dpa · https://supabase.com/legal/privacy-resources/data-residency-and-transfers-faq
- Cloudflare: https://developers.cloudflare.com/workers/platform/pricing/ · https://developers.cloudflare.com/workers/platform/limits/ · https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/ · https://developers.cloudflare.com/durable-objects/platform/pricing/ · https://developers.cloudflare.com/workers/configuration/routing/custom-domains/ · https://developers.cloudflare.com/fundamentals/reference/http-headers/ · https://developers.cloudflare.com/billing/manage/budget-alerts/ · https://developers.cloudflare.com/billing/manage/spend-management/ · https://developers.cloudflare.com/hyperdrive/concepts/connection-pooling/ · https://www.cloudflare.com/cloudflare-customer-dpa/
- UK regulator and law: https://ico.org.uk/for-organisations/data-protection-fee/ · https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/individual-rights/individual-rights/right-to-erasure/ · https://ico.org.uk/for-organisations/report-a-breach/ · https://ico.org.uk/about-the-ico/media-centre/news-and-blogs/2026/06/new-data-protection-complaints-law-now-in-force/ · https://www.legislation.gov.uk/ukpga/2025/18/section/103 · https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/childrens-information/childrens-code-guidance-and-resources/age-appropriate-design-a-code-of-practice-for-online-services/services-covered-by-this-code/ (cited from docs/TRADING-ROUTE-2026-10.md:347; not fetched by any lane)
- Others: https://fetch.spec.whatwg.org/#http-cors-protocol · https://www.w3.org/TR/webauthn-3/#rp-id · https://resend.com/pricing · https://resend.com/docs/knowledge-base/resend-sending-limits · https://resend.com/legal/dpa · https://capacitorjs.com/docs/ios/custom-code · https://capacitorjs.com/docs/apis/cookies · https://capacitorjs.com/docs/apis/http · https://capacitorjs.com/docs/config · https://partner.steamgames.com/doc/webapi/ISteamUserAuth
