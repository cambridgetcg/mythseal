# Onboarding, tutorial and key art — provenance record

Status: `mixed · 2026-10-20` (revised `2026-12-10` under the owner's 2026-12-09 decisions in [GAME-DESIGN-V070.md §12](GAME-DESIGN-V070.md#12-decisions-for-the-owner)). The original 2026-10-20 proposal and 2026-10-21 ArtCraft 上架 gate are preserved below as dated history. On 2026-12-02, eight planned assets (`G-01`, `T-02`, `T-01`, `K-01`, and `T-07a–d`) were generated with Antigravity's built-in `image-generator` subagent (not ArtCraft) and committed in PRs #44 and #48 (`225d6a0`, `b708680`); their backfilled provenance blocks are under [Selected images](#selected-images). The illustrated 入門卷 (T2) remains ungenerated.

Owner decisions of 2026-12-09 that now govern this record ([GAME-DESIGN-V070.md §12](GAME-DESIGN-V070.md#12-decisions-for-the-owner)):

- **Decision 11 (a):** Accepted the live 2026-12 art and adopted the 2026-12-01 art direction ("Mineral Pigment, Ink & Lacquer Chiaroscuro") once provenance records are backfilled.
- **Decision 12 (b):** Lossless transcodes from a generator's original format are allowed when both the original file's SHA-256 and the committed repository file's SHA-256 are recorded.
- **Decision 21 (c):** Any image generator whose provenance record meets the template below may be used for new art.
- **Decision 22 (b):** Owner sign-off on art is required before store submission (not before merge). Every 2026-12 record below is marked awaiting owner sign-off before store submission.
- **Decision 24 (a):** Agents may not train a style LoRA on committed Mythseal art.
- **Decision 25 (c):** T2 primer art uses generators approved under Decision 21 (c), not ArtCraft (ArtCraft was not used per OW7).
- **Decision 26 (b):** Only store listings count as 上架; serving art on `mythseal.com` does not count as 上架.

The earlier owner decisions of 2026-10-20 behind the original proposal:

- The first tutorial packet, T1 (初見提點 first-visit hints, a 詞彙 glossary
  and tappable header resources), needs no new art.
- An illustrated 入門卷, T2, with ArtCraft art comes later, not now.
- New art may use reference images, but only Mythseal's own committed art. The
  reason and the way to record it are in
  [ART.md · Reference images](ART.md#reference-images--2026-10-20).

## Planned assets

From the backlog of an asset audit on 2026-10-20 (a working note, not in this
repository). Sizes are targets; each block records the real output size and
format.

| ID | Asset | Purpose | Target | Priority |
| --- | --- | --- | --- | --- |
| K-01 | Master key art | First-launch title, store screenshot caption backgrounds, the web share image, the 入門卷 opening | 3:2 1536×1024 and 2:3 1024×1536; no text; a quiet area for a title set in code; the faction palettes; the existing cast or a 霧隱渡口 vista | P1 |
| T-01 | Guide figure: 守渡弈者 | The guide's face in the 入門卷 | 2:3 1024×1536, waist-up, face in the upper third, paper lantern, quiet background; any bust crop is made by tooling | P1 · identity brief first (below) |
| T-02 | 霧隱渡口 ferry and shore | Tutorial and arrival backdrop, replacing the `world-map.png` crop in `mist-gate.css` | 2:3 and 3:2; no faces; lantern, ferry, mist; lower ~40% quiet; mist and water motion stays in CSS | P1 |
| T-07 | Rule-tile vignettes ×4: 藏鋒, 決勝, 共鳴, 破局 | Headers for the four tiles of the 弈道 rules dialog and the 入門卷 chapters | 3:2 1536×1024, derivative 768×512; no text, numbers or diagram | P2 |
| G-01 | 洞府 lobby backdrop | "A place to return to" ([IMMERSION](IMMERSION.md)), replacing the `world-map.png` crop behind the lobby in `navigation.css` | 2:3 and 3:2; a quiet centre for the deck | P2 |

**T-03 to T-06 are not generated.** The rule diagrams (T-03: 力 ×（1 ＋ 仙丹）,
the tie-break, 共鳴), the card-anatomy explainer (T-04: the live card markup
with callouts), the four faction emblems (T-05) and the 仙丹 and 怒擊 glyphs
(T-06) need exact numbers, Traditional Chinese text or the code-drawn UI's own
shapes, and Mythseal's art carries no text. They are drawn in SVG or HTML from
the engine's values, and the code is their record, not this file.

**T-01 is 守渡弈者, not 渡影.** 守渡弈者 is the Mist Gate's guardian and AI
opponent. The arrival line names the waiting figure 掌燈人 (「渡船停在霧中，
掌燈人正等你落下第一子。」) and the guardian's lines that follow are labelled
守渡弈者 (`mist-gate-ui.mjs`); this record treats them as one figure, and the
brief should confirm it. The campaign's 無字渡口 encounter returns to the
same 掌燈人 (`campaign-content.mjs`). Today the guardian is drawn only as the
code SVG lantern, with no portrait. 渡影 (無岸舟人) is a different character: a
playable 月隱 card whose portrait is cell 6 of `assets/portraits.png`, prompted
as a "masked male mist ferryman with indigo robes and a paper lantern"
([ART.md](ART.md#exact-generation-prompt)). Both carry a lantern by the water,
so T-01's brief has to make the guardian read as a separate person, and 渡影's
cell is not an identity reference for him. (The audit's draft target suggested
月隱 indigo and silver, which is 渡影's palette too; the brief decides.)

## Provenance fields, one block per selected image

Copy this block under a dated heading in [Selected images](#selected-images)
for each selected file. Write "not shown" or "unknown" rather than guessing.

```text
ID / repository path:
Purpose:
Generation date (YYYY-MM-DD, timezone):
Tool and route (any generator approved under Decision 21 (c); version if shown):
Provider + model (as the tool names it; "not shown" if absent, never inferred):
Settings (aspect ratio, resolution, quality, batch size, system prompt on or off):
Exact prompt (verbatim, as sent):
Prompt SHA-256 (UTF-8 bytes of the exact prompt, no trailing newline):
Reference files (none, or each as repository path + SHA-256 of the committed file; for a crop, also the crop rectangle and the SHA-256 of the bytes uploaded):
Output format, size in pixels and byte size:
Output SHA-256 (original file and repository copy — equal for byte-for-byte copies, or both hashes recorded for lossless transcodes under Decision 12 (b)):
C2PA summary (claim generator, softwareAgent, actions, created time; "none" if absent):
Selection notes (candidates seen and why this one; visual review: no text, pseudo-glyphs or visible watermark, fully clothed, no gore, identity consistent with its references; fit checked at 390 and 1440 widths):
Rejected candidates (SHA-256 each; kept privately, not committed):
Owner approval (the brief and the selection, each with its date; sign-off required before store submission under Decision 22 (b)):
```

What these fields have to work around:

- **No seed, and no local prompt.** ArtCraft's image request has no seed
  field, so an output cannot be regenerated. The desktop app's local task
  database keeps only a token for the prompt; the text lives on Storyteller's
  server. Copy the exact prompt into the block when you generate.
- **The prompt sent can differ from the prompt typed.** ArtCraft's request has
  an `enable_system_prompt` option, and where that system prompt's text comes
  from is unknown. Record the setting; whether to keep it off is the owner's
  call.
- **Model names.** Record the model as ArtCraft's menu names it; a menu label
  may name a family rather than a version. Read the C2PA credential separately
  with a read-only parse of the file's chunks, as
  [ART-LZ01](ART-LZ01.md#embedded-content-credentials-c2pa) does. Whether a
  credential survives depends on the provider.
- **Style continuity.** All 38 pre-2026-12 PNGs committed under `assets/` carry an
  `OpenAI Media Service` credential naming `gpt-image` (read-only chunk parse,
  2026-10-20; re-verified 2026-12-10). The 11 PNGs added on 2026-12-01/02
  (3 studies in [ART-STUDIES.md](ART-STUDIES.md) and 8 live images below) carry
  no C2PA chunk. On 2026-12-09 the owner adopted the 2026-12-01 art direction
  (Decision 11 (a)), allowed any image generator whose record meets this
  template (Decision 21 (c)), and barred training a style LoRA on committed art
  (Decision 24 (a)).

## ArtCraft: what is known and what is pending

**2026-12-09 update (Decisions 25 (c) and 26 (b)):** ArtCraft was never used
(OW7), and the owner decided on 2026-12-09 that T2 primer art will use
generators approved under Decision 21 (c) rather than ArtCraft (Decision 25 (c)),
and that only store listings count as 上架, so serving art on `mythseal.com`
does not count as 上架 (Decision 26 (b)). The 2026-10-20/21 ArtCraft assessment
below is kept as historical context in case ArtCraft is ever reconsidered.

Checked on 2026-10-20 from ArtCraft's public source (desktop v0.41.0, released
2026-09-26), its websites and the storyteller.ai terms. Nothing was installed,
signed in to or generated for this record.

- **ArtCraft has no terms of its own.** `getartcraft.com/terms` and
  `getartcraft.com/privacy` return 404 (rechecked 2026-10-20). The only terms
  found are storyteller.ai's: "Last updated November 18, 2022", from "Learning
  Machines, Inc, doing business as Storyteller", under the laws of the State of
  Georgia. That they govern ArtCraft is inferred, not confirmed. The macOS app
  is signed by the Apple Developer ID "Learning Machines LLC", a different
  entity name.
- **Those terms give Storyteller a broad licence.** They say "We do not assert
  any ownership over your Contributions", and also that you grant Storyteller
  "an unrestricted, unlimited, irrevocable, perpetual, non-exclusive,
  transferable, royalty-free" licence over them, and that "Contributions may be
  viewable by other users of the Site and through third-party websites."
  Whether ArtCraft's uploads are public by default is unknown. A reference
  image uploaded to ArtCraft is a contribution too, so the licence would also
  reach the Mythseal art used as a reference.
- **Prompts and outputs go to Storyteller.** On the default route (Storyteller
  credits) the prompt and the images go to Storyteller's servers. With a
  bring-your-own fal key, ArtCraft still creates the prompt record on
  Storyteller and uploads the result to its library (seen in source). The web
  app at `app.getartcraft.com` uploads in the same way. ArtCraft's licence file
  at v0.41.0 says "Generated assets are yours" and its website says "Your work
  stays yours"; neither is a service agreement. The terms of the model
  providers behind ArtCraft (OpenAI, Google, Black Forest Labs, ByteDance) have
  not been checked one by one.
- **Written confirmation before 上架 · decided 2026-10-21.** Mindicraft
  Limited is the App Store publisher ([IOS-FIRST-FLIGHT](IOS-FIRST-FLIGHT.md)).
  Asked whether Storyteller's written confirmation that Mindicraft may use
  ArtCraft outputs commercially must come before an output is committed, or
  only before 上架, the owner chose 上架 on 2026-10-21: no ArtCraft output
  goes 上架 (on the store: its release or its listing) until that
  confirmation is in hand, and committing an output to this repository before
  then is allowed. This record's reading, not the owner's words, of why 上架
  is the point: the confirmation concerns Mindicraft's commercial use, which
  the store release starts. The confirmation has not been requested or
  received; the same request can ask whether uploads and outputs are kept
  private. Separately open: how Mindicraft holds the rights to Mythseal's art
  at all (App Review Guideline 5.2.1).
- **Committing is publishing.** The repository is public
  ([AGENTS.md](../AGENTS.md)), so a committed output is published at once,
  which the decision above allows. Not yet asked: whether serving an output on
  `mythseal.com` counts as 上架, and whether a store build that is neither
  released nor listed does, such as an Xcode Cloud build for TestFlight
  testers, made by the same `npm run build:native` as the release.
- **ArtCraft's built-in library is third-party material.** Its 3D kits,
  characters, skyboxes and sounds include items whose rights are unclear (the
  NOTICE file on its main branch lists third-party material). Under the
  reference principle they are neither references nor assets for Mythseal.

## When an image is committed

- Copy the selected original byte for byte under `assets/`, or commit a
  lossless transcode (e.g., JPEG to PNG with no resizing, cropping, or color
  edits) with both the original's and the committed file's SHA-256 hashes
  recorded (Decision 12 (b), 2026-12-09). Bytes never change behind a committed
  path; a revision is a new file with a new name.
- Mark new records awaiting owner sign-off before store submission until the
  owner signs off (Decision 22 (b), 2026-12-09).
- Add a SHA-256 table for the committed files to this record, with a test that
  checks it, as `tests/liaozhai-content.test.mjs` checks
  [ART-LZ01's table](ART-LZ01.md).
- A file in an allowlist needs a runtime reference in the same change:
  `tools/content-registry.mjs` rejects a publicly allowlisted asset that
  nothing playable references (`public-orphan`).
- Ship derivatives (crops, WebP) only from deterministic tooling, keeping the
  original and its hash
  ([pipeline](CONTENT-RELEASE-PIPELINE.md#2-插畫製作與可重建加工)). 入門卷
  panels are not first-screen assets.

## Selected images

The eight 2026-12-02 PNGs below were committed in PR #44 (`225d6a0`,
`2026-12-02T11:03:55Z`, merged `2026-12-02T11:07:06Z`) and PR #48 (`b708680`,
`2026-12-02T15:46:45Z`, merged `2026-12-02T15:50:00Z`) and are live on
`mythseal.com` as deterministic WebP derivatives built by `tools/assets/build.mjs`
(`assets/derivatives.json`, `assets/derived/manifest.json`). On 2026-12-10 each
entry was backfilled to the full provenance template above under the owner's
2026-12-09 Decisions 11 (a), 12 (b), 21 (c), 22 (b) and 26 (b). Repository PNG
dimensions, byte sizes, chunks, CRC32 integrity, C2PA absence and SHA-256
digests were recomputed directly from the committed files via
`tools/assets/inspect.mjs`, and each PNG was visually re-inspected on
2026-12-10. Original generated JPEG files were never committed to this
repository; their SHA-256 digests are preserved from commits `225d6a0` and
`b708680` and cannot be re-hashed from the tree. Unrecorded fields (verbatim
prompts, prompt hashes, model names, generation settings, candidate counts and
rejected candidate hashes) are marked `unknown` or `not shown` rather than
reconstructed.

### 2026-12-02 · Sanctuary (`G-01`), Mist Gate Shore (`T-02`), and Ferry Keeper (`T-01`)

Committed in `225d6a0` (PR #44). Recorded as generated via Antigravity's built-in `image-generator` subagent (same route and lossless `sips -s format png` pipeline recorded in [ART-STUDIES.md](ART-STUDIES.md); zero third-party ArtCraft assets or external reference images). Display WebP derivatives are deterministically built via `tools/assets/build.mjs` (`assets/derivatives.json`, min calibrated Y-SSIM `>= 0.948`).

| ID | Repository PNG | Dimensions | Bytes | Repository PNG SHA-256 | Original JPEG SHA-256 |
| --- | --- | --- | ---: | --- | --- |
| G-01 | `assets/scenes/sanctuary.png` | 1264×848 | 1,804,556 | `86eb7e526e6d327349ad89dfe7f3cc28d539a0b739d77c5aa312ec552e18f453` | `bb604a85191aef6b19a16b758ff276e17c9cdc103b05e495b765703f9e47752d` |
| T-02 | `assets/scenes/mist-gate.png` | 1264×848 | 1,659,859 | `0e678e88195c09ddb5ed8b4392380f9b17f9c9872195ae50f3c76ac880978a97` | `11660d4c3eaa270edbca6a1735f03137c8efe52414475df16acb6f5f5bd4cc86` |
| T-01 | `assets/scenes/ferry-keeper.png` | 848×1264 | 1,586,139 | `e3cce5760b2f9cc20667fad9aa06774eaaf8629e90a83ae4517ee28682721896` | `27cb9ddb7e7599ab66aa19fb2004fb51ad90b5300e7f26369fcb77bccdc3a53f` |

#### `G-01` — `assets/scenes/sanctuary.png`

```text
ID / repository path: G-01 / assets/scenes/sanctuary.png
Purpose: 洞府 lobby backdrop (navigation-ui.mjs, navigation.css), replacing the stretched world-map.webp crop; shipped as assets/derived/display/scenes/sanctuary.webp (1120x752, 115,720 B, Y-SSIM 0.9481)
Generation date (YYYY-MM-DD, timezone): 2026-12-02 (commit 225d6a0 timestamp 2026-12-02T11:03:55Z; exact generation time and timezone unknown)
Tool and route: Antigravity built-in image-generator subagent, followed by lossless macOS sips -s format png transcode (as recorded in commit 225d6a0; tool version unknown)
Provider + model: not shown
Settings: ~3:2 landscape (1264x848 output; PNG pHYs/eXIf carries 300 DPI); quality, batch size and system prompt setting unknown
Exact prompt (verbatim, as sent): unknown (not recorded when committed in 225d6a0)
Prompt SHA-256: unknown
Reference files: none (recorded in 225d6a0 as zero ArtCraft or external reference images; no Mythseal reference file recorded)
Output format, size in pixels and byte size: PNG 8-bit RGB (no alpha), 1264x848, 1,804,556 bytes (chunks: IHDR, sRGB, eXIf, pHYs, IDAT, IEND; CRC32 valid); lossless transcode from generated JPEG (original JPEG byte size unknown; original JPEG not committed)
Output SHA-256 (original and repository copy, Decision 12 (b)): original JPEG bb604a85191aef6b19a16b758ff276e17c9cdc103b05e495b765703f9e47752d (recorded in 225d6a0, not re-verifiable from repo); repository PNG 86eb7e526e6d327349ad89dfe7f3cc28d539a0b739d77c5aa312ec552e18f453 (verified 2026-12-10)
C2PA summary: none (verified 2026-12-10 via tools/assets/inspect.mjs: no caBX chunk; eXIf holds resolution/ExifIFD pointer only)
Selection notes: candidates seen unknown. Visual review (re-verified 2026-12-10): nocturnal mountain pavilion overlooking misty peaks and stone arch bridge with glowing table lantern and incense burner; quiet dark-teal left negative space for lobby title and deck; zero figures, text, pseudo-glyphs, seals, visible watermarks or borders. Browser smokes recorded in PR #44 (viewport, navigation, landscape, native); owner visual check pending.
Rejected candidates: unknown (none recorded)
Owner approval: brief none recorded before generation; on 2026-12-09 the owner accepted the live 2026-12 art and adopted the 2026-12-01 direction once records are backfilled (Decision 11 (a), docs/GAME-DESIGN-V070.md §12); selection awaiting owner sign-off before store submission (Decision 22 (b)).
```

#### `T-02` — `assets/scenes/mist-gate.png`

```text
ID / repository path: T-02 / assets/scenes/mist-gate.png
Purpose: 霧隱渡口 ferry and shore backdrop (mist-gate.css), replacing the stretched world-map.webp crop; shipped as assets/derived/display/scenes/mist-gate.webp (1120x752, 37,826 B, Y-SSIM 0.9480)
Generation date (YYYY-MM-DD, timezone): 2026-12-02 (commit 225d6a0 timestamp 2026-12-02T11:03:55Z; exact generation time and timezone unknown)
Tool and route: Antigravity built-in image-generator subagent, followed by lossless macOS sips -s format png transcode (as recorded in commit 225d6a0; tool version unknown)
Provider + model: not shown
Settings: ~3:2 landscape (1264x848 output; PNG pHYs/eXIf carries 300 DPI); quality, batch size and system prompt setting unknown
Exact prompt (verbatim, as sent): unknown (not recorded when committed in 225d6a0)
Prompt SHA-256: unknown
Reference files: none (recorded in 225d6a0 as zero ArtCraft or external reference images; no Mythseal reference file recorded)
Output format, size in pixels and byte size: PNG 8-bit RGB (no alpha), 1264x848, 1,659,859 bytes (chunks: IHDR, sRGB, eXIf, pHYs, IDAT, IEND; CRC32 valid); lossless transcode from generated JPEG (original JPEG byte size unknown; original JPEG not committed)
Output SHA-256 (original and repository copy, Decision 12 (b)): original JPEG 11660d4c3eaa270edbca6a1735f03137c8efe52414475df16acb6f5f5bd4cc86 (recorded in 225d6a0, not re-verifiable from repo); repository PNG 0e678e88195c09ddb5ed8b4392380f9b17f9c9872195ae50f3c76ac880978a97 (verified 2026-12-10)
C2PA summary: none (verified 2026-12-10 via tools/assets/inspect.mjs: no caBX chunk; eXIf holds resolution/ExifIFD pointer only)
Selection notes: candidates seen unknown. Visual review (re-verified 2026-12-10): nocturnal misty river landing with stone steps, hanging lantern on wooden pole, moored wooden skiff and distant pagoda silhouette; quiet left water and lower ~40% for UI overlay; zero faces, figures, text, pseudo-glyphs, visible watermarks or borders. Browser smokes recorded in PR #44; owner visual check pending.
Rejected candidates: unknown (none recorded)
Owner approval: brief none recorded before generation; on 2026-12-09 the owner accepted the live 2026-12 art and adopted the 2026-12-01 direction once records are backfilled (Decision 11 (a), docs/GAME-DESIGN-V070.md §12); selection awaiting owner sign-off before store submission (Decision 22 (b)).
```

#### `T-01` — `assets/scenes/ferry-keeper.png`

```text
ID / repository path: T-01 / assets/scenes/ferry-keeper.png
Purpose: 守渡弈者 guide portrait for Mist Gate arrival and result (mist-gate-ui.mjs, mist-gate.css), distinct from playable card 渡影; shipped as assets/derived/display/scenes/ferry-keeper.webp (440x656, 18,708 B, Y-SSIM 0.9627) and ferry-keeper.thumb.webp (240x358, 6,834 B, Y-SSIM 0.9636)
Generation date (YYYY-MM-DD, timezone): 2026-12-02 (commit 225d6a0 timestamp 2026-12-02T11:03:55Z; exact generation time and timezone unknown)
Tool and route: Antigravity built-in image-generator subagent, followed by lossless macOS sips -s format png transcode (as recorded in commit 225d6a0; tool version unknown)
Provider + model: not shown
Settings: ~2:3 portrait (848x1264 output; PNG pHYs/eXIf carries 300 DPI); quality, batch size and system prompt setting unknown
Exact prompt (verbatim, as sent): unknown (not recorded when committed in 225d6a0)
Prompt SHA-256: unknown
Reference files: none (recorded in 225d6a0 as zero ArtCraft or external reference images; no Mythseal reference file recorded; 渡影 was explicitly not an identity reference per the T-01 separation note above)
Output format, size in pixels and byte size: PNG 8-bit RGB (no alpha), 848x1264, 1,586,139 bytes (chunks: IHDR, sRGB, eXIf, pHYs, IDAT, IEND; CRC32 valid); lossless transcode from generated JPEG (original JPEG byte size unknown; original JPEG not committed)
Output SHA-256 (original and repository copy, Decision 12 (b)): original JPEG 27cb9ddb7e7599ab66aa19fb2004fb51ad90b5300e7f26369fcb77bccdc3a53f (recorded in 225d6a0, not re-verifiable from repo); repository PNG e3cce5760b2f9cc20667fad9aa06774eaaf8629e90a83ae4517ee28682721896 (verified 2026-12-10)
C2PA summary: none (verified 2026-12-10 via tools/assets/inspect.mjs: no caBX chunk; eXIf holds resolution/ExifIFD pointer only)
Selection notes: candidates seen unknown. Visual review (re-verified 2026-12-10): unmasked, bareheaded elder bearded scholar-ferryman with topknot hairpin in green-and-bronze robes holding a hexagonal candle lantern over a misty night river; visually distinct from masked playable card 渡影; centered face in upper third, clean hands, fully clothed, no gore, zero text, pseudo-glyphs, seals, visible watermarks or borders. Browser smokes recorded in PR #44; owner visual check pending.
Rejected candidates: unknown (none recorded)
Owner approval: brief none recorded before generation (the 2026-10-20 plan's prior identity brief was overtaken by commit 225d6a0); on 2026-12-09 the owner accepted the live 2026-12 art and adopted the 2026-12-01 direction once records are backfilled (Decision 11 (a), docs/GAME-DESIGN-V070.md §12); selection awaiting owner sign-off before store submission (Decision 22 (b)).
```

### 2026-12-02 · Master Key Art (`K-01`) and Rules Vignettes (`T-07` ×4)

Committed in `b708680` (PR #48). Recorded as generated via Antigravity's built-in `image-generator` subagent (same route and lossless `sips -s format png` pipeline; zero third-party ArtCraft assets or external reference images). Display WebP derivatives are deterministically built via `tools/assets/build.mjs` (`assets/derivatives.json`, min calibrated Y-SSIM `>= 0.94`).

| ID | Repository PNG | Dimensions | Bytes | Repository PNG SHA-256 | Original JPEG SHA-256 |
| --- | --- | --- | ---: | --- | --- |
| K-01 | `assets/scenes/key-art.png` | 1264×848 | 1,623,001 | `379c53969525dad4dbaee9af3a28d49581ed8a58f32d359923c815a26beceef4` | `512204892c447ebb37086ec761ca661f802a550c1b84ce1e4f51a66f47018648` |
| T-07a | `assets/rules/cangfeng.png` | 1264×848 | 1,472,833 | `c612bee7212e1a9cada64db1584b243bd0f06d9d01c93d159d3f6d7f05a8eb52` | `4250dc5c77d0bef3ade12eeb8a2f7fb6a97877c42964470f0cec3a2350402b53` |
| T-07b | `assets/rules/juesheng.png` | 1264×848 | 1,418,352 | `3fe8603838623cb5d68d68e20726926cf5ebb9da2fc80697f767da6ade5dfc34` | `df8b1e18c2f9f767cf0120eb7994e51e0a6bc359a9259e5366cb12bf78d32455` |
| T-07c | `assets/rules/gongming.png` | 1264×848 | 1,714,568 | `929491783166700b555bc52697c866d75cd9ea325b0cfea3f433cb2fddbd0232` | `fd2ec0c8745ea23716d9bbd401d1fb45dcec0eb54e430890dc20cb38ca027a7f` |
| T-07d | `assets/rules/poju.png` | 1264×848 | 1,511,623 | `7c766d4fc5b382eed57fbaa4b08958fa85abcd14f52fdcf1be5ab44ef99f6795` | `cf1ab68a4b934f1c1b794248f53cdbc6b56128b10c59578823f21840512e1a88` |

#### `K-01` — `assets/scenes/key-art.png`

```text
ID / repository path: K-01 / assets/scenes/key-art.png
Purpose: Master key art — 弈道 opening frontispiece (scene-dialogs.mjs, scene-dialogs.css) and web share card (og:image / twitter:image in index.html); shipped as assets/derived/display/scenes/key-art.webp (1120x752, 53,504 B, Y-SSIM 0.9558). Note: the 2026-10-20 target also listed a 2:3 variant, which was not generated.
Generation date (YYYY-MM-DD, timezone): 2026-12-02 (commit b708680 timestamp 2026-12-02T15:46:45Z; exact generation time and timezone unknown)
Tool and route: Antigravity built-in image-generator subagent, followed by lossless macOS sips -s format png transcode (as recorded in commit b708680; tool version unknown)
Provider + model: not shown
Settings: ~3:2 landscape (1264x848 output; PNG pHYs/eXIf carries 300 DPI); quality, batch size and system prompt setting unknown
Exact prompt (verbatim, as sent): unknown (not recorded when committed in b708680)
Prompt SHA-256: unknown
Reference files: none (recorded in b708680 as zero ArtCraft or external reference images; no Mythseal reference file recorded)
Output format, size in pixels and byte size: PNG 8-bit RGB (no alpha), 1264x848, 1,623,001 bytes (chunks: IHDR, sRGB, eXIf, pHYs, IDAT, IEND; CRC32 valid); lossless transcode from generated JPEG (original JPEG byte size unknown; original JPEG not committed)
Output SHA-256 (original and repository copy, Decision 12 (b)): original JPEG 512204892c447ebb37086ec761ca661f802a550c1b84ce1e4f51a66f47018648 (recorded in b708680, not re-verifiable from repo); repository PNG 379c53969525dad4dbaee9af3a28d49581ed8a58f32d359923c815a26beceef4 (verified 2026-12-10)
C2PA summary: none (verified 2026-12-10 via tools/assets/inspect.mjs: no caBX chunk; eXIf holds resolution/ExifIFD pointer only)
Selection notes: candidates seen unknown. Visual review (re-verified 2026-12-10): nocturnal mountain-river panorama with bronze armillary sphere and warm vermilion lantern on a pine-framed cliff terrace, distant cloud-wreathed jade pavilions at dusk, and a tiny ferry skiff on the winding river below; open dark-teal upper-left negative space for code-set title typography; zero text, pseudo-glyphs, stamps, borders, visible watermarks or close-up figures. Browser smokes recorded in PR #48 across 1440x1000, 390x844, 360x640 and 568x276; owner visual check pending.
Rejected candidates: unknown (none recorded)
Owner approval: brief none recorded before generation; on 2026-12-09 the owner accepted the live 2026-12 art and adopted the 2026-12-01 direction once records are backfilled (Decision 11 (a), docs/GAME-DESIGN-V070.md §12); selection awaiting owner sign-off before store submission (Decision 22 (b)).
```

#### `T-07a` — `assets/rules/cangfeng.png` (01 / 藏鋒)

```text
ID / repository path: T-07a / assets/rules/cangfeng.png
Purpose: Rule-tile vignette 01 / 藏鋒 for the 弈道 rules dialog (scene-dialogs.mjs, scene-dialogs.css); shipped as assets/derived/display/rules/cangfeng.webp (640x430, 18,362 B, Y-SSIM 0.9782)
Generation date (YYYY-MM-DD, timezone): 2026-12-02 (commit b708680 timestamp 2026-12-02T15:46:45Z; exact generation time and timezone unknown)
Tool and route: Antigravity built-in image-generator subagent, followed by lossless macOS sips -s format png transcode (as recorded in commit b708680; tool version unknown)
Provider + model: not shown
Settings: ~3:2 landscape (1264x848 output; PNG pHYs/eXIf carries 300 DPI); quality, batch size and system prompt setting unknown
Exact prompt (verbatim, as sent): unknown (not recorded when committed in b708680)
Prompt SHA-256: unknown
Reference files: none (recorded in b708680 as zero ArtCraft or external reference images; no Mythseal reference file recorded)
Output format, size in pixels and byte size: PNG 8-bit RGB (no alpha), 1264x848, 1,472,833 bytes (chunks: IHDR, sRGB, eXIf, pHYs, IDAT, IEND; CRC32 valid); lossless transcode from generated JPEG (original JPEG byte size unknown; original JPEG not committed)
Output SHA-256 (original and repository copy, Decision 12 (b)): original JPEG 4250dc5c77d0bef3ade12eeb8a2f7fb6a97877c42964470f0cec3a2350402b53 (recorded in b708680, not re-verifiable from repo); repository PNG c612bee7212e1a9cada64db1584b243bd0f06d9d01c93d159d3f6d7f05a8eb52 (verified 2026-12-10)
C2PA summary: none (verified 2026-12-10 via tools/assets/inspect.mjs: no caBX chunk; eXIf holds resolution/ExifIFD pointer only)
Selection notes: candidates seen unknown. Visual review (re-verified 2026-12-10): bronze-hilted jian sword resting diagonally over a dark lacquer scabbard beside a celadon crackle-glaze gourd and three glowing golden elixir orbs on a carved dark-jade stone pedestal; zero text, numbers, diagrams, visible watermarks or borders. Browser smokes recorded in PR #48 across 1440x1000, 390x844, 360x640 and 568x276; owner visual check pending.
Rejected candidates: unknown (none recorded)
Owner approval: brief none recorded before generation; on 2026-12-09 the owner accepted the live 2026-12 art and adopted the 2026-12-01 direction once records are backfilled (Decision 11 (a), docs/GAME-DESIGN-V070.md §12); selection awaiting owner sign-off before store submission (Decision 22 (b)).
```

#### `T-07b` — `assets/rules/juesheng.png` (02 / 決勝)

```text
ID / repository path: T-07b / assets/rules/juesheng.png
Purpose: Rule-tile vignette 02 / 決勝 for the 弈道 rules dialog (scene-dialogs.mjs, scene-dialogs.css); shipped as assets/derived/display/rules/juesheng.webp (640x430, 20,232 B, Y-SSIM 0.9830)
Generation date (YYYY-MM-DD, timezone): 2026-12-02 (commit b708680 timestamp 2026-12-02T15:46:45Z; exact generation time and timezone unknown)
Tool and route: Antigravity built-in image-generator subagent, followed by lossless macOS sips -s format png transcode (as recorded in commit b708680; tool version unknown)
Provider + model: not shown
Settings: ~3:2 landscape (1264x848 output; PNG pHYs/eXIf carries 300 DPI); quality, batch size and system prompt setting unknown
Exact prompt (verbatim, as sent): unknown (not recorded when committed in b708680)
Prompt SHA-256: unknown
Reference files: none (recorded in b708680 as zero ArtCraft or external reference images; no Mythseal reference file recorded)
Output format, size in pixels and byte size: PNG 8-bit RGB (no alpha), 1264x848, 1,418,352 bytes (chunks: IHDR, sRGB, eXIf, pHYs, IDAT, IEND; CRC32 valid); lossless transcode from generated JPEG (original JPEG byte size unknown; original JPEG not committed)
Output SHA-256 (original and repository copy, Decision 12 (b)): original JPEG df8b1e18c2f9f767cf0120eb7994e51e0a6bc359a9259e5366cb12bf78d32455 (recorded in b708680, not re-verifiable from repo); repository PNG 3fe8603838623cb5d68d68e20726926cf5ebb9da2fc80697f767da6ade5dfc34 (verified 2026-12-10)
C2PA summary: none (verified 2026-12-10 via tools/assets/inspect.mjs: no caBX chunk; eXIf holds resolution/ExifIFD pointer only)
Selection notes: candidates seen unknown. Visual review (re-verified 2026-12-10): silver-jade sword-wind ribbon and vermilion flame ribbon clashing diagonally into a golden ripple above a dark carved stone pedestal; zero text, numbers, diagrams, visible watermarks or borders. Browser smokes recorded in PR #48 across 1440x1000, 390x844, 360x640 and 568x276; owner visual check pending.
Rejected candidates: unknown (none recorded)
Owner approval: brief none recorded before generation; on 2026-12-09 the owner accepted the live 2026-12 art and adopted the 2026-12-01 direction once records are backfilled (Decision 11 (a), docs/GAME-DESIGN-V070.md §12); selection awaiting owner sign-off before store submission (Decision 22 (b)).
```

#### `T-07c` — `assets/rules/gongming.png` (03 / 共鳴)

```text
ID / repository path: T-07c / assets/rules/gongming.png
Purpose: Rule-tile vignette 03 / 共鳴 for the 弈道 rules dialog (scene-dialogs.mjs, scene-dialogs.css); shipped as assets/derived/display/rules/gongming.webp (640x430, 33,826 B, Y-SSIM 0.9708)
Generation date (YYYY-MM-DD, timezone): 2026-12-02 (commit b708680 timestamp 2026-12-02T15:46:45Z; exact generation time and timezone unknown)
Tool and route: Antigravity built-in image-generator subagent, followed by lossless macOS sips -s format png transcode (as recorded in commit b708680; tool version unknown)
Provider + model: not shown
Settings: ~3:2 landscape (1264x848 output; PNG pHYs/eXIf carries 300 DPI); quality, batch size and system prompt setting unknown
Exact prompt (verbatim, as sent): unknown (not recorded when committed in b708680)
Prompt SHA-256: unknown
Reference files: none (recorded in b708680 as zero ArtCraft or external reference images; no Mythseal reference file recorded)
Output format, size in pixels and byte size: PNG 8-bit RGB (no alpha), 1264x848, 1,714,568 bytes (chunks: IHDR, sRGB, eXIf, pHYs, IDAT, IEND; CRC32 valid); lossless transcode from generated JPEG (original JPEG byte size unknown; original JPEG not committed)
Output SHA-256 (original and repository copy, Decision 12 (b)): original JPEG fd2ec0c8745ea23716d9bbd401d1fb45dcec0eb54e430890dc20cb38ca027a7f (recorded in b708680, not re-verifiable from repo); repository PNG 929491783166700b555bc52697c866d75cd9ea325b0cfea3f433cb2fddbd0232 (verified 2026-12-10)
C2PA summary: none (verified 2026-12-10 via tools/assets/inspect.mjs: no caBX chunk; eXIf holds resolution/ExifIFD pointer only)
Selection notes: candidates seen unknown. Visual review (re-verified 2026-12-10): four faction relics (cloud-carved white-jade hairpin, glowing vermilion feather, silver crescent charm, budding green bough) resting on mossy stones around a starry rippling pond linked by golden aura wisps; zero text, numbers, diagrams, visible watermarks or borders. Browser smokes recorded in PR #48 across 1440x1000, 390x844, 360x640 and 568x276; owner visual check pending.
Rejected candidates: unknown (none recorded)
Owner approval: brief none recorded before generation; on 2026-12-09 the owner accepted the live 2026-12 art and adopted the 2026-12-01 direction once records are backfilled (Decision 11 (a), docs/GAME-DESIGN-V070.md §12); selection awaiting owner sign-off before store submission (Decision 22 (b)).
```

#### `T-07d` — `assets/rules/poju.png` (04 / 破局)

```text
ID / repository path: T-07d / assets/rules/poju.png
Purpose: Rule-tile vignette 04 / 破局 for the 弈道 rules dialog (scene-dialogs.mjs, scene-dialogs.css); shipped as assets/derived/display/rules/poju.webp (640x430, 24,606 B, Y-SSIM 0.9774)
Generation date (YYYY-MM-DD, timezone): 2026-12-02 (commit b708680 timestamp 2026-12-02T15:46:45Z; exact generation time and timezone unknown)
Tool and route: Antigravity built-in image-generator subagent, followed by lossless macOS sips -s format png transcode (as recorded in commit b708680; tool version unknown)
Provider + model: not shown
Settings: ~3:2 landscape (1264x848 output; PNG pHYs/eXIf carries 300 DPI); quality, batch size and system prompt setting unknown
Exact prompt (verbatim, as sent): unknown (not recorded when committed in b708680)
Prompt SHA-256: unknown
Reference files: none (recorded in b708680 as zero ArtCraft or external reference images; no Mythseal reference file recorded)
Output format, size in pixels and byte size: PNG 8-bit RGB (no alpha), 1264x848, 1,511,623 bytes (chunks: IHDR, sRGB, eXIf, pHYs, IDAT, IEND; CRC32 valid); lossless transcode from generated JPEG (original JPEG byte size unknown; original JPEG not committed)
Output SHA-256 (original and repository copy, Decision 12 (b)): original JPEG cf1ab68a4b934f1c1b794248f53cdbc6b56128b10c59578823f21840512e1a88 (recorded in b708680, not re-verifiable from repo); repository PNG 7c766d4fc5b382eed57fbaa4b08958fa85abcd14f52fdcf1be5ab44ef99f6795 (verified 2026-12-10)
C2PA summary: none (verified 2026-12-10 via tools/assets/inspect.mjs: no caBX chunk; eXIf holds resolution/ExifIFD pointer only)
Selection notes: candidates seen unknown. Visual review (re-verified 2026-12-10): unlatched dark-lacquer brass-clasped box spilling golden light across a blank silk scroll onto three amber Fury orbs beside two cloud-carved jade tokens in drifting mist; zero text, numbers, diagrams, visible watermarks or borders. Browser smokes recorded in PR #48 across 1440x1000, 390x844, 360x640 and 568x276; owner visual check pending.
Rejected candidates: unknown (none recorded)
Owner approval: brief none recorded before generation; on 2026-12-09 the owner accepted the live 2026-12 art and adopted the 2026-12-01 direction once records are backfilled (Decision 11 (a), docs/GAME-DESIGN-V070.md §12); selection awaiting owner sign-off before store submission (Decision 22 (b)).
```
