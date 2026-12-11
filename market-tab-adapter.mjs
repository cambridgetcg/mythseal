/** Turnkey 5-Tab Pre-Game Shell Adapter for Mythseal's T0 Cross-Platform Trading Post.
 *  Matches navigation-ui.mjs's exact DESTINATION_ORDER, dockSignals(profile), and gliding rail tokens
 *  while staying strictly preview-only (hosting/preview-assets.json) until v0.7+ online rollout.
 *  Guarantees zero blockchain/sealing affordances on iOS, Android, and Steam personas. */
import { DESTINATION_ORDER } from './navigation-ui.mjs';
import { PLATFORM_LABELS } from './market-core.mjs';

const DOCK_PATHS = Object.freeze({
  home: '<path d="m3 11 9-7 9 7M6 10v10h12V10M9 20v-7h6v7M3 21h18"/>',
  world: '<path d="m2 19 7-12 5 8 3-5 5 9H2Z"/><path d="m6 12 3 1 2-2M15 5h4M17 3v4"/>',
  arena: '<path d="m4 3 4 1 11 12-3 3L4 7 4 3ZM3 17l4 4M5 19l4-4M15 9l5-5M17 3l4 1-1 4M15 20l5-5M18 18l3 3"/>',
  bag: '<rect x="7" y="4" width="13" height="17" rx="2"/><path d="M5 17H3V2h13M13.5 8l2.5 4-2.5 4-2.5-4 2.5-4Z"/>',
  market: '<path d="M3 9h18l-2-5H5L3 9ZM5 10v10h14V10M2 20h20M9 20v-6h6v6M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/>',
});

const DOCK_LABELS = Object.freeze({
  home: '洞府',
  world: '遊歷',
  arena: '對弈',
  bag: '藏卡',
  market: '市集',
});

