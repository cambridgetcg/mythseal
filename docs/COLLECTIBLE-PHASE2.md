# Phase 2 · T0 Postgres Authoritative Ledger, Web API & Base Sepolia Planner

Status: `retired · 2026-12-10` (originally `2026-12-01`; collectible issuance is a retired delivery objective per [AGENTS.md](../AGENTS.md) and [GAME-DESIGN-V070.md](GAME-DESIGN-V070.md) OW6). The owner's 2026-12-26 for-profit decision ([ROADMAP](../ROADMAP.md#freely-chosen-game-direction)) did not say whether collectible issuance returns, so this status stays until he decides. The T0 Trading Post Postgres layer evolved separately under [PHASE-T-HOSTING-AND-GATES.md](PHASE-T-HOSTING-AND-GATES.md) (SQL quarantined in `supabase/ledger-migrations/`, not `supabase/migrations/`); all wallet and sealing HTTP routes (`/api/v1/ledger/wallet/challenge`, `/wallet/link`, `/seal`) are off by default and answer `503 WALLET_SEAL_DISABLED` unless `WALLET_SEAL_ENABLED="true"` (PR #102, C17), and server match routes stay off behind `SERVER_MATCHES_ENABLED` (PR #102, Decision 3 (b)). **Zero live mainnet/testnet broadcast, zero store-bundle exposure.**

Builds directly on [COLLECTIBLE-PHASE1.md](COLLECTIBLE-PHASE1.md) (PR #40, `4703cdb`) to make **T0 off-chain player trading**, **authoritative server battles**, and **SIWE/Seal outbox persistence** production-ready in PostgreSQL while keeping **iOS, Android, and Steam** store binaries strictly offline and untouched.

## Delivered Components

| Component | Path | Responsibility |
| --- | --- | --- |
| Postgres migration (`game_ledger` + `game_api`) | [`supabase/ledger-migrations/20261201220000_authoritative_ledger_v1.sql`](../supabase/ledger-migrations/20261201220000_authoritative_ledger_v1.sql) | Private `game_ledger` schema revoked from `public`, `anon`, and `authenticated`; least-privilege `game_api` role (append-only `select, insert` on `command_receipts`, `growth_events`, `currency_entries`; zero access to `private_backup.*`); DB-level constraints rejecting local `card-000001` UIDs, self-trades, duplicate open listings, concurrent match double-booking, double seals, and edition cap overflows. |
| SQL privilege-wall & constraint suite | [`supabase/tests/authoritative_ledger_v1.sql`](../supabase/tests/authoritative_ledger_v1.sql) | Proves `anon`/`authenticated` cannot touch any `game_ledger.*` table, `game_api` cannot mutate append-only ledgers or read `private_backup`, and all check/unique constraints fail closed. |
| Real Postgres `pg` repository | [`server/ledger-postgres.mjs`](../server/ledger-postgres.mjs) | Single-transaction `BEGIN`/`COMMIT` command authority with `SET LOCAL ROLE game_api`, canonical UUID lock ordering (deadlock-free P2P trades), advisory-locked idempotency receipts, `engine.mjs` battles, SIWE wallet linking, and `FOR UPDATE` edition cap reservations. |
| Multi-connection Postgres race runner | [`tools/test-ledger-sql.sh`](../tools/test-ledger-sql.sh), [`tools/verify-ledger-postgres.mjs`](../tools/verify-ledger-postgres.mjs) | Runs the privilege-wall SQL suite plus real parallel Postgres connections racing (a) two buyers on the same P2P trade listing and (b) two players on a `cap = 1` edition seal. Wired into CI (`Prototype checks`, Postgres 17). |
| Web-only `/api/v1/ledger/*` HTTP boundary | [`server/ledger-api.mjs`](../server/ledger-api.mjs), [`tests/ledger-api.test.mjs`](../tests/ledger-api.test.mjs) | Opt-in (`LEDGER_ENABLED=true`), same-origin CSRF checks, verified session actor (rejects body `actorId`/`playerId`/`winner`/offline saves), `Idempotency-Key` enforcement, excluded from `dist/` native store bundles. |
| Base Sepolia dry-run deployment planner | [`contracts/script/DeployMythsealCardsV1.s.sol`](../contracts/script/DeployMythsealCardsV1.s.sol), [`tools/deploy-sepolia-plan.mjs`](../tools/deploy-sepolia-plan.mjs) | Refuses mainnet (`8453`) unconditionally, enforces distinct `admin`/`guardian`/`issuer`/`publisher` addresses, emits exact Base Sepolia (`84532`) constructor plan and `forge script` command template without touching private keys. |

## Verification Commands

```sh
npm test                                  # Unit + HTTP API + Sepolia planner + store-isolation tests
npm run test:contracts                    # Forge MythsealCardsV1 unit/fuzz + DeployMythsealCardsV1 compile
TEST_DATABASE_URL=postgres://postgres:<pw>@127.0.0.1:5432/mythseal_test bash tools/test-backup-sql.sh
TEST_DATABASE_URL=postgres://postgres:<pw>@127.0.0.1:5432/mythseal_test bash tools/test-ledger-sql.sh
```
