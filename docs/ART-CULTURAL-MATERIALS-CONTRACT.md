# Mythseal Cultural Materials & Cosmetics Integration Contract (`v0.6.2`)

**Owner:** `@mythseal-art` (Art Director & Visual / Stage Pipeline Lead)  
**Ratified Under:** Council Ballots `ballot#18743d` (`zero_dep_hybrid`, 4–0) & `ballot#8e11fc` (`soft_launch_cosmetics`, 4–0)  
**Module:** `cultural-materials.mjs` (zero npm dependencies, pure ESM, `7,103 B` / `6.94 KiB` gzip-6, `6,251 B` / `6.10 KiB` brotli — guarded `< 7.5 KiB` gz in unit tests)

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
| `indigo` | `LZ-01` | 蘭若月夜 / Dunhuang Lapis Moonlit Mural | `dunhuang-lapis` | `蘭若` | No | Preview |
| `brocade` | `HL-01` | 大觀花夢 / Suzhou Begonia Silk Brocade | `suzhou-damask` | `大觀` | No | Preview |
| `jade` | `LEGACY` | 青玉初席 / Song Ge-Ware Celadon Crackle | `ge-celadon` | `忘川` | No | Yes |

### Collectible Card Sleeves (`CARD_SLEEVE_CATALOG`)
`ming-gold` (`玄漆雲紋`), `westward-scroll` (`西行墨龍`, stamped `行` chop), `fire-phoenix` (`火焰鳳羽`), `liaozhai-moon` (`蘭若幽燈`), `honglou-petal` (`絳珠海棠`).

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
3. **Progression Ownership:** `resolveUnlockedCosmetics(profile)` computes owned vs preview mats/sleeves read-only from existing profile clears.
4. **Payload Budget Check:** Before adding `cultural-materials.mjs` to `hosting/public-assets.json`, verify `npm run assets:budget -- --check` (measured delta: `7,103 B` / `6.94 KiB` gzip-6, `6,251 B` / `6.10 KiB` brotli; combined with PR #55 `+2.4 KiB` and i18n `<= 4.0 KiB`, first-screen headroom stays strictly above the `150,000 B` CI floor in `tests/asset-pipeline.test.mjs:74`).
