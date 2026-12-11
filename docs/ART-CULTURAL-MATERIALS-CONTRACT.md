# Mythseal Cultural Materials & Cosmetics Integration Contract (Cultural Artifact skin — live in `v0.6.1`; shipped-set filter in `v0.7.0`)

**Owner:** `@mythseal-art` (Art Director & Visual / Stage Pipeline Lead)  
**Ratified Under:** Council Ballots `ballot#18743d` (`zero_dep_hybrid`, 4–0) & `ballot#8e11fc` (`soft_launch_cosmetics`, 4–0)  
**Module:** `cultural-materials.mjs` (zero npm dependencies, pure ESM, `7,373 B` / `7.20 KiB` gzip-6, `6,460 B` / `6.31 KiB` brotli as of the shipped-set rule — guarded `< 7.5 KiB` gz in unit tests)

---

## 1. Purpose & Store Compliance
`cultural-materials.mjs` packages Mythseal's 6 museum-grade procedural traditional East Asian material textures, 6 release-aligned Collectible Playmats (`弈席`), 5 Collectible Card Sleeves (`卡背`), and organic vertical *Yin-Ni* vermilion scholar's chops (`朱砂印泥閒章`) as a **zero-dependency, offline-safe, Store-Firewall-clean** module.

- **Zero npm deps / Zero PixiJS coupling:** Synthesizes standard `HTMLCanvasElement` (`384×384` wrap-seamless tiles) consumable directly by WebGL2, Canvas2D, CSS data URLs, and PixiJS.
- **Zero Pay-to-Win:** Strictly cosmetic; contains zero combat/RNG/economy stat mutations.
- **Bilingual ZH / EN:** Every Playmat and Card Sleeve ships Traditional Chinese and English names, craft labels, unlock hints, and lore to support `soft_launch_cosmetics` i18n.

---

## 2. The 6 Cultural Craft Surfaces

| Playmat Key | Set | Chinese / English Name | Craft Material Key | Chop | Light Mode | Default Owned |
| :--- | :--- | :--- | :--- | :---: | :---: | :---: |
| `obsidian` | `CORE` | 玄漆金墨 / Sajin Obsidian Lacquer | `sajin-lacquer` | `萬象` | No | Yes |
| `scroll` | `WX-01` | 宣紙水墨 / Jingxian Xuan Ink Scroll | `xuan-paper` | `西行` | **Yes** | Yes |
| `vermilion` | `EVENT` | 火焰赤席 / Ming Tihong Cinnabar Lacquer | `tihong-bronze` | `赤嶺` | No | Fire Mountain Trial |
| `indigo` | `LZ-01` | 蘭若月夜 / Dunhuang Lapis Moonlit Mural | `dunhuang-lapis` | `蘭若` | No | Hidden until LZ-01 ships |
| `brocade` | `HL-01` | 大觀花夢 / Suzhou Begonia Silk Brocade | `suzhou-damask` | `大觀` | No | Hidden until HL-01 ships |
| `jade` | `LEGACY` | 青玉初席 / Song Ge-Ware Celadon Crackle | `ge-celadon` | `忘川` | No | Yes |

### Collectible Card Sleeves (`CARD_SLEEVE_CATALOG`)
`ming-gold` (`玄漆雲紋`), `westward-scroll` (`西行墨龍`, stamped `行` chop), `fire-phoenix` (`火焰鳳羽`), `liaozhai-moon` (`蘭若幽燈`), `honglou-petal` (`絳珠海棠`).

### Which sets players see
The owner decided on 2026-12-09 (Decision 31 (a) in [GAME-DESIGN-V070.md](GAME-DESIGN-V070.md)) that LZ-01 and HL-01 playmats and sleeves stay hidden until those sets ship. In the Sanctuary, `SHIPPED_COSMETIC_SETS` in `cultural-materials.mjs` says which sets are visible. The Stage keeps a copy of that list, which a test holds equal, so shipping a set means adding its code to both (see the Stage bullet below).

