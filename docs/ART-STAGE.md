# Stage artwork (`/stage.html`) — provenance record

Status: `record · 2026-12-10` (covering assets committed on `2026-12-03` in
commits `c11410f`, `e7771db` and `1866ce7`, promoted to
`hosting/public-assets.json` in PR #74 `45ba180`, and kept web-only under the
owner's 2026-12-09 Decision 1 (a) by PR #99 `38d253a`).

This file records every art asset under `stage/art/` for the separate web-only
Stage page (`/stage.html`; see [STAGE-ENGINE.md](STAGE-ENGINE.md)). Under the
owner's 2026-12-09 decisions ([GAME-DESIGN-V070.md §12](GAME-DESIGN-V070.md#12-decisions-for-the-owner)):

- **Web only (Decision 1 (a)):** No store build (`native`, `ios`, `android`)
  ships `stage.html` or anything under `stage/art/`.
- **Lossless transcodes (Decision 12 (b)):** Allowed when both the original's
  and the committed file's SHA-256 hashes are recorded. The files below were
  committed directly as lossy/alpha WebP assets with no lossless PNG masters
  committed under `assets/` and no original hashes recorded; those missing
  masters and original hashes are explicitly marked `unknown` below.
- **Generator provenance (Decision 21 (c)):** Any generator whose record meets
  the [ART-ONBOARDING.md](ART-ONBOARDING.md#provenance-fields-one-block-per-selected-image)
  template may be used for new art. For existing 2026-12-03 Stage assets, tools,
  prompts and settings that cannot be verified from repository files or git
  history are recorded honestly as `unknown`, and claims found only in the
  agents' journal are marked as such.
- **Owner sign-off (Decisions 22 (b) and 26 (b)):** Every asset below is marked
  **awaiting owner sign-off before store submission**. Under Decision 26 (b),
  only store listings count as 上架 (serving on `mythseal.com` does not), and
  Decision 1 (a) keeps the Stage out of store builds altogether.

## Inventory summary (verified 2026-12-10)

A recursive scan of `stage/art/` on 2026-12-10 found 24 WebP files originally
committed on `2026-12-03` (`891,484` bytes total) and no other files. Three
unreachable preview-study card-depth maps (`58,694` bytes) were removed on
`2026-12-10` to resolve conflict C11 (see [Removed preview-study depth maps](#removed-preview-study-card-depth-maps-c11)), leaving **21 active WebP files** (`832,790` bytes) under `stage/art/` and in `hosting/public-assets.json`. Every committed WebP file was parsed via `tools/assets/inspect.mjs` on 2026-12-10: all 21 have stripped metadata (`EXIF`, `XMP `, `ICCP` absent) and carry no C2PA credential.

| Group | Active files | Active bytes | Git commit (UTC) | Runtime consumers |
| --- | ---: | ---: | --- | --- |
| Chronicler figurines & WX-01 foil pouch | 4 | 166,086 | `c11410f` (`2026-12-03T18:25:44Z`) | `stage/map-scene.mjs`, `stage/pack-scene.mjs` |
| Realm normal maps (`stage/art/normals/`) | 4 | 341,692 | `e7771db` (`2026-12-03T20:48:19Z`) | `stage/map-scene.mjs` (`LanternReliefFilter`) |
| Playable card-depth maps (`stage/art/card-depth/`) | 13 | 325,012 | `1866ce7` (`2026-12-03T21:08:20Z`) | `stage/card-entity.mjs` (`CardHoloDepthFilter`) |
| **Active total under `stage/art/`** | **21** | **832,790** | Promoted in PR #74 (`45ba180`, `2026-12-03T23:39:33Z`) | `/stage.html` (web build only) |

`tests/art-brief.test.mjs` verifies that every active file under `stage/art/`
matches its SHA-256 and byte size in the active tables below, that no unlisted
file exists under `stage/art/`, and that the three C11 study depth maps stay
absent from `stage/art/`, `stage/card-entity.mjs` and
`hosting/public-assets.json`.

---

## 1. Chronicler figurines (×3) and WX-01 foil pouch (×1)

Committed in `c11410f` (`2026-12-03T18:25:44Z`, `"feat(stage): ship Tier A+B painted 2.5D figurines, crinkled-foil pack, and sculpted bevel UI"`). Promoted from `hosting/preview-assets.json` to `hosting/public-assets.json` in PR #74 (`45ba180`, `2026-12-03T23:39:33Z`).

### Active file integrity table

| Repository path | Format / chunks | Dimensions | Bytes | Repository SHA-256 (verified 2026-12-10) |
| --- | --- | --- | ---: | --- |
| `stage/art/chronicler-lantern.webp` | WebP RGBA (`VP8X`, `ALPH`, `VP8 `) | 384×384 | 33,424 | `a53a66373e7fd51c49c2cb6141e56d13e7d4885c2199eb3efeb35ff8139dcf65` |
| `stage/art/chronicler-piying.webp` | WebP RGBA (`VP8X`, `ALPH`, `VP8 `) | 384×384 | 28,050 | `fb81300df1f0f0c327771c890a7f91f4ff4d5e64ed29c516ba5aaad815eb1fee` |
| `stage/art/chronicler-crane.webp` | WebP RGBA (`VP8X`, `ALPH`, `VP8 `) | 384×384 | 29,852 | `a3d801980f0e0efaaca3cdc2af6b2a2e56fb7b9f89d6549e2894cf77cbf2c4cd` |
| `stage/art/wx01-foil-pack.webp` | WebP RGBA (`VP8X`, `ALPH`, `VP8 `) | 520×822 | 74,760 | `dea93f05ef34dd6b5fc4cdf090cf3a4432c416eefce92e80017cc7c058666bd8` |

### Shared provenance status and verifiable facts

- **Commit date:** `2026-12-03` (`c11410f`, `2026-12-03T18:25:44Z`). Exact generation date, time and timezone: `unknown`.
- **Tool, provider and model:** `unknown`. Neither the commit message, PR #74 nor existing repository code names the image generator, background-removal/matting tool or WebP encoder used. Earlier `docs/STAGE-ENGINE.md` prose described the figurines as "hand-painted" without citing a tool or source (`docs/GAME-DESIGN-V070.md` C8).
- **Prompts and prompt hashes:** `unknown`.
- **Reference files:** `unknown` (none recorded in git history or existing docs).
- **Original master files and hashes:** `unknown` (no lossless PNG/JPEG masters were committed under `assets/`, and no original file hashes were recorded; these assets are outside `assets/derivatives.json`).
- **C2PA and embedded metadata:** `none` in the committed WebP files (verified 2026-12-10 via `tools/assets/inspect.mjs`: zero `EXIF`, `XMP `, `ICCP` or C2PA chunks). Whether any uncommitted master carried C2PA is `unknown`.
- **Rejected candidates:** `unknown`.
- **Owner approval:** brief none recorded before generation; selection **awaiting owner sign-off before store submission** (Decision 22 (b); web-only under Decision 1 (a); serving on `mythseal.com` does not count as 上架 under Decision 26 (b)).

### Individual visual review blocks (verified 2026-12-10)

#### `stage/art/chronicler-lantern.webp`

```text
ID / repository path: stage/art/chronicler-lantern.webp
Purpose: 執卷人 guide figurine — Lantern form (stage/map-scene.mjs:38, stage/pack-scene.mjs:26)
Generation date (YYYY-MM-DD, timezone): unknown (committed 2026-12-03T18:25:44Z in c11410f)
Tool and route: unknown
Provider + model: unknown
Settings: unknown (committed WebP is 384x384 RGBA)
Exact prompt (verbatim, as sent): unknown
Prompt SHA-256: unknown
Reference files: unknown
Output format, size in pixels and byte size: WebP RGBA (chunks: VP8X, ALPH, VP8 ), 384x384, 33,424 bytes; original master format/size/bytes unknown
Output SHA-256 (original and repository copy): original unknown; repository WebP a53a66373e7fd51c49c2cb6141e56d13e7d4885c2199eb3efeb35ff8139dcf65 (verified 2026-12-10)
C2PA summary: none (metadata stripped in committed WebP; original unknown)
Selection notes: candidates seen unknown. Visual review (verified 2026-12-10): tabletop figurine on a circular jade-and-bronze pedestal depicting a masked robed figure in a woven conical hat with trailing crimson ribbons, a rolled scroll across the back and a glowing paper lantern on a bamboo staff; red waist seal ornament carries faint decorative strokes (not legible text); clean alpha cutout, fully clothed, no gore, no visible watermark or frame.
Rejected candidates: unknown
Owner approval: brief none recorded before generation; selection awaiting owner sign-off before store submission (Decision 22 (b); web-only Stage asset under Decision 1 (a)).
```

#### `stage/art/chronicler-piying.webp`

```text
ID / repository path: stage/art/chronicler-piying.webp
Purpose: 執卷人 guide figurine — Piying / shadow-puppet form (stage/map-scene.mjs:39, stage/pack-scene.mjs:27)
Generation date (YYYY-MM-DD, timezone): unknown (committed 2026-12-03T18:25:44Z in c11410f)
Tool and route: unknown
Provider + model: unknown
Settings: unknown (committed WebP is 384x384 RGBA)
Exact prompt (verbatim, as sent): unknown
Prompt SHA-256: unknown
Reference files: unknown
Output format, size in pixels and byte size: WebP RGBA (chunks: VP8X, ALPH, VP8 ), 384x384, 28,050 bytes; original master format/size/bytes unknown
Output SHA-256 (original and repository copy): original unknown; repository WebP fb81300df1f0f0c327771c890a7f91f4ff4d5e64ed29c516ba5aaad815eb1fee (verified 2026-12-10)
C2PA summary: none (metadata stripped in committed WebP; original unknown)
Selection notes: candidates seen unknown. Visual review (verified 2026-12-10): tabletop figurine on a circular bronze-and-obsidian pedestal depicting a traditional opera/shadow-puppet-styled figure with twin pheasant-feather plumes, jointed ochre/crimson/black patterned robe and carved green jade seal held in both hands; clean alpha cutout, fully clothed, no gore, zero text, pseudo-glyphs, visible watermark or frame.
Rejected candidates: unknown
Owner approval: brief none recorded before generation; selection awaiting owner sign-off before store submission (Decision 22 (b); web-only Stage asset under Decision 1 (a)).
```

#### `stage/art/chronicler-crane.webp`

```text
ID / repository path: stage/art/chronicler-crane.webp
Purpose: 執卷人 guide figurine — Paper Crane form (stage/map-scene.mjs:40, stage/pack-scene.mjs:28)
Generation date (YYYY-MM-DD, timezone): unknown (committed 2026-12-03T18:25:44Z in c11410f)
Tool and route: unknown
Provider + model: unknown
Settings: unknown (committed WebP is 384x384 RGBA)
Exact prompt (verbatim, as sent): unknown
Prompt SHA-256: unknown
Reference files: unknown
Output format, size in pixels and byte size: WebP RGBA (chunks: VP8X, ALPH, VP8 ), 384x384, 29,852 bytes; original master format/size/bytes unknown
Output SHA-256 (original and repository copy): original unknown; repository WebP a3d801980f0e0efaaca3cdc2af6b2a2e56fb7b9f89d6549e2894cf77cbf2c4cd (verified 2026-12-10)
C2PA summary: none (metadata stripped in committed WebP; original unknown)
Selection notes: candidates seen unknown. Visual review (verified 2026-12-10): folded parchment-ivory paper crane with ink-wash black wing tips, crimson crown, red ribbon tied around its beak and a small carved jade cloud ring hanging below; clean alpha cutout, zero text, pseudo-glyphs, visible watermark or frame.
Rejected candidates: unknown
Owner approval: brief none recorded before generation; selection awaiting owner sign-off before store submission (Decision 22 (b); web-only Stage asset under Decision 1 (a)).
```

#### `stage/art/wx01-foil-pack.webp`

```text
ID / repository path: stage/art/wx01-foil-pack.webp
Purpose: WX-01 crinkled metallic-foil booster pouch torn in Stage Pack Opening scene (stage/pack-scene.mjs:24)
Generation date (YYYY-MM-DD, timezone): unknown (committed 2026-12-03T18:25:44Z in c11410f)
Tool and route: unknown
Provider + model: unknown
Settings: unknown (committed WebP is 520x822 RGBA)
Exact prompt (verbatim, as sent): unknown
Prompt SHA-256: unknown
Reference files: unknown
Output format, size in pixels and byte size: WebP RGBA (chunks: VP8X, ALPH, VP8 ), 520x822, 74,760 bytes; original master format/size/bytes unknown
Output SHA-256 (original and repository copy): original unknown; repository WebP dea93f05ef34dd6b5fc4cdf090cf3a4432c416eefce92e80017cc7c058666bd8 (verified 2026-12-10)
C2PA summary: none (metadata stripped in committed WebP; original unknown)
Selection notes: candidates seen unknown. Visual review (verified 2026-12-10): black crinkled metallic-foil booster pouch with crimped top/bottom seals, horizontal crimson-and-gold tear ribbon and central embossed gold cloud-frame medallion enclosing dark misty mountain silhouettes and a crimson moon/sun; zero text, pseudo-glyphs or visible watermarks; minor white matte fringe artifact visible at the bottom-right crimp corner.
Rejected candidates: unknown
Owner approval: brief none recorded before generation; selection awaiting owner sign-off before store submission (Decision 22 (b); web-only Stage asset under Decision 1 (a)).
```

---

## 2. Realm normal maps (`stage/art/normals/`, ×4)

Committed in `e7771db` (`2026-12-03T20:48:19Z`, `"feat(stage): add Depth-Anything-V2 2D normal maps and PixiJS v8 GLSL 2.5D lantern relief shader"`). Promoted to `hosting/public-assets.json` in PR #74 (`45ba180`, `2026-12-03T23:39:33Z`).

Consumed by `LanternReliefFilter` in `stage/map-scene.mjs:30-35,1133-1208`, which decodes tangent-space normals as `texture(uNormalTexture, uv).rgb * 2.0 - 1.0`.

### Active file integrity table

| Repository path | Format / chunks | Dimensions | Bytes | Repository SHA-256 (verified 2026-12-10) | Paired Mythseal source map (committed PNG SHA-256) |
| --- | --- | --- | ---: | --- | --- |
| `stage/art/normals/shanhai-normal.webp` | WebP RGB (`VP8 `) | 768×512 | 78,310 | `fd931d971d85d4914ec6fc49d4e7a684f520e307fa5e609c86f0fcb2a5e56a1a` | `assets/world-map.png` (`eed3f8ab2b6f69ef687921e63e59a1cd4f0e58254c847bb7c333414adc977a1c`, [ART.md](ART.md)) |
| `stage/art/normals/westward-normal.webp` | WebP RGB (`VP8 `) | 768×512 | 86,550 | `909fe3d8903633be92cd733082c151c767456e80beb0e84206b454af0f261626` | `assets/maps/westward.png` (`4e7b49b2d3fe67e8dd37570957005af91baee214c58b329a2ad9af236ede3b2c`, [ART-STORIES.md](ART-STORIES.md)) |
| `stage/art/normals/investiture-normal.webp` | WebP RGB (`VP8 `) | 768×512 | 87,280 | `86257ad54d223b0dcb43c1d056fbe40dede815093783117855ee2593f26110c9` | `assets/maps/investiture.png` (`98b8d1221918bde5771513c5d41573975aa15c258b612438b210ef767653d4f4`, [ART-STORIES.md](ART-STORIES.md)) |
| `stage/art/normals/white-snake-normal.webp` | WebP RGB (`VP8 `) | 768×512 | 89,552 | `fa2e4998c6d566bb68737c0c47c206a672b4101133dff3bd7dee1cf5b445daa9` | `assets/maps/white-snake.png` (`202bc55bb64084dcf31626c4d0d869cbf9e5c674cd24b1e88489aeb6fc293307`, [ART-STORIES.md](ART-STORIES.md)) |

### Provenance block (4 realm normal maps)

```text
ID / repository paths: stage/art/normals/{shanhai,westward,investiture,white-snake}-normal.webp (4 files; hashes above)
Purpose: 2.5D tangent-space surface normal maps for LanternReliefFilter over the four committed realm maps in stage/map-scene.mjs:30-35
Generation date (YYYY-MM-DD, timezone): unknown (committed 2026-12-03T20:48:19Z in e7771db)
Tool and route: Depth-Anything-V2 depth-to-normal conversion is named in commit e7771db's message and agent-written code comments (stage/map-scene.mjs:1281,1919); the -Small variant first appears in commit 4771f39's docs/STAGE-ENGINE.md (PR #74) and is also cited in docs/GAME-DESIGN-V070.md §9; no generation script is committed, so exact pipeline execution is not reproducible from the repo alone
Provider + model: Depth-Anything-V2 (commit e7771db; stage/map-scene.mjs:1281,1919) / Depth-Anything-V2-Small (first named in commit 4771f39's docs/STAGE-ENGINE.md in PR #74, also cited in docs/GAME-DESIGN-V070.md §9); exact checkpoint revision and weights hash unknown
Settings: output 768x512 RGB WebP (half-size 3:2 match for 1536x1024 map masters); depth-to-normal gradient strength, filtering, input variant (1536x1024 PNG vs 1280x854 display WebP) and WebP quality settings unknown
Exact prompt (verbatim, as sent): not applicable (image-to-depth/normal map derivation from Mythseal's own committed map art; no text prompt)
Prompt SHA-256: not applicable
Reference files (source inputs): Mythseal's four committed 1536x1024 realm maps listed in the table above (exact source PNG SHA-256s verified 2026-12-10; whether the run read those PNGs or their assets/derived/display/*.webp derivatives is unknown)
Output format, size in pixels and byte size: 4 WebP RGB files (chunk: VP8 ), each 768x512, 78,310–89,552 bytes (341,692 bytes total); uncompressed intermediate hashes unknown
Output SHA-256 (original and repository copy): intermediate/original hashes unknown; repository WebP SHA-256s verified 2026-12-10 in table above
C2PA summary: none (metadata stripped in committed WebPs)
Selection notes: visual inspection (2026-12-10) confirms tangent-space RGB normal maps aligned with the four committed realm map compositions; no embedded text or watermarks.
Rejected candidates: unknown
Owner approval: brief none recorded before generation; selection awaiting owner sign-off before store submission (Decision 22 (b); web-only Stage asset under Decision 1 (a)).
```

---

## 3. Card-depth / normal maps (`stage/art/card-depth/`, ×13 active; ×3 removed under C11)

Committed in `1866ce7` (`2026-12-03T21:08:20Z`, `"feat(stage): add 2.5D depth-parallax and normal-mapped holo foil shader across all 16 special prints"`). Promoted to `hosting/public-assets.json` in PR #74 (`45ba180`, `2026-12-03T23:39:33Z`).

Consumed by `CardHoloDepthFilter` in `stage/card-entity.mjs:28-51,81-177`, which unpacks RGB channels as `(normalX, normalY, depth)`: `nxy = dn.rg * 2.0 - 1.0`, `nz = sqrt(max(0.14, 1.0 - clamp(dot(nxy, nxy), 0.0, 0.95)))`, and `depth = dn.b`.

### Active file integrity table (13 playable special-print depth maps)

| Repository path | Format / chunks | Dimensions | Bytes | Repository SHA-256 (verified 2026-12-10) | Paired Mythseal source card art (committed PNG SHA-256) |
| --- | --- | --- | ---: | --- | --- |
| `stage/art/card-depth/baigu-leader.webp` | WebP RGB (`VP8 `) | 256×384 | 23,050 | `121ca49c14b2bd6cd71c10b15bc2538210bea267ccf93de618111a1ffd2a5ec6` | `assets/wx01/baigu-leader.png` (`58dee99e898a00e88814aaf3b726607221e4d608a195bac2b1dd09519a3b15b2`, [ART-WX01.md](ART-WX01.md)) |
| `stage/art/card-depth/bailong-aa.webp` | WebP RGB (`VP8 `) | 256×384 | 29,106 | `d70ffeeb73ec96f17ce84146b5b66c10fc14991065c4c1a9e3a34574f5fe1d3d` | `assets/wx01/bailong-aa.png` (`7d4370bc0e631099ebb2a1d6eb6b3dbed3e2cf37b081c13434a77865517c0fa6`, [ART-WX01.md](ART-WX01.md)) |
| `stage/art/card-depth/bajie-aa.webp` | WebP RGB (`VP8 `) | 256×384 | 22,636 | `cb49bbec582d565d37f2fdad8747e6b2ea7d290734c55210ed3035ac015ba9c2` | `assets/wx01/bajie-aa.png` (`d924690314d118c79e1c62f5c6d91114fb2d9f5bb56552d6907e27bac1306eab`, [ART-WX01.md](ART-WX01.md)) |
| `stage/art/card-depth/guanyin-aa.webp` | WebP RGB (`VP8 `) | 256×384 | 24,302 | `8f067bb9d91efd6605f7547868d55a7fdace175b08c5dd1112b2c30ca46c25b6` | `assets/wx01/guanyin-aa.png` (`2a21cf291e2e580c9a10a439c0d095b3679b0e51eb21af12cdcd599a71c23338`, [ART-WX01.md](ART-WX01.md)) |
| `stage/art/card-depth/liuer-ink.webp` | WebP RGB (`VP8 `) | 256×384 | 25,592 | `edf0ce12916f0631ea403987218247f18a66351ef5e084e7a8fdeaffb1478c9a` | `assets/wx01/liuer-ink.png` (`b46a1c0c213b9e3e6ae11606182bde369152e28c448304d0e87cdca702161c72`, [ART-WX01.md](ART-WX01.md)) |
| `stage/art/card-depth/niumowang-leader.webp` | WebP RGB (`VP8 `) | 256×384 | 24,988 | `5483d7da0e4bddc24422b9f673af519b5c03eb618d19343c9f7a3422fb4db81d` | `assets/wx01/niumowang-leader.png` (`765adf2e39f121cd80195cf3c3fe89800271616bce021a6198f25ec70f2cf84b`, [ART-WX01.md](ART-WX01.md)) |
| `stage/art/card-depth/tang-aa.webp` | WebP RGB (`VP8 `) | 256×384 | 23,528 | `8dd1bdaf8727e912ad2266ff7e2eee88485c9b28e0bc416e1a0e13d70cbcb083` | `assets/wx01/tang-aa.png` (`900a29129b6f5a294f0d574625c900d0f8ad68f4cb9a4270104b7f670c2eb027`, [ART-WX01.md](ART-WX01.md)) |
| `stage/art/card-depth/tang-leader.webp` | WebP RGB (`VP8 `) | 256×384 | 22,210 | `d6cc8a21586638a1107bf375f4ba8ee49ea6547234802c13f7281534021d9059` | `assets/wx01/tang-leader.png` (`bb06d38fdf0a1dcd781e9d8c07c0624d7c95d1b23566d36b85923c164a739633`, [ART-WX01.md](ART-WX01.md)) |
| `stage/art/card-depth/tieshan-aa.webp` | WebP RGB (`VP8 `) | 256×384 | 25,920 | `0ff73ef4189c8b85889bba3fafd7318422da62a7a93b72f81df8319e2c60b72e` | `assets/wx01/tieshan-aa.png` (`df8df858c71004a291fc3748c843898e852e37e26d7bd2c678ab3db54538bd03`, [ART-WX01.md](ART-WX01.md)) |
| `stage/art/card-depth/wukong-alt.webp` | WebP RGB (`VP8 `) | 256×384 | 26,634 | `f0d1922002e1945f5ce88e773fe35cac8196922ad5926e6392d6317aa0274159` | `assets/expansion/wukong-alt.png` (`6c8f0ef4dff991743e7f99ab996b50a934c2cc1f1cd9d1d22b15bf84524c6ede`, [ART-EXPANSION.md](ART-EXPANSION.md)) |
| `stage/art/card-depth/wukong-ink.webp` | WebP RGB (`VP8 `) | 256×384 | 31,710 | `8272d8cb18c7988e0ac74695bfc1f2553585ea8ee8699a31c0b3824d11a72f73` | `assets/expansion/wukong-ink.png` (`410fd1cd2e99fd4d985387371a1b5641619b76d12e381c9a8afb1012d7bdf423`, [ART-EXPANSION.md](ART-EXPANSION.md)) |
| `stage/art/card-depth/wukong-leader.webp` | WebP RGB (`VP8 `) | 256×384 | 20,906 | `e4cec81633a02b6be67e221da95338a0b0eed0cbb82325168154a812c52c80d7` | `assets/wx01/wukong-leader.png` (`0d1941e6b721ba97b7a7fa3f2254e65e4d437f13c64ae75ee924a90e46ebd663`, [ART-WX01.md](ART-WX01.md)) |
| `stage/art/card-depth/wukong-treasure.webp` | WebP RGB (`VP8 `) | 256×384 | 24,430 | `215037721f7e9c80156d6903dbe21d74307ab113fa1450abc027efd9670a6ebd` | `assets/expansion/wukong-treasure.png` (`19dab7606a2e211a7a4f99017e328824b968c2c1efdcf506b1c96576021b8028`, [ART-EXPANSION.md](ART-EXPANSION.md)) |

### Provenance block (card-depth / normal maps)

```text
ID / repository paths: stage/art/card-depth/*.webp (13 active files above; 3 preview-study files removed under C11 below)
Purpose: packed (normalX, normalY, depth) maps for CardHoloDepthFilter in stage/card-entity.mjs:28-51,81-177
Generation date (YYYY-MM-DD, timezone): unknown (committed 2026-12-03T21:08:20Z in 1866ce7)
Tool and route: Depth-Anything-V2 is named only in an agent-written code comment added by commit 1866ce7 (stage/card-entity.mjs:417) and in agents' journal report_5254c3cd (cited by docs/GAME-DESIGN-V070.md §9); no generation script is committed, so exact pipeline execution is not reproducible from the repo alone
Provider + model: Depth-Anything-V2 is named only in an agent-written code comment added by commit 1866ce7 (stage/card-entity.mjs:417) and in agents' journal report_5254c3cd; exact checkpoint revision, variant and weights hash unknown
Settings: output 256x384 RGB WebP for 1024x1536 (2:3) special prints (256x382 for the 3 removed 848x1264 studies); depth normalization, Sobel/gradient normal packing parameters, input variant (PNG master vs display WebP) and WebP quality settings unknown
Exact prompt (verbatim, as sent): not applicable (image-to-depth/normal derivation from Mythseal's own committed card artwork; no text prompt)
Prompt SHA-256: not applicable
Reference files (source inputs): Mythseal's committed special-print PNGs listed in the tables above/below (exact PNG SHA-256s verified 2026-12-10; whether the run read those PNGs or their assets/derived/display/*.webp derivatives is unknown)
Output format, size in pixels and byte size: 13 active WebP RGB files (chunk: VP8 ), each 256x384, 20,906–31,710 bytes (325,012 bytes total); uncompressed intermediate hashes unknown
Output SHA-256 (original and repository copy): intermediate/original hashes unknown; repository WebP SHA-256s verified 2026-12-10 in tables above/below
C2PA summary: none (metadata stripped in committed WebPs)
Selection notes: visual inspection (2026-12-10) confirms packed RGB (normalX, normalY, depth) maps aligned with the paired Mythseal card illustrations; no embedded text or watermarks.
Rejected candidates: unknown
Owner approval: brief none recorded before generation; selection awaiting owner sign-off before store submission (Decision 22 (b); web-only Stage asset under Decision 1 (a)).
```

### Removed preview-study card-depth maps (C11)

Commit `1866ce7` also generated three depth maps for the preview-only
2026-12-01 studies in [ART-STUDIES.md](ART-STUDIES.md) and PR #74 placed them in
`hosting/public-assets.json`. Because those three studies exist only on the
preview page `atelier.html` (never in `printing-catalogue.mjs`, so `/stage.html`
never displays them) and `tests/stage-promotion.test.mjs` bars `stage/*` from
`hosting/preview-assets.json`, all three were removed from `stage/art/card-depth/`,
`stage/card-entity.mjs` and `hosting/public-assets.json` on `2026-12-10` to
resolve conflict C11 ([GAME-DESIGN-V070.md §11](GAME-DESIGN-V070.md#minor)).
Their bytes remain in Git history at commit `1866ce7`; their hashes are retained
here as the historical provenance record:

| Former path (removed 2026-12-10) | Format / chunks | Dimensions | Bytes | Former SHA-256 (from commit `1866ce7`) | Paired preview study (committed PNG SHA-256) |
| --- | --- | --- | ---: | --- | --- |
| `stage/art/card-depth/duying-tr.webp` | WebP RGB (`VP8 `) | 256×382 | 14,334 | `5bb9407f1ec63ada7a416c1f9e83173b58ddad5de6a2a2404c51886ed4d77fe3` | `assets/studies/duying-tr.png` (`93c05dede7a0ad8ea114853060697d8211844710f80af6e9d5391ec638506cdf`, [ART-STUDIES.md](ART-STUDIES.md)) |
| `stage/art/card-depth/nezha-ink.webp` | WebP RGB (`VP8 `) | 256×382 | 26,350 | `9b4534889fb3b807c850fb2078f68bebe232080182e8eb298f4b7c39b06874a7` | `assets/studies/nezha-ink.png` (`73499ad66f89a3ac1b343efc069c4d041c24947b88d17aaac0bbe221922794ba`, [ART-STUDIES.md](ART-STUDIES.md)) |
| `stage/art/card-depth/qingxiao-aa.webp` | WebP RGB (`VP8 `) | 256×382 | 18,010 | `df2716610ed64aeec0fcc0ffc7255187c7083cfe7dda051d90164a7982d01d71` | `assets/studies/qingxiao-aa.png` (`63ed590bdf273c010a7a6829d23df7471c917040ce14abc7b3adf28023e42f55`, [ART-STUDIES.md](ART-STUDIES.md)) |
