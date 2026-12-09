# Mythseal 90-Day Cross-Platform P2P Economy & Anti-Wash Report

> **Reproducible command:** `node tools/simulate-market-economy.mjs` (prints §0 first, then §1–§2; `--json` for raw numbers; unit-tested in `tests/market-economy-sim.test.mjs`)  
> **Engine under test:** Real `CrossPlatformMarket` (`market-core.mjs`), mirrored transactionally in PostgreSQL 17 (`server/market-postgres.mjs`)

---

## 0. 2026-12-09 rerun: the daily claim as the only supply (Decisions 4 and 18)

**Why rerun.** The owner chose a small capped daily claim of coins and one card (Decision 4 (c), 2026-12-09) and confirmed the coded fee and limits provisionally, pending this rerun (Decision 18 (a)). The 2026-12-02 model in §1–§2 assumed 280 starting coins, 3 tradable cards, a 35–105-coin daily battle faucet and 22% daily card drops; none of those exist in the server code (C15), so its numbers do not describe the economy that would launch.

**What the rerun models** (`runDailyClaimSimulation`, seed `20261209`, 80 players, 90 days, run on 2026-12-09 with Node 26 from `main` 93a8ab3 plus this branch):
- Every account starts with 0 coins and the 8-card starter roster in its active deck, which no trade may touch (as on the server).
- The only faucet is the daily claim, through the real `CrossPlatformMarket.claimDaily`. 70% of players are active on a given day; 20% of players join on day 30.
- The coded rules apply to every trade: 24 h account age (Decision 3 (b)), 5% fee burned on coin trades, prices 20–100,000, 24 h re-list cooldown, 72 h reciprocal wash window.
- Players list duplicates, buy pool cards they lack at up to 1.25× the reference price, swap duplicates by barter and friend code (0% fee), and post a want order every third day. A 2-pair wash ring ping-pongs a claimed card at 5× reference, paying only from claims.
- A **sybil farm** of 6 accounts claims every day and passes its coins to one main account: the main lists a junk card at the farm account's whole balance, the farm buys it, and after the 24 h cooldown sells it back at the 20-coin floor.

**Limits of the model.** Agent behaviour is invented and untested against players; there is no demand for cards beyond collecting each pool character once; online matches, packs and upgrades are absent (they are off or undecided); 90 days only. Treat the numbers as relative comparisons, not forecasts.

### 0.1 Claim size at the coded 5% fee (pool: all 39 characters)

| Claim | Trades (stall/barter/want/code) | Burned / minted | Honest avg coins, day 90 | Gini | Honest stall sales, months 1/2/3 | Median honest price | Claims per median card | Honest sales at the 20-coin floor | Pool cards held, day-0 / day-30 joiners | Median days to first trade, day-0 / day-30 joiners | Farm coins moved | Farm main vs honest avg |
|---:|---|---:|---:|---:|---|---:|---:|---:|---|---|---:|---:|
| 10 | 1,713 (1,424/4/19/266) | 2,091 / 57,410 (3.6%) | 589 | 0.180 | 97 / 128 / 97 | 22 | 2.2 | **27.3%** | 38.4 / 34.7 | 14 / 17 | 14,957 | 9.0× |
| **20 (chosen)** | 1,712 (1,415/3/21/273) | 2,425 / 115,420 (2.1%) | 1,189 | 0.124 | 81 / 130 / 100 | 32 | 1.6 | 0% | 38.5 / 34.7 | 15 / 12 | 20,376 | 9.7× |
| 30 | 1,716 (1,412/2/18/284) | 3,746 / 173,100 (2.2%) | 1,782 | 0.127 | 81 / 132 / 95 | 48 | 1.6 | 0% | 38.5 / 34.6 | 15 / 13 | 25,776 | 9.7× |
| 50 | 1,710 (1,414/3/20/273) | 5,853 / 288,400 (2.0%) | 2,968 | 0.125 | 81 / 130 / 99 | 79 | 1.6 | 0% | 38.5 / 34.4 | 15 / 12 | 36,576 | 9.9× |

Stall counts include the farm's and the wash ring's trades; "honest" columns exclude them.

### 0.2 Fee at the chosen claim (20 coins)

| Fee | Burned / minted | Honest avg coins, day 90 | Median honest price | Farm coins moved | Farm main vs honest avg |
|---:|---:|---:|---:|---:|---:|
| 0% | 0 / 115,420 (0%) | 1,195 | 32 | 20,880 | 10.5× |
| **5% (coded)** | 2,425 / 115,420 (2.1%) | 1,189 | 32 | 20,376 | 9.7× |
| 8% | 4,425 / 115,420 (3.8%) | 1,184 | 32 | 20,376 | 8.9× |