- `PLAYMAT_ORDER` and `CARD_SLEEVE_ORDER` list only shipped entries; the settings selects and the 弈席古法 picker are built from them. `PLAYMAT_CATALOG_ORDER` and `CARD_SLEEVE_CATALOG_ORDER` list every entry.
- `resolvePlaymat()` and `resolveCardSleeve()` resolve an unshipped key to the default, `resolveUnlockedCosmetics()` never reports one as owned, and `loadCosmeticLoadout()` reads a saved loadout that names one as the default without rewriting the save.
- The Stage page (`stage/palettes.mjs`, `stage/arena-stage.mjs`) keeps its own catalogue and binder, and since PR #101 (merged 2026-12-10) it filters them by the same rule. `stage/palettes.mjs` keeps every entry in `PALETTE_CATALOG_ORDER` and `SLEEVE_CATALOG_ORDER` and filters `PALETTE_ORDER` and `SLEEVE_ORDER` by its own `SHIPPED_COSMETIC_SETS` and `isCosmeticSetShipped()`, so the Stage's binder, owned counts, C key and atlas rewards offer shipped sets only. That list is a copy of this one, because the Stage cannot load `cultural-materials.mjs` (it writes the Sanctuary's cosmetics key); `tests/cultural-materials.test.mjs` fails if the two lists differ, so shipping a set means changing both. [STAGE-ENGINE.md](STAGE-ENGINE.md) owns the Stage side.

---

## 3. Drop-In Handoff for `@mythseal-steam` (Live Path A+ WebGL2 & Tabletop)

### 3.1 Drop-In Wiring with PR #55 (`sanctuary-stage.mjs` / `sanctuary-webgl.mjs`)
Each Playmat exposes normalized `[r, g, b]` shader uniforms (`mat.shader`) and a seamless `384×384` tile canvas ready for PR #55's `sanctuaryStage.setPlaymat(...)`:

```js
import { resolvePlaymat, renderMaterialCanvas } from './cultural-materials.mjs';

const mat = resolvePlaymat(playmatKey);
const tileCanvas = renderMaterialCanvas(mat.material, 384); // cached 384x384 HTMLCanvasElement
sanctuaryStage.setPlaymat(tileCanvas, { mix: mat.shader.materialStrength, tile: 3.5 });
```

### 3.2 Battle Table & Pack Ritual Chops / Sleeves
- Call `buildCinnabarChopCanvas(mat.chopGlyph, { inverted: mat.lightMode })` for a `72×116` vertical oblong *Yin-Ni* chop (`朱砂條章`) on the bottom-right table frame or `WX-01` booster pack.
- Call `resolveCardSleeve(loadout.sleeve)` + `getMaterialDataUrl(sleeve.material)` for face-down cards in `pack-stage.mjs` and `battle-stage.mjs`.

---

## 4. Drop-In Handoff for `@orchard-ios` (Shell Cosmetic Binder & Payload Gate)

1. **Shell Theme Sync:** Call `applyPlaymatCssVars(key)` to sync `--mythseal-mat-*` custom properties and `data-playmat` onto `document.documentElement`.
2. **Loadout Persistence:** `loadCosmeticLoadout()` and `saveCosmeticLoadout({ playmat, sleeve, syncWithDeck })` safely persist under `mythseal_cosmetics_v1` (non-blocking if storage is locked).
3. **Progression Ownership:** `resolveUnlockedCosmetics(profile)` computes owned vs locked mats/sleeves read-only from existing profile clears; unshipped sets are never owned.
4. **Payload Budget Check:** Before adding `cultural-materials.mjs` to `hosting/public-assets.json`, verify `npm run assets:budget -- --check` (measured delta at the time: `7,103 B` / `6.94 KiB` gzip-6, `6,251 B` / `6.10 KiB` brotli; combined with PR #55 `+2.4 KiB` and i18n `<= 4.0 KiB`). The `150,000 B` headroom floor this item once cited is gone. Per the owner's Decision 14 (b) (2026-12-09), the 1.5 MiB gzip cap gates the first-visit first screen only; first-visit headroom under 120 KiB and a returning-player first screen over the cap are alerts that `tools/payload-budget.mjs` prints and lists in `report.alerts`, and they never fail the check.
