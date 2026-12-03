/** Original-Story Protagonist & Roleplay Layer (PR D).
 * Pure narrative data and escaped markup helpers grounded strictly in Mythseal's authored
 * realms, relics, guardians, and chapters. Zero RNG, combat stat changes, or save mutations. */

const safe = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

export const OATH_STORAGE_KEY = 'shanhai.oath.v1';

export const PROTAGONIST_OATHS = Object.freeze([
  Object.freeze({
    id: 'cangfeng',
    name: '藏鋒守靜',
    seal: '靜',
    vow: '先觀其勢，留丹待時。',
    replies: Object.freeze({
      shanhai: '「肯把第一枚仙丹留給後手，山海的風便會替你指路。」',
      westward: '「不爭一時之快，無字經才寫得出真正穩妥的一筆。」',
      investiture: '「心定如蓮，名冊上的喧囂便動搖不了你的落子。」',
      'white-snake': '「雨聲急時先聽清滴落之處，傘自然不會撐偏。」',
      campaign: '「願意先聽完對方一句話，經頁裡的空白便有了回聲。」',
    }),
  }),
  Object.freeze({
    id: 'poju',
    name: '破局直前',
    seal: '破',
    vow: '借勢先聲，直破迷霧。',
    replies: Object.freeze({
      shanhai: '「好一個直破雲霧的氣度——那就讓我看看你手中最銳利的一子。」',
      westward: '「翻山越嶺本就靠一口敢行之氣，來，把這關闖過去。」',
      investiture: '「蓮火遇風更熾。既然敢問天命，便用四回合替自己作答。」',
      'white-snake': '「既為重逢而來，便莫怕江潮阻路。請先出招。」',
      campaign: '「敢把舊案翻開的人不多。這四回合，我以全力相待。」',
    }),
  }),
  Object.freeze({
    id: 'huxing',
    name: '護行同歸',
    seal: '護',
    vow: '不棄同行，為諾留路。',
    replies: Object.freeze({
      shanhai: '「同行者記在心上，渡口這盞燈便不會只照你一個人。」',
      westward: '「取經從來不是孤身獨行。護住身畔夥伴，靈山便不遠。」',
      investiture: '「守住名冊之外的人間燈火——這份心念，值得我起手相敬。」',
      'white-snake': '「為相逢留路的人，自有傘影相護。請入局。」',
      campaign: '「你不肯落下任何一個聲音，這一局便已經有了分量。」',
    }),
  }),
]);

export const REALM_MANDATES = Object.freeze({
  shanhai: Object.freeze({
    role: '初行執令者',
    relic: '霧渡青燈',
    objective: '攜燈踏破山海六境，尋回通往古老行卷的歸途',
    guideQuote: '萬象卷散落成境。帶上渡口這盞青燈，以四回合取捨照見山河。',
    seal: '燈',
  }),
  westward: Object.freeze({
    role: '護經行者',
    relic: '無字經頁',
    objective: '護送空白經頁越過花果山、黃風嶺與火焰山，抵達靈山雲階',
    guideQuote: '無字經看似空白，其實你沿途每一次留丹與取捨，都在為它落墨。',
    seal: '經',
  }),
  investiture: Object.freeze({
    role: '護火執令者',
    relic: '不滅青蓮火',
    objective: '從陳塘夜潮行至牧野長風，守住封神名冊之外的人間燈火',
    guideQuote: '天命尚未寫定。護好掌中這一點蓮火，別讓別人的名冊替你落子。',
    seal: '蓮',
  }),
  'white-snake': Object.freeze({
    role: '尋傘問緣客',
    relic: '斷橋青油傘',
    objective: '憑遺落紙傘循藥香與江潮前行，在雷峰暮塔前為相逢留路',
    guideQuote: '西湖雨裡不只一把傘，還有未完的約定。循著潮聲去，替故事留一扇門。',
    seal: '傘',
  }),
});

