# Original character art

This file is also the art provenance hub. It links to every `ART-*.md` record,
and its last section states the [reference-image principle](#reference-images--2026-10-20)
that new art follows.

Generated on 2026-09-21 with the built-in **imagegen** tool (no CLI/API fallback). Selected user direction: Eastern mythology × refined dark fantasy. No source images or old-game artwork were supplied to the generator.

The final atlas is saved in [assets/portraits.png](../assets/portraits.png). It was copied unchanged from the tool output; the game uses CSS background positions to display the twelve cells. The atlas is 4 columns × 3 rows, each a 3:4 portrait. UI frames, type, symbols and controls are separate code-native elements. The original generator output is preserved.

Tile order and original names are listed in [DESIGN.md](DESIGN.md#original-factions-and-atlas).

## Exact generation prompt

> Use case: stylized-concept. Asset type: a SINGLE production sprite atlas image for an original premium Eastern mythic card game called Shanhai Duel. Generate exactly TWELVE distinct original character portraits as a perfectly regular 4-column by 3-row contact sheet, all twelve edge-to-edge rectangular cells of equal size, overall square image, no gutters, no borders. Each tile is a vertical 3:4 portrait (total image 4 tiles wide, 3 tiles high). Digital hand-painted fantasy illustration with exquisite faces, sophisticated material textures, cinematic rim light, painterly atmospheric backgrounds; rich restrained jewel colors, beautiful and mysterious Eastern mythology, no gore. Each subject fills their tile as a waist-up character, face in upper third, centered and legible at small trading-card size. Do NOT depict any existing copyrighted game character. The four columns consistently represent factions: column1 celestial jade and gold; column2 vermilion fire warriors; column3 moonlit silver/indigo spirits; column4 emerald woodland creatures. Row1: (1) dignified female celestial sword master with flowing black hair and jade crown, (2) youthful male phoenix spear warrior in red-and-bronze armor with fiery feathers, (3) enigmatic white-haired fox enchantress in elegant covered robes with silver fox ears and moon halo, (4) ancient antlered stag guardian with moss and gold eyes. Row2: (1) calm middle-aged male astral alchemist holding golden orbiting rings, (2) fierce short-haired female ember monk with scarlet glowing prayer beads, (3) masked male mist ferryman with indigo robes and a paper lantern, (4) young female forest archer with leaf-green hood and a living wood bow. Row3: (1) elderly female oracle in white and jade with floating paper talismans, (2) imposing obsidian qilin creature with glowing amber fissures and red mane, (3) raven-haired female dream weaver holding luminous blue silk ribbons, (4) mischievous small white-gold cloud tiger guardian among emerald mountains. Faces and silhouettes all distinct. Every tile depicts only its specified character, all poses and lighting coherent as one art direction. NO text, NO letters, NO numbers, NO watermarks, NO card UI, NO frames. Crisp high resolution production artwork.
# Six-realm travel map

Generated for v0.2 on 2026-09-21 using the built-in image generation tool. Original map for this game; no reference image. Output: `assets/world-map.png` (1536 × 1024). Source retained at `the private local image-generation archive`.

Exact prompt:

```text
Use case: stylized-concept. Asset type: single panoramic illustrated interactive world map backdrop for the original Eastern mythic card game Shanhai Duel. A beautiful detailed hand-painted isometric bird's-eye fantasy landscape, wide 3:2 composition. Sophisticated dark jade green forests, antique golden illuminated roads, misty moonlit blue rivers, vermilion volcanic mountains, delicate Chinese temples, rich texture, elegant mysterious collectible card game art direction. Geographic locations that the UI will pin over later: lower-left near x18% y74% a small warm lantern harbor village; upper-left-middle x30% y48% an immense ancient sacred forest and mossy stag shrine; bottom-middle x50% y70% a blue crescent lake with ferryman pagoda; upper-middle x54% y37% a glowing red volcanic pass with phoenix-shaped rocks; upper-right x75% y28% a majestic white jade celestial temple on high peaks with gold roofs; lower-right x83% y61% a mysterious ruined obsidian gate with violet glow on an island. Connected winding tiny illuminated paths and bridges naturally travel between these places across the landscape. Multiple layers of mountains and painterly fog, coherent believable geography, a living small world with settlements, trees, small waterfalls. View the entire landmass with dark atmospheric edges, detailed and jewel-like, no huge close-up character, no UI, absolutely NO text, labels, numbers, icons or banners. Avoid flat simplistic cartoon style; premium painterly game background, tranquil and inviting despite dramatic dark fantasy. Preserve readability of the six landmarks with enough visual breathing room around them.
```


## 聊齋 concept studies · 2026-09-23

The separate local LZ-01 preview uses three original 2×2 portrait atlases (twelve
characters) and one full-scene 小倩 AA under `assets/lz01/`. All four images were
generated with the built-in imagegen tool, with no reference images supplied.
On 2026-10-11 six special printings were generated with the owner's approval:
嬰寧, 陳氏 and 王六郎 AA, 畫皮之鬼 and 陸判 墨卷 INK, and 聶小倩 天工 TR. They were
generated with Codex CLI's built-in imagegen tool (`image_gen__imagegen`), again
with no reference images, and copied byte-for-byte. All six are bound in the
preview; 陸判 INK (`assets/lz01/lupan-ink.png`) came from a third prompt, after
two earlier prompts gave red marks that read as letters or numerals, and was
checked on the card before binding. The first 嬰寧 AA was unbound the same day
because the card's title and name are printed over 王子服, and none of three
candidates from its revised card-fit brief was selected. A round-four prompt
then gave `assets/lz01/yingning-aa2.png`, which keeps 王子服 above the card text
and was checked on the card before binding; the unbound `yingning-aa.png` was
removed from the tree (its bytes stay in Git history and the private archive).
No special printing is still planned.
All ten images in `assets/lz01/` are preview-only and do not grant or change
owned cards.
See [exact prompts, cell mappings and provenance](ART-LZ01.md) and the
[set design](EXPANSION-LZ01.md). No exact image-model identifier was exposed:
the tool results have no model field. Each of the ten files does embed a
signed C2PA content credential from the generating service, naming the
creating agent `ChatGPT`, version `gpt-image` (a model-family label), and
recording an invisible watermark; see
[ART-LZ01](ART-LZ01.md#embedded-content-credentials-c2pa).

## 西行 printing studies · 2026-09-22

Three original Wukong illustrations explore full-scene alternate art, an ink
scroll and a lacquer/gold treasure treatment in the local `atelier.html` preview.
See [exact prompts and assets](ART-EXPANSION.md) and the
[WX-01 set record](EXPANSION-WX01.md). The standalone atelier remains a fixed
demonstration with no save writes. The local playable WX-01 implementation now
reuses these three unchanged images for Wukong AA, INK and TR owned printings.

## Playable WX-01 artwork · 2026-09-22

The local expansion adds **14 files** under `assets/wx01/`: four 2×2 base
atlases covering 15 new characters (one unused tile), five full-scene AA images,
four cosmetic 領契 portraits and one 六耳 ink-scroll. Together with the three
earlier Wukong images and his unchanged classic base tile, these supply the
16-character / 29-print checklist. They were created with the built-in image
generation tool; an underlying model identifier was not exposed and is not
inferred here. See [ART-WX01.md](ART-WX01.md) for exact prompts, file mappings and
provenance, and [printing-catalogue.mjs](../printing-catalogue.mjs) for runtime
atlas coordinates. UI labels, rarity frames and effects remain code-native.
This is local content, not a public deployment or collectible issuance service.

## Classical expansion · v0.3

The new `assets/classics.png` atlas is documented separately in [ART-CLASSICS.md](ART-CLASSICS.md), including its exact built-in generation prompt, source output path and tile mapping. Original portraits and map remain unchanged.

## Mist Gate presentation · 2026-09-22

The local first encounter reuses the unchanged original map and portrait atlases.
`mist-gate-ui.mjs` contains an original code-drawn SVG paper lantern; its ribs,
flame and reflection are vector paths, with mist/light supplied by `mist-gate.css`.
Guardian arrival/result lines are original game writing. No external image,
recording or generated bitmap was added for this slice.

`experience.mjs` synthesizes short interaction tones and a quiet filtered-noise
water-like texture. The noise generator is independent of gameplay randomness;
its two-second mono buffer is generated locally, with tapered loop edges and a
short gain envelope. This is synthesized ambience, not a field recording or
music track. See [IMMERSION.md](IMMERSION.md) for proposed art/audio follow-ups.

The same day's shared battle pass adds CSS jade life rings, pill capsules and
an original inline SVG ink-crossing/ripple in `battle-ui.mjs` / `battle.css`.
The optional recovery cue is another synthesized tone. No external asset or
new bitmap/audio download accompanies the resource and clash presentation.

## Traditional-story maps · 2026-09-22

Three new original map illustrations for 西遊, 封神 and 白蛇 are in `assets/maps/`.
See [ART-STORIES.md](ART-STORIES.md) for the built-in image-generation prompts,
selected output paths and provenance. Existing atlases and the 山海 map remain
unchanged; labels and pins are drawn by the application.

## 紅樓・海棠詩社 · 2026-09-23

Eight BASE portraits in two atlases and three full-scene AA works supply the
local HL-01 study. These five original built-in imagegen PNGs remain preview-only;
card rules and frames are rendered separately. [ART-HL01.md](ART-HL01.md) records
the exact prompt components, selected archive outputs, tile mappings and hashes.
黛玉、湘雲、探春 alternate artworks retain their base character's rules.

## Onboarding, tutorial and key art · planned 2026-10-20; 8 live images committed 2026-12-02

Key art (`K-01`), the 守渡弈者 guide figure (`T-01`), the 霧隱渡口 scene
(`T-02`), the four rule-tile vignettes (`T-07a–d`) and the 洞府 lobby backdrop
(`G-01`) are recorded in [ART-ONBOARDING.md](ART-ONBOARDING.md). On 2026-12-02
all eight were generated via Antigravity's built-in `image-generator` subagent
(not ArtCraft), losslessly transcoded to PNG, committed in PRs #44 and #48, and
shipped as WebP derivatives; their provenance blocks were backfilled on
2026-12-10 and remain awaiting owner sign-off before store submission
(Decision 22 (b)). The illustrated 入門卷 (`T2`) remains ungenerated and will
use generators approved under Decision 21 (c) rather than ArtCraft
(Decision 25 (c), 2026-12-09).

## Own-art reference card studies · 2026-12-01

Three preview-only special-treatment studies under `assets/studies/`
(`qingxiao-aa.png`, `nezha-ink.png`, `duying-tr.png`) explore Mythseal's
Mineral Pigment, Ink & Lacquer Chiaroscuro direction (adopted by the owner on
2026-12-09 under Decision 11 (a)) using cropped cells from Mythseal's own
committed atlases (`portraits.png` and `classics.png`) and the structured
safe-zone brief generator in `tools/art-brief.mjs`. Shown interactively in
`atelier.html` and excluded from the public build; see
[ART-STUDIES.md](ART-STUDIES.md) for full provenance blocks, crop rectangles,
prompt digests and SHA-256 records (awaiting owner sign-off before store
submission per Decision 22 (b)).

## Cultural materials (procedural) · 2026-12-03

Six procedural craft surfaces, six playmats (`弈席`), five card sleeves (`卡背`)
and procedural *Yin-Ni* chops are synthesized at runtime in
[`cultural-materials.mjs`](../cultural-materials.mjs) with zero bitmap assets;
see [ART-CULTURAL-MATERIALS-CONTRACT.md](ART-CULTURAL-MATERIALS-CONTRACT.md).
Under Decision 31 (a) (2026-12-09), LZ-01 and HL-01 cosmetics stay hidden until
those sets ship.

## Stage artwork (`/stage.html`, web-only) · 2026-12-03

The separate web-only Stage page (`/stage.html`, excluded from all store builds
under Decision 1 (a)) uses assets under `stage/art/`: three Chronicler
figurines, one foil WX-01 pouch, four realm normal maps and thirteen playable
special-print card-depth maps (three unreachable preview-study depth maps were
removed under C11). See [ART-STAGE.md](ART-STAGE.md) for every file's SHA-256
digest, verifiable history and explicit unknowns.

## Art policy updates · 2026-12-09

On 2026-12-09 the owner recorded binding art-pipeline decisions in
[GAME-DESIGN-V070.md §12](GAME-DESIGN-V070.md#12-decisions-for-the-owner)
(preserving the 2026-09-21 and 2026-10-20 records above as dated history):

- **Art direction (Decision 11 (a)):** Accepted the live 2026-12 art and adopted
  the 2026-12-01 Mineral Pigment, Ink & Lacquer Chiaroscuro direction once
  provenance records are backfilled.
- **Original bytes and lossless transcodes (Decision 12 (b)):** Lossless
  transcodes from a generator's original format are allowed when both the
  original file's SHA-256 and the committed repository file's SHA-256 are
  recorded.
- **Image generators (Decisions 21 (c) and 25 (c)):** Any image generator whose
  provenance record meets the [ART-ONBOARDING.md](ART-ONBOARDING.md#provenance-fields-one-block-per-selected-image)
  template may be used for new art (including the T2 primer, replacing the
  earlier ArtCraft plan).
- **Owner sign-off (Decision 22 (b)):** Required before store submission, not
  before merge.
- **No style LoRA (Decision 24 (a)):** Agents may not train a style LoRA on
  committed Mythseal art.
- **Meaning of 上架 (Decision 26 (b)):** Only store listings count as 上架;
  serving art on `mythseal.com` does not.
- **Own-art reference rule (2026-10-20, unchanged):** Below.

## Reference images · 2026-10-20

The owner decided on 2026-10-20 that new art may use reference images, but only
Mythseal's own: **a generator may be given an image only if it is art committed
to this repository's `assets/` with its provenance recorded in this file or an
`ART-*.md` record.** Never a third-party image, a photo of a real person, or
anything from another IP: film, television, animation, games, other artists'
work, or a tool's built-in library. This replaces the "no reference images" rule
of the LZ-01 briefs for new work. The records above that say no reference image
was supplied stay as written, because that is what happened.

Why: a reference keeps a character recognisably the same person across sets,
printings and scenes, which text alone has not done reliably here. The
2026-10-11 LZ-01 specials
reused each character's BASE description, as their briefs require, and their
reviews still record identity drift: 嬰寧's face rounder and her hair looser
than BASE, 陳氏 younger and rounder, and in the round-four 嬰寧 AA both faces
"rounder, younger and more anime-leaning than the BASE painted realism"
([ART-LZ01 · Provenance](ART-LZ01.md#provenance--special-printings--2026-10-11)).
A reference also passes its look into the output. Mythseal's own committed art
is the only material whose origin is already on record here; someone else's
image, photo or design would carry their work or likeness into art that this
public repository and its store build present as original.

Recording it: the selected image's provenance block names each reference by
repository path and SHA-256; for a crop of an atlas cell, add the crop rectangle
and the SHA-256 of the bytes uploaded. An image can serve as a reference once it
is committed with its record. An edit of committed art, such as an inpainted
version, is a new file under a new name that lists its parent as a reference;
committed bytes never change behind a path. Uploading a reference sends it to
the generating service under that service's terms; for ArtCraft, see
[ART-ONBOARDING](ART-ONBOARDING.md#artcraft-what-is-known-and-what-is-pending).
