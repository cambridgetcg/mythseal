# Mythseal technical plan

Decision record: **2026-09-21 · 萬象契 / Mythseal** *(updated 2026-12-10: production has since moved past `v0.5.1` to `v0.6.1` — exact live revision in [HOSTING.md](HOSTING.md) — GitHub currently lists [cambridgetcg/mythseal](https://github.com/cambridgetcg/mythseal) as public per [AGENTS.md](../AGENTS.md), and [GAME-DESIGN-V070.md](GAME-DESIGN-V070.md) consolidates current v0.7.0 scope)*. The original stack research preceded v0.5; the 2026-09-21 baseline below described **v0.5.1**. Start with [HANDOVER.md](HANDOVER.md) for current operations and [ROADMAP.md](../ROADMAP.md) for bounded implementation tasks; this document retains the architectural direction and future proposals.

## What is shipping now

The existing browser game is rebranded Mythseal, packaged into an explicit public-file allowlist and deployed on Cloudflare Workers Static Assets at `https://mythseal.com`. A separate small Worker redirects `www` and HTTP apex requests to the same HTTPS origin. See [HOSTING.md](HOSTING.md) for deployment evidence, the recorded DNS propagation caveat, commands and rollback.

The game still uses local saves and AI opponents. Daily activities, the backpack, per-copy XP and the NPC market are playable. v0.5.1 adds live email login and private offline-journey backup/restore through the Worker, Free London Supabase and Resend. Authoritative battles, player trading, on-chain ownership and native apps are not implemented. Existing `shanhai.*` storage namespaces are deliberately retained. Localhost and the public website have separate browser storage; backups never establish trusted card ownership.

## Selected technical direction

The **2026-09-29 experience track** turns restoration lessons into bounded
local improvements: [rationale and UX decisions](EXPERIENCE-LESSONS.md),
[module/command/infrastructure contracts](EXPERIENCE-MODULES.md), and
[Q0–Q6 delivery packets](../ROADMAP.md#experience-quality-track). Reuse current
save/receipt/content modules before adding services; these documents propose
work and do not change the deployed architecture below.

Mythseal is for profit by the owner's 2026-12-26 decision; how it will earn is
not decided ([ROADMAP](../ROADMAP.md#freely-chosen-game-direction)). Collectible
launch, retired on 2026-09-23, stays retired until he decides, and paid
acquisition stays off. The chain and collectible rows below preserve optional
technical research, not a delivery obligation. No revenue, output or learning
target has been set.

| Layer | Choice | Why it fits this game |
| --- | --- | --- |
| Client | Existing ES modules + HTML/CSS; later Capacitor experiment | Preserve the working UI, pure battle engine and deterministic tests. |
| Hosting and command API | Cloudflare static assets and account Worker deployed; authoritative command API proposed | Preserve current hosting and separate private backups from future game settlement. |
| Identity and database | Supabase Auth + Postgres deployed for private backups; authoritative economy proposed | Reuse identity while introducing separate server-owned copies, XP, currency, decks and trades. |
| DB connection | Hyperdrive with caching disabled + `pg`, proposed | Short atomic commands; keep game state fresh and use a restricted database role. |
| Source and checks | GitHub repo + Actions | Every push runs tests and validates the public build; current production deploy is explicit and manual (GitHub currently lists the repo as public; see [AGENTS.md](../AGENTS.md)). |
| Blockchain experiment | Base Sepolia + Solidity/OpenZeppelin ERC-721 + viem | One token per exact collectible copy; familiar EVM tooling. Polygon Amoy is the fallback experiment. |
| Art delivery | Existing static assets now; versioned R2/CDN derivatives later | Fast game loading and conventional recovery; no IPFS gateway dependency for every screen. |
| Collectible archive | Versioned IPFS bundles, two independent pins + CAR backup | Content-addressed original art and metadata; availability needs maintained copies. |
| Animation | CSS/WAAPI first; measured Pixi FX or layered Spine art later | Improve the current card presentation without replacing its renderer. |

Vercel is a workable alternative host; it adds no necessary capability to today's deployment. Fly is a later candidate for a continuously running indexer. AWS is an alternative when concrete infrastructure requirements justify the additional services. These are project choices, not claims that the other ecosystems cannot run the game.

## Proposed authoritative architecture

This is the future target, not a diagram of services already provisioned. The
current client calls same-origin Worker account endpoints; that Worker uses the
Supabase SDK and player-authenticated RPCs. See [HANDOVER.md](HANDOVER.md) for the
live diagram; current backups do not use Hyperdrive, an outbox, IPFS or a contract.

```mermaid
flowchart LR
  U[Web / future mobile player] --> C[Cloudflare game CDN]
  U --> A[Supabase Auth]
  U --> W[Workers command API]
  W --> H[Hyperdrive / no query cache]
  H --> P[(Supabase Postgres)]
  P --> O[Committed outbox]
  O --> S[Controlled checkpoint publisher]
  S --> I[IPFS archive + independent pins]
  S --> B[Base testnet contract]
  B --> X[Finality-aware indexer]
  X --> P
```

Static hosting, account authentication and private offline backups are implemented. The next authoritative server slice should reuse the pure engine to validate a submitted move, then atomically commit the match, exact participating card XP, reward ledger and idempotency receipt. That new path must never accept a client winner, balance or replacement profile as authoritative. Ownership transfers should preserve the same card identity and completed history.

The blockchain experiment separates template, edition and token identity. Fixed edition caps count every issued token, including team allocations; burning must not restore issuance allowance. Chain ownership is indexed with a finality/reorg policy. Frequent XP changes live in the authoritative database; signed, sequenced snapshots can update token metadata periodically while original art CIDs remain fixed. This design still trusts the game operator for battle results and XP.

Native gameplay entitlement needs its own product decision. The current mobile plan keeps ordinary playable cards separate from optional collectibles; a token-gated battle card cannot simply be promised across all storefronts. See the specific platform evidence and alternatives in [MOBILE-RELEASE.md](MOBILE-RELEASE.md).

## Implementation order

1. **Public prototype:** rebrand, package, deploy HTTPS, verify desktop/mobile browser flow and private-file exclusion. Record the exact deployed commit and manifest.
2. **Authoritative account slice:** Supabase migrations/auth and one Workers command path; a complete server-settled practice match with per-copy history, duplicate-command tests and recovery. Then daily claims, packs and the NPC market.
3. **Player trading:** exact-copy custody and atomic settlement, stale listing checks, concurrent-buyer tests and an audit ledger. Keep earned-only game currency initially.
4. **Art and mobile:** approved per-card derivatives, one polished animation sample, then Capacitor builds through TestFlight/Play testing with physical-device checks. Do not regenerate artwork during CI.

The former testnet-to-production collectible launch sequence is retired. Its
architecture and constraints remain as dated research in the preserved history;
nothing here requires issuing or selling cards.

Web, API/rules, contract and art releases each have their own version. A release manifest fixes the compatible set. Website rollback cannot undo a database trade or a confirmed mint. The current `release.json` records the public file hashes, client version and source commit with `contractRefs: []`; it does not independently version the backend or reference a deployed contract.

## Cost and detailed research

Static assets retain asset-first delivery; both `/api/*` account requests and the `www` redirect invoke Worker code and consume the account's Worker quota. The original research's next-stage budget assumption was approximately **US$30/month** for Workers Paid plus one Supabase Pro Micro project, before extras. A **US$40–60/month** planning allowance is reasonable for a small beta; PITR, email, staging, RPC, pinning, storage and signing operations change that budget. These are researched planning figures, not charges incurred or a fixed quote. [Cloudflare pricing](https://developers.cloudflare.com/workers/platform/pricing/), [Supabase pricing](https://supabase.com/pricing).

- [Backend stack](BACKEND-STACK.md): ecosystem comparison, schemas, API/transaction boundaries, hosting region, security and cost assumptions.
- [NFT stack](NFT-STACK.md): Base/Polygon/Solana/Immutable comparison, wallets, contract interfaces, indexing, checkpoints and IPFS gates.
- [Content and release pipeline](CONTENT-RELEASE-PIPELINE.md): image generation/provenance, derivatives, animation, previews, release manifests and mobile signing.
- [Original blockchain design](BLOCKCHAIN-DESIGN.md) and [mobile release plan](MOBILE-RELEASE.md): product constraints and store-specific evidence.

A Free Supabase project and the account/email slice were subsequently implemented,
as recorded in [CONNECTIONS.md](CONNECTIONS.md). Paid upgrades, R2, authoritative
game commands, pinning uploads, wallets and contracts are not implied by this
design. The budget figures above are dated planning assumptions, not an active
bill or authorization to provision paid services.
