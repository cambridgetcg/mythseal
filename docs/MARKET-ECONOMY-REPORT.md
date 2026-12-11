# Mythseal 90-Day Cross-Platform P2P Economy & Anti-Wash Report

> **Reproducible command:** `node tools/simulate-market-economy.mjs` (prints §0 first, then §1–§2; `--json` for raw numbers; unit-tested in `tests/market-economy-sim.test.mjs`)  
> **Engine under test:** Real `CrossPlatformMarket` (`market-core.mjs`), mirrored transactionally in PostgreSQL 17 (`server/market-postgres.mjs`)

---

## 0. 2026-12-10 rerun: the owner's claim, 100 coins and 3 cards (Decisions 4 and 18)

**The owner's values.** On 2026-12-10 the owner decided the daily claim (Decision 4 (c)): **100 coins and 3 cards, once per UTC day per account.** These values are final, not provisional. They replace the 20 coins and 1 card an agent chose on 2026-12-09 (history below). The 3 cards are base printings of 3 different characters from the 39, and each character is equally likely to be among them. They are picked deterministically from the claim key (the account and the UTC day), so a retried claim returns the same cards. The values live in `DAILY_CLAIM_COINS`, `DAILY_CLAIM_CARD_COUNT` and `DAILY_CLAIM_CARD_POOL` (`market-core.mjs`) and in `game_ledger.daily_claim_coins()`, `daily_claim_card_count()` and `daily_claim_pool()` (`supabase/ledger-migrations/20261209230000_trading_rules_v070.sql`). The database refuses a claim whose amount, card count, characters or printings differ, and a test keeps the two sets of values equal. The fee and limits are unchanged (Decision 18 (a) stands): a 5% fee, prices of 20–100,000 coins, a 24 h cooldown and a 72 h wash window.

**Why rerun.** The 2026-12-09 rerun (history below) chose 20 coins and 1 card. With 5× the coins and 3× the cards, its reading of the fee, prices and farming no longer applies. The 2026-12-02 model in §1–§2 assumed a supply the server code does not have (C15).

**What the rerun models** (`runDailyClaimSimulation`, seed `20261209`, 80 players, 90 days, run on 2026-12-10 with Node 26 from `main` b604dc3 plus the `feat/daily-claim-100-3` branch):
- Every account starts with 0 coins and the 8-card starter roster in its active deck, which no trade may touch (as on the server).
- The only faucet is the daily claim, through the real `CrossPlatformMarket.claimDaily`. 70% of players are active on a given day; 20% of players join on day 30.
- The coded rules apply to every trade: 24 h account age (Decision 3 (b)), 5% fee burned on coin trades, prices 20–100,000, 24 h re-list cooldown, 72 h reciprocal wash window.
- Players list duplicates, buy pool cards they lack at up to 1.25× the reference price, swap duplicates by barter and friend code (0% fee), and post a want order every third day. A 2-pair wash ring ping-pongs a claimed card at 5× reference, paying only from claims.
- A **sybil farm** of 6 accounts and one main account claims every day. The farm passes its coins to the main: the main lists a junk card at the farm account's whole balance, the farm buys it, and after the 24 h cooldown sells it back at the 20-coin floor. The farm's claimed cards stay where they are.
- Before a character has traded, every agent prices it at an opening price of 1.5× the claim's coins (the 2026-12-09 rule: 150 at the owner's claim); after that, at its honest reference median.

To separate the coins from the cards, the sweep also runs 100 coins with 1 card and 20 coins with 3 cards.

**Limits of the model.**
- Agent behaviour is invented and untested against players.
- The only demand for cards is collecting each pool character once. Online matches, packs and upgrades are absent (they are off or undecided).
- Sellers never cut prices, and buyers never buy a character they hold. A glut therefore shows up as sales stopping and spare copies piling up, not as falling prices.
- The price level follows the opening price: an opening price of 50 gives a median sale of 54. The model says nothing reliable about absolute prices.
- The run covers 90 days only.

Treat the numbers as relative comparisons, not forecasts.

### 0.1 The owner's claim against the provisional one (5% fee, all 39 characters)