Trades, prices, collection progress and first-trade times are identical across the three fees in this model.

### 0.3 Pool, and controls

| Scenario | Trades (stall/barter/want/code) | Burned / minted | Honest stall sales, months 1/2/3 | Median honest price | Pool cards held, day-0 / day-30 joiners | Median days to first trade, day-0 / day-30 joiners |
|---|---|---:|---|---:|---|---|
| **All 39 characters (chosen)** | 1,712 (1,415/3/21/273) | 2.1% | 81 / 130 / 100 | 32 | 38.5 / 34.7 (of 39) | 15 / 12 |
| 17 commons only | 1,388 (1,317/6/5/60) | 2.0% | 120 / 92 / **1** | 33 | 17 / 16.8 (of 17) | 11 / 3 |
| No sybil farm | 695 (389/0/20/286) | 1.4% | 77 / 126 / 96 | 33 | 38.5 / 35.3 | 15 / 14 |
| Second seed (7) | 1,727 (1,427/1/19/280) | 1.8% | 97 / 128 / 98 | 31 | 38.5 / 34.3 | 14 / 15 |

Every run passed the coin and card conservation audit, with no duplicate escrow.

### 0.4 Chosen claim (PROVISIONAL, for the owner to confirm)

**20 coins and one base-printing copy of one of the 39 characters, each equally likely, once per UTC day per account.** The values live in `DAILY_CLAIM_COINS` and `DAILY_CLAIM_CARD_POOL` (`market-core.mjs`) and in `game_ledger.daily_claim_coins()` / `daily_claim_pool()` (`supabase/ledger-migrations/20261209230000_trading_rules_v070.sql`); the database refuses a claim that differs, and a test keeps the two equal. An agent chose them; the owner has not confirmed them.
- **20 coins** is the smallest claim that keeps the 20-coin listing floor out of the way: at 10 coins, 27% of honest sales sit on the floor, so sellers cannot price commons below two days of claims. Above 20, prices scale with the claim (about 1.6 claims per median card at every size), so a larger claim buys nothing but bigger numbers and a larger sybil yield.
- **All 39 characters** keeps trading alive for the whole 90 days. With only the 17 commons, collections fill by month 2 and honest stall sales fall to 1 in month 3. With 39, players still lack about 1 of 39 on day 90, so demand is close to running out by then too (see the risks below).

### 0.5 Do the fee and limits still look sound? (Decision 18)

They can stand provisionally; none of them is what limits this economy.
- **5% fee:** works as friction, not as an inflation sink. It burns about 2% of minted coins (1.4% without the farm), against 8.6% in the 2026-12-02 model, because most claimed coins are never traded. 8% burns 3.8%, trims the farm's take slightly, and leaves honest trades and prices unchanged. Honest balances grow almost linearly (about 13 coins per player per day), and prices stay flat only because claims add one card for every 20 coins.
- **20-coin floor:** sound at a 20-coin claim (no honest sale on it); it would bind at 10.
- **100,000 cap:** never approached. An honest daily claimer holds about 1,200 coins after 90 days and would need over 13 years of claims to reach it; only a farm could, so it can stand.
- **24 h cooldown and 72 h wash window:** the window flagged the farm's buy-back legs and the wash ring's legs, so reference prices stay clean, but neither rule stops coins moving.

### 0.6 Risks for the owner
1. **Sybil farming.** Every extra account yields one claim a day, and the 24 h account age delays a farm by only one day. Six farm accounts moved 20,376 coins in 90 days and left their main account with about 10× the honest average. The claim size caps the yield per account (20 coins and one card a day); nothing caps the number of accounts. Options if this matters: a per-person limit at sign-up, a lower claim, a claim that requires a sign-in streak, or account-creation rate limits. None is built.
2. **Demand runs out.** Once players hold all 39 characters, claimed cards are only duplicates and coins pile up with little to buy. New sinks or new cards (server packs, the 0.8+ online economy) are needed within about three months of launch.
3. **First trades take about two weeks.** The account age is not the bottleneck: players need duplicates before they have anything to trade. A day-30 joiner first trades about 12 days in.

---

## History: the 2026-12-02 model (assumed supply)

> **Seed & Cohort:** `seed = 20261202`, `players = 80` across `iOS / Web / Android / Steam`, `days = 90`, including an 8-account (4-pair) coordinated 5× wash-trading ring. Supply: 280 starting coins, 3 tradable cards, a 35–105-coin daily battle faucet and 22% daily card drops, none of which exist in the server code. Rerunning it on 2026-12-09 reproduced every number below.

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