const dockIcon = id =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${DOCK_PATHS[id] || DOCK_PATHS.market}</svg>`;

/**
 * Computes quiet, honest shell dock badge state for the `market` tab, matching navigation-ui.mjs's
 * `dockSignals()` contract (`{ active, count, reason }`) without nagging red dots.
 */
export function computeMarketDockSignal(market, actorId) {
  if (!market || !actorId || !market.accounts?.has(actorId)) {
    return { active: false, count: 0, reason: null };
  }
  const unread = market.getUnreadCount(actorId);
  const openIncomingBarters = [...market.barters.values()].filter(
    b => b.sellerId === actorId && b.status === 'open',
  ).length;
  const triggeredAlerts = [...market.alerts.values()].filter(
    a => a.accountId === actorId && a.status === 'triggered',
  ).length;

  const totalSignalCount = unread;
  if (totalSignalCount <= 0 && openIncomingBarters <= 0) {
    return { active: false, count: 0, reason: null };
  }
  const reason =
    triggeredAlerts > 0
      ? 'price-alert'
      : openIncomingBarters > 0
        ? 'barter-offer'
        : 'market-inbox';
  return {
    active: true,
    count: Math.max(totalSignalCount, openIncomingBarters),
    reason,
  };
}

/**
 * Merges base offline `dockSignals(profile)` with live T0 market signals for v0.7+ shell wiring.
 * Pure, side-effect-free helper for orchard-ios / app.mjs integration.
 */
export function mergeShellDockSignals(baseSignals, market, actorId) {
  const mSig = computeMarketDockSignal(market, actorId);
  const existing = baseSignals?.market ?? { active: false, reason: null };
  return {
    ...(baseSignals || {}),
    market: mSig.active ? mSig : { ...existing, count: 0 },
  };
}

/**
 * Enforces store-safe UI surface policy (C17, C19, OW6):
 * - T0 Trading Post stays off by default until explicitly enabled via
 *   `accountFeatures.tradingPost === true` (or `tradingPostEnabled: true`) on a supported platform
 *   after Phase T gates pass.
 * - Web wallet linking and on-chain sealing stay off by default everywhere (collectibles are
 *   retired per OW6 / PR #102) and require BOTH `platform === 'web'` AND `walletSealEnabled: true`.
 * - iOS, Android, and Steam never expose blockchain or wallet UI regardless of flags.
 */
export function resolvePlatformSurfacePolicy(
  platform,
  { accountFeatures = null, tradingPostEnabled = undefined, walletSealEnabled = false } = {},
) {
  const knownPlatform = Object.prototype.hasOwnProperty.call(PLATFORM_LABELS, platform);
  const info = knownPlatform ? PLATFORM_LABELS[platform] : PLATFORM_LABELS.ios;
  const isWeb = platform === 'web';
  // Note: explicit boolean `tradingPostEnabled` overrides `accountFeatures.tradingPost` in both
  // directions (intended for standalone preview overrides in market-proto.mjs). A production shell
  // wiring GET /api/v1/account should pass `accountFeatures` and omit `tradingPostEnabled`.
  const tradingFlag =
    typeof tradingPostEnabled === 'boolean'
      ? tradingPostEnabled
      : accountFeatures?.tradingPost === true;
  const t0TradingEnabled = knownPlatform && tradingFlag === true;
  const sealAllowed = isWeb && walletSealEnabled === true;

  let storeComplianceTag;
  if (!t0TradingEnabled) {
    storeComplianceTag = '萬象集市預設關閉（須通過 Phase T 閘門並開啟 accountFeatures.tradingPost）';
  } else if (sealAllowed) {
    storeComplianceTag = 'T0 跨平台交易 + 網頁限定 Base Sepolia 封印預覽（須明示 WALLET_SEAL_ENABLED · 不進入商店版）';
  } else {
    storeComplianceTag = 'T0 閉環賺取靈幣交易（零加密貨幣 · 符合 Apple / Google / Steam 政策）';
  }

  return Object.freeze({
    platform,
    label: info.name,
    short: info.short,
    t0TradingEnabled,
    canLinkWebWallet: sealAllowed,
    canSealOnChain: sealAllowed,
    storeComplianceTag,
  });
}

/**
 * Renders Mythseal's 5-tab pre-game dock (`[home, world, arena, bag, market]`) using the real
 * gliding jade-gold rail styling from navigation.css, with a quiet gold unread badge on `市集`.
 */
export function renderMarketShellDock({
  activeDestination = 'market',
  marketSignal = { active: false, count: 0, reason: null },
} = {}) {
  const activeIndex = Math.max(0, DESTINATION_ORDER.indexOf(activeDestination));
  return `
    <nav class="game-dock market-shell-dock" aria-label="山海五欄主選單預覽" data-active-index="${activeIndex}" style="--dock-index:${activeIndex}">
      <span class="game-dock-rail" aria-hidden="true"></span>
      ${DESTINATION_ORDER.map(id => {
        const isCurrent = id === activeDestination;
        const isMarket = id === 'market';
        const showCount = isMarket && marketSignal.active && marketSignal.count > 0;
        const signalAttr = isMarket && marketSignal.active ? marketSignal.reason || 'market-inbox' : '';
        return `
          <button
            type="button"
            class="game-destination${isCurrent ? ' is-current' : ''}"
            data-action="shell-dest"
            data-dest="${id}"
            ${isCurrent ? 'aria-current="page"' : ''}
            aria-label="${DOCK_LABELS[id]}${showCount ? `（${marketSignal.count} 則未讀市集動態）` : ''}"
          >
            ${dockIcon(id)}
            <span>${DOCK_LABELS[id]}</span>
            ${showCount ? `<b class="market-dock-count" aria-hidden="true">${marketSignal.count > 9 ? '9+' : marketSignal.count}</b>` : ''}
            <i class="dock-pip" data-signal="${signalAttr}" aria-hidden="true"></i>
          </button>`;
      }).join('')}
    </nav>
  `;
}

export function createMarketShellAdapter({
  market,
  getActorId,
  accountFeatures = null,
  tradingPostEnabled = undefined,
  walletSealEnabled = false,
}) {
  if (!market) throw new TypeError('createMarketShellAdapter requires a CrossPlatformMarket instance.');
  if (typeof getActorId !== 'function') throw new TypeError('createMarketShellAdapter requires getActorId().');
  return {
    getBadge() {
      return computeMarketDockSignal(market, getActorId());
    },
    getPolicy(overrides = null) {
      const acct = market.accounts.get(getActorId());
      return resolvePlatformSurfacePolicy(acct?.platform ?? 'ios', {
        accountFeatures,
        tradingPostEnabled,
        walletSealEnabled,
        ...(overrides || {}),
      });
    },
    renderDock(activeDestination = 'market') {
      return renderMarketShellDock({
        activeDestination,
        marketSignal: this.getBadge(),
      });
    },
  };
}