| Claim (coins + cards) | Trades (stall/barter/want/code) | Burned / minted | Honest avg coins, day 90 | Honest stall sales, months 1/2/3 | Median honest price, months 1/2/3 | Day-0 joiners holding all 39 characters, days 30/60/90 | Spare copies per day-0 joiner, day 90 | Median days to first trade, day-0 / day-30 joiners | Farm main coins, day 90 | Farm main vs honest avg | Cards the farm claimed |
|---|---|---:|---:|---|---|---|---:|---|---:|---:|---:|
| 20 + 1 (2026-12-09, provisional) | 1,686 (1,368/1/18/299) | 2,607 / 114,260 (2.3%) | 1,176 | 73 / 105 / 86 | 32 / 33 / 33 | 0% / 6.3% / 64.1% | 32.8 | 13 / 13 | 11,556 | 9.8× | 630 |
| 100 + 1 | 1,676 (1,366/2/19/289) | 11,991 / 574,600 (2.1%) | 5,905 | 77 / 104 / 81 | 157 / 162 / 162 | 0% / 4.7% / 62.5% | 33.5 | 13 / 14 | 59,796 | 10.1× | 630 |
| 20 + 3 | 1,667 (1,423/7/8/229) | 2,029 / 114,240 (1.8%) | 1,177 | 152 / 116 / 3 | 32 / 32 / 30 | 45.3% / 98.4% / 98.4% | 157.3 | 6 / 2 | 11,532 | 9.8× | 1,890 |
| **100 + 3 (owner, 2026-12-10)** | 1,672 (1,421/5/9/237) | 8,271 / 574,200 (1.4%) | 5,914 | 149 / 118 / 2 | 159 / 160 / 175 | 31.3% / 98.4% / 100% | 158.8 | 6 / 2 | 59,772 | 10.1× | 1,890 |

Stall counts include the farm's and the wash ring's trades; "honest" columns exclude them. No honest sale was at the 20-coin floor in any row. The 20 + 1 row reruns the provisional claim on today's code, so it differs slightly from the 2026-12-09 table below.

### 0.2 Fee at the owner's claim (100 coins + 3 cards)

| Fee | Burned / minted | Honest avg coins, day 90 | Median honest price | Farm main coins, day 90 | Farm main vs honest avg |
|---:|---:|---:|---:|---:|---:|
| 0% | 0 / 571,300 (0%) | 5,904 | 160 | 63,000 | 10.7× |
| **5% (coded)** | 8,271 / 574,200 (1.4%) | 5,914 | 160 | 59,772 | 10.1× |
| 8% | 14,066 / 574,100 (2.5%) | 5,895 | 158 | 57,624 | 9.8× |

Trades, prices, collection progress and first-trade times are nearly the same across the three fees.

### 0.3 Pool, opening price, farm size, and controls (owner's claim, 5% fee)

