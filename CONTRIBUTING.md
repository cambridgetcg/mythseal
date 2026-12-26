# Contributing to 萬象契 · Mythseal

Read [AGENTS.md](AGENTS.md) first, then the [agent handover](docs/HANDOVER.md)
for architecture, infrastructure and setup. The
[documentation library](docs/README.md) lists every guide and says whether it
describes current behavior, a dated proposal or a dated record. Choose a bounded
task from the [roadmap](ROADMAP.md).

The public release at [mythseal.com](https://mythseal.com) runs client
**v0.6.1** (with `JOURNEY_V3_ENABLED` on; see [HOSTING.md](docs/HOSTING.md) for
the exact deployed revision and
[HANDOVER.md](docs/HANDOVER.md#current-state--2026-12-09)): the browser card
game (39 characters, WX-01, 66 encounters, the Cultural Artifact skin, Card
Passport, and preview shell locales) with email-code accounts and private v3
cloud backups of offline journeys. `main` is ahead of it with undeployed v0.7.0
build work; the literary previews stay local-only.
A merge, push or documentation change does not deploy the game or show that a
service is healthy.

## Local development

Use Node.js 22 or newer (CI runs 22), npm, Python 3.9 or newer and Git. From the
repository root:

```sh
npm ci
npm test
python3 tools/serve.py --open
```

`npm ci` installs pinned development and server tooling, including optional
platform binaries: the Playwright package, Wrangler, the Supabase SDK for the
Worker and the other `devDependencies`. Do not pass `--omit` to it. It does not
install Playwright's browsers, Foundry, Docker, Xcode or Android toolchains.
Chromium browser suites use installed Google Chrome on macOS, or the executable
in `CHROME_PATH`; for WebKit runs or a machine without Chrome, run
`npx --no-install playwright install chromium webkit`. The browser runtime stays
dependency-free HTML, CSS and native JavaScript modules; do not add runtime
packages. The Python server serves guest play on loopback, normally at
`http://127.0.0.1:4177`, and does not run `/api/*`. For account work, use
`npm run preview` (`http://127.0.0.1:8791`) as described in the handover's
[local account Worker preview](docs/HANDOVER.md#local-account-worker-preview).

The local server and the public build serve only allowlisted files. The game's
files are listed in `hosting/public-assets.json`, which also defines `dist`. The
local-only literary, art and playtest pages are listed in
`hosting/preview-assets.json` and never enter the public build. Add any new
runtime module, stylesheet or asset to the right list in the same change.
Otherwise the local server returns 404 for it, and a game file is missing from
`dist`.

## Module boundaries

- `engine.mjs` owns pure battle rules and card data. Keep randomness injectable
  and never give the AI access to the player's hidden move.
- `collection.mjs` owns exact card copies, XP and decks; `progression.mjs` owns
  the local economy, migrations and rewards.
- `profile-store.mjs` owns versioned local persistence; `app.mjs` and the
  `*-ui.mjs` modules own browser storage access and DOM behavior.
  `server/account-api.mjs` owns authenticated backup access.
- The [code ownership map](docs/HANDOVER.md#code-ownership-map) lists the rest.
  Preserve these boundaries, and avoid framework rewrites inside unrelated changes.

## Changes and checks

- Check the working tree first (`git status --short`), preserve other people's
  uncommitted work and keep one writer per artifact. Branch from current `main`
  (`git switch -c agent/<task>`) and open the pull request against `main`.
- Run the smallest checks that cover your change. The handover's
  [checks matched to the change](docs/HANDOVER.md#checks-matched-to-the-change)
  lists them. `npm test` runs the full Node suite;
  `python3 -m unittest discover -s tests -p '*_test.py'` runs the Python tests.
  Browser suites need a running local server and an explicit `GAME_URL`; see
  the [README checks](README.md#checks).
- CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml), Node 22) runs
  `npm ci`, `npm test`, the private-backup SQL tests on disposable PostgreSQL,
  the Python tests, the Forge contract fixture, `npm run build`, the preview and
  deploy dry runs and syntax checks. It runs no browser suite, so run the
  browser checks your change needs yourself and say which ones in the pull
  request.
- Preserve individual card IDs, XP, deck assignments, the legacy `shanhai.*` save
  namespaces and their migrations. Keep reward, settlement, sale/buyback,
  ownership and backup writes atomic and idempotent: a completed encounter pays
  once, and a retried grant or claim returns its original result instead of
  granting again. Offline saves and private backups never establish trusted
  online ownership or NFT rights.
- Fill in the [pull request template](.github/pull_request_template.md): the
  problem and resulting behavior, the checks you actually ran, and any save,
  ownership or platform impact.
- Update the document that owns the behavior you change. Add new documents to
  the [documentation library](docs/README.md). Record local checks in
  [VALIDATION.md](docs/VALIDATION.md) and deployments in
  [HOSTING.md](docs/HOSTING.md), keeping local, CI, hosted and browser evidence
  separate. A roadmap item is complete only with evidence.
- Deployment, hosted migrations and provider configuration are separate,
  explicitly authorized maintainer operations that follow
  [the release procedure](docs/HOSTING.md#build-and-deploy). Dry runs
  (`npm run deploy -- --dry-run`) build and bundle locally without hosted
  identity or binding calls, and deploy nothing.
- Never commit player saves, `.env` or `.dev.vars` files, wallet material,
  signing credentials, test screenshots or other generated output such as
  `test-results/` and `dist/`. Use synthetic fixtures.

## Future work and assets

Accounts and private backup APIs exist. An authoritative economy, player
trading and native applications remain optional roadmap work; follow their
dependencies and acceptance criteria before implementing them, and recheck
current store rules before introducing purchases, wallets or token utility.

Mythseal is for profit by the owner's 2026-12-26 decision, but how it will earn
is not decided (see the [roadmap](ROADMAP.md#freely-chosen-game-direction)). Do
not add payments, prices, new paid services, advertising or minting without the
owner's own yes for each. Collectible issuance stays retired until he decides;
the dated NFT designs are kept for understanding only.

Record art prompts and provenance in the matching `docs/ART*.md` file (start at
[ART.md](docs/ART.md)). Existing assets were generated for this project.
Traditional character inspiration does not grant rights to modern adaptations,
actor likenesses, fonts or third-party artwork. A generator may take reference
images only from Mythseal's own committed art
([why](docs/ART.md#reference-images--2026-10-20)). GitHub currently lists this
repository as public (whether it stays public is the owner's decision; see
[AGENTS.md](AGENTS.md)), and no open-source license has been selected.
