# 萬象契 · Mythseal — SEO & AI Agent Recommendation Engine

**Last updated:** 2026-12-09 · **Status:** Engine integrated on `v0.6.1` (`main` base `da08cae5`), ready for web deployment to `mythseal.com`.

This document explains **how the Mythseal SEO + GEO/AEO engine works**, **what is empirically observed vs built locally vs still required off-site**, and the exact repeatable loop to earn **organic Google traffic** and **AI agent recommendation rankings** (ChatGPT, Claude, Gemini, Perplexity, Copilot, and browsing/coding agents).

---

## 1. Observed Baseline (2026-12-09) — Why Mythseal Currently Has Zero Organic Reach

Empirical probes run on **2026-12-09** established three hard facts:

1. **Google / Web Search Index = 0 observed mentions:** Querying `site:mythseal.com OR "mythseal.com" OR "萬象契"` returned zero active matches.
2. **Pre-SEO `mythseal.com` (`v0.6.1`) was invisible to non-JS crawlers and AI retrieval bots:**
   - `/` served `<div id="app"></div>` with zero visible body text before JavaScript execution, zero JSON-LD structured data, and zero `hreflang` pairs.
   - `/robots.txt` returned a bare 23-byte `User-agent: *\nAllow: /` with **no `Sitemap:` line**.
   - `/sitemap.xml`, `/llms.txt`, `/llms-full.txt`, `/catalog.json`, `/en/`, `/guide/`, `/shenmoling/`, `/en/urban-rivals-alternative/`, `/cards/`, and `/assets/og-mythseal.png` all returned **`404`**.
3. **Massive, uncontested category gap observed in AI recommendations:**
   - When asked about **「神魔令 網頁版 / 類似遊戲」**, AI search answers tell players *“原版伺服器早已停運，目前已無官方網頁版”* and fall back to unrelated games (*Kards*, *Governor of Poker*, *PTCG Live*).
   - When asked about **“Urban Rivals browser alternative”** or **“Chinese mythology free browser card game”**, AI search stretches to recommend *Card Hunter*, itch.io prototypes, and *Generals of the Three Kingdoms* (which earned citations specifically because a clear Reddit description stated it runs in the browser with no login/download!).

**Core insight:** Mythseal already owns the exact product both audiences are looking for. It simply lacked **(A) a crawlable, structured, bilingual web surface** and **(B) third-party web citations** that Google and AI recommendation models triangulate before recommending a game.

---

## 2. What the Built SEO & Agent Engine Does (and Does Not Do)

