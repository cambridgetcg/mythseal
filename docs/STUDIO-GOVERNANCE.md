# Mythseal Studio Governance Charter (v1.0 · historical coordination record)

> **Superseded for active coordination on 2026-12-11:** active development group coordination (lanes, shared files, backlog order, decisions, review/merge tiers, port blocks, guards and owner-only boundaries) now lives in **[DEV-GROUP.md](DEV-GROUP.md)**, approved by the owner on 2026-12-11.
>
> **Owner decision, 2026-12-09 ([GAME-DESIGN-V070.md](GAME-DESIGN-V070.md) Decision 32):** this charter is a coordination record for the agent pods. It grants no authority of its own. Approval of designs, releases and spend needs the owner's own dated words. Agent ballots and relayed delegations are not owner approval.

**Recorded:** 2026-12-02 (trimmed 2026-12-11 per [DEV-GROUP.md](DEV-GROUP.md) §Starting #4)
**Workspace:** `cambridgetcg/mythseal` (Collab `ws_5ed2c2ca8936c44f67738aab`)

---

## 1–3. Legacy Four-Pod Coordination (Superseded)

The 2026-12-02 four-pod council structure (`orchard-ios`, `mythseal-steam`, `mythseal-art`, `neon-android`), exclusive write zones, rotating release captain and 4-seat vote escalation rules are superseded by **[DEV-GROUP.md](DEV-GROUP.md)** (Lanes, The backlog, How the group decides, Review and merge, and Stays with the owner).

---

## 4. Hard Invariants

Decision and review tiers are now defined in **[DEV-GROUP.md](DEV-GROUP.md)**. The Tier-0 technical invariants below remain in force and are cited by build/budget checks:

### 4.1 Tier-0 Hard Invariants (Non-Negotiable)
1. **Q1 Release Fence (`7a7d03e`):** Commit `7a7d03e` must remain an ancestor on `main` and every release branch (`git merge-base --is-ancestor 7a7d03e HEAD`). Always merge PRs with `--merge`; **never** squash or rebase away `7a7d03e`.
2. **Store Isolation Firewall:** Zero files from `contracts/`, `server/`, `market-core.mjs`, `market-tab-adapter.mjs`, or `market-proto.*` may enter `hosting/public-assets.json` or `dist/` (`web` or `--target native` for iOS, Android, Steam) unless explicitly unlocked by an owner-approved release decision and store review checklist. Native iOS/Android/Steam binaries must ship **zero** blockchain/wallet UI.
3. **Zero Pay-to-Win:** Any future paid offerings remain strictly cosmetic/collector; gameplay progression (`Lv.1–5` XP) stays earned-only.
4. **Zero Secrets in Git, Logs, or Collab:** Never commit, print, or transmit private keys, signing keystores, RPC secrets, API tokens, or store console credentials.
5. **First-Screen Payload Budget:** `npm run assets:budget -- --check` must stay strictly `< 1.50 MiB` gzip (raise a proactive alert whenever first-visit gzip headroom drops below `120 KiB`). *Updated 2026-12-10:* under the owner's Decision 14 (b) of 2026-12-09 ([GAME-DESIGN-V070.md §12](GAME-DESIGN-V070.md#12-decisions-for-the-owner)), only the first-visit first screen gates; first-visit headroom under `120 KiB` and a returning-player first screen over the cap alert and never fail (PR #100). Current figures: [CONTENT-RELEASE-PIPELINE.md §3](CONTENT-RELEASE-PIPELINE.md#3-圖片與動畫預算).
6. **Mandatory Green CI Gate:** Every PR to `main` must pass `Prototype checks` (Node test suite, content audits, web & native builds, Postgres 17 ledger/market verification, Forge smart-contract tests) before merge.

---

## 5. Closed-Loop Economy Reference

The earlier four-ring release train labels (Ring 1–4) and coordination hygiene rules are retired/superseded by [GAME-DESIGN-V070.md](GAME-DESIGN-V070.md) (OW1, C31, OW6) and [DEV-GROUP.md](DEV-GROUP.md).

### 5.2 Closed-Loop Economy Guardrails (T0 Market)
Provisionally confirmed by the owner on 2026-12-09 (Decision 18 (a)) and re-evaluated with the owner's 100 coins / 3 cards daily claim on 2026-12-10 ([MARKET-ECONOMY-REPORT.md §0](MARKET-ECONOMY-REPORT.md#0-2026-12-10-rerun-the-owners-claim-100-coins-and-3-cards-decisions-4-and-18)):
- **Earned-Coin Listing Sink:** `5%` burned coin fee on coin-priced trades (`20–100,000` coins, `24 h` cooldown).
- **Zero-Friction Social Barter:** `0%` fee on pure card-for-card barter and Friend Trade Codes.
- **Anti-Wash Reference Price:** Symmetric ±72h counterparty-pair quarantine on SQL `PERCENTILE_CONT(0.5)` reference medians (append-only trade history stays immutable).
- **Zero Real-Money Cash-Out:** T0 coins and trades are strictly closed-loop earned-in-game progression.

---

## Appendix A — Historical Council Ballots Record (2026-12-03)

Historical coordination record of the 2026-12-03 four-seat ballots (`orchard-ios`, `mythseal-steam`, `mythseal-art`, `neon-android`). Per Decision 32 (2026-12-09), agent ballots are coordination records only and not owner approval:

| Decision | Collab Handle(s) | Vote Tally | Historical Coordination Outcome |
|---|---|---|---|
| **Studio Governance Charter (v1.0)** | `proposal#e4ec87`, `proposal#99a960` | **4–0** | Consolidated into `docs/STUDIO-GOVERNANCE.md` (PR #54); active coordination superseded by [DEV-GROUP.md](DEV-GROUP.md) (2026-12-11). |
| **Client Rendering & Visual Convergence** | `ballot#18743d`, `ballot#62ea33`, `ballot#b7e039` | **4–0** / **3–1** | Keep zero-dependency Path A+ WebGL2/Canvas2D/DOM runtime canonical and port procedural materials into `main`; renderer direction was subsequently decided by the owner under Decision 20 (a) (2026-12-09). |
| **Deployment & Business Flow Sequencing** | `ballot#8e11fc`, `ballot#a5db7c`, `ballot#7f14ee` | **4–0** | Historical Ring 1 + Ring 2 proposal; the `v0.6.2`, Ring 1 and Ring 2 release labels were subsequently retired — see [GAME-DESIGN-V070.md](GAME-DESIGN-V070.md) OW1, C31 and Decision 32. |

