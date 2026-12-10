# 萬象契 · Mythseal — Human-in-the-Loop Distribution & Indexing Kit

All on-site SEO/GEO infrastructure is live on `https://mythseal.com` and `https://github.com/cambridgetcg/mythseal`.
The steps below are the **off-site indexing & third-party entity citations** that require your browser login or final publish confirmation. Everything is copy-paste ready, honest about current `v0.6.1` scope (free HTML5 browser play vs fair public-info AI; human PvP on roadmap), and free of spam or exaggerated claims.

---

## 1. Search Engine Indexing (5 Minutes)

### A. Google Search Console
1. Open [Google Search Console](https://search.google.com/search-console) → **Add property** → choose **Domain** → enter `mythseal.com`.
2. Copy the Google DNS `TXT` record (`google-site-verification=...`) and add it in [Cloudflare DNS](https://dash.cloudflare.com) for `mythseal.com` (Proxy: DNS only / TTL: Auto) → click **Verify** in GSC.
   *(Alternative: if you prefer HTML file verification instead of DNS TXT, download the `googleXXXXXXXX.html` file and hand me its exact filename—I can ship it cleanly through `hosting/seo-assets.json` in one commit.)*
3. In GSC → **Sitemaps** → submit:
   ```text
   https://mythseal.com/sitemap.xml
   ```
4. In GSC → **URL Inspection** → click **Request Indexing** on these 6 priority URLs first:
   - `https://mythseal.com/`
   - `https://mythseal.com/en/`
   - `https://mythseal.com/en/urban-rivals-alternative/`
   - `https://mythseal.com/shenmoling/`
   - `https://mythseal.com/guide/`
   - `https://mythseal.com/cards/`

### B. Bing Webmaster Tools (Feeds ChatGPT Search & Copilot)
1. IndexNow (`npm run seo:indexnow`) already pushes all 59 sitemap URLs directly to Bing.
2. Open [Bing Webmaster Tools](https://www.bing.com/webmasters) → click **Import from Google Search Console** (1-click verification once step A is done) → confirm `https://mythseal.com/sitemap.xml` is listed.

### C. Cloudflare AI Crawl Control Check (1 Minute)
*(User-Agent probes on 2026-12-09 already returned `200 OK` for `Googlebot`, `bingbot`, `OAI-SearchBot`, `GPTBot`, `ClaudeBot`, `Claude-SearchBot`, and `PerplexityBot`.)*
1. Open Cloudflare Dashboard → `mythseal.com` → **AI Crawl Control / Security → Bots**.
2. Confirm **Managed `robots.txt`** is **OFF** (so our deployed `dist/robots.txt` stays authoritative) and **search/retrieval bots** (`OAI-SearchBot`, `PerplexityBot`, `Claude-SearchBot`, `Googlebot`, `Bingbot`) are **Allowed**.

---

## 2. itch.io — Playable HTML5 Listing (Top AI & Browser-Game Citation Source)

Generate the self-contained offline-safe itch.io zip (0 CORS/account errors inside itch.io's iframe):
```sh
npm run seo:itch-pack
# Output: test-results/mythseal-itch-html5.zip
```

Open [itch.io/game/new](https://itch.io/game/new) and fill in:
- **Title:** `Mythseal (萬象契) — 4-Round Pill-Bidding Strategy Card Game`
- **Project URL:** `mythseal`
- **Short description / tagline:** `Free HTML5 4-round concealed pill-bidding card game (like Urban Rivals & 神魔令) with Chinese mythology & literary heroes.`
- **Classification:** `Games` · **Kind of project:** `HTML` (upload `test-results/mythseal-itch-html5.zip`, check *This file will be played in the browser*, embed size `1280 × 760`, check *Mobile friendly* + *Fullscreen button*)
- **Cover image:** `social/og-mythseal.png` (1200×630)
- **Pricing:** `No payments` ($0 / Free)
- **Genre:** `Card Game`
- **Tags (up to 10):** `card-game`, `strategy`, `html5`, `deckbuilding`, `turn-based`, `chinese-mythology`, `bluffing`, `free-to-play`, `browser`, `singleplayer`
- **External homepage / Full web version link:** `https://mythseal.com/`
- **Description (copy-paste):**
  > **Play the full live web version (with optional cloud save backup, card encyclopedia & strategy guides) at [mythseal.com](https://mythseal.com/en/)!**
  >
  > **Mythseal (萬象契)** is a free-to-play, zero-dependency HTML5 strategy card game inspired by four-round concealed pill-bidding classics like **Urban Rivals** and **神魔令**.
  >
  > - **4-Round Mind Games (Zero Combat RNG):** Build an 8-card, ≤25-star deck, draw 4 public cards, and manage 12 Life & 12 Pills across 4 deterministic rounds (`Attack = Effective Power × (1 + Pills)` + Fury `+3 Pills / +2 Damage`). Ties break by lower stars, then round initiative.
  > - **39 Original & Classical Heroes:** Unite original Shan Hai spirits with legends from *Journey to the West*, *Romance of the Three Kingdoms*, *Dream of the Red Chamber*, *Water Margin*, and *Investiture of the Gods* (Sun Wukong, Zhuge Liang, Lin Daiyu, Guan Yu, Nezha, Pangu, Guanyin, Bull Demon King, and more).
  > - **Strict Non-P2W Fair Play:** Arena, Free Practice, and the Flaming Mountain 3-boss gauntlet normalize every card to Lv.1 stats. Alternate-art printings (AA / LAA / TR / INK) are 100% cosmetic with published pack odds and 12-pack hard pity. No download, no login wall, and no crypto wallet required.
  > - **Languages:** In-game UI supports Traditional Chinese, English, and Simplified Chinese; full English rules & 39-card math tables live at [mythseal.com/en/guide/](https://mythseal.com/en/guide/).
  > - **Honest scope:** Currently solo vs fair public-information AI (the AI never peeks at your hidden bid) across Arena, 66 campaign encounters, and Flaming Mountain; authoritative online human PvP is on the roadmap.

---

## 3. AlternativeTo.net — Direct "Urban Rivals Alternative" Citation

Open [alternativeto.net/manage-item/](https://alternativeto.net/manage-item/) (Add New Application):
- **Name:** `Mythseal (萬象契)`
- **Official Website:** `https://mythseal.com/en/`
- **Category:** `Games` → `Card Games` / `Strategy Games`
- **License:** `Free`
- **Platforms:** `Online / Web-based`
- **Alternative to:** `Urban Rivals`, `Card Hunter`, `Legends of Runeterra`
- **Description (copy-paste):**
  > Mythseal (萬象契) is a free-to-play HTML5 browser strategy card game inspired by four-round concealed pill-bidding classics like Urban Rivals and 神魔令. Players build 8-card, 25-star decks from 39 original Shan Hai and Chinese literary heroes (Sun Wukong, Zhuge Liang, Lin Daiyu, Guan Yu, Nezha, Pangu) and battle across 4 deterministic rounds using 12 Life, 12 Pills, Fury (+3 pills / +2 damage), faction resonance, and lower-star tiebreakers. Runs directly in desktop and mobile browsers with zero install, Lv.1 normalized fair Arena stats, cosmetic-only alternate art, and published booster odds. Currently solo vs fair public-information AI (66 campaign stages + Arena + Flaming Mountain); authoritative multiplayer PvP is planned on the roadmap.

---

## 4. Traditional Chinese Community Posts (巴哈姆特 / PTT `WebGame` & `C_Chat`)

**Title:** `【自製網頁遊戲】懷念《神魔令》四回合暗丹心理戰，做了一款免下載 HTML5 卡牌《萬象契 Mythseal》（免費開弈）`

**Body (copy-paste):**
> 大家好，因為一直很懷念早期 Flash 時代《神魔令》那種「4 張明牌、12 顆仙丹、四回合暗注＋怒擊、25 星組牌」的 3 分鐘心理博弈，所以自己從零寫了一款現代瀏覽器就能直接玩的原創 HTML5 策略卡牌：**《萬象契 · Mythseal》**。
>
> **先說清楚（誠實聲明）：**
> 這不是舊《神魔令》的私服或原碼復刻，而是全新原創的獨立遊戲——美術、角色文案、陣營共鳴、平衡與程式碼全部重做，目前以單人對公平 AI（擂台、66 關遊歷、火焰山三連戰）為主，真人 PvP 還在後續權威伺服器開發規劃中。
>
> **核心特色：**
> 1. **免下載、免登入、免錢包：** 打開 `https://mythseal.com/` 就能直接開一局，支援繁中／英文／簡中切換；想跨裝置備份也可用 Email 驗證碼開啟旅程閣雲端備份。
> 2. **確定性四回合暗丹公式：** `攻擊 = 有效力量 × (1 + 投入仙丹)`，怒擊 `+3 丹換 +2 傷`，同攻比低星再比先手，零隨機暴擊；AI 引擎嚴格隔離，絕不偷看玩家滑桿暗注。
> 3. **39 位山海原創＋中華經典角色：** 包含孫悟空、諸葛亮、林黛玉、關羽、哪吒、盤古，以及 WX-01《西遊》全 16 人／29 種版面（異畫 AA / 領契 LAA / 天工 TR / 墨卷 INK）。
> 4. **公平底線：** 問道擂台、切磋與火焰山一律正規化 Lv.1 基礎數值，異畫完全沒有數值加成，全卡包皆用免費金幣開啟並公開精確抽率與 12 包保底／西行印自選。
>
> - 直接開玩：`https://mythseal.com/`
> - 給神魔令老玩家的規則對照：`https://mythseal.com/shenmoling/`
> - 全 39 角色圖鑑與 0–6 丹攻擊表：`https://mythseal.com/cards/`
> - 公開程式碼：`https://github.com/cambridgetcg/mythseal`
>
> 歡迎各位老玩家試玩並直接吐槽平衡、節奏或手機操作體驗！

---

## 5. English Community Posts (`r/WebGames`, `r/digitalcards`, `r/IndieGaming`)

*(Check each subreddit's flair/self-promo rule before posting; space posts 2–3 days apart and respond genuinely to feedback.)*

**Title (`r/WebGames` / `r/digitalcards`):**
`[HTML5] Mythseal — I built a zero-dependency browser 4-round pill-bidding card game (Urban Rivals-style bluffing × Chinese mythology, free & no login)`

**Body (copy-paste):**
> Hey everyone — I missed the fast 3-minute poker-like mind games of classic 4-round concealed pill-bidding card games (like *Urban Rivals* and *神魔令*), where both 4-card hands are completely public and there's zero top-deck combat RNG.
>
> So I built **Mythseal (萬象契)** as a dependency-free HTML5 web game you can play immediately in the browser with no download, no sign-up wall, and no pay-to-win stats:
>
> - **Play free:** https://mythseal.com/ (supports English / Traditional Chinese / Simplified Chinese UI toggle in settings)
> - **English overview & exact combat math:** https://mythseal.com/en/ and https://mythseal.com/en/guide/
> - **Mechanics comparison vs Urban Rivals:** https://mythseal.com/en/urban-rivals-alternative/
> - **Public source:** https://github.com/cambridgetcg/mythseal
>
> **How it works:**
> - Build an **8-card, ≤25-star deck** → draw 4 public cards → **12 Life, 12 Pills, 4 rounds**.
> - `Attack = max(1, Effective Power × (1 + Pills) + modifiers)` · Fury costs `+3 Pills` for `+2 Damage` on win.
> - Ties break by **lower star count**, then **round initiative** (so 2-star cards genuinely matter).
> - **39 heroes** mixing original Shan Hai spirits with *Journey to the West*, *Three Kingdoms*, *Dream of the Red Chamber*, *Water Margin*, and *Investiture of the Gods*.
> - **Fair play:** Arena & Practice normalize all cards to Lv.1, alternate-art printings add zero stats, pack odds & 12-pack pity are published openly, and the AI strictly never sees your hidden bid.
>
> **Honest current scope:** Right now it's solo vs fair AI (Arena, Free Practice, 66 campaign encounters, and the 3-boss Flaming Mountain gauntlet) with optional passwordless email backup; authoritative online PvP is next on the roadmap.
>
> Would love blunt feedback on the 4-round pacing, balance, and English UI onboarding!

---

## 6. Knowledge Graph Entity (`sameAs` Upgrade Later)
Once live for a few weeks with real community links, register Mythseal on **IGDB** (`https://www.igdb.com/games/new`) and **Wikidata** (`https://www.wikidata.org/wiki/Special:NewItem`), then add the approved URLs to `sameAs` in `tools/seo/generators.mjs` and `index.html`.