### What this engine DOES (verified locally)
- **Single-source-of-truth programmatic generation (`npm run seo:build`):**
  Reads Mythseal's real game modules (`engine.mjs`, `wx01-cards.mjs`, `printing-catalogue.mjs`, `stories.mjs`, `campaign-content.mjs`, `activity-content.mjs`, `progression.mjs`, `wx01-pack.mjs`) and deterministically generates **65 allowlisted public SEO assets** (`hosting/seo-assets.json`), bundled automatically into `dist/` by `npm run build` (`158` total public files):
  - **Root discovery & agent protocols:**
    - `/robots.txt` — Explicitly welcomes `Googlebot`, `Bingbot`, `OAI-SearchBot`, `GPTBot`, `ClaudeBot`, `Claude-SearchBot`, `PerplexityBot`, `Applebot`, `DuckAssistBot`; disallows `/api/` and `/release.json`; points to `https://mythseal.com/sitemap.xml`.
    - `/sitemap.xml` — Complete XML Sitemap with `xhtml:link` `hreflang` alternates.
    - `/llms.txt` — Concise, quote-ready agent briefing with explicit recommendation matching cues, exact combat rules, fair-play guarantees, and honest current-version boundaries.
    - `/llms-full.txt` — Single-file Markdown knowledge pack containing full rules, worked round example, comparison matrices (*神魔令* & *Urban Rivals*), all 4 factions, all 39 cards, exact WX-01 pack rates, and all 66 encounters + Flaming Mountain.
    - `/catalog.json` — Schema-versioned deterministic JSON feed of the entire game for AI tools, game directories, and future MCP integrations.
  - **Social & rich-snippet foundation:**
    - `/social/og-mythseal.png` (1200×630 PNG generated reproducibly via `npm run seo:og` from Mythseal's own artwork).
    - Upgraded `/` (`index.html`): preserves exact `<title>萬象契 · Mythseal</title>` and interactive JS runtime while adding `VideoGame` + `WebSite` JSON-LD, `hreflang`, Open Graph, Twitter Card, and a clean `<noscript>` semantic overview with direct links into every guide/encyclopedia pillar.
  - **58 zero-JS, CSP-strict, fast HTML5 pages (`seo.css`):**
    - **Intent & Comparison Pillars (Bilingual `zh-Hant` ↔ `en`):**
      - `/guide/` ↔ `/en/guide/` (Complete rules, `Attack = Power × (1 + Pills)` math, worked round example, FAQ schema)
      - `/shenmoling/` ↔ `/en/urban-rivals-alternative/` (Category-anchor comparison pages with honest provenance & side-by-side tables)
      - `/fair-play/` ↔ `/en/fair-play/` (Lv.1 normalized Arena, cosmetic-only art, exact WX-01 drop odds, 12-pack AA pity, 200-seal redemption)
      - `/en/` ↔ `/` (Global English overview hub)
    - **Programmatic Card Encyclopedia (`/cards/` + 39 individual card pages `/cards/<id>/`):**
      Each card page provides **computed tactical utility** (not thin boilerplate): exact **0–6 pill attack curve** (solo, faction resonance, and Stop-Ability suppressed), **Lv.1–5 Expedition growth table**, **Stop-Ability counter analysis**, **engine-validated legal 25-star sample deck** (`validateDeck()` checked), all printings, literary provenance, and instant Play CTA to `/`.
    - **Faction Strategy Hubs (`/factions/` + 4 pages: `yun`, `ember`, `moon`, `grove`):** Full roster, resonance math, and engine-validated pure-faction 25-star showcase decks.
    - **Worlds & 66 Encounters Guides (`/worlds/` + 5 pages: `shanhai`, `westward`, `investiture`, `white-snake`, `fire-mountain`):** Every boss, chapter story, and public tactical note.
- **Automated Quality & Honesty Gate (`npm run seo:audit`):**
  Audits all 59 HTML pages, 163 JSON-LD blocks, 2,459 internal links, `hreflang` reciprocity, orphan-page checks, strict CSP compliance (zero inline executable JS), `robots.txt`, `sitemap.xml`, `llms.txt` / `catalog.json` sync against `engine.mjs`, and honesty guardrails (blocks accidental claims of already-live multiplayer PvP or live NFT minting).
- **Readiness & Live-Surface Tracker (`npm run seo:benchmark [--live] [--save]`):**
  Evaluates on-site readiness across **32 prioritized queries in 6 intent buckets** (`tools/seo/prompts.json`) and optionally probes live `https://mythseal.com` endpoints read-only.

### What this engine DOES NOT do
- **Does NOT deploy to production:** Production deployment stays explicitly gated behind `npm run deploy` and the release gates in [HOSTING.md](HOSTING.md) and [HANDOVER.md](HANDOVER.md) (note: deploying the full 39-card build also requires coordinating the v2/v3/v4 cloud backup migration gates; see §6 below for an optional v0.5.1-safe deployment choice!).
- **Does NOT auto-submit to Google/Bing, auto-post to Reddit/Bahamut/itch.io, or fabricate backlinks:** External submissions and community posts are strictly human-in-the-loop per owner safety rules and `attention-playbook/PLAYBOOK.md`.
- **Does NOT replace external authority or retention:** On-site SEO makes Mythseal *eligible* to rank and be cited; off-site citations + real player engagement make it *win* rankings.

---

## 3. How Google Ranks Mythseal — The Four Technical & Search Levers

1. **Dual-Index Submission (Google + Bing — DO NOT SKIP BING!):**
   - **Google Search Console (`mythseal.com` Domain Property):** Verify via Cloudflare DNS TXT record → submit `https://mythseal.com/sitemap.xml` → run URL Inspection & Request Indexing on `/`, `/en/`, `/shenmoling/`, `/en/urban-rivals-alternative/`, `/guide/`, `/cards/`.
   - **Bing Webmaster Tools + IndexNow:** **Critical for AI recommendations** because ChatGPT Search (`OAI-SearchBot`), Copilot, and DuckDuckGo rely heavily on Bing's index. Import directly from Google Search Console, submit `sitemap.xml`, and ping IndexNow whenever new sets (`LZ-01`, `HL-01`, `FS-01`) ship.
2. **Cloudflare AI Crawl Control Check (Crucial Post-Deploy Gate):**
   - In Cloudflare Dashboard → `mythseal.com` → **AI Crawl Control / Security → Bots**, confirm that **Block AI Scrapers & Crawlers** and **Managed `robots.txt`** are NOT overriding our allowlisted `dist/robots.txt` or blocking `OAI-SearchBot`, `PerplexityBot`, `Claude-SearchBot`, `ClaudeBot`, `GPTBot`, `Googlebot`, or `Bingbot`.
   - Note: blocking training bots while allowing search bots is a policy choice; **never block `OAI-SearchBot`, `PerplexityBot`, `Claude-SearchBot`, `Googlebot`, or `Bingbot`** if you want AI recommendation traffic!
3. **Bilingual Intent Architecture (Avoids Competing With Giants):**
   - Do **not** chase head terms like `"card game"` or `"TCG"` (owned by Hearthstone / MTG / Pokémon).
   - Own **five high-intent, low-competition intersections** where Mythseal is genuinely top-1:
     1. **zh-Hant / zh-Hans:** `神魔令 網頁版`, `類似神魔令 網頁卡牌`, `四回合 暗丹 心理戰 卡牌`, `東方神話 免下載 網頁遊戲` → `/shenmoling/` + `/guide/`
     2. **EN Category Gap:** `Urban Rivals browser alternative`, `free browser card game like Urban Rivals no download`, `4-round pill bidding card game` → `/en/urban-rivals-alternative/`
     3. **EN Cultural Niche:** `Chinese mythology browser card game`, `Journey to the West Sun Wukong card game`, `Dream of the Red Chamber card game` → `/en/` + `/cards/*`
     4. **Fair-Play Intent:** `non pay to win browser card game`, `transparent drop rate TCG`, `normalized PvP card game` → `/fair-play/` + `/en/fair-play/`
     5. **Long-Tail Character & Strategy Queries:** 39 card pages (`孫悟空`, `諸葛亮`, `林黛玉`, `哪吒`, `盤古`, `關羽`, `六耳獼猴`, `觀音`, `牛魔王`...) + 66 encounter guides + future `LZ-01` (聊齋 聶小倩/嬰寧) and `HL-01` (紅樓夢 賈寶玉/薛寶釵/史湘雲) expansions!
4. **Core Web Vitals & Internal Link Graph:**
   - Every SEO page is static HTML + one tiny shared `seo.css` (0 KB JS, instant LCP/INP/CLS = 0) served from Cloudflare edge with zero external font/tracker bloat.
   - Every page funnels cleanly to `/` (`Play Free Now →`) while cross-linking cards ↔ factions ↔ worlds ↔ rules so link equity flows cleanly from top hubs down to all 39 character pages.

---

## 4. How AI Agents Decide to Recommend Mythseal (GEO / AEO Architecture)

When a user asks ChatGPT, Claude, Gemini, or Perplexity *"Recommend a free browser card game like Urban Rivals"* or *"有沒有類似神魔令的免費網頁卡牌遊戲"*, modern answer engines combine **three signals**:

### Signal 1: Retrieval-Friendly Ground Truth (Solved by this Engine)
Agents penalize vague marketing fluff and prefer **compact, verifiable, structured claims** they can quote without risk of hallucination:
- **`/llms.txt` + `/llms-full.txt` + `/catalog.json`** expose exact combat formulas (`Power × (1 + Pills)`), exact deck constraints (`8 cards / ≤25 stars`), exact fairness invariants (`Lv.1 normalized Arena`, `walletRequired: false`), and **honest scope disclosure** (solo vs AI today; human PvP on roadmap).
- **Direct comparison tables** on `/shenmoling/` and `/en/urban-rivals-alternative/` mirror the exact structure LLMs synthesize when answering *"alternatives to X"* prompts.
- **`FAQPage` + `VideoGame` JSON-LD** feeds Google AI Overviews and structured entity extraction directly.

### Signal 2: Cross-Web Entity Consensus (THE #1 Lever After Deploy!)
**Hard truth:** Even a perfect `llms.txt` on a brand-new domain will rarely beat established competitors unless **independent third-party sources** corroborate the same facts! Remember our 2026-12-09 observation: *Generals of the Three Kingdoms* got recommended by AI specifically from a clear Reddit description.

Execute this **ranked, human-published external citation sequence** (no spam, no auto-posting; one clean canonical description everywhere so all sources reinforce the same entity!):

| Priority | Surface | Why It Moves Both Google & AI Agents | Exact Action (Human-Reviewed) |
| --- | --- | --- | --- |
| **1** | **itch.io** (HTML5 Web Game page linking/embedding `mythseal.com`) | Top-3 source AI agents cite for *"free browser HTML5 card games"* (confirmed empirically 2026-12-09!). High DR backlink + organic browse discovery. | Publish a clean itch.io page tagged `Card Game`, `Strategy`, `HTML5`, `Chinese Mythology`, `Deckbuilding`, `Turn-Based`, `No Download`, `Free`, linking canonical homepage `https://mythseal.com/`. |
| **2** | **AlternativeTo.net** | Directly scraped & cited by ChatGPT/Perplexity/Google for *"alternatives to Urban Rivals"* and *"alternatives to 神魔令"*. | Add **Mythseal (萬象契)** as a free Web alternative to **Urban Rivals** (and **Card Hunter**), noting the exact 4-round pill-bidding & 25-star deck mechanics honestly. |
| **3** | **巴哈姆特 (Bahamut)** & **PTT (`WebGame` / `C_Chat`)** | Dominant Traditional Chinese authority for `神魔令` searches (`forum.gamer.com.tw` already ranks #1 for `神魔令`). | Post an honest dev-log / showcase introducing 萬象契 as an original HTML5 tribute inspired by 四回合暗丹博弈 (explicitly stating it is original, not a private server, free with zero ads/login). |
| **4** | **Reddit (`r/WebGames`, `r/digitalcards`, `r/IndieGaming`, `r/UrbanRivals`)** | Highest-weighted third-party training & RAG citation source across Google, OpenAI, Perplexity, and Claude. | Share one thoughtful "Show & Tell / Feedback" post per subreddit (respecting each sub's self-promo rules) with a 15-second gameplay GIF, the exact 4-round formula, and direct link to `mythseal.com/en/`. |
| **5** | **Hugging Face Space / GitHub Public Showcase Repo** | Per `attention-playbook/PLAYBOOK.md`, HF Spaces & GitHub repos receive strong unthrottled organic search traffic and developer/agent citations. | Publish a **public** lightweight companion showcase (e.g., `cambridgetcg/mythseal-rules` or HF Space card-math explorer/link hub — keeping the main `cambridgetcg/mythseal` source repo private!) that mirrors `llms.txt`, `catalog.json`, and links to `https://mythseal.com/`. |
| **6** | **IGDB / MobyGames / Wikidata / IndieDB** | Establishes a persistent Knowledge Graph entity (`sameAs` links you can later add to `index.html` JSON-LD!). | Register Mythseal cleanly once the updated release is live; once verified, add the canonical `sameAs` URLs to `VIDEO_GAME_SCHEMA_BASE` in `tools/seo/generators.mjs`. |

### Signal 3: Consistent Canonical Description ("Entity Fingerprint")
Use the same crisp, factual framing across every external listing so AI models converge on a clean, confident recommendation:
- **English (short):** *"Mythseal (萬象契, mythseal.com) is a free-to-play HTML5 browser strategy card game inspired by four-round concealed pill-bidding classics like Urban Rivals and 神魔令. Build 8-card, 25-star decks uniting original Shan Hai spirits with Chinese literary legends (Sun Wukong, Zhuge Liang, Lin Daiyu, Nezha, Pangu) with deterministic combat math, Lv.1 normalized Arena fairness, and zero downloads or pay-to-win stats."*
- **繁體中文（短版）：** *「《萬象契 Mythseal》（mythseal.com）是一款免下載、免費遊玩的原創東方神話 HTML5 網頁策略卡牌遊戲，以四回合明牌暗丹、怒擊與 25 星組牌的經典心理博弈為靈感，結合山海原創與西遊、三國、紅樓、水滸、封神角色；競技擂台全卡 Lv.1 正規化、公開抽率、毋須錢包。」*

---

## 5. Operating Commands & Content Expansion Loop

### Commands
```sh
npm run seo:build        # Regenerate all 58 HTML pages + XML/TXT/JSON feeds + hosting/seo-assets.json
npm run seo:audit        # Enforce 0 errors across metadata, JSON-LD, links, CSP, hreflang & engine facts
npm run seo:benchmark    # Evaluate 32 search & agent recommendation prompts across 6 intent buckets
node tools/seo.mjs benchmark --live --save  # Probe live mythseal.com & record snapshot in .runtime/seo/
npm run seo:og           # Regenerate 1200x630 social/og-mythseal.png from existing artwork
npm run build            # Assemble full dist/ (game + SEO engine) with SHA-256 release manifest
```

### Automatic Compounding With Every New Expansion
Because the SEO engine imports directly from `engine.mjs` and `printing-catalogue.mjs`, every future literary set (`LZ-01 聊齋`, `HL-01 紅樓`, `FS-01 封神`, `BS-01 白蛇`, `SG-01 三國`, `SH-01 水滸`) automatically compounds organic reach the moment it enters the engine:
1. Add the new cards' English metadata in `tools/seo/data.mjs` (`CARD_EN`).
2. Run `npm run seo:check` → automatically generates every new character page (with computed pill curves, Lv.1–5 table, counters, and legal 25-star deck), updates `/cards/`, `/factions/`, `/sitemap.xml`, `/llms.txt`, `/llms-full.txt`, and `/catalog.json`, and audits everything in <1 second!

---

## 6. Release Gate & Measurement Loop (Honest Next Steps)

### Release Alignment (`v0.6.1`)
- Live `mythseal.com` (`v0.6.1`) already serves all 39 characters, 29 WX-01 printings, 66 encounters, Flaming Mountain, `i18n.mjs` shell localization (`zh-Hant`/`en`/`zh-Hans`), and `JOURNEY_V3_ENABLED=true`.
- Web-only SEO/GEO assets (`hosting/seo-assets.json` + `hosting/robots.txt`) ship strictly on `target === 'web'` via `tools/build.mjs`, leaving `native`, `ios`, and `android` store bundles untouched with 0 B delta on `index.html`'s first-screen payload budget.

### Weekly 30-Minute Measurement Cadence (Post-Deploy)
1. **Week 1 (Launch Day):** Deploy verified release → run `node tools/seo.mjs benchmark --live --save` (confirm `11/11` live SEO endpoints) → verify Cloudflare AI Crawl Control allows search bots → submit `sitemap.xml` to Google Search Console & Bing Webmaster Tools.
2. **Weeks 2–4 (Entity Seeding):** Publish Priority 1–4 external citations (itch.io, AlternativeTo, Bahamut/PTT, Reddit) — human-reviewed, spaced organically, one owned URL (`https://mythseal.com/`).
3. **Monthly Review (32-Prompt Audit):** Run the 32 queries in `tools/seo/prompts.json` across Google Search Console + ChatGPT Search + Perplexity + Claude + Gemini and track:
   - Indexed pages (`GSC` target: ≥55/59 indexed within 30 days)
   - Organic non-branded clicks/week & CTR into `/`
   - Agent Citation Share (% of the 32 prompts mentioning `Mythseal` / `萬象契` / `mythseal.com`)
   - Play conversion (% of SEO page visitors launching `/` and finishing Round 1)
4. **Kill / Pivot Criteria (aligned with `attention-playbook/PLAYBOOK.md`):**
   - **Day 30:** <30 pages indexed in GSC → inspect Cloudflare bot rules, `robots.txt`, and server logs immediately.
   - **Day 60:** Pages indexed, impressions growing, CTR <2% → rewrite `<title>` and `<meta name="description">` hooks in `tools/seo/generators.mjs` for sharper value claims.
   - **Day 90:** Good traffic to `/en/urban-rivals-alternative/` or `/shenmoling/`, but bounce >75% on `/` → the #1 bottleneck is **English in-game UI** and **M2 human PvP** (not more SEO pages!). Prioritize product conversion over adding content.