/** Original chapter epilogues for the six shanhai nodes (which precede STORY_NODES). */
export const SHANHAI_EPILOGUES = Object.freeze({
  'jade-forest': Object.freeze({
    victory: '林間銅鈴輕響，青玉古道向赤燼關敞開。青燈記下了森羅的第一道回聲。',
    defeat: '松風吹散殘局。巡林者收起長笛，留一串鈴音等你整備後再入青林。',
  }),
  'ember-pass': Object.freeze({
    victory: '玄石上的餘燼讓出一條山路。你握穩青燈，看見遠處鏡月澤泛起銀光。',
    defeat: '關前火光未熄。關守拍去石案火星，笑說留夠後手再來試劍。',
  }),
  'moon-lake': Object.freeze({
    victory: '湖面波紋定下，星河與倒影合而為一。通往雲闕天階的石級浮出水面。',
    defeat: '水鏡重歸迷濛。問心人輕撥水面：看清虛實之前，不必急著下注。',
  }),
  'sky-palace': Object.freeze({
    victory: '星盤緩緩停在你的掌印之上。雲階盡頭，歸墟海風已隱約可聞。',
    defeat: '星軌仍在流轉。司星拂袖收子：十二丹的平衡，待你下回再驗。',
  }),
  'sea-throne': Object.freeze({
    victory: '歸墟王座前青燈長明。山海六境已合為一卷，其餘古老行卷皆已為你敞開。',
    defeat: '海潮低鳴，王座仍靜候真正屬於你的最後一局。調整同行戰卡再來吧。',
  }),
});

export function resolveOath(oathId) {
  return PROTAGONIST_OATHS.find(item => item.id === oathId) || PROTAGONIST_OATHS[0];
}

export function loadSavedOath(storage = globalThis.localStorage) {
  try {
    return resolveOath(storage?.getItem?.(OATH_STORAGE_KEY)).id;
  } catch {
    return PROTAGONIST_OATHS[0].id;
  }
}

export function saveOath(oathId, storage = globalThis.localStorage) {
  const valid = resolveOath(oathId).id;
  try { storage?.setItem?.(OATH_STORAGE_KEY, valid); } catch {}
  return valid;
}

export function resolveProtagonistMandate(world) {
  if (!world) return REALM_MANDATES.shanhai;
  if (REALM_MANDATES[world.id]) return REALM_MANDATES[world.id];
  return {
    role: '聽聲行者',
    relic: '回聲經卷',
    objective: world.subtitle || '循西行續卷前行，記下沿途每位同行者的聲音',
    guideQuote: world.description || '經頁留白處，正等你把每個人的路寫完。',
    seal: world.seal || '聲',
  };
}

export function resolveChapterRoleplay({ node, world, oathId = 'cangfeng', cleared = false, nextNode = null } = {}) {
  const mandate = resolveProtagonistMandate(world);
  const oath = resolveOath(oathId);
  const family = REALM_MANDATES[world?.id] ? world.id : 'campaign';
  const epilogue = node ? (SHANHAI_EPILOGUES[node.id] || null) : null;
  const guardianReply = oath.replies[family] || oath.replies.shanhai;
  const victoryLine = node?.victory || epilogue?.victory || '';
  const defeatLine = node?.defeat || epilogue?.defeat || '';
  const nextLead = nextNode
    ? `下一程線索 · ${nextNode.name}（${nextNode.subtitle || '前路已啟'}）`
    : '此卷終章已達，可展開輿圖踏入另一段傳說。';
  return {
    mandate,
    oath,
    guardianReply,
    cleared: Boolean(cleared),
    victoryLine,
    defeatLine,
    nextLead,
  };
}

/** Compact Seal-Bearer mission & relic strip rendered inside the World screen chapter panel. */
export function worldProtagonistDispatchMarkup({ world, node, cleared = false, oathId = 'cangfeng' } = {}) {
  if (!world || !node) return '';
  const { mandate, oath } = resolveChapterRoleplay({ node, world, oathId, cleared });
  return `<div class="story-dispatch" data-world="${safe(world.id)}"><span class="story-dispatch-seal" aria-hidden="true">${safe(mandate.seal)}</span><div class="story-dispatch-body"><div class="story-dispatch-tags"><b>${safe(mandate.role)}</b><span>攜《${safe(mandate.relic)}》</span><span class="story-oath-chip">心念 · ${safe(oath.name)}</span></div><p class="story-dispatch-objective">${safe(mandate.objective)}</p></div></div>`;
}