| Scenario | Trades (stall/barter/want/code) | Burned / minted | Honest stall sales, months 1/2/3 | Median honest price | Day-0 joiners holding the whole pool, days 30/60/90 | Spare copies per day-0 joiner | Farm main coins, day 90 | Farm main vs honest avg |
|---|---|---:|---|---:|---|---:|---:|---:|
| **All 39 characters, opening price 150, 6 farm accounts** | 1,672 (1,421/5/9/237) | 1.4% | 149 / 118 / 2 | 160 | 31.3% / 98.4% / 100% | 158.8 | 59,772 | 10.1× |
| 17 commons only | 1,333 (1,284/5/2/42) | 1.3% | 88 / 44 / 0 | 153 | 98.4% / 100% / 100% (of 17) | 179 | 59,772 | 10.1× |
| Opening price 50 (1.5× the claim's coins per card) | 1,692 (1,453/7/9/223) | 0.9% | 172 / 129 / 0 | 54 | 39.1% / 95.3% / 100% | 156.8 | 59,772 | 10.1× |
| 20 farm accounts | 3,953 (3,703/5/10/235) | 2.3% | 151 / 109 / 1 | 159 | 34.4% / 92.2% / 98.4% | 156.6 | 178,334 | 30.4× |
| No sybil farm | 610 (359/5/9/237) | 1.0% | 149 / 118 / 2 | 160 | 31.3% / 98.4% / 100% | 158.8 | – | – |
| Second seed (7) | 1,691 (1,473/5/9/204) | 1.6% | 199 / 122 / 0 | 159 | 37.5% / 90.6% / 100% | 160 | 59,772 | 10.0× |

Every run in §0.1–§0.3 passed the coin and card conservation audit, with no duplicate escrow.

### 0.4 Reading

**Is the 5% fee still a meaningful sink? No, and less so than at 20 + 1.**
- It burns 1.4% of minted coins (1.0% without the farm), against 2.3% at 20 + 1 in the same model and 8.6% in the 2026-12-02 model. An 8% fee would burn 2.5%.
- Coins are minted 5× faster, but honest trade does not grow with them. Players buy only characters they lack, and with 3 cards a day they stop lacking any by about day 60.
- An honest player ends day 90 with about 5,900 coins (about 66 a day) and almost nothing to spend them on.
- The fee is friction on trades, not a check on the coin supply. A sink would need something to spend coins on, such as server packs or upgrades (0.8+, not built).

**Do base-card prices collapse with 3× the supply?** Demand for base cards runs out within about two months. Whether prices then fall, this model cannot show directly.
- **Collections fill fast.** 98.4% of day-0 joiners hold all 39 characters by day 60. At 20 + 1, only 6.3% did by day 60 and 64% by day 90.
- **Sales come early, then stop.** Honest stall sales run 149 / 118 / 2 in months 1, 2 and 3 (20 + 1: 73 / 105 / 86). By day 90 each day-0 joiner holds about 159 spare copies (20 + 1: 33).
- **The model hides the price effect.** Its sellers keep asking the reference price and never cut, so the median stays near the opening price (159–175) and no sale touches the 20-coin floor. With that much surplus and no buyers, a real market would probably fall to the floor and still not clear: base cards would become close to worthless as trade goods after about two months.
- **The cards cause it, not the coins.** 100 + 1 trades like 20 + 1 at about 5× the prices, and 20 + 3 runs out like 100 + 3.
- **One upside: first trades come sooner,** because duplicates arrive three times as fast. The median is 6 days for day-0 joiners and 2 for day-30 joiners (13 and 13 at 20 + 1).

**How much worse is multi-account (sybil) farming?** Each extra account now yields 100 coins and 3 cards a day: 5× the coins and 3× the cards.
- **In absolute terms, about 5× worse.** Six farm accounts leave their main account with 59,772 coins after 90 days (11,556 at 20 + 1: 5.2×). They also claim 1,890 cards (630), which a 0%-fee barter could pass to the main as well; the model moves only coins.
- **Against honest players, about the same.** The main holds 10.1× the honest average and 10.4% of all coins minted (9.8× and 10.1% at 20 + 1), because honest balances grow 5× too and the model's prices scale with the claim. If base-card prices fall as the surplus suggests, farm coins buy more, not less.
- **It grows with every account.** Twenty farm accounts give the main 178,334 coins: 30× the honest average and a quarter of all coins minted. The 24 h account age delays a farm by one day; nothing limits the number of accounts.

**The limits still stand (Decision 18, not changed).**
- **20-coin floor:** never binds (0% of honest sales).
- **100,000 cap:** it caps one listing's price, not a balance. An honest player would need about 4 years of claims to hold 100,000 coins; a 20-account farm's main passes that within 90 days.
- **24 h cooldown and 72 h wash window:** they work as before. The window flags the farm's buy-backs and the wash ring's legs, so reference prices stay clean, but neither rule stops coins moving.

### 0.5 Concerns for the owner

1. **Base-card demand runs out by about day 60.** After that, claimed cards are duplicates nobody buys. Something would have to use up duplicates or add demand before then: for example inheritance (同名傳承) for Trading Post cards, new characters in the pool, or server packs and upgrades. None of these is built for the Trading Post, and each needs a decision. *Answered on 2026-12-11: a server-side 同名傳承 (§0.6).*
2. **Coins pile up with nothing to buy.** Honest players hold about 5,900 coins each by day 90, and the fee burns 1.4%. Any coin price set later (packs, upgrades, cosmetics) will meet players holding thousands of coins. *Answered on 2026-12-11: the server 同名傳承 takes a coin fee (§0.6).*
3. **Sybil farming is 5× larger in coins and 3× in cards per account.** The options are unchanged: a per-person limit at sign-up, a claim that requires a sign-in streak, account-creation rate limits, or a smaller claim. None is built. *Answered on 2026-12-11: open as built, and watch (§0.6).*
4. **The fee does little either way.** This rerun gives no reason to change the fee or limits: 8% adds about one point of burn and changes nothing else. It also does not show the 5% fee working as a sink.
5. **The price figures are assumptions.** Absolute prices follow the opening price, so the real price of a base card at launch is unknown.

### 0.6 Decided by the owner, 2026-12-11

In a Claude Code session on 2026-12-11 the owner answered concerns 1–3 by choosing one option each ([GAME-DESIGN-V070.md §12](GAME-DESIGN-V070.md#decided-by-the-owner-2026-12-11), Decisions 37 and 40). The claim's values (Decision 4) and the fee and limits (Decision 18 (a)) are unchanged.

- **Sybil farming (concern 3).** **Decided by the owner, 2026-12-11:** "Open as built, and watch (Recommended)". The daily claim opens with the rules as built: the 24 h account age, the sign-up rate limit (the Worker's limit on email-code requests, `AUTH_RATE_LIMIT`; an account is created at its first verified code) and the EU/EEA hold. No per-person limit, sign-in streak, dedicated account-creation limit or smaller claim is added. An agent adds a read-only daily check of coin concentration and of new accounts per day, with a stated trigger for tightening. **Pending, not done:** the check and its trigger are a separate task; nothing in this report sets the trigger.
- **Sinks (concerns 1 and 2).** **Decided by the owner, 2026-12-11:** "Server 同名傳承 (Recommended)". A server-side 同名傳承 for Trading Post duplicates, with a coin fee, comes in 0.7.x, before about day 45 after the Trading Post opens; that is ahead of the roughly day-60 point at which this rerun finds demand for base cards running out. It needs its own design first, and Decision 16 (a) applies to it (one XP and coin schedule for the same card everywhere). **Not built:** an agent-proposed design, [SERVER-INHERITANCE-DESIGN.md](SERVER-INHERITANCE-DESIGN.md) (PR #135), awaits the owner's approval. Nothing in this report models it, so the numbers in §0.1–§0.4 do not include it.

---

## History: the 2026-12-09 rerun (provisional claim, 20 coins and 1 card)

> **Superseded on 2026-12-10.** The owner decided 100 coins and 3 cards per claim (§0). The values below were an agent's provisional choice and no longer apply. The numbers come from the 2026-12-09 code, which drew one card per claim with an earlier hash; rerunning 20 coins and 1 card on today's code gives slightly different numbers (§0.1, first row).

**Why rerun.** The owner chose a small capped daily claim of coins and one card (Decision 4 (c), 2026-12-09) and confirmed the coded fee and limits provisionally, pending this rerun (Decision 18 (a)). The 2026-12-02 model in §1–§2 assumed 280 starting coins, 3 tradable cards, a 35–105-coin daily battle faucet and 22% daily card drops; none of those exist in the server code (C15), so its numbers do not describe the economy that would launch.

**Model.** The same as §0, with one card per claim. Run on 2026-12-09 with Node 26 from `main` 93a8ab3 plus the `feat/trading-rules-v070` branch.

### Claim size at the coded 5% fee (pool: all 39 characters), 2026-12-09

| Claim | Trades (stall/barter/want/code) | Burned / minted | Honest avg coins, day 90 | Gini | Honest stall sales, months 1/2/3 | Median honest price | Claims per median card | Honest sales at the 20-coin floor | Pool cards held, day-0 / day-30 joiners | Median days to first trade, day-0 / day-30 joiners | Farm coins moved | Farm main vs honest avg |
|---:|---|---:|---:|---:|---|---:|---:|---:|---|---|---:|---:|
| 10 | 1,713 (1,424/4/19/266) | 2,091 / 57,410 (3.6%) | 589 | 0.180 | 97 / 128 / 97 | 22 | 2.2 | **27.3%** | 38.4 / 34.7 | 14 / 17 | 14,957 | 9.0× |
| **20 (chosen)** | 1,712 (1,415/3/21/273) | 2,425 / 115,420 (2.1%) | 1,189 | 0.124 | 81 / 130 / 100 | 32 | 1.6 | 0% | 38.5 / 34.7 | 15 / 12 | 20,376 | 9.7× |
| 30 | 1,716 (1,412/2/18/284) | 3,746 / 173,100 (2.2%) | 1,782 | 0.127 | 81 / 132 / 95 | 48 | 1.6 | 0% | 38.5 / 34.6 | 15 / 13 | 25,776 | 9.7× |
| 50 | 1,710 (1,414/3/20/273) | 5,853 / 288,400 (2.0%) | 2,968 | 0.125 | 81 / 130 / 99 | 79 | 1.6 | 0% | 38.5 / 34.4 | 15 / 12 | 36,576 | 9.9× |

Stall counts include the farm's and the wash ring's trades; "honest" columns exclude them.

### Fee at the provisional claim (20 coins), 2026-12-09

| Fee | Burned / minted | Honest avg coins, day 90 | Median honest price | Farm coins moved | Farm main vs honest avg |
|---:|---:|---:|---:|---:|---:|
| 0% | 0 / 115,420 (0%) | 1,195 | 32 | 20,880 | 10.5× |
| **5% (coded)** | 2,425 / 115,420 (2.1%) | 1,189 | 32 | 20,376 | 9.7× |
| 8% | 4,425 / 115,420 (3.8%) | 1,184 | 32 | 20,376 | 8.9× |

Trades, prices, collection progress and first-trade times are identical across the three fees in this model.

### Pool, and controls, 2026-12-09

| Scenario | Trades (stall/barter/want/code) | Burned / minted | Honest stall sales, months 1/2/3 | Median honest price | Pool cards held, day-0 / day-30 joiners | Median days to first trade, day-0 / day-30 joiners |
|---|---|---:|---|---:|---|---|
| **All 39 characters (chosen)** | 1,712 (1,415/3/21/273) | 2.1% | 81 / 130 / 100 | 32 | 38.5 / 34.7 (of 39) | 15 / 12 |
| 17 commons only | 1,388 (1,317/6/5/60) | 2.0% | 120 / 92 / **1** | 33 | 17 / 16.8 (of 17) | 11 / 3 |
| No sybil farm | 695 (389/0/20/286) | 1.4% | 77 / 126 / 96 | 33 | 38.5 / 35.3 | 15 / 14 |
| Second seed (7) | 1,727 (1,427/1/19/280) | 1.8% | 97 / 128 / 98 | 31 | 38.5 / 34.3 | 14 / 15 |

Every run passed the coin and card conservation audit, with no duplicate escrow.

### Provisional claim chosen on 2026-12-09 (superseded)

**20 coins and one base-printing copy of one of the 39 characters, each equally likely, once per UTC day per account.** An agent chose these values; the owner replaced them on 2026-12-10 (§0).
- **20 coins** is the smallest claim that keeps the 20-coin listing floor out of the way: at 10 coins, 27% of honest sales sit on the floor, so sellers cannot price commons below two days of claims. Above 20, prices scale with the claim (about 1.6 claims per median card at every size), so a larger claim buys nothing but bigger numbers and a larger sybil yield.
- **All 39 characters** keeps trading alive for the whole 90 days. With only the 17 commons, collections fill by month 2 and honest stall sales fall to 1 in month 3. With 39, players still lack about 1 of 39 on day 90, so demand is close to running out by then too (see the risks below).

### Fee and limits at the provisional claim (Decision 18), 2026-12-09

They can stand provisionally; none of them is what limits this economy.
- **5% fee:** works as friction, not as an inflation sink. It burns about 2% of minted coins (1.4% without the farm), against 8.6% in the 2026-12-02 model, because most claimed coins are never traded. 8% burns 3.8%, trims the farm's take slightly, and leaves honest trades and prices unchanged. Honest balances grow almost linearly (about 13 coins per player per day), and prices stay flat only because claims add one card for every 20 coins.
- **20-coin floor:** sound at a 20-coin claim (no honest sale on it); it would bind at 10.
- **100,000 cap:** never approached. An honest daily claimer holds about 1,200 coins after 90 days and would need over 13 years of claims to reach it; only a farm could, so it can stand.
- **24 h cooldown and 72 h wash window:** the window flagged the farm's buy-back legs and the wash ring's legs, so reference prices stay clean, but neither rule stops coins moving.

### Risks recorded on 2026-12-09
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
