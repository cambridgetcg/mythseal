# 萬象集市 · the T0 Trading Post screen

**Status:** `current`, on `main` since PR #109 (merged 2026-12-10, `5e82b62`) and
not deployed. Production serves `8c42064`, deployed by the owner
([GAME-DESIGN-V070.md](GAME-DESIGN-V070.md) Decision 35), where the Trading Post is
off and its SQL is held back. Updated 2026-12-11 (PR #136, `a46ce16`, merged 2026-12-14): only the `web` build
ships the screen on `main` (hide-until-open); `--target ios` leaves it out by the
owner's Decision 36 (Apple 2.5.19), `--target android` leaves it out by the owner's
2026-12-11 follow-up (`"Yes, Android too (Recommended)"`), returning to each store
app with its own review once open, and offline `--target native` stays under
Invariant I8 (see [Which builds ship it](#which-builds-ship-it)). Once deployed on
the web, production's GET account still reports `accountFeatures.tradingPost:
false`, so 市集 shows no entry and no player reaches the screen (see "When the entry
shows"). This document owns the screen; the server routes belong to
`server/ledger-api.mjs` and
[PHASE-T-HOSTING-AND-GATES.md](PHASE-T-HOSTING-AND-GATES.md), and the rules to
[GAME-DESIGN-V070.md](GAME-DESIGN-V070.md) §12.

It is §3 item 5 of GAME-DESIGN-V070: a Trading Post screen inside 市集 with no
wallet or seal UI anywhere (Decision 1 context, C17, OW6). That document's §3 row
records it as built (PR #109, PR #128, PR #136).

## What T0 does

- Shows the player's server-side cards and **集市金幣**, kept apart from the
  journey's 金幣. Offline saves never convert.
- Opens the **集市行囊** when the server says the account has none yet, with the
  8-card starter roster. The starter cards are the active deck and cannot be traded.
  The 集市行囊 then holds every card the account owns on the server: claimed,
  bought, or back from a cancelled stall. The screen never calls it plain 行囊,
  which is the offline journey's collection.
- Takes the **daily claim**: 100 集市金幣 and 3 base cards of different
  characters per UTC day (owner, 2026-12-10). The receipt shows the three cards
  and the next claim time in local time, with "（UTC 00:00）".
- Browses open stalls (the overview's 50 newest), lists one of the player's cards
  for 20–100,000 集市金幣 for 72 h, cancels the player's own stall, and buys a stall.
- Says plainly when the player is signed out, when the Trading Post is not open,
  when the account is too new to trade (with a countdown), when trading is held in
  the region, and when the App Review sandbox limits the account.

## When the entry shows

**The entry is hidden until the Trading Post is open on the server** (the owner's
choice of 2026-12-10). Why: App Review guideline 2.1 (App Completeness) expects a
submitted build to have no feature that does not work, and an entry that only ever
says 萬象集市尚未開放 reads as one. The same rule holds on the web. For the iOS build of 0.7.0 the owner
went further on 2026-12-11 and leaves the screen out altogether (see
[Which builds ship it](#which-builds-ship-it)).

- **Open** means `GET /api/v1/account` (or `/api/native/v1/account`) reports
  `accountFeatures.tradingPost: true`. The Worker computes it from configuration
  only, with the trading handler's flag and Hyperdrive checks
  (`server/trading-worker.mjs`): `MARKET_BETA_ENABLED === 'true'`,
  `LEDGER_ENABLED !== 'false'`, a usable `env.HYPERDRIVE.connectionString`, and for
  `ios`, `android` and `desktop` callers `NATIVE_ENABLED === 'true'`
  (`tradingPostGaps` in `server/capabilities.mjs`;
  [server/README.md](../server/README.md)). Production today sets no flag and binds no
  Hyperdrive, so it reports `false`. The gateway's later checks (an HTTPS
  `APP_ORIGIN`, Supabase, and `NATIVE_SESSION_KEYS` on the native route) are not part
  of the flag; if one of them fails, the screen shows its closed phase.
  `MythsealOps.configCheck()` lists the flag's gaps in `featureGaps.tradingPost` but
  not in `problems`, since closed is the intended state until launch.
- The flag needs no sign-in, so a **signed-out** player sees the entry too when the
  Trading Post is open; the screen then invites them to sign in (the signed-out
  phase below).
- **Hidden** while the account is not looked up yet, when the lookup fails, when the
  Worker sends no `accountFeatures` or no `tradingPost` (an older Worker), and when
  it is anything but exactly `true` (`tradingPostEntryShown` in `adventure-ui.mjs`;
  `readAccountFeatures` in `account-client.mjs` reads an absent flag as `false`).
  `openTradingPost` refuses on the same test, so a stale or forged
  `trading-post-open` action opens nothing and loads nothing.
- **The lookup.** 旅程閣 and the screen ask the account API themselves; 市集 asks
  once a page, on its first visit, while the account is not known yet
  (`askTradingPost` in app.mjs runs `account.init()`, which for a signed-in player
  also reads the cloud copy, as opening 旅程閣 does). The answer redraws 市集 only
  when it opens or closes the entry. A build that does not ship the screen asks
  nothing. A side effect: the lobby's save strips then know what that lookup found,
  as they would after a visit to 旅程閣.
- The **closed** phase stays for the race in which the flag said open and the ledger
  then answers with a closing code.

## Where it opens

市集 → 商旅 → **進入萬象集市 ↗**, the last item of 商旅's paged stock, styled as one
more stall with a 44 px button, shown only when the rule above says so. app.mjs opens a dialog
(`modalKind` `trading-post`) and only then imports `trading-post-ui.mjs`, which
adds `trading-post.css` with a `<link>`. The dialog is one Back layer: ×, Escape,
the backdrop and Back close it, and navigating to 旅程閣 closes it.

The entry is not an eighth 市集 tab: the tab row is sized for seven 44 px tabs
(expansion.css: seven need 326 px; an eighth wraps to a second row on every
phone), and `tools/landscape-smoke.mjs` pins the seven. It is not a fixed row in
a module either: 商旅's card list has about 10 px to spare at 1280x720, and a
44 px row there clips the cards (`tools/viewport-smoke.mjs` caught it). As a list
item it is paged with the stock, so it takes no height from any module. A
dedicated tab is on the later list, with a tab-row redesign.

### Which builds ship it

Only the `web` build ships the screen on `main`, and shows the entry only when the
rule above says so (hide-until-open). Every store build (`native`, which Steam also
packs, `ios`, and `android`) leaves out its three files (`TRADING_POST_FILES`) and
turns `loadTradingPost` into `null` (`tools/build.mjs`, PR #136), so the entry is
hidden, nothing can load, and 市集 asks nothing:

- **`ios` (Decision 36, the owner, 2026-12-11):** "Ship accounts first
  (Recommended)" ([GAME-DESIGN-V070.md](GAME-DESIGN-V070.md) Decision 36). The
  question put to the owner cited Apple's guideline 2.5.19, "Don't include any
  hidden, dormant, or undocumented features in your app", against an iOS build
  carrying the screen hidden until the Trading Post opens. The iOS build of 0.7.0
  leaves 萬象集市 out; the Trading Post comes to iPhone in 0.7.1, with its own
  review once it is open. The web keeps the hide-until-open entry above.
- **`android` (the owner, 2026-12-11):** asked whether to keep the Android
  exclusion in PR #136, the owner answered "Yes, Android too (Recommended)"
  ([GAME-DESIGN-V070.md](GAME-DESIGN-V070.md) Decision 36). Android is not required
  for v0.7.0 (OW4), and `--target android` leaves 萬象集市 out until the Trading
  Post returns to each store app with its own review once it is open.
- **`native` (offline guest / Steam, Invariant I8):** the offline `--target native`
  build (and the Steam depot made from it) never shipped the screen and stays under
  Invariant I8 ("nothing dormant in a store binary").

## States

| Phase | What the player sees | When |
| --- | --- | --- |
| loading | 正在開啟萬象集市… | Opening, or re-reading after a retry |
| signed-out | 登入後即可使用萬象集市, and a button to 旅程閣 (`data-action="account-open"`) | The account client has no signed-in account. **No ledger request is made.** |
| closed | 萬象集市尚未開放。你的旅程不受影響。 No error styling, no `role=alert`, no retry, no polling | Any closing answer (below); with the entry rule, only when the ledger closes after GET account said open |
| invite-only | 萬象集市目前只向受邀旅人開放。 | 403 `BETA_INVITE_REQUIRED` |
| needs-starter | 開設集市行囊：領取 8 張起始戰卡（出戰牌組，不可交易）。開設滿 24 小時後才可上架與購入。 | 404 `UNKNOWN_ACCOUNT` from `GET /ledger/account` |
| account-changed | 登入帳戶已改變 and a retry | 409 `ACCOUNT_MISMATCH` after one automatic re-read |
| unavailable | 暫時連不上萬象集市 and a retry | Network failure, timeout, 5xx, `AUTH_UNAVAILABLE`, `ORIGIN_REJECTED` |
| ready | Five tabs: 狀態, 每日, 攤位, 我的, 上架 | The account, overview and daily-claim reads answered |

**Closing answers:** 503 `MARKET_BETA_DISABLED`, `MARKET_BETA_UNAVAILABLE`,
`NATIVE_DISABLED`, `NATIVE_UNAVAILABLE`, `native_unavailable` (the native carrier
with no plugin), `LEDGER_DISABLED`, `LEDGER_UNAVAILABLE`; 404 `NOT_FOUND` (no
market engine); 404 `not_found`, which is what production answers today, because
the account Worker owns every `/api` path and the gateway is mounted nowhere; and
any 404, 503 or 2xx that is not JSON.

**Notes inside ready**, learned only from a refused write because no read exposes
them. Until one is learned, 狀態 states the rule, 集市行囊開設滿 24 小時後，才可上架與購入。,
and never says that trading is open: a new 集市行囊 and an EU or EEA player would
both be refused. The 24 h clock starts when the 集市行囊 is opened (the ledger
account's `created_at`), so the screen says 集市行囊, not 帳戶. It does not start a
countdown of its own after the starter, because App Review sandbox accounts are
exempt and would be held for nothing. A learned `tradableAt` and region hold are
kept in memory for the page, per account id, so closing and reopening the dialog
keeps them; a page load forgets them, and a passed `tradableAt` is dropped.

- **Too new** (403 `TRADE_ACCOUNT_TOO_NEW`, `tradableAt`, `retryAfterSeconds`):
  狀態 shows "還需 X 小時 Y 分 · 可於 {local time} 開始交易" as `role=timer
  aria-live=off`, updated each minute. Buying and listing are disabled until the
  injected clock passes `tradableAt`. The daily claim is not age-gated.
- **Region hold** (451 `REGION_HOLD`): trading and the daily claim are paused in
  the EU and EEA; cards and coins are safe, and browsing and cancelling stay open.
- **Review sandbox** (403 `REVIEW_COUNTERPARTY_REQUIRED`, `REVIEW_COIN_CAP_EXCEEDED`):
  the account trades only with the review counterparty, under a cap.
- **Trading paused** (503 `REVIEW_SANDBOX_UNCONFIGURED`, `…_MISCONFIGURED`,
  `…_UNAVAILABLE`): trade writes are paused; browsing and cancelling stay open.
- **Claim taken** (409 `DAILY_CLAIM_ALREADY_TAKEN`, `nextClaimAt`) and claim
  unavailable (503 `DAILY_CLAIM_UNAVAILABLE`).
- **Rate limited** (429): the request is refused; the poll waits `Retry-After`.

## Routes and shapes

`trading-post-core.mjs` `LEDGER_ROUTES` is the only way the client builds a URL.
Listing ids must match `ms-trade-[0-9]{6,}` and asset ids `ms-asset-[0-9]{6,}`
before a path is built; an events cursor must match `[A-Za-z0-9._:~-]{1,128}`.

| Call | Route | Notes |
| --- | --- | --- |
| Account | `GET /api/v1/ledger/account` | `{publicId, coins, revision, activeDeckAssetIds, assets[], …}`; the screen keeps publicId, coins, the deck and each asset's id, template, printing, custody, xp and level, and drops everything else |
| Starter | `POST /api/v1/ledger/starter` | Body `{}`; `STARTER_ALREADY_GRANTED` just reloads |
| Overview | `GET /api/v1/ledger/market/overview` | Uses `listings` only |
| Daily status | `GET /api/v1/ledger/daily-claim` | `{claimedToday, nextClaimAt, coins, cardsPerClaim}`; the server's values win over the 100/3 fallbacks |
| Daily claim | `POST /api/v1/ledger/daily-claim` | Body `{}`; 201 `{coins, accountCoins, cards[3], nextClaimAt}` |
| List | `POST /api/v1/ledger/market/listings` | `{assetId, priceCoins, durationHours: 72}`; no note |
| Cancel | `DELETE /api/v1/ledger/market/listings/:id` | No body |
| Buy | `POST /api/v1/ledger/market/listings/:id/buy` | Body `{}` |
| Events | `GET /api/v1/ledger/market/events?after=` | On `main` since PR #107: `{events[], cursor, retryAfterSeconds}`; polled only when it answers (below) |

The legacy `GET /api/v1/ledger/listings` is not used. No route the client can
build names a wallet, a seal or a collectible.

**Stalls shown to the player (LG11):** a seller handle outside
`PRESET_TRADER_HANDLES` reads 旅人, a note code outside `PRESET_TRADE_NOTES` is left
out, and no other server text is shown. "Mine" is a stall whose `sellerPublicId`
is the player's `publicId` or whose asset is one of the player's own. A card the
ledger says is `listed` but that is not among the 50 newest stalls shows as 攤位中.

## Carriers

`account-client.mjs` gives its own `fetchImpl` and `withSessionLock` to the
screen through `getTransport()`, so the screen builds no transport of its own:

- **web:** same-origin requests with the cookie session, `credentials:
  'same-origin'`, the browser session lock, and the exact Origin on writes.
- **ios, android (when the screen returns to each store app with its own review
  once open, starting with iPhone in 0.7.1):** the controller was built with
  `__MYTHSEAL_NATIVE_ACCOUNT__.transportOptions()`, so the screen uses that one
  envelope queue. `account-native-transport.mjs` rewrites `/api/v1/ledger/*` to
  `{apiOrigin}/api/native/v1/ledger/*`, forces `credentials: 'omit'`, adds
  `Authorization: Mythseal …` and the binding signature, and stores a rotated
  envelope before the response returns. (`transportOptions()` makes a new queue on
  every call, which is why the screen must not call it.)
- **native (offline):** `account-offline.mjs` answers `getTransport()` with `null`.

Every request also sends `Accept: application/json`, `cache: 'no-store'` and
`X-Mythseal-Account` (the gateway's stale-tab guard), runs under the session lock,
and aborts after 15 s. A write refused with 401 `session_refresh_required` does
`GET /ledger/account` and retries once with the same key. Any other 401 runs
`account.invalidateSession()` and `account.init()` once, as app.mjs's
BroadcastChannel handler does, then reloads; a second 401 shows signed-out.

## Idempotency

Every write carries an `Idempotency-Key` of `tp-` and a random UUID, one per
intent (claim; starter; list a given card at a given price; cancel or buy a given
stall). The key is kept across a network failure or a timeout and reused when the
player presses 確認 again; it is dropped on success, on a definite refusal, or
when the intent changes. A failed confirmation stays open for that retry.

## Polling

On mount the screen probes `GET …/market/events` once with no cursor:

- A valid `{events[], cursor, retryAfterSeconds}` switches to events mode, with the
  delay clamped to 5–60 s (15 s by default). Non-empty events refresh the account
  and the overview, debounced 1.5 s.
- 404, 405 or another shape falls back to refreshing the overview and the account
  every 30–60 s (30 s plus injected jitter).
- 429 waits `retryAfterSeconds` (or 60 s); network failures and 5xx back off 15,
  30, then 60 s.
- Polling stops on closed, signed-out or account-changed, pauses while the page is
  hidden, and stops once the dialog's root leaves the document, so nothing polls
  after the dialog closes. Clocks, timers and randomness are injected.

## Text, accessibility and motion

- zh-Hant only, through `registerCatalog()` and `t()` from `i18n.mjs`, as the
  Stage does. Store builds are zh-Hant only; on the web preview locales, `t()`
  falls back to zh-Hant. Every error code the client classifies has its own
  message; server messages (English) are never shown.
- Every control is a `<button type=button>`, the sell form's submit button, a
  radio inside its `<label>`, or the price `<input type=number inputmode=numeric
  min=20 max=100000 step=1>` with a `<label>` and `aria-describedby` for its help
  and its live 5% fee and net line. Submit stays disabled until a card is chosen
  and the price is valid.
- The heading (`tabindex=-1`) takes focus on first load; after the claim the
  receipt takes focus, and after any other outcome the `role=status` line does.
  The root has `aria-busy` while a request is in flight, and buttons are disabled.
  Each card tile has `role=img` and an `aria-label` (name, printing, Lv). Buy and
  list confirm inline (確認 or 取消); cancel does not.
- Nothing in the module animates. `trading-post.css` turns transitions and
  animations off under `body[data-motion="reduce"]` and `prefers-reduced-motion`.
- `scene-dialogs.mjs` `prepareDialog` leaves `.trading-post-surface` as it is; the
  shell's viewport pages its five modules, and each module scrolls on its own.

## Payload and builds

- `tools/payload-budget.mjs` `LAZY_ENTRIES` lists `trading-post-ui.mjs` and
  `trading-post.css`. The first-visit closure does not descend into them, and the
  tool throws if any file loads one statically (an import statement, an HTML
  src/href, a CSS `@import`). `report.lazy` measures the screen's own files
  (about 24 KiB gzip) for information; the gate is unchanged and passes.
- `hosting/public-assets.json` lists `trading-post-core.mjs`, `trading-post-ui.mjs`
  and `trading-post.css`.
- `tools/build.mjs`: `TRADING_POST_FILES` (`trading-post-core.mjs`,
  `trading-post-ui.mjs`, `trading-post.css`) is omitted from `--target ios` by the
  owner's Decision 36 (Apple 2.5.19), from `--target android` by the owner's
  2026-12-11 follow-up ("Yes, Android too (Recommended)"), and from offline
  `--target native` under Invariant I8 for v0.7.0 (`STORE_EDITS` rewrites
  `loadTradingPost` to `null` and `assertStoreLeavesOutTradingPost` checks
  `localReferences()` — catching quoted HTML `src`/`href`, CSS `@import`/`url()`,
  and static or quoted dynamic `.mjs` imports, though not template-literal imports
  or `new URL()`), so only the `web` build ships the files and lists
  `trading-post-ui` in `enabledFeatures` and `trading-post` in
  `runtimeGatedFeatures`. Every store build also continues to refuse any shipped
  file that names a wallet-link or seal route or the snapshot's linked addresses
  (`STORE_WALLET_ROUTE_RE`).
- The screen imports only `i18n.mjs`, `engine.mjs`, `card-presentation.mjs` and its
  own core; never `market-core.mjs`, `market-tab-adapter.mjs` (which stays
  preview-only under C19) or any save module.

## Checks

- `tests/trading-post-core.test.mjs`: constants pinned to `market-core.mjs`, prices
  and fees, routes and ids, headers and keys, the refresh retry, the timeout, the
  classification, every state through a scripted ledger
  (`tests/support/trading-post-ledger.mjs`), keys reused after a network failure,
  the poll plan, and the native carrier sharing the account controller's queue.
- `tests/trading-post-ui.test.mjs`: markup for every phase and note, 狀態's rule
  in place of a promise, 集市行囊 rather than 行囊 in every string, catalog
  coverage, no wallet vocabulary, LG11, the fallback tile, the 市集 entry and its
  rule (hidden when `tradingPost` is unknown, absent or false, shown when true,
  signed in or out), app.mjs's gate, opener and once-a-page lookup, the import
  list, `prepareDialog`, and the controller on a fake DOM, including the learned
  holds kept across mounts and per account.
- `tests/account-features.test.mjs`: `tradingPost` is false on production's
  configuration (`wrangler.jsonc`), false when any prerequisite is missing, true
  when all are present (web, ios, android, desktop), reported by web and native
  GET account, and in agreement with the trading handler's fail-closed answers.
- `tests/trading-post-build.test.mjs`: real web, native, ios and android builds.
- `tests/asset-pipeline.test.mjs`: the lazy entries and the static-load refusal.
- `npm run test:trading-post` (`tools/trading-post-smoke.mjs`): a loopback server
  and the scripted ledger behind `context.route`, reduced motion, 390x844 and
  1280x800. Its GET account reports `tradingPost: true`; with `false`, without the
  flag and without `accountFeatures`, 市集 has no entry, asks GET account once, and
  a forged `trading-post-open` opens nothing. Then closed, signed-out, starter, claim, list, cancel, buy, too-new and
  region, the countdown kept after closing and reopening, 狀態's rule straight
  after the starter, and 集市行囊 in the buy and cancel receipts; lazy loading,
  focus, Escape and Back, no request after closing, no wallet or seal request,
  no console errors and no horizontal overflow.
  Screenshots are kept in `test-results/` only with `KEEP_SCREENSHOTS=1`;
  `BROWSER=webkit` runs it in WebKit.

## Later (not built)

- Barter (以契易契), the want board (求購懸賞) and friend codes (契書暗號).
- The social layer: wishlist, price alerts, notifications and the inbox, and a
  dock badge through `market-tab-adapter.mjs`, which stays preview-only (C19).
- Showcase and profile, and the report and block UI.
- Trade-note presets and a duration choice when listing; filters, sort and search.
- Deck editing through `POST /ledger/deck`, so starter cards can be freed.
- The card passport and provenance, and the reference price band.
- A dedicated 市集 tab, with a tab row redesigned for eight.
- Server read fields for `tradableAt`, the region hold and "my listings", so the
  screen need not learn them from a refused write or from the 50 newest stalls
  (requests to the server pod).
- Steam, which ships the offline native build today (Invariant I8).
- iPhone and Android: the Trading Post returns to each store app with its own
  review once it is open (iPhone in 0.7.1, Decision 36; Android per the owner's
  2026-12-11 "Yes, Android too (Recommended)").
