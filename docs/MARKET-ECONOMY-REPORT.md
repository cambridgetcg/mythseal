# Mythseal 90-Day Cross-Platform P2P Economy & Anti-Wash Report

> **Reproducible command:** `node tools/simulate-market-economy.mjs` (unit-tested in `tests/market-economy-sim.test.mjs`)  
> **Engine under test:** Real `CrossPlatformMarket` (`market-core.mjs`), mirrored transactionally in PostgreSQL 17 (`server/market-postgres.mjs`)  
> **Seed & Cohort:** `seed = 20261202`, `players = 80` across `iOS / Web / Android / Steam`, `days = 90`, including an 8-account (4-pair) coordinated 5× wash-trading ring.

---

## 1. Earned-Coin Sink Comparison (`0%` vs `5%` vs `8%`)

Every simulated trade runs through the full production state machine: Fixed-Price Stalls, 0%-fee Direct Barter swaps, Cross-Platform Friend Trade Codes (`MS-XXXX-XXXX`), Escrowed Want Orders, 24h post-trade re-list cooldowns, symmetric 72h reciprocal wash quarantine, and automatic escrow expiry sweeps.

| Sink Fee | Total Trades | Cross-Platform Share | 0%-Fee Pure Barter Share | Coin Volume | Coins Burned | Burn / Minted | Day-90 Honest Avg Coins | Honest Gini | Wash Legs Quarantined | Coin & Card Conservation |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|:---:|
| **0%** | 1,115 | 74.1% | 22.7% | 888,407 | 0 | 0.0% | 6,093 | 0.141 | 188 | **PASS (100%)** |
| **5% (Default)** | 1,244 | 76.4% | 33.9% | 892,807 | 44,299 | 8.6% | 5,999 | 0.142 | 200 | **PASS (100%)** |
| **8%** | 1,352 | 76.3% | 38.3% | 868,473 | 69,122 | 13.0% | 5,978 | 0.138 | 194 | **PASS (100%)** |

### Breakdown by Trading Primitive (Day 1 → Day 90)

| Sink Fee | Fixed Stalls | Direct Barters | Escrowed Wants | Friend Codes (`MS-XXXX-XXXX`) | Day-30 Burned | Day-60 Burned | Day-90 Burned |
|---:|---:|---:|---:|---:|---:|---:|---:|
| **0%** | 798 | 156 | 45 | 116 | 0 | 0 | 0 |
| **5% (Default)** | 749 | 231 | 41 | 223 | 12,978 | 28,247 | 44,299 |
| **8%** | 751 | 291 | 43 | 267 | 20,567 | 44,114 | 69,122 |

### Recommendation: Keep **`5%` (`500 bps`)** Burned Coin Sink + **`0%`** Pure Barter / Friend-Code Swaps
1. **Peak healthy coin liquidity without runaway faucet inflation:** `5%` keeps the highest gross coin volume (`892,807`) while draining `8.6%` of all minted earned coins (`44,299` coins burned over 90 days) and keeping wealth distribution flat (`Gini = 0.142`).
2. **Natural organic shift to zero-fee social swaps:** Raising coin sink from `0%` to `5%` lifts zero-fee pure card-for-card swaps from `22.7%` to `33.9%` (`231` direct barters + `223` `MS-XXXX-XXXX` friend codes), making Trading Post feel distinctly social rather than a pure auction spreadsheet — without squeezing stall coin volume the way `8%` does (`868,473`).
3. **True cross-platform liquidity:** Over **76%** of settled trades cross platform boundaries (`web -> ios`, `android -> steam`, `ios -> steam`, etc.) with zero duplicate card copies and zero lost escrow across all 90 days.

---

## 2. Adversarial Wash-Trade Stress Finding & Fix

### Real Bug Caught by the Simulator Before Launch
During initial simulation runs, the 4-pair wash ring ping-ponged `wukong (aa)` and `liuer (ink)` every 48 hours at `5×` fair value (clearing the 24h re-list cooldown while landing inside the 72h reciprocal window).
- Under a **one-sided** wash flag (`wash_flag = true` only on the return leg `B -> A`), the **Day-1 opening leg** (`A -> B` at ~`3,500` coins) stayed unflagged and polluted the reference median (`wukong aa` drifted to `2,557`; `liuer ink` drifted to `1,897`), choking honest trade volume down to 4–8 trades.
- **Architectural Fix (Symmetric 72h Pair Quarantine — Zero Append-Only Mutation):** Both `CrossPlatformMarket.getReferenceBand()` (`market-core.mjs`, O(1)-amortized via `_pairTradeTimes`) and `PostgresMarketEngine.getReferenceBand()` (`server/market-postgres.mjs`, SQL `PERCENTILE_CONT(0.5)` + `NOT EXISTS` ±72h reciprocal subquery) now quarantine **both** the opening leg and return leg of any `A <-> B` reciprocal cycle within 72 hours, without mutating append-only `game_ledger.market_trade_history` rows.

### Post-Fix Wash-Trade Reference Guide Defense (`5%` Sink Scenario)

| Target Card | Treatment | Honest Trades | Wash Legs Quarantined | Honest Reference Median | Naive Unfiltered Median | Price Inflation Blocked |
|---|---|---:|---:|---:|---:|---:|
| `wukong` | `aa` (Alt-Art) | 16 | 91 | **604** | 3,510 | **+481.1%** |
| `liuer` | `ink` (Ink-Wash) | 21 | 90 | **796** | 4,710 | **+491.7%** |

Eliminating first-leg leakage cut reference median distortion to zero and **doubled–quintupled honest market liquidity** on targeted collectible printings (`8 -> 16` on `wukong aa`, `4 -> 21` on `liuer ink`).

---

## 3. PostgreSQL 17 Multi-Connection Concurrency Guarantees

Verified on every PR via `tools/test-ledger-sql.sh` -> `tools/verify-market-postgres.mjs` under least-privilege `SET LOCAL ROLE game_api`:
- **Total Deadlock-Free Lock Order:** `trade_listings -> barter_offers -> friend_trade_codes -> want_orders -> card_assets(sorted) -> accounts(sorted)`.
- **Buy Now vs Accept Barter Race (`Promise.allSettled` on same listing):** Strictly 1 winner, 1 `409 LISTING_NOT_OPEN`, competing barter cards & coin sweeteners atomically refunded.
- **Dual Friend Code Redeem Race (`MS-XXXX-XXXX`):** Strictly 1 winner (`0%` fee), 1 `409 CODE_NOT_OPEN`.
- **Dual Want Order Fill Race:** Strictly 1 winner (`5%` burned sink), 1 `409 WANT_NOT_OPEN`.
- **Expiry Sweep (`sweepExpired`):** Atomically restores 100% of expired listing/barter/code/want escrows with matching `currency_entries` rows (`SUM(accounts.coins) === SUM(currency_entries.delta)`).
