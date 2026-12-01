# Own-art reference card studies · 2026-12-01

Status: `record · 2026-12-01` (preview-only; listed in `hosting/preview-assets.json`, never in `hosting/public-assets.json`).

Three new special-treatment card art studies generated on **2026-12-01** using
Mythseal's own committed portrait atlases as character identity references
(following the 2026-10-20 own-art reference rule) and structured briefs from
[`tools/art-brief.mjs`](../tools/art-brief.mjs). They explore an evolved
**Mineral Pigment, Ink & Lacquer Chiaroscuro** art direction with explicit
card-frame safe zones (calm top 14% corners, focal face in 16%–54%, quiet lower
28% typography floor) and are displayed side-by-side against their original atlas
portraits in [`atelier.html`](../atelier.html).

No external or third-party reference images were supplied. No existing committed
bytes under `assets/` were modified. Card frames, seals, names and stats remain
separate code-native HTML/CSS/SVG.

## Selected assets and integrity

The built-in `image-generator` subagent outputs native `848 × 1264` 2:3 JPEGs.
Each selected output was losslessly transcoded to `848 × 1264` PNG via macOS
`sips -s format png` without resizing, cropping, or color edits. Both the
repository PNG digest and the original generated JPEG digest are recorded below.
`tests/art-brief.test.mjs` verifies that every PNG under `assets/studies/`
matches its SHA-256 row below and is listed in `hosting/preview-assets.json`.

| Asset | Character · Treatment | Dimensions | Bytes | Repository PNG SHA-256 | Original JPEG SHA-256 |
| --- | --- | --- | ---: | --- | --- |
| `assets/studies/qingxiao-aa.png` | 青霄 · 劍問晴空 (`AA`) | 848×1264 | 1,733,416 | `63ed590bdf273c010a7a6829d23df7471c917040ce14abc7b3adf28023e42f55` | `4e52479f5cc07b594c067db518ac3401b6d0fa560a2e3affe8dff2289f35d9e4` |
| `assets/studies/nezha-ink.png` | 哪吒 · 蓮火化身 (`INK`) | 848×1264 | 1,974,420 | `73499ad66f89a3ac1b343efc069c4d041c24947b88d17aaac0bbe221922794ba` | `2cb4ce928ea2cc9503d423f77c66df4b3f02690f03962b71cec4ea1adf443ff9` |
| `assets/studies/duying-tr.png` | 渡影 · 孤燈照渡 (`TR`) | 848×1264 | 1,775,706 | `93c05dede7a0ad8ea114853060697d8211844710f80af6e9d5391ec638506cdf` | `69c625b7e7a2e1ddc692525dfefbb97a1ef94dfff9115b049a19220c133c0994` |

## Provenance records

### `assets/studies/qingxiao-aa.png` — 青霄 · 劍問晴空 (`AA`)

```text
ID / repository path: assets/studies/qingxiao-aa.png
Purpose: 青霄 · 劍問晴空 (異畫 AA card art study, 山海原創 companion)
Generation date: 2026-12-01 (UTC)
Tool and route: Antigravity built-in image-generator subagent (no model version exposed in metadata)
Reference file: assets/portraits.png (sha256: d544dd432b5ff13a84bea80920b4fd6df09c4c93b3cf304eba863db81058bbc6), cell 0 crop rect (0, 0, 313x418), uploaded crop sha256: db127c61dd027b2094f88b2579e2fcfc9b559acc8ed9dee11e8392780ca538bc
Prompt SHA-256 (tools/art-brief.mjs brief): 2e2704066150555c9bd9400c86c3eafe70a151afd47e07157305669089c38b35
Output format / size / bytes: PNG 848x1264 (1,733,416 bytes), lossless sips transcode from 848x1264 JPEG (801,231 bytes, sha256: 4e52479f5cc07b594c067db518ac3401b6d0fa560a2e3affe8dff2289f35d9e4)
Repository PNG SHA-256: 63ed590bdf273c010a7a6829d23df7471c917040ce14abc7b3adf28023e42f55
Visual review: Exact crown, forehead mark, face, ivory-jade robes and jade-tassel sword continuity with portraits.png cell 0; genuine mineral-pigment silk texture; calm upper corners and misty lower parapet; zero text, watermarks, or hand defects.
Rejected candidates (original JPEG SHA-256): bf466c1d36fc7a469f1446b7920ca2148dcc52515a89244b10064eb311920eb5, 38a8250d94b4a6f26329fcc3ec9ff7fecab830566a9ad3978f46187f8e51252c
```