/** Interactive Protagonist Stance / Oath bar & dynamic Guardian reply inside Expedition Preparation. */
export function storyOathRoleplayMarkup({ node, world, oathId = 'cangfeng', cleared = false } = {}) {
  if (!node || !world) return '';
  const { mandate, oath, guardianReply } = resolveChapterRoleplay({ node, world, oathId, cleared });
  return `<section class="story-roleplay-panel" data-story-roleplay data-oath="${safe(oath.id)}" aria-label="執令者行前心念"><div class="story-roleplay-head"><span class="story-roleplay-relic">執令者 · 攜《${safe(mandate.relic)}》</span><small>僅作代入心念，不影響對弈數值</small></div><div class="story-oath-choices" role="group" aria-label="選擇此程心念">${PROTAGONIST_OATHS.map(choice => `<button type="button" class="story-oath-btn${choice.id === oath.id ? ' is-selected' : ''}" data-action="story-oath" data-id="${choice.id}" aria-pressed="${choice.id === oath.id}"><i>${choice.seal}</i><span><b>${choice.name}</b><small>${choice.vow}</small></span></button>`).join('')}</div><blockquote class="story-guardian-reply"><span class="story-reply-speaker">${safe(node.enemyName || '守境者')}</span><p data-story-reply>${safe(guardianReply)}</p></blockquote></section>`;
}

/** Protagonist chronicle epilogue rendered inside Expedition match-result modals. */
export function storyEpilogueMarkup({ node, world, won = false, complete = false, oathId = 'cangfeng', nextNode = null } = {}) {
  if (!node || !world) return '';
  const { mandate, oath, victoryLine, defeatLine, nextLead } = resolveChapterRoleplay({ node, world, oathId, cleared: won, nextNode });
  const text = won ? victoryLine : defeatLine;
  if (!text) return '';
  return `<section class="story-result story-chronicle-epilogue" data-world="${safe(world.id)}"><div class="eyebrow">${safe(world.name)} · ${complete ? '全卷已成' : won ? '此章已成' : '故事未完'}</div><div class="story-epilogue-meta"><span>${safe(mandate.role)} · 攜《${safe(mandate.relic)}》</span><span>以「${safe(oath.name)}」落子</span></div><h3>${safe(node.subtitle)}</h3><p>${safe(text)}</p>${won ? `<small class="story-next-lead">${safe(nextLead)}</small>` : ''}${complete ? '<button class="text-button" data-action="world">展開輿圖 · 尋訪另一卷 →</button>' : ''}</section>`;
}

/** Atmospheric single-line Protagonist / Oath whisper beat shown quietly on the live Battle Table. */
export function resolveBattleWhisper({ round = 1, leader = 'player', playerHp = 12, opponentHp = 12, oathId = 'cangfeng', enemyName = '' } = {}) {
  const oath = resolveOath(oathId);
  const r = Math.max(1, Math.min(4, Math.floor(Number(round) || 1)));
  const pHp = Number.isFinite(Number(playerHp)) ? Number(playerHp) : 12;
  const oHp = Number.isFinite(Number(opponentHp)) ? Number(opponentHp) : 12;
  const foe = String(enemyName || '').trim() || '對手';

  if (r >= 4) {
    return { mood: 'finale', tag: `末局 · ${oath.seal}`, text: `最後一回合 · 以「${oath.name}」寫下此局答案。` };
  }
  if (pHp <= 4 && pHp <= oHp) {
    return { mood: 'tension', tag: `危局 · ${oath.seal}`, text: `生命僅餘 ${pHp} · 守住「${oath.name}」，以餘丹定生死。` };
  }
  if (oHp <= 4) {
    return { mood: 'surge', tag: `乘勢 · ${oath.seal}`, text: `${foe}氣勢已衰 · 順勢落子可一舉定局。` };
  }
  if (r === 1) {
    return {
      mood: 'opening',
      tag: `${oath.name}`,
      text: leader === 'player' ? `先手執印 · ${oath.vow}` : `後手觀勢 · ${oath.vow}`,
    };
  }
  return {
    mood: 'steady',
    tag: `${oath.name}`,
    text: leader === 'player' ? '輪到你先手亮牌 · 莫忘留丹給後手。' : '先讀清對手來勢，再定今手虛實。',
  };
}
