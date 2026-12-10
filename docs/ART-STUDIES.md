# Own-art reference card studies · 2026-12-01

Status: `record · 2026-12-01` (backfilled `2026-12-10` to the full [ART-ONBOARDING.md](ART-ONBOARDING.md#provenance-fields-one-block-per-selected-image) template under the owner's 2026-12-09 Decisions 11 (a), 12 (b), 21 (c), 22 (b) and 26 (b) in [GAME-DESIGN-V070.md §12](GAME-DESIGN-V070.md#12-decisions-for-the-owner); preview-only — listed in `hosting/preview-assets.json`, never in `hosting/public-assets.json`).

Three special-treatment card art studies generated on **2026-12-01** (commit
`8039e47`, `2026-12-01T14:49:07Z`, merged in PR #39 `2026-12-01T19:34:17Z`) using
Mythseal's own committed portrait atlases as character identity references
(following the 2026-10-20 own-art reference rule) and structured briefs from
[`tools/art-brief.mjs`](../tools/art-brief.mjs). They explore the
**Mineral Pigment, Ink & Lacquer Chiaroscuro** art direction (adopted by the
owner on 2026-12-09 under Decision 11 (a)) with explicit card-frame safe zones
(calm top 14% corners, focal face in 16%–54%, quiet lower 28% typography floor)
and are displayed side-by-side against their original atlas portraits in
[`atelier.html`](../atelier.html). Their three unreachable Stage depth maps
(`stage/art/card-depth/{qingxiao-aa,nezha-ink,duying-tr}.webp`) were removed
from the public allowlist under conflict C11; see [ART-STAGE.md](ART-STAGE.md).

No external or third-party reference images were supplied. No existing committed
bytes under `assets/` were modified. Card frames, seals, names and stats remain
separate code-native HTML/CSS/SVG.

## Selected assets and integrity

The built-in `image-generator` subagent outputs native `848 × 1264` 2:3 JPEGs.
Each selected output was losslessly transcoded to `848 × 1264` PNG via macOS
`sips -s format png` without resizing, cropping, or color edits (permitted under
Decision 12 (b) when both hashes are recorded). Both the repository PNG digest
(re-verified directly on 2026-12-10) and the original generated JPEG digest
(preserved from commit `8039e47`; the original JPEGs are not committed in this
repository) are recorded below. `tests/art-brief.test.mjs` verifies that every
PNG under `assets/studies/` matches its SHA-256 row below, stays in
`hosting/preview-assets.json`, and does not leak into `hosting/public-assets.json`.

| Asset | Character · Treatment | Dimensions | Bytes | Repository PNG SHA-256 | Original JPEG SHA-256 |
| --- | --- | --- | ---: | --- | --- |
| `assets/studies/qingxiao-aa.png` | 青霄 · 劍問晴空 (`AA`) | 848×1264 | 1,733,416 | `63ed590bdf273c010a7a6829d23df7471c917040ce14abc7b3adf28023e42f55` | `4e52479f5cc07b594c067db518ac3401b6d0fa560a2e3affe8dff2289f35d9e4` |
| `assets/studies/nezha-ink.png` | 哪吒 · 蓮火化身 (`INK`) | 848×1264 | 1,974,420 | `73499ad66f89a3ac1b343efc069c4d041c24947b88d17aaac0bbe221922794ba` | `2cb4ce928ea2cc9503d423f77c66df4b3f02690f03962b71cec4ea1adf443ff9` |
| `assets/studies/duying-tr.png` | 渡影 · 孤燈照渡 (`TR`) | 848×1264 | 1,775,706 | `93c05dede7a0ad8ea114853060697d8211844710f80af6e9d5391ec638506cdf` | `69c625b7e7a2e1ddc692525dfefbb97a1ef94dfff9115b049a19220c133c0994` |

## Provenance records

Verbatim prompt strings passed into `tools/art-brief.mjs` on 2026-12-01 were
not committed to the repository, so `Exact prompt` is recorded as `unknown`
while the SHA-256 digests recorded in commit `8039e47` are preserved. Repository
PNG dimensions, byte sizes, chunks, CRC32 integrity, C2PA absence, reference
atlas SHA-256 hashes and visual reviews were re-verified directly on 2026-12-10.

### `assets/studies/qingxiao-aa.png` — 青霄 · 劍問晴空 (`AA`)

```text
ID / repository path: assets/studies/qingxiao-aa.png
Purpose: 青霄 · 劍問晴空 (異畫 AA card art study, 山海原創 companion, preview-only in atelier.html; display WebP assets/derived/display/studies/qingxiao-aa.webp 600x895, 51,438 B, Y-SSIM 0.9636)
Generation date (YYYY-MM-DD, timezone): 2026-12-01 (UTC; commit 8039e47 timestamp 2026-12-01T14:49:07Z; exact generation time unknown)
Tool and route: Antigravity built-in image-generator subagent, followed by lossless macOS sips -s format png transcode (as recorded in commit 8039e47; tool version unknown)
Provider + model: not shown (no model version exposed in metadata or repository records)
Settings: ~2:3 portrait (native 848x1264 JPEG transcoded losslessly to 848x1264 PNG); quality, batch size and system prompt setting unknown
Exact prompt (verbatim, as sent): unknown (built with tools/art-brief.mjs on 2026-12-01, but verbatim subjectBrief/sceneBrief text was not committed)
Prompt SHA-256 (tools/art-brief.mjs brief): 2e2704066150555c9bd9400c86c3eafe70a151afd47e07157305669089c38b35 (recorded in 8039e47)
Reference files: assets/portraits.png (sha256: d544dd432b5ff13a84bea80920b4fd6df09c4c93b3cf304eba863db81058bbc6, verified 2026-12-10), cell 0 crop rect (0, 0, 313x418), uploaded crop sha256: db127c61dd027b2094f88b2579e2fcfc9b559acc8ed9dee11e8392780ca538bc (recorded in 8039e47; crop file not committed)
Output format, size in pixels and byte size: PNG 8-bit RGB (no alpha), 848x1264, 1,733,416 bytes (chunks: IHDR, sRGB, eXIf, IDAT, IEND; CRC32 valid); lossless sips transcode from 848x1264 JPEG (801,231 bytes, recorded in 8039e47; original JPEG not committed)
Output SHA-256 (original and repository copy, Decision 12 (b)): original JPEG 4e52479f5cc07b594c067db518ac3401b6d0fa560a2e3affe8dff2289f35d9e4 (recorded in 8039e47, not re-verifiable from repo); repository PNG 63ed590bdf273c010a7a6829d23df7471c917040ce14abc7b3adf28023e42f55 (verified 2026-12-10)
C2PA summary: none (verified 2026-12-10 via tools/assets/inspect.mjs: no caBX chunk; eXIf holds ExifIFD dimensions/color space only)
Selection notes: 3 candidates recorded (1 selected + 2 rejected below). Visual review (re-verified 2026-12-10): crown, forehead mark, face, ivory-jade robes and jade-tassel sword continuity with portraits.png cell 0; matte silk-painting texture; calm upper corners and misty lower stone parapet; fully clothed, no gore, zero text, pseudo-glyphs, visible watermarks or hand defects. Shown in atelier.html preview; fit checked at 390 and 1440 widths by owner pending.
Rejected candidates (original JPEG SHA-256): bf466c1d36fc7a469f1446b7920ca2148dcc52515a89244b10064eb311920eb5, 38a8250d94b4a6f26329fcc3ec9ff7fecab830566a9ad3978f46187f8e51252c (kept privately, not committed)
Owner approval: brief none recorded before generation (on 2026-12-09 the owner adopted the 2026-12-01 art direction under Decision 11 (a), docs/GAME-DESIGN-V070.md §12); selection awaiting owner sign-off before store submission (Decision 22 (b); preview-only, excluded from public and store builds).
```

### `assets/studies/nezha-ink.png` — 哪吒 · 蓮火化身 (`INK`)

```text
ID / repository path: assets/studies/nezha-ink.png
Purpose: 哪吒 · 蓮火化身 (墨卷 INK card art study, 封神・蓮火問天 ROADMAP study, preview-only in atelier.html; display WebP assets/derived/display/studies/nezha-ink.webp 600x895, 97,540 B, Y-SSIM 0.9691)
Generation date (YYYY-MM-DD, timezone): 2026-12-01 (UTC; commit 8039e47 timestamp 2026-12-01T14:49:07Z; exact generation time unknown)
Tool and route: Antigravity built-in image-generator subagent, followed by lossless macOS sips -s format png transcode (as recorded in commit 8039e47; tool version unknown)
Provider + model: not shown (no model version exposed in metadata or repository records)
Settings: ~2:3 portrait (native 848x1264 JPEG transcoded losslessly to 848x1264 PNG); quality, batch size and system prompt setting unknown
Exact prompt (verbatim, as sent): unknown (built with tools/art-brief.mjs on 2026-12-01, but verbatim subjectBrief/sceneBrief text was not committed)
Prompt SHA-256 (tools/art-brief.mjs brief): 3075538a014c4e23615f18c937f55fe9b36cec92611316165a9020bbcd8ecc32 (recorded in 8039e47)
Reference files: assets/classics.png (sha256: ecc1b68395aaf5f1dc00a1e753c26d2f3b8b8725a704f52c5be306b26b7defe1, verified 2026-12-10), cell 9 crop rect (313, 836, 314x418), uploaded crop sha256: 4a4bf1d61f933945ca474508f77ba293c58a8c47fe9e7a7e526b9a0026b839e9 (recorded in 8039e47; crop file not committed)
Output format, size in pixels and byte size: PNG 8-bit RGB (no alpha), 848x1264, 1,974,420 bytes (chunks: IHDR, sRGB, eXIf, IDAT, IEND; CRC32 valid); lossless sips transcode from 848x1264 JPEG (939,355 bytes, recorded in 8039e47; original JPEG not committed)
Output SHA-256 (original and repository copy, Decision 12 (b)): original JPEG 2cb4ce928ea2cc9503d423f77c66df4b3f02690f03962b71cec4ea1adf443ff9 (recorded in 8039e47, not re-verifiable from repo); repository PNG 73499ad66f89a3ac1b343efc069c4d041c24947b88d17aaac0bbe221922794ba (verified 2026-12-10)
C2PA summary: none (verified 2026-12-10 via tools/assets/inspect.mjs: no caBX chunk; eXIf holds ExifIFD dimensions/color space only)
Selection notes: 2 candidates recorded (1 selected + 1 rejected below). Visual review (re-verified 2026-12-10): preserves classics.png cell 9 likeness, twin buns, lotus chest armor, Universe Ring and spear; sumi ink brushwork and restrained cinnabar accents on warm ivory xuan paper; seated lotus vignette, sea waves and wind-fire wheel; clean paper floor for typography; fully clothed, no gore, zero text, pseudo-glyphs, seals or visible watermarks. Shown in atelier.html preview; fit checked at 390 and 1440 widths by owner pending.
Rejected candidates (original JPEG SHA-256): 7a683404d4a7fdc05e0f6a729599ff2dd6a792354979d0b38e2458407aa1f955 (kept privately, not committed)
Owner approval: brief none recorded before generation (on 2026-12-09 the owner adopted the 2026-12-01 art direction under Decision 11 (a), docs/GAME-DESIGN-V070.md §12); selection awaiting owner sign-off before store submission (Decision 22 (b); preview-only, excluded from public and store builds).
```

### `assets/studies/duying-tr.png` — 渡影 · 孤燈照渡 (`TR`)

```text
ID / repository path: assets/studies/duying-tr.png
Purpose: 渡影 · 孤燈照渡 (天工 TR card art study, 山海原創 companion, preview-only in atelier.html; display WebP assets/derived/display/studies/duying-tr.webp 600x895, 68,314 B, Y-SSIM 0.9540)
Generation date (YYYY-MM-DD, timezone): 2026-12-01 (UTC; commit 8039e47 timestamp 2026-12-01T14:49:07Z; exact generation time unknown)
Tool and route: Antigravity built-in image-generator subagent, followed by lossless macOS sips -s format png transcode (as recorded in commit 8039e47; tool version unknown)
Provider + model: not shown (no model version exposed in metadata or repository records)
Settings: ~2:3 portrait (native 848x1264 JPEG transcoded losslessly to 848x1264 PNG); quality, batch size and system prompt setting unknown
Exact prompt (verbatim, as sent): unknown (built with tools/art-brief.mjs on 2026-12-01, but verbatim subjectBrief/sceneBrief text was not committed)
Prompt SHA-256 (tools/art-brief.mjs brief): 9ce770e95cd39abea477832175e738281bb50d57772e8a10c61bbddde1421b84 (recorded in 8039e47)
Reference files: assets/portraits.png (sha256: d544dd432b5ff13a84bea80920b4fd6df09c4c93b3cf304eba863db81058bbc6, verified 2026-12-10), cell 6 crop rect (627, 418, 313x418), uploaded crop sha256: 08e51e13162b48ab937798deb05d28b2f502a2521058befae5a2e4f6a5d2caed (recorded in 8039e47; crop file not committed)
Output format, size in pixels and byte size: PNG 8-bit RGB (no alpha), 848x1264, 1,775,706 bytes (chunks: IHDR, sRGB, eXIf, IDAT, IEND; CRC32 valid); lossless sips transcode from 848x1264 JPEG (806,860 bytes, recorded in 8039e47; original JPEG not committed)
Output SHA-256 (original and repository copy, Decision 12 (b)): original JPEG 69c625b7e7a2e1ddc692525dfefbb97a1ef94dfff9115b049a19220c133c0994 (recorded in 8039e47, not re-verifiable from repo); repository PNG 93c05dede7a0ad8ea114853060697d8211844710f80af6e9d5391ec638506cdf (verified 2026-12-10)
C2PA summary: none (verified 2026-12-10 via tools/assets/inspect.mjs: no caBX chunk; eXIf holds ExifIFD dimensions/color space only)
Selection notes: 2 candidates recorded (1 selected + 1 rejected below). Visual review (re-verified 2026-12-10): preserves portraits.png cell 6 spirit mask, tasseled sedge hat, indigo-black robes and filigree lantern; dark-lacquer ground with gold-leaf cloud and water-ripple tracery plus celadon-jade mountain silhouettes; calm nocturnal upper mist and quiet dark water floor; fully clothed, no gore, zero text, pseudo-glyphs, visible watermarks or borders. Shown in atelier.html preview; fit checked at 390 and 1440 widths by owner pending.
Rejected candidates (original JPEG SHA-256): e9586ae56688ee194401bac8b21f283cb1b2bc015ed5f00de2d5ceb9ec8d4fe8 (kept privately, not committed)
Owner approval: brief none recorded before generation (on 2026-12-09 the owner adopted the 2026-12-01 art direction under Decision 11 (a), docs/GAME-DESIGN-V070.md §12); selection awaiting owner sign-off before store submission (Decision 22 (b); preview-only, excluded from public and store builds).
```