### `assets/studies/nezha-ink.png` — 哪吒 · 蓮火化身 (`INK`)

```text
ID / repository path: assets/studies/nezha-ink.png
Purpose: 哪吒 · 蓮火化身 (墨卷 INK card art study, 封神・蓮火問天 ROADMAP study)
Generation date: 2026-12-01 (UTC)
Tool and route: Antigravity built-in image-generator subagent (no model version exposed in metadata)
Reference file: assets/classics.png (sha256: ecc1b68395aaf5f1dc00a1e753c26d2f3b8b8725a704f52c5be306b26b7defe1), cell 9 crop rect (313, 836, 314x418), uploaded crop sha256: 4a4bf1d61f933945ca474508f77ba293c58a8c47fe9e7a7e526b9a0026b839e9
Prompt SHA-256 (tools/art-brief.mjs brief): 3075538a014c4e23615f18c937f55fe9b36cec92611316165a9020bbcd8ecc32
Output format / size / bytes: PNG 848x1264 (1,974,420 bytes), lossless sips transcode from 848x1264 JPEG (939,355 bytes, sha256: 2cb4ce928ea2cc9503d423f77c66df4b3f02690f03962b71cec4ea1adf443ff9)
Repository PNG SHA-256: 73499ad66f89a3ac1b343efc069c4d041c24947b88d17aaac0bbe221922794ba
Visual review: Preserves classics.png cell 9 likeness, twin buns, lotus chest armor, Universe Ring and spear; crisp sumi ink brushwork and restrained cinnabar accents on warm ivory xuan paper; dignified seated lotus-rebirth silhouette, parting sea waves and wind-fire wheel vignettes; clean paper floor for ink typography; zero baked seals or text.
Rejected candidates (original JPEG SHA-256): 7a683404d4a7fdc05e0f6a729599ff2dd6a792354979d0b38e2458407aa1f955
```

### `assets/studies/duying-tr.png` — 渡影 · 孤燈照渡 (`TR`)

```text
ID / repository path: assets/studies/duying-tr.png
Purpose: 渡影 · 孤燈照渡 (天工 TR card art study, 山海原創 companion)
Generation date: 2026-12-01 (UTC)
Tool and route: Antigravity built-in image-generator subagent (no model version exposed in metadata)
Reference file: assets/portraits.png (sha256: d544dd432b5ff13a84bea80920b4fd6df09c4c93b3cf304eba863db81058bbc6), cell 6 crop rect (627, 418, 313x418), uploaded crop sha256: 08e51e13162b48ab937798deb05d28b2f502a2521058befae5a2e4f6a5d2caed
Prompt SHA-256 (tools/art-brief.mjs brief): 9ce770e95cd39abea477832175e738281bb50d57772e8a10c61bbddde1421b84
Output format / size / bytes: PNG 848x1264 (1,775,706 bytes), lossless sips transcode from 848x1264 JPEG (806,860 bytes, sha256: 69c625b7e7a2e1ddc692525dfefbb97a1ef94dfff9115b049a19220c133c0994)
Repository PNG SHA-256: 93c05dede7a0ad8ea114853060697d8211844710f80af6e9d5391ec638506cdf
Visual review: Preserves portraits.png cell 6 spirit mask, tasseled sedge hat, indigo-black robes and filigree lantern; elevated Ming black-lacquer ground with gold-leaf cloud and water-ripple tracery plus celadon-jade mountain inlay; calm nocturnal upper mist and quiet dark lacquer water floor; zero text or frame baked in.
Rejected candidates (original JPEG SHA-256): e9586ae56688ee194401bac8b21f283cb1b2bc015ed5f00de2d5ceb9ec8d4fe8
```
