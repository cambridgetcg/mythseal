import { CARDS, LEGACY_CARDS, FACTIONS, RULES, defaultDeckIds, getCard, validateDeck, createMatch, chooseAIMove, resolveRound, hasFactionBonus, getBattleCard } from './engine.mjs';

import { PROFILE_KEY, NODES, RARITIES, CARD_RARITIES, PACK_PRICE, PACK_SETS, refreshDaily, claimLogin, claimTask, claimWeeklyTask, buyPack, buyCard, sellInstance, buybackInstance, getInstanceSale, trainCard, beginBattle, finishBattle, abandonBattle, claimArenaChest, isNodeUnlocked } from './progression.mjs';
import { activityMarkup, activitySupplyMarkup, expansionRewardsMarkup } from './expansion-ui.mjs';
import { startActivity, advanceActivity, abandonActivity, getPendingBattleOptions, claimExpansionGrant, openWX01Ticket } from './progression.mjs';
import { WORLDS, getWorldForNode, nextNodeInWorld } from './stories.mjs';
import { getInstance, getPreferredInstance, getActiveDeck, getDeckLevels, toggleInstanceLock, saveInstanceDeck, activateDeck, deleteDeck, validateInstanceDeck } from './collection.mjs';
import { backpackMarkup, instanceMarkup } from './backpack-ui.mjs';
import { isCharacterCollected } from './collection-display.mjs';
import { codexMarkup } from './codex-ui.mjs';
import { getInheritanceMaterials, previewInheritance, inheritInstances } from './inheritance.mjs';
import { inheritanceMarkup, inheritanceConfirmMarkup, inheritanceResultMarkup } from './inheritance-ui.mjs';
import { worldMarkup, dailyMarkup, marketMarkup, arenaMarkup, rewardText, tradingPostEntryShown } from './adventure-ui.mjs';
import { gameHeaderMarkup, gameDockMarkup, lobbyMarkup, resolveNavigationMotion } from './navigation-ui.mjs';
import { mistGateArrivalMarkup, mistGateBattleMarkup, mistGateResonanceMarkup, mistGateResultMarkup, mistGateRevealMarkup, mistGateRuleMarkup } from './mist-gate-ui.mjs';
import { guardianStyle, styleById, aiOptions } from './guardian-style.mjs';
import { createExperienceController, detectPlatform } from './experience.mjs';
import { createSanctuaryStage } from './sanctuary-stage.mjs';
import { createBattleStage } from './battle-stage.mjs';
import { battleResourcesMarkup, battleClashMarkup, battleTableMarkup, battleConfrontationMarkup, battleLineupMarkup, revealPairMarkup, battleStatusMarkup, battleHintMarkup, battleCoachMarkup, COACH_SKIP_MARKUP, revealTipMarkup } from './battle-ui.mjs';
import { createRoundPresentation, paintRoundResources, permittedAnnouncement, createPlanningView, createRevealView } from './battle-presentation.mjs';
import { createAccountController as createAccountClient } from './account-client.mjs';
import { createOfflineAccount } from './account-offline.mjs';
import { accountMarkup, accountButtonMarkup } from './account-ui.mjs';
import { restoreSnapshot, fingerprintProfile } from './cloud-save.mjs';
import { isNativeShell } from './platform.mjs';
import { createProfileStore, BATTLE_KEY, RECOVERY_KEY, PROFILE_LOCK } from './profile-store.mjs';
import { previewCommand, commitCommand, readCommandReceipt, duplicateMessage, COMMAND_MESSAGES } from './local-commands.mjs';
import { createFencedLock, createIndexedDBFence, profileDigest } from './profile-fence.mjs';
import { commandLedgerJSON, assertLedgerUnchanged } from './command-ledger.mjs';
import { exportText, exportJourney, importJourney, journeySummary, isStandalone, restoreFromMirror } from './platform.mjs';
import { saveFile, createDurableMirror, createMirrorHold, mirroredStorage, nativeShellKind } from './native-shell.mjs';
import { createSaveStatus } from './save-status.mjs';
import { saveToolsMarkup, saveNoticeMarkup, importPickMarkup, importConfirmMarkup, recoveryConfirmMarkup, savesButtonMarkup, savePanelMarkup, SAVE_PANEL_NAME } from './save-ui.mjs';
import { cardPresentation, printFrameMarkup, printLabel } from './card-presentation.mjs';
import { WX01_PRINTINGS } from './printing-catalogue.mjs';
import { wx01OddsMarkup, wx01RedeemMarkup, packReceiptMarkup } from './pack-ui.mjs';
import { createPackOpeningController } from './pack-opening.mjs';
import { createPackStage, shouldHoldSealed, resolveActivePackMode } from './pack-stage.mjs';
import { createMapTravel } from './map-piece.mjs';
import { createMapStage } from './map-stage.mjs';
import { loadSavedOath, saveOath, resolveChapterRoleplay, storyOathRoleplayMarkup, storyEpilogueMarkup } from './story-journey.mjs';
import { createViewportController } from './viewport.mjs';
import { prepareScene, preparePack, placeGuideHints, visibleGuideHints } from './scene-adapters.mjs';
import { prepareDialog } from './scene-dialogs.mjs';
import { buyWX01Box, acknowledgeWX01Receipt, redeemWX01Print, claimWX01StoryPrint, setLeaderInstance } from './progression.mjs';
import { BACK, createNavHistory, navLayers, navSignature, backDecision } from './nav-stack.mjs';
import { attackFormula, costVariants, furyNote, planningHint, revealTip, coachStart, advanceCoach, coachCopy, createCoachMemory } from './battle-teaching.mjs';
import { createGuideMemory, guideHints, guideScreenKey, hintMarkup, rulesStartRoute, questGoRoute, GUIDE_DIALOG_KINDS } from './first-visit.mjs';
import { glossaryMarkup, GLOSSARY_IDS } from './glossary.mjs';
import { initLocale, setActiveLocale, getActiveLocale, localePickerMarkup, localeLabel, t } from './i18n.mjs';
import { PLAYMAT_ORDER, CARD_SLEEVE_ORDER, resolvePlaymat, resolveCardSleeve, resolveUnlockedCosmetics, loadCosmeticLoadout, saveCosmeticLoadout, applyPlaymatCssVars, renderMaterialCanvas } from './cultural-materials.mjs';

const app = document.querySelector('#app');
const overlay = document.querySelector('#overlay-root');
const announcer = document.querySelector('#announcer');
const viewport = createViewportController({document,window,announce,onModuleChange:({direction})=>playTone('navTab',{direction})});
const safe = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
// The store app keeps a copy of the journey in its own files (native-shell.mjs), because iOS may
// clear a WKWebView's storage; null on the web. Every profile write reaches it, except while no
// launch has yet decided whether to restore it (createMirrorHold, below: kept across launches).
const mirror=createDurableMirror();
let mirrorHold=null,mirrorNote=null,mirrorSetAside=[];
const profileStore=createProfileStore({storage:mirror?mirroredStorage(localStorage,{key:PROFILE_KEY,mirror,held:()=>mirrorHold?.held()??true}):localStorage});
const loadProfile=()=>profileStore.load();
// Device-local backup status, persistence outcome and prompts; never inside the journey or a
// backup (docs/LOCAL-COMMANDS.md §11). load() starts a new journey only when none is stored,
// and only then does the lobby offer a restore.
const saves=createSaveStatus({storage:localStorage});
let freshJourney=!profileStore.hasJourney();
// Written before the new journey's first save, so a page that dies before launchMirror decides
// relaunches still held. A launch that finds the marker of one that never decided treats its
// journey as just started, as that launch would have (the restore offer shows only before a
// first battle).
mirrorHold=createMirrorHold({storage:localStorage,mirror,fresh:freshJourney});
if(mirrorHold.resumed)freshJourney=true;
// localStorage is only eventually consistent between tabs, even for the next holder of the
// Web Lock. Each holder waits for the bytes the previous holder recorded in the IndexedDB
// fence (docs/LOCAL-COMMANDS.md §10.1). Read at call time so a browser that loses Web Locks
// refuses instead of throwing.
const profileFence=createIndexedDBFence((()=>{try{return globalThis.indexedDB;}catch{return null;}})(),{key:PROFILE_KEY});
const fencedLock=strict=>navigator.locks?createFencedLock({request:fn=>navigator.locks.request(PROFILE_LOCK,fn),fence:profileFence,read:()=>localStorage.getItem(PROFILE_KEY),strict}):null;
// Adapter commands require the lock and a fence proving the bytes are current; no unlocked path.
// Restore holds it strictly too (§11): it retires the ledger and keeps a recovery copy of the
// journey it replaces, so it decides on the latest bytes or refuses.
const profileLock=()=>fencedLock(true);
// Every other writer under PROFILE_LOCK: waits briefly, then proceeds as before; its write heals the fence.
const writerLock=()=>fencedLock(false);
let profile=loadProfile(), startupReady=false;
let journeyGeneration=0, replacementNotice=profileDigest(localStorage.getItem(RECOVERY_KEY));
const observedReplacements=new Set(), receivedReplacementNotices=new Set([replacementNotice]);
let collectionSet='all', sourceFilter='all', codexStatus='all', selectedPack='wx01', codexDetailId=null;
const classicsDeck=['kongzi','qingxiao','wukong','guanyu','lindaiyu','shuangli','cangjiao','cuixian'];
let deckDraftReady=false;
let screen='home', filter='all', selectedNode=profile.location||NODES[0].id, trainingId=getActiveDeck(profile)?.instanceIds[0]||null;
let questTab='daily', activityRoute='owned';
const worldSelections=new Map(), worldScrollPositions=new Map(), worldPieces=new Map();
let mapTravel=null, mapStage=null;
let protagonistOath=loadSavedOath(localStorage);
let bagView={tab:'cards',layout:'groups',expandedCardId:null,printId:'all',query:'',filter:'all',faction:'all',sort:'recent',editingSlotId:profile.activeDeckId,draftInstanceIds:[],deckName:''},bagGroupReturn=null;
let match=null, encounter=null, selected=null, pills=0, fury=false, aiMove=null, busy=false, recorded=false, revealPending=false, lastReward=null;
// O1 (docs/GENTLE-GUARDIAN-O1.md): the style this battle plays, decided once when it starts and kept
// in its snapshot, so every AI choice and every disclosure reads it until the result has been shown.
let guardian=null;
let lastRoundPresentation=null, battleEntering=false, pendingNavMotion=null;
let sound=false, toastTimer, lastFocus=null, economyBusy=false;
let experience, experienceReturn=null, packOpening=null, packStage=null, sanctuaryStage=null;
const platformInfo=detectPlatform(window);
document.body.dataset.shell=platformInfo.shell;
document.body.dataset.os=platformInfo.os;
document.body.dataset.input=platformInfo.input;
initLocale({window,document});
experience=createExperienceController({storage:{getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value)},document,window,onPreferencesChange:applyExperiencePreferences});
sanctuaryStage=createSanctuaryStage({document,window,reducedMotion:()=>experience.reducedMotion(),getPreferences:()=>experience.getPreferences()});
let cosmeticLoadout=loadCosmeticLoadout(localStorage);
function cosmeticName(item,locale=getActiveLocale()) {
  const en=locale==='en'||locale==='pseudo';
  if(item.craftLabel)return en?`${item.nameEn} · ${item.craftLabelEn}`:`${item.name} · ${item.craftLabel}`;
  return en?item.nameEn:item.name;
}
function applyCosmeticLoadout(next=cosmeticLoadout) {
  const unlocked=resolveUnlockedCosmetics(profile);
  const safeLoadout={
    playmat:unlocked.playmats[next?.playmat]?next.playmat:cosmeticLoadout.playmat,
    sleeve:unlocked.sleeves[next?.sleeve]?next.sleeve:cosmeticLoadout.sleeve,
    syncWithDeck:Boolean(next?.syncWithDeck),
  };
  cosmeticLoadout=safeLoadout;
  const mat=applyPlaymatCssVars(safeLoadout.playmat,document.documentElement);
  const sleeve=resolveCardSleeve(safeLoadout.sleeve);
  const rootEl=document.documentElement;
  if(rootEl?.dataset)rootEl.dataset.sleeve=sleeve.key;
  if(rootEl?.style?.setProperty){
    rootEl.style.setProperty('--mythseal-sleeve-bg',sleeve.cssBg);
    rootEl.style.setProperty('--mythseal-sleeve-border',sleeve.borderColor);
    rootEl.style.setProperty('--mythseal-sleeve-accent',sleeve.accentColor);
  }
  try {
    const tile=renderMaterialCanvas(mat.material,384);
    if(tile)sanctuaryStage?.setPlaymat?.(tile,{mix:mat.shader.materialStrength*0.45,tile:3.5});
  } catch {}
  return safeLoadout;
}
applyCosmeticLoadout();
const battleStage=createBattleStage({document,window,appRoot:app,overlayRoot:overlay,isBattleScreen:()=>screen==='battle',reducedMotion:()=>experience.reducedMotion(),onSpark:pt=>sanctuaryStage?.onSpark({...pt,fury})});
applyExperiencePreferences(experience.getPreferences());
let recoveryDraft=null;
// The care.upgrade request captured when the card page was painted; a click commits exactly this.
let passportQuote=null;
// Transient view lifetimes and painted data, never saved. Each action selects only
// its displayed targets for the locked comparison; unrelated progress stays valid.
let modalProfile=null, modalContent=null, screenProfile=profileView(), deckDraftProfile=null;
const STALE_CONFIRMATION='旅程或卡牌資料已更新，這次操作未有執行；請重新查看並確認。';
function profileView() {
  return {profile,generation:journeyGeneration,active:true};
}
function bindScreenProfile() {
  screenProfile=profileView();
}
function bindModalProfile({refresh=false}={}) {
  if(refresh&&viewIsActive(modalProfile)){modalProfile.profile=profile;return;}
  if(modalProfile)modalProfile.active=false;
  modalProfile=profileView();
}
function viewIsActive(proof) {
  const view=proof?.view||proof;
  return Boolean(view?.active&&view.generation===journeyGeneration);
}
function quoteProfile(select,view=modalProfile||screenProfile,{close=false}={}) {
  return {view,select,expected:JSON.stringify(select(view.profile)),close};
}
const instanceState=(p,uid)=>p.instances.find(item=>item.uid===uid)||null;
const instanceIdentity=item=>item?{uid:item.uid,cardId:item.cardId,printId:item.printId,acquiredAt:item.acquiredAt,origin:item.origin}:null;
const deckState=(p,id)=>p.deckSlots.find(slot=>slot.id===id)||null;
const deckSelection=(p,id)=>({slot:deckState(p,id),copies:(deckState(p,id)?.instanceIds||[]).map(uid=>instanceIdentity(instanceState(p,uid)))});
const battleSelection=p=>({deck:deckSelection(p,p.activeDeckId),levels:(getActiveDeck(p)?.instanceIds||[]).map(uid=>instanceState(p,uid)?.level)});
function quoteDeck(draft) {
  const select=p=>({slot:deckState(p,draft.slotId),copies:draft.instanceIds.map(uid=>instanceIdentity(instanceState(p,uid)))});
  const quote=quoteProfile(select,deckDraftProfile||screenProfile);
  // The slot belongs to the original editor, the selected copies to the latest
  // painted choices. Starting a battle does not change either of those entities.
  quote.expected=JSON.stringify({slot:deckState(quote.view.profile,draft.slotId),copies:draft.instanceIds.map(uid=>instanceIdentity(instanceState(screenProfile.profile,uid)))});
  return quote;
}
function assertProfileView(current,proof) {
  if(!proof)return;
  if(viewIsActive(proof)&&(!proof.select||proof.expected===JSON.stringify(proof.select(current))))return;
  if(proof.close&&modalProfile===(proof.view||proof))closeModal();
  throw Object.assign(Error(proof.message||STALE_CONFIRMATION),{code:'stale-view'});
}
function invalidateProfileViews() {
  journeyGeneration++;
  replacementNotice=profileDigest(localStorage.getItem(RECOVERY_KEY));
  if(modalProfile)modalProfile.active=false;
  if(screenProfile)screenProfile.active=false;
  if(deckDraftProfile)deckDraftProfile.active=false;
  passportQuote=null;deckDraftReady=false;bagView.draftInstanceIds=[];
  // A restore already being written keeps its hold until its own success/refusal.
  // These live panels repaint from the new journey; their old action tokens still
  // expire. Confirmations and editors close, including kind=null sale dialogs.
  if(overlay.firstElementChild&&!['quests','codex-detail'].includes(modalKind)&&!importDraft?.restoring&&!recoveryDraft?.restoring)closeModal();
}
function remappedInstance(before,after) {
  const copies=p=>[...p.instances,...p.merchantVault.map(row=>row.instance)];
  const old=new Map(copies(before).map(item=>[item.uid,JSON.stringify(instanceIdentity(item))]));
  return copies(after).some(item=>old.has(item.uid)&&old.get(item.uid)!==JSON.stringify(instanceIdentity(item)));
}
function replacementTransition(before,after) {
  // Notification deduplication only, never an action guard or a saved lineage.
  // Independent storage-key delivery may expose the remap before its recovery
  // record; remember that exact identity transition until its notice arrives.
  const identities=p=>profileDigest(JSON.stringify([...p.instances,...p.merchantVault.map(row=>row.instance)]
    .map(instanceIdentity).sort((a,b)=>a.uid.localeCompare(b.uid))));
  return `${identities(before)}>${identities(after)}`;
}
let inheritanceView=null;
// Navigation drafts never create, settle or replace a persisted encounter.
let preparation=null, preparationReturn=null, accountReturn='home', modalKind=null, modalOrigin=null;
const screenScroll=new Map();
// Store builds (Capacitor) are offline guest builds: the account client's same-origin /api
// calls cannot reach mythseal.com from the app, so it is never started or shown there. The
// choke point is the controller itself: in a native shell it is account-offline.mjs's inert
// one, so every path to the account (navigate, the lobby strips' 雲端旅程 and 旅程閣, a session
// broadcast, an account action) reaches nothing, wherever it is called from.
let wasUpgradeRequired = false;
const DESKTOP_SHELL = nativeShellKind() === 'desktop';
const NATIVE_SHELL = isNativeShell();
const createAccountController = options => NATIVE_SHELL ? createOfflineAccount() : createAccountClient(options);
const account = createAccountController({
  getLocalProfile: loadProfile,
  restoreLocalProfile: restoreCloudJourney,
  eraseLocalProfile: eraseLocalJourney,
  storage: localStorage,
  onChange: nextState => {
    const state = nextState ?? account.getState();
    const becameUpgradeRequired = Boolean(state.upgradeRequired) && !wasUpgradeRequired;
    wasUpgradeRequired = Boolean(state.upgradeRequired);
    if (screen === 'account') render();
    else {
      const button = app.querySelector('[data-action="account"], [data-action="account-open"]');
      if (button) button.outerHTML = accountButtonMarkup(state);
      // 市集 redraws when the account lookup opens or closes 萬象集市's entry.
      if (screen === 'market' && Boolean(app.querySelector('main [data-action="trading-post-open"]')) !== tradingPostShown()) render();
    }
    if (screen === 'account' && becameUpgradeRequired && state.busy !== 'init' && !state.confirmation) {
      viewport.revealElement(app.querySelector('#account-update-required'), { focus: true });
    }
  },
  notify: message => toast(message),
});
const accountChannel = !NATIVE_SHELL && typeof BroadcastChannel === 'function' ? new BroadcastChannel('mythseal-account') : null;
accountChannel?.addEventListener('message', event => {
  if(event.data?.type==='journey-replaced'){
    // Only a successful restore emits this. RECOVERY_KEY alone is merely a staged
    // backup and can also change on a refused restore. No account/network action.
    if(typeof event.data.notice==='string'){
      const observed=observedReplacements.delete(event.data.transition);
      if(!receivedReplacementNotices.has(event.data.notice)&&event.data.notice!==replacementNotice){
        if(!observed)invalidateProfileViews();
        reloadLocalJourney();observedReplacements.delete(event.data.transition);
        replacementNotice=event.data.notice;
      }
      receivedReplacementNotices.add(event.data.notice);
    }
    return;
  }
  const state = account.getState();
  if (event.data?.type !== 'session-changed' || (!state.initialized && !state.busy)) return;
  account.invalidateSession();
  account.init();
});
const modeName=kind=>({practice:'自由切磋',expedition:'主線遊歷',arena:'問道擂台',activity:'火焰山三連戰'}[kind]||'山海對弈');
const isMistGate=(intent=encounter)=>intent?.kind==='expedition'&&intent.nodeId==='mist-gate';
function applyExperiencePreferences(preferences) {
  sound=preferences.sound;
  document.body.dataset.motion=experience?.reducedMotion()?'reduce':'full';
  document.body.dataset.pageHidden=String(document.hidden);
  packOpening?.syncPreferences();
  mapTravel?.syncPreferences();
  sanctuaryStage?.syncPreferences();
  document.querySelectorAll('[data-action="sound"]').forEach(button=>{
    button.setAttribute('aria-pressed',String(sound));button.setAttribute('aria-label',`${sound?'關閉':'開啟'}音效`);button.textContent=sound?'♫':'♪';
  });
}
function syncExperienceScene() {
  const preparing=modalKind==='preparation'||(modalKind==='experience-settings'&&experienceReturn?.kind==='preparation');
  experience.setScene((screen==='battle'&&isMistGate())||(preparing&&isMistGate(preparation)));
  const worldId=screen==='world'?getWorldForNode(selectedNode)?.id:(encounter?.nodeId?getWorldForNode(encounter.nodeId)?.id:null);
  const lowHp=screen==='battle'&&match?.player&&match?.opponent?Math.min(match.player.hp,match.opponent.hp):12;
  const packSealed=modalKind==='pack-receipt'&&packOpening?.getState?.().phase==='sealed';
  const activePackMode=modalKind==='pack-receipt'&&!packSealed?resolveActivePackMode(profile?.wx01?.receipt,packOpening?.getState?.().packIndex||0):null;
  sanctuaryStage?.setMood({screen,worldId,fury:screen==='battle'&&fury,lowHp,packMode:activePackMode});
  battleStage?.sync();
}
function syncProfile(next){
  // A serial being reassigned proves replacement even before its channel message.
  // Sales and buybacks move the same identity between owned cards and the vault.
  if(remappedInstance(profile,next)){
    observedReplacements.add(replacementTransition(profile,next));invalidateProfileViews();
  }
  profile=next;
}
async function transact(change,onSaved,view=null){
  const apply=()=>{
    const loaded=loadProfile(), ledger=commandLedgerJSON(loaded);
    assertProfileView(loaded,view);
    const result=change(loaded), next=result.profile||result;
    // Only commitCommand and restore may change the command ledger.
    assertLedgerUnchanged(ledger,next);
    profileStore.save(next);
    syncProfile(next);account.markLocalChanged();if(onSaved)onSaved(result);return result;
  };
  // A quoted action must see the previous writer's bytes or refuse. Background writers
  // keep their existing lenient/same-tab fallback; confirmations require the strict fence.
  const lock=view?profileLock():writerLock();
  if(view&&!lock)throw Error('請用支援安全儲存的新版瀏覽器確認操作；本機旅程未有更改。');
  return lock ? lock(apply) : apply();
}
async function restoreLocalProfile(snapshot, expectedFingerprint, { isCurrent = () => true } = {}) {
  const restored = restoreSnapshot(snapshot);
  // Strict: a tab still behind another tab's commit would retire the ledger below a quote
  // minted after it, and replace a journey that no recovery copy holds.
  const lock = profileLock();
  if (!lock) throw Error('請用新版瀏覽器恢復旅程；本機進度未有更改。');
  return lock(() => {
    // Cloud restore, local recovery and file import share this: it loads the latest journey,
    // refuses an unfinished battle, an unacknowledged WX receipt or a changed journey, checks
    // the replacement (with the replaced lineage's retired command boundary), then keeps a
    // validated recovery copy of the current journey and saves; a refusal changes neither.
    const before=loadProfile();
    const next = profileStore.restore(restored, { expectedFingerprint, busy: economyBusy, isCurrent, savedAt: new Date().toISOString() });
    invalidateProfileViews();
    saves.closeRestoreOffer();
    packStage?.destroy();packStage=null;
  packOpening?.destroy();packOpening=null;
    localStorage.removeItem(BATTLE_KEY);
    profile=next;passportQuote=null;
    match=null;encounter=null;selected=null;busy=false;recorded=false;revealPending=false;lastReward=null;lastRoundPresentation=null;battleEntering=false;
    deckDraftReady=false;selectedNode=profile.location||NODES[0].id;
    preparation=null;preparationReturn=null;screenScroll.clear();worldSelections.clear();worldScrollPositions.clear();worldPieces.clear();questTab='daily';
    trainingId=getActiveDeck(profile)?.instanceIds[0]||null;
    bagView={tab:'cards',layout:'groups',expandedCardId:null,printId:'all',query:'',filter:'all',faction:'all',sort:'recent',editingSlotId:profile.activeDeckId,draftInstanceIds:[],deckName:''};bagGroupReturn=null;
    receivedReplacementNotices.add(replacementNotice);
    try{accountChannel?.postMessage({type:'journey-replaced',notice:replacementNotice,transition:replacementTransition(before,next)});}catch{}
    return next;
  });
}
// 恢復雲端旅程 (account.restore) lands wherever the player is by then. It is not held as the
// import and 復原上次本機旅程 dialogs are: Back, ← 返回旅途 and the dock all leave 旅程閣 while
// it reads the cloud, and leaving does not stop it. onChange redraws only 旅程閣, so off it the
// screen on show is redrawn here from the restored journey, as those two restores redraw
// theirs (洞府 then shows the restored coins, without the restore offer this closed). A dialog
// opened meanwhile is invalidated by the shared restore, together with its captured
// profile/UIDs (review fixes, 2026-10-15).
function restoreCloudJourney(snapshot, expectedFingerprint, options) {
  return restoreLocalProfile(snapshot, expectedFingerprint, options).then(next=>{
    if(screen!=='account')render();
    return next;
  });
}
function recoveryMarkup() {
  const saved = read(RECOVERY_KEY, null);
  if (!saved?.snapshot) return '';
  return `<aside class="account-recovery"><p>上次恢復前的本機旅程已保留。你可以下載副本，或復原到當時進度。</p><button class="text-button" data-action="export-recovery">下載本機回復備份 ↗</button><button class="text-button" data-action="restore-recovery">復原上次本機旅程 →</button></aside>`;
}
function eraseLocalJourney() {
  const apply = () => {
    for (const key of [PROFILE_KEY, BATTLE_KEY, RECOVERY_KEY, 'shanhai.profile.v4', 'shanhai.profile.v3', 'shanhai.profile.v2', 'shanhai.battle.v4', 'shanhai.battle.v3', 'shanhai.battle.v2', 'shanhai.deck.v1', 'shanhai.stats.v1']) {
      localStorage.removeItem(key);
    }
    invalidateProfileViews();
    packStage?.destroy(); packStage = null;
    packOpening?.destroy(); packOpening = null;
    const fresh = loadProfile();
    profileStore.save(fresh);
    profile = fresh; passportQuote = null;
    match = null; encounter = null; selected = null; busy = false; recorded = false; revealPending = false; lastReward = null; lastRoundPresentation = null; battleEntering = false;
    deckDraftReady = false; selectedNode = profile.location || NODES[0].id;
    preparation = null; preparationReturn = null; screenScroll.clear(); worldSelections.clear(); worldScrollPositions.clear(); worldPieces.clear(); questTab = 'daily';
    trainingId = getActiveDeck(profile)?.instanceIds[0] || null;
    bagView = { tab: 'cards', layout: 'groups', expandedCardId: null, printId: 'all', query: '', filter: 'all', faction: 'all', sort: 'recent', editingSlotId: profile.activeDeckId, draftInstanceIds: [], deckName: '' }; bagGroupReturn = null;
    if (screen !== 'account') render();
    return fresh;
  };
  const lock = profileLock();
  return lock ? lock(apply) : Promise.resolve(apply());
}
// Save safety (docs/LOCAL-COMMANDS.md §11): export, file import through restoreLocalProfile,
// and the lobby's restore offer and once-only backup prompts.
let saveNotice=null, importDraft=null, importInput=null, importGeneration=0;
function invalidateImport() { importGeneration++;if(!importDraft?.restoring)importDraft=null; }
function lobbySaveNotice() {
  // The resume strip for a WX receipt or an activity has this place first.
  if(profile.wx01.receipt||profile.expansion.fireMountain.run)return '';
  // The lobby makes no account request: it knows only what 旅程閣 (or 市集's one lookup) found in this page.
  const known=account.getState();
  // A store build has no cloud: its strips offer the file and nothing that leads to 旅程閣.
  if(saves.showRestoreOffer(profile))return saveNoticeMarkup('restore-offer',{cloud:!NATIVE_SHELL&&(Boolean(known.account)||!known.initialized||known.emailEnabled)});
  saveNotice??=saves.takePrompt({guest:!known.account});
  return saveNoticeMarkup(saveNotice,{wins:profile.stats.won,cloud:!NATIVE_SHELL});
}
// A cloud backup the account API confirmed saved: the last backup, and the prompt's end.
function backupMade() {
  saves.recordBackup();saveNotice=null;
  if(['account','home'].includes(screen))render();
}
// A cloud backup the account API confirmed deleted: 上次備份 says so, and no longer counts.
function backupDeleted() {
  saves.recordBackupDeleted();
  if(screen==='account')render();
}
// The page cannot tell whether the browser saved the file (a cancelled or blocked download
// looks the same), so an export is recorded as started, never as a backup: it neither ends
// nor skips a prompt. Only a file that would import is recorded. In the store app the file goes
// through the share sheet (native-shell.mjs): it is recorded once the sheet reports an
// activity, still not as a backup, and a dismissed sheet records nothing.
async function exportSave() {
  try {
    const result=await exportJourney(loadProfile(),{document});
    if(result.importable){saves.recordExport();if(screen==='account')render();else if(modalKind==='saves-panel')openSavePanel();}
    const unfinished='對局或活動未完時的備份未能還原，完成後請再匯出一次。';
    const notice=result.via==='dialog'
      ?(result.importable?'已匯出旅程備份。':`已匯出旅程備份；${unfinished}`)
      :result.via==='share'
        ?(result.importable?'已經分享選單送出旅程備份；請確認檔案已存好。':`已送出旅程備份；${unfinished}`)
        :result.importable?'已開始下載旅程備份；請確認檔案已儲存。':`已開始下載旅程備份；${unfinished}`;
    toast(notice);
  } catch(error) { toast(error.message||'未能匯出旅程備份。'); }
}
// The store app's 旅程存檔 (docs/IOS-FIRST-FLIGHT.md): 旅程閣's save tools, which the app does
// not have, as one dialog from the header: export, D2's strict import, the status (the last
// export and the journey's copy in the app's files) and the recovery copy's actions.
// A copy still held after the launch was refused but could not be moved: the panel says it is
// kept as it was and that the new journey is not written to it, rather than 等候第一次保存.
function openSavePanel() {
  const copy=mirror?(startupReady&&mirrorHold.held()?{state:'held',at:null,error:null}:mirror.status()):null;
  modal(savePanelMarkup({status:saves.status(),mirror:copy,recovery:recoveryMarkup(),setAside:mirrorSetAside,desktop:DESKTOP_SHELL}),'saves-panel',true,'saves-panel');
}
// 萬象集市 loads only when opened (docs/TRADING-POST-SCREEN.md); the native build makes the loader null.
const loadTradingPost=()=>import('./trading-post-ui.mjs');
// Its entry shows only while GET account says the Trading Post answers (accountFeatures.tradingPost).
function tradingPostShown(){return tradingPostEntryShown(!NATIVE_SHELL&&Boolean(loadTradingPost),account.getState());}
// 旅程閣 and the screen ask the account API themselves; 市集 asks once a page, on its first visit,
// so the entry can appear for a player who has not opened 旅程閣. onChange redraws 市集 if it changes.
let tradingPostAsked=false;
function askTradingPost(){
  if(tradingPostAsked||NATIVE_SHELL||!loadTradingPost)return;
  const known=account.getState();
  if(known.initialized||known.busy)return;
  tradingPostAsked=true;account.init();
}
function openTradingPost() {
  if(!tradingPostShown())return;
  modal('<div class="trading-post-surface" data-trading-post data-viewport-surface="trading-post" aria-busy="true"><h2 tabindex="-1">萬象集市</h2><p role="status">正在開啟萬象集市…</p></div>','trading-post-dialog',true,'trading-post');
  const root=overlay.querySelector('[data-trading-post]');
  loadTradingPost().then(({mountTradingPost})=>{if(root?.isConnected&&modalKind==='trading-post')mountTradingPost(root,{account,announce,relayout:fitOverlay});})
    .catch(()=>{if(root?.isConnected)root.innerHTML='<h2 tabindex="-1">萬象集市</h2><p>萬象集市暫時未能開啟，請稍後再試。</p><button type="button" class="secondary" data-action="trading-post-open">再試一次</button>';});
}
// The store app's launch. A journey this device has just started, because no journey key
// existed, is what iOS leaves after clearing a WKWebView's storage; if the app's file copy
// holds a journey, restoreFromMirror checks it as an imported file is checked and restores it
// through restoreLocalProfile, the strict path every restore shares (never a direct write). A
// refused copy is set aside and kept. Until that is decided the copy is not written, on this
// launch or any later one (the hold's marker); after it, the copy follows every save.
async function launchMirror() {
  if(mirrorHold.held()){
    const outcome=await restoreFromMirror({mirror,restore:snapshot=>restoreLocalProfile(snapshot,fingerprintProfile(loadProfile()))});
    if(outcome.state!=='none')mirrorNote=outcome;
    // Refused but not movable: the copy stays as it is and the hold stays, across launches too;
    // each later launch tries again. 旅程存檔 says so and offers the copy as a file.
    if(outcome.state==='kept')return;
    if(outcome.state==='restored')freshJourney=false;
    mirror.write(localStorage.getItem(PROFILE_KEY));
    mirrorHold.decided();
    return;
  }
  mirror.write(localStorage.getItem(PROFILE_KEY));
}
function importBlocked(current) {
  if(economyBusy||current.pending||current.expansion.fireMountain.run)return '請先完成或放棄未完對局，再匯入旅程備份；本機旅程未有更改。';
  if(current.wx01.receipt)return '請先查看並確認已入藏的西行畫作，再匯入旅程備份。';
  return '';
}
// The import dialog is one Back layer (docs/NAVIGATION.md, "Back model"): ×, Escape, the
// backdrop and Back close it; its own closes go through closeModal, which walks back over its entry.
const importOpen=()=>modalKind==='import-review'&&Boolean(overlay.firstElementChild);
function pickJourneyFile() {
  if(importDraft?.restoring)return;
  try{const blocked=importBlocked(loadProfile());if(blocked)return toast(blocked);}catch(error){return toast(error.message);}
  invalidateImport();
  // One input outside #app, so a render while the picker is open cannot detach it.
  if(!importInput){
    importInput=document.createElement('input');
    Object.assign(importInput,{type:'file',accept:'.json,application/json',id:'journey-import-file',className:'sr-only',tabIndex:-1});
    importInput.setAttribute('aria-hidden','true');
    importInput.addEventListener('change',()=>{const file=importInput.files?.[0];importInput.value='';if(file)reviewImport(file);});
    // A cancelled picker closes the dialog where the browser says so; elsewhere it stays, with 取消.
    importInput.addEventListener('cancel',()=>{invalidateImport();if(importOpen()&&overlay.querySelector('[data-import-pick]'))closeModal();});
    document.body.append(importInput);
  }
  // The dialog opens on this tap, so its history entry is pushed with the tap's activation
  // (about 5 s). Choosing a file usually takes longer, and an entry the confirmation pushed
  // then would be refused, so Back would leave the game instead of closing it. The file
  // replaces the dialog's contents: the same layer, on the same entry. The entry is pushed
  // now, not on the queued reconciliation: Chromium's file picker consumes the activation.
  modal(importPickMarkup(),'import-modal',true,'import-review');
  nav.sync();
  importInput.click();
}
async function reviewImport(file,generation=importGeneration) {
  const result=await importJourney(file);
  // Closed meanwhile (×, Escape, Back): the file opens nothing.
  if(generation!==importGeneration||!importOpen()||importDraft?.restoring)return;
  const refuse=message=>{closeModal();toast(message);};
  if(!result.ok)return refuse(result.message);
  let current;
  try{current=loadProfile();}catch(error){return refuse(error.message);}
  const blocked=importBlocked(current);if(blocked)return refuse(blocked);
  // Nothing is written until the confirmation; it restores only this journey, unchanged.
  importDraft={snapshot:result.snapshot,fingerprint:fingerprintProfile(current)};
  const kept=read(RECOVERY_KEY,null);
  modal(importConfirmMarkup({current:journeySummary(current),backup:result.summary,fileName:file.name,recovery:kept?.snapshot?{savedAt:kept.savedAt}:null,legacy:result.legacy,place:NATIVE_SHELL?SAVE_PANEL_NAME:'旅程閣',cloud:!NATIVE_SHELL}),'import-modal',true,'import-review');
}
// While a confirmed restore is written its dialog cannot be dismissed: ×, Escape and the
// backdrop are off and Back holds (BACK.HOLD re-arms its entry), since closing it could not
// stop the restore, only hide its outcome. A refusal releases it as it was. The file import
// (import-review) and 復原上次本機旅程 (recovery-restore) share this, as they share the
// profile lock, and each one's success closes only its own dialog, never one opened since.
function holdRestore(kind,held) {
  if(modalKind!==kind||!overlay.firstElementChild)return;
  const backdrop=overlay.firstElementChild,dialog=backdrop.querySelector('.modal');
  backdrop.dataset.dismissible=String(!held);
  dialog.setAttribute('aria-busy',String(held));
  dialog.querySelector('.modal-close')?.toggleAttribute('hidden',held);
  for(const button of dialog.querySelectorAll('.modal-close,.modal-actions button'))button.disabled=held;
  if(held){dialog.tabIndex=-1;dialog.focus({preventScroll:true});}
  else dialog.querySelector('.modal-actions .primary')?.focus({preventScroll:true});
}
function confirmImport() {
  const draft=importDraft;
  if(!draft||draft.restoring)return;
  draft.restoring=true;holdRestore('import-review',true);
  restoreLocalProfile(draft.snapshot,draft.fingerprint).then(()=>{if(importDraft===draft)importDraft=null;saveNotice=null;if(importOpen())closeModal();account.markLocalChanged();render();toast('已由備份還原旅程；原本的本機旅程已留作回復備份。');}).catch(error=>{draft.restoring=false;holdRestore('import-review',false);toast(error.message);});
}
async function economy(change,message,after,onSaved,view=modalProfile||screenProfile){
  if(economyBusy)return;economyBusy=true;
  try{
    const result=await transact(change,onSaved,view);
    syncProfile(loadProfile());render();if(after&&viewIsActive(view))after(result);if(message)toast(message);playTone('select');
  }
  catch(error){if(error.code==='stale-view'){try{syncProfile(loadProfile());if((view.view||view)===deckDraftProfile)deckDraftReady=false;render();}catch{}}toast(error.message||'未能儲存，請檢查瀏覽器儲存空間。');}
  finally{economyBusy=false;}
}
function persistBattle(){
  if(!match||!encounter||loadProfile().pending?.id!==encounter.id)return;
  localStorage.setItem(BATTLE_KEY,JSON.stringify({match,encounter,selected,pills,fury,aiMove,revealPending,recorded,lastReward,guardian:guardian?.id??null}));
}
function clearBattleSnapshot(id){if(read(BATTLE_KEY,null)?.encounter?.id===id)localStorage.removeItem(BATTLE_KEY);}
function pendingBanner(){
  const run=profile.expansion.fireMountain.run;
  if(!profile.wx01.receipt&&!profile.pending&&!run)return '';
  return `<div class="resume-banner scene-resume-strip"><span>旅程已保存</span><div>${profile.wx01.receipt?'<button class="small-button" data-action="pack-resume" aria-label="西行畫作已入藏，查看這份相逢">揭曉藏畫 →</button>':''}${profile.pending?`<button class="small-button" data-action="resume" aria-label="繼續未完的${modeName(profile.pending.kind)}，進度已保留">繼續對局 →</button>`:run?'<button class="small-button" data-action="activity-resume">返回山間補給 →</button>':''}</div></div>`;
}
const faction = card => FACTIONS[card.faction];

function cardMarkup(card, options = {}) {
  const { selectable=false, selected:falseSelected=false, used=false, small=false, bonus=false, collection=false, picked=false, action='inspect', side='player', instanceId=null, printId=undefined, discovered=undefined } = options;
  const printing=cardPresentation(card,{printId:printId===undefined&&instanceId?getInstance(profile,instanceId).printId:printId});
  const rarity = CARD_RARITIES[card.id] || 'common', rarityName = RARITIES[rarity].name;
  const tag = selectable || small || collection ? 'button' : 'div';
  const attrs = tag === 'button' ? `type="button" data-action="${action}" data-id="${instanceId||card.id}" data-card-id="${card.id}" data-side="${side}" aria-label="${safe(card.name)}${discovered===false?'，未入藏':discovered===true?'，已入藏':''}，${safe(printing.label)}，${rarityName}，${card.stars} 星，力量 ${card.power}，傷害 ${card.damage}${used ? '，已出戰' : ''}" ${used && selectable ? 'disabled' : ''} ${selectable ? `aria-pressed="${falseSelected}"` : ''}` : '';
  return `<${tag} class="card ${selectable?'selectable':''} ${falseSelected?'selected':''} ${used?'used':''} ${collection?'collection-card':''}" data-rarity="${rarity}" data-treatment="${printing.treatment}" data-print-id="${printing.printId}" ${attrs} style="--faction:${faction(card).color}">
    <div class="card-art" style="${printing.artStyle}"></div><div class="card-shade"></div>
    <span class="card-rarity-frame" aria-hidden="true"></span>${printFrameMarkup(card,{printId:printing.printId})}
    <div class="card-top"><span class="card-faction-rarity"><span class="faction-label">${faction(card).icon} ${faction(card).name}</span><span class="card-rarity-badge" aria-hidden="true" title="${rarityName}">${rarityName[0]}</span></span><span class="stars" aria-label="${card.stars} 星">${'✦'.repeat(card.stars)}</span></div>
    ${tag==='div'?`<span class="sr-only">收藏稀有度：${rarityName}</span>`:''}
    ${picked?'<span class="picked-check" aria-label="已加入牌組">✓</span>':''}
    <div class="card-copy"><div class="card-title">${card.title}</div><h3 class="card-name">${card.name}</h3><div class="card-divider"></div>
      <div class="card-stats"><span class="card-stat">力 <strong>${card.power}</strong></span><span class="card-stat">傷 <strong>${card.damage}</strong></span>${small?`<span class="card-stat" style="color:var(--gold)">${card.stars} 星</span>`:''}</div>
      <div class="card-skill">${card.ability.label}</div>${bonus?'<div class="card-bonus">✧ 同族共鳴已啟動</div>':''}
    </div></${tag}>`;
}

function header() {
  return gameHeaderMarkup({profile,screen,sound,accountButton:NATIVE_SHELL?savesButtonMarkup():accountButtonMarkup(account.getState())});
}
function homeMarkup() { return `${lobbySaveNotice()}${lobbyMarkup(profile,cardMarkup,selectedNode)}`; }

function updateResourcePreview() {
  if(!match||match.status!=='playing'||revealPending)return;
  const element=app.querySelector('.battle-resources[data-side="player"]');
  if(!element)return;
  const total=match.player.pills,cost=pills+(fury?RULES.furyCost:0);
  element.querySelectorAll('[data-pill-index]').forEach(capsule=>{
    const index=Number(capsule.dataset.pillIndex);
    capsule.classList.toggle('is-planned',index<pills);
    capsule.classList.toggle('is-fury',fury&&index>=pills&&index<cost);
  });
  const caption=element.querySelector('[data-resource-caption]');
  if(caption)caption.textContent=`預備投入 ${pills} 丹${fury?' · 怒擊 3 丹':''} · 留存 ${total-cost} 丹`;
  element.setAttribute('aria-label',`你剩餘 ${match.player.hp} 生命，${total} 仙丹。預備消耗 ${cost} 丹，留存 ${total-cost} 丹。`);
}

const commitLabel=()=>isMistGate()?'封丹 · 落子':'落子 · 決勝';
/** D3: the live formula for the draft, from the engine's own numbers (battle-teaching.mjs).
 * A leading opponent's announced card is public, so its effects count; otherwise 預計. */
let attackVariants=[],costForms=[];
const draftFormula=()=>attackFormula(match,{cardId:selected,pills,fury},{announcedCardId:permittedAnnouncement(match,aiMove,{revealPending})});
function attackPreviewMarkup(formula=draftFormula()) {
  const note=formula.known?'· 已計對手亮牌':formula.exact?'· 對手出牌亦不變':'· 未計對手影響';
  attackVariants=formula.variants;costForms=costVariants(formula,match.player.pills);
  const label=formula.text?`${formula.exact?'':'<b>預計</b> '}<span class="attack-formula-text">${safe(formula.text)}</span>`:`${formula.exact?'己方攻擊':'己方預估攻擊'}`;
  return `<div class="attack-preview" data-attack-exact="${formula.exact}"><span class="attack-preview-copy"><span class="attack-formula" id="attack-formula" aria-hidden="true">${label} <i>${note}</i></span><small id="cost-note">${safe(costForms[0])}</small></span><strong id="attack-value">${formula.attack}</strong><span class="sr-only" id="attack-sentence">${safe(formula.sentence)}</span></div>`;
}
const costRange=document.createRange();
/** The cost line's text fits its content box, in fractional pixels: scrollWidth and
 * clientWidth round to whole ones, so a text up to about 0.7 px too wide passed, and the
 * ellipsis then drew over 剩 N 丹 (review round 5). */
function costFits(cost) {
  if(cost.scrollWidth>cost.clientWidth)return false;
  costRange.selectNodeContents(cost);
  const style=getComputedStyle(cost),inner=cost.getBoundingClientRect().width-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)-parseFloat(style.borderLeftWidth)-parseFloat(style.borderRightWidth);
  return costRange.getBoundingClientRect().width<=inner;
}
/** Show the widest form of the formula, and of the cost line, that fits its cell on one line
 * (the formula's note goes first; every cost form keeps 剩 N 丹, down to N1's 302 px phones). */
function fitAttackFormula() {
  const cost=app.querySelector('.move-panel #cost-note');
  if(cost&&costForms.length&&cost.getClientRects().length)for(const form of costForms){if(cost.textContent!==form)cost.textContent=form;if(costFits(cost))break;}
  const line=app.querySelector('.move-panel #attack-formula'),text=line?.querySelector('.attack-formula-text');
  if(!text||!attackVariants.length||!line.getClientRects().length)return;
  const fits=()=>line.scrollWidth<=line.clientWidth+0.5;
  line.classList.remove('is-compact');
  if(text.textContent!==attackVariants[0])text.textContent=attackVariants[0];
  if(fits())return;
  line.classList.add('is-compact');
  for(const variant of attackVariants){if(text.textContent!==variant)text.textContent=variant;if(fits())return;}
}
window.addEventListener('resize',fitAttackFormula);document.fonts?.addEventListener?.('loadingdone',fitAttackFormula);
function movePanel() {
  const maxPills = match.player.pills - (fury ? RULES.furyCost : 0), formula = draftFormula();
  return `<aside class="move-panel" aria-label="出牌設定">
    <div class="pill-control"><button data-action="pill-minus" aria-label="減少一枚仙丹" ${pills===0?'disabled':''}>−</button><div class="pill-number"><span id="pill-amount">${pills}</span><small>暗置仙丹</small></div><input class="pill-slider" id="pill-slider" aria-label="投入仙丹" type="range" min="0" max="${maxPills}" step="1" value="${pills}"><button data-action="pill-plus" aria-label="增加一枚仙丹" ${pills===maxPills?'disabled':''}>+</button></div>
    <button class="fury-toggle" data-action="fury" aria-pressed="${fury}" ${match.player.pills<RULES.furyCost?'disabled':''}><span>怒擊 <small>${safe(furyNote(formula))}</small></span><span class="toggle-track"></span></button>
    ${attackPreviewMarkup(formula)}
    <button class="primary" data-action="commit" ${busy?'disabled':''}>${commitLabel()} <span aria-hidden="true">↗</span></button></aside>`;
}

const battleArt=(id,side)=>cardPresentation(id,{printId:side==='player'?encounter?.cardPrints?.[id]:undefined});
// The hidden AI move reaches the table only through permittedAnnouncement: a card ID or null.
const planningView=()=>createPlanningView(match,{announcedCardId:permittedAnnouncement(match,aiMove,{revealPending})});
function battleTableOptions(view,actionsHtml) {
  const mist=isMistGate();
  const resonance=mist?mistGateResonanceMarkup({factions:Object.entries(FACTIONS).filter(([id])=>match.player.hand.some(cardId=>getCard(cardId).faction===id&&hasFactionBonus(match,'player',cardId))).map(([,value])=>value)}):'';
  return {draft:{selected,pills,fury},actionsHtml,art:battleArt,resonance,className:battleEntering?' battle-turn-enter':'',
    playerNote:match.mode==='expedition'?'遊歷修練加成已生效':'基礎能力對弈 · 修練加成不計入',...statusOptions(view)};
}
// D3 teaching (docs/BATTLE-LAYOUT-PLAN.md, "First battle teaching"). The hint line is always
// visible; on the first battle a coach mark takes its place. Only the coach's record (its ending,
// or the mark reached and whether ② is owed) is stored, under its own device-local key: never
// the profile, a battle snapshot or a backup.
const coachMemory=createCoachMemory({getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value)});
// T1 first-visit hints (docs/TUTORIAL-T1.md §2): each replaces an existing line for a newcomer,
// is never a layer, and a visit hint is recorded under its own device-local key only once it was
// painted where the player could read it.
const guide=createGuideMemory({getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value)});
// A screen placement whose recording waits for the dialog over it to close.
let guidePending=null;
const twoFrames=callback=>requestAnimationFrame(()=>requestAnimationFrame(callback));
/** Places the hints of this visit in `root`; returns the recording check, to run once the
 * viewport has laid the scene out. */
function applyGuide(root,channel,key) {
  if(channel==='dialog'&&!GUIDE_DIALOG_KINDS.includes(key)){guide.leave('dialog');return ()=>{};}
  if(channel==='screen')guidePending=null;
  const token=guide.enter(channel,key),ctx={profile,key,selectedNode,coachSeen:coachMemory.seen()};
  const placed=placeGuideHints(root,guide.select(guideHints(ctx,channel),token).map(hint=>({hint,html:hintMarkup(hint,ctx)})));
  if(!placed.length)return ()=>{};
  return ()=>twoFrames(()=>{
    if(document.visibilityState!=='visible')return;
    if(channel==='screen'&&app.inert){guidePending={placed,token};return;}
    guide.shown(visibleGuideHints(placed),token);
  });
}
/** The pending screen placement, checked again once its dialog has closed. */
function retryGuide() {
  const pending=guidePending;if(!pending)return;
  twoFrames(()=>{
    if(guidePending!==pending||app.inert||document.visibilityState!=='visible')return;
    guidePending=null;guide.shown(visibleGuideHints(pending.placed),pending.token);
  });
}
// {step,owed} from battle-teaching.mjs, or null. ② is owed to round 2 when round 1 was
// committed from ①; the memory keeps the state, so a reload resumes the mark it interrupted.
let coach=null;
const setCoach=next=>{coach=next;if(next)coachMemory.keep(next);};
const tableCoach=()=>['card','pills','commit'].includes(coach?.step)&&screen==='battle'&&match?.status==='playing'&&!revealPending;
// Mark ④ is a Back layer only once the reveal has completed and shows it (the footer hides
// it while the reveal animates); until then Back holds the result, as without the coach.
const dialogCoach=()=>coach?.step==='reveal'&&modalKind==='round-result'&&overlay.querySelector('.modal.battle-reveal')?.dataset.revealState==='complete';
// A mark's copy for the table as it stands: ② budgets the pills left over the rounds left.
const coachText=(step,leader=match.initiative)=>coachCopy(step,{leader,commitLabel:commitLabel(),pills:match.player.pills,roundsLeft:RULES.rounds-match.round+1});
function statusOptions(view) {
  const mist=isMistGate(),copy=view.phase==='planning'&&tableCoach()?coachText(coach.step,view.leader):null;
  return {eyebrow:`${modeName(encounter?.kind)} · 策略對弈`,ornament:mist?mistGateBattleMarkup({round:view.round,initiative:view.leader,guardian}):'',
    hint:copy?battleCoachMarkup(copy):battleHintMarkup(planningHint(view,{commitLabel:commitLabel()})),coach:copy?.step||null,coachControls:copy?COACH_SKIP_MARKUP:''};
}
/** A new first battle starts at its first mark; a resumed one at the mark this device kept for it. */
function startCoach({fresh=false}={}) {
  setCoach(coachStart({seen:coachMemory.seen(),encounter,played:profile.stats.played,match,revealPending,place:fresh?null:coachMemory.place()}));
}
function paintCoach(announcement='') {
  const table=screen==='battle'&&match?.status==='playing'&&!revealPending?app.querySelector('.battle-table[data-battle-phase="planning"]'):null;
  if(table){
    const view=planningView(),options=statusOptions(view);
    patchMarkup(table.querySelector('.battle-status'),battleStatusMarkup(view,options));
    if(options.coach)table.dataset.coachStep=options.coach;else delete table.dataset.coachStep;
  }
  const controls=overlay.querySelector('.battle-reveal .battle-reveal-controls');
  if(controls&&modalKind==='round-result'){
    const focused=controls.querySelector('[data-action="coach-done"]')===document.activeElement;
    controls.querySelectorAll('[data-reveal-tip],[data-action="coach-done"]').forEach(node=>node.remove());
    controls.insertAdjacentHTML('afterbegin',revealTeachingMarkup());
    if(focused)overlay.querySelector('[data-action="next-round"]')?.focus({preventScroll:true});
  }
  const copy=tableCoach()||dialogCoach()?coachText(coach.step):null;
  if(announcement||copy)announce(`${announcement}${copy?copy.text:''}`);
  nav.queue();
}
/** Moves the coach on for a taught action; true when the mark changed. */
function coachEvent(event,announcement='',{paint=true,move=null}={}) {
  if(!coach)return false;
  const next=advanceCoach(coach,event,{nextRound:match?.status==='playing',move});
  if(next===coach)return false;
  if(next.step==='done'){coachMemory.finish('done');coach=null;}else setCoach(next);
  if(paint)paintCoach(announcement);
  return true;
}
// One gesture on the pill slider (a press and drag, or a held arrow key) fires an input
// event for every value it passes but is one action, so it moves the coach by one mark at
// most: the drag that shows ② leaves ② on screen when the finger lifts, and the next
// gesture, ＋ or 怒擊 moves on to ③. A gesture is bound to what drives it: each pointer
// pressed on the slider (by pointerId) and each key held on it that changes its value (by
// code). A pointer or such key pressed on the slider during a gesture joins it, and the
// gesture ends only when the last of them is released (that pointer's pointerup,
// pointercancel or lostpointercapture; that key's keyup; focus leaving the slider releases
// its keys). Any other pointer or key leaves it running (review round 5: a second finger's
// lift, or Shift, ended a drag's gesture, so its next value moved ② on to ③). An input with
// no press or key before it (assistive technology) is a gesture of its own.
let sliderGesture=null;
const SLIDER_KEYS=new Set(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown','Home','End']);
const onSlider=event=>event.target?.id==='pill-slider';
const holdSlider=source=>{if(sliderGesture)sliderGesture.held.add(source);else sliderGesture={held:new Set([source]),moved:false};};
const releaseSlider=released=>{
  if(!sliderGesture)return;
  for(const source of sliderGesture.held)if(released(source))sliderGesture.held.delete(source);
  if(!sliderGesture.held.size)sliderGesture=null;
};
document.addEventListener('pointerdown',event=>{
  if(!onSlider(event))return;
  // The same pointer pressed again: its release was missed, so its gesture is over.
  const source=`pointer:${event.pointerId}`;if(sliderGesture?.held.has(source))sliderGesture=null;
  holdSlider(source);
},true);
document.addEventListener('keydown',event=>{if(onSlider(event)&&SLIDER_KEYS.has(event.key))holdSlider(`key:${event.code}`);},true);
for(const type of ['pointerup','pointercancel','lostpointercapture'])document.addEventListener(type,event=>releaseSlider(source=>source===`pointer:${event.pointerId}`),true);
document.addEventListener('keyup',event=>releaseSlider(source=>source===`key:${event.code}`),true);
document.addEventListener('focusout',event=>{if(onSlider(event))releaseSlider(source=>source.startsWith('key:'));},true);
const sliderCoachEvent=()=>{if(!sliderGesture?.moved&&coachEvent('pills')&&sliderGesture)sliderGesture.moved=true;};
function endCoach(outcome) {
  if(!coach)return;
  const skipFocused=document.activeElement?.dataset?.action==='coach-skip';
  coachMemory.finish(outcome);coach=null;
  paintCoach(outcome==='skipped'?'已跳過新手指引。':'新手指引完成。');
  // 跳過 leaves with the mark: keep a keyboard player on the table's selected card.
  if(skipFocused)(app.querySelector('.player-hand [aria-pressed="true"]')||app.querySelector('[data-action="commit"]'))?.focus({preventScroll:true});
}
const revealTeachingMarkup=()=>revealTipMarkup(revealTip(createRevealView(match),aiOptions(guardian)),{coach:coach?.step==='reveal'?coachCopy('reveal'):null,owed:Boolean(coach?.owed&&match.status==='playing')});
function battleMarkup() {
  const view=planningView();
  return battleTableMarkup(view,battleTableOptions(view,movePanel()));
}
/** Selecting a card changes the draft in place; the table never navigates away. */
function updateBattleDraft() {
  const table=app.querySelector('.battle-table[data-battle-phase="planning"]');
  if(!table)return;
  const focus=captureFocus(app),view=planningView();
  // Patch, never replace: fresh card nodes would replay the round-entry fade and
  // skip the selection lift.
  patchMarkup(table.querySelector('.player-hand'),battleLineupMarkup(view,'player',{selected,art:battleArt}));
  patchMarkup(table.querySelector('.battle-confrontation'),battleConfrontationMarkup(view,{selected,art:battleArt}));
  updateMovePanel();restoreFocus(app,focus);
}
/** Bring a rendered element in line with fresh markup, keeping every node whose
 * tag and child count still match (with its animations, transitions and focus). */
function patchMarkup(element,html) {
  const template=document.createElement('template');template.innerHTML=html.trim();
  const sync=(current,next)=>{
    if(current.nodeType!==next.nodeType||current.nodeName!==next.nodeName)return current.replaceWith(next);
    if(current.nodeType===Node.TEXT_NODE){if(current.data!==next.data)current.data=next.data;return;}
    if(current.nodeType!==Node.ELEMENT_NODE)return;
    for(const {name} of [...current.attributes])if(!next.hasAttribute(name))current.removeAttribute(name);
    for(const {name,value} of [...next.attributes])if(current.getAttribute(name)!==value)current.setAttribute(name,value);
    const before=[...current.childNodes],after=[...next.childNodes];
    if(before.length!==after.length)return current.replaceChildren(...after);
    before.forEach((child,index)=>sync(child,after[index]));
  };
  sync(element,template.content.firstElementChild);
}

function collectionMarkup() {
  return codexMarkup(profile,{set:collectionSet,source:sourceFilter,faction:filter,status:codexStatus},cardMarkup);
}

function cardsHubTabs() {
  const active=screen==='collection'?'codex':bagView.tab;
  return `<nav class="cards-hub-tabs" aria-label="藏卡分類">${[['cards','我的戰卡'],['decks','三套牌組'],['codex','萬象圖鑑']].map(([id,label])=>`<button type="button" data-action="cards-tab" data-id="${id}" aria-pressed="${active===id}" class="${active===id?'active':''}">${label}</button>`).join('')}${preparationReturn?`<button type="button" data-action="return-prep" aria-label="返回出戰整備，${safe(modeName(preparation?.kind))}${preparation?.nodeId?`，${safe(NODES.find(n=>n.id===preparation.nodeId)?.name||'')}`:''}">← 返回整備</button>`:''}</nav>`;
}

function captureFocus(container) {
  const el=document.activeElement;
  if(!el||!container.contains(el))return null;
  if(el.id)return {elementId:el.id};
  return el.dataset.action?{action:el.dataset.action,id:el.dataset.id}:null;
}
function restoreFocus(container,focus) {
  if(!focus)return;
  const target=focus.elementId?document.getElementById(focus.elementId):[...container.querySelectorAll('[data-action]')].find(el=>el.dataset.action===focus.action&&el.dataset.id===focus.id);
  if(target&&!target.disabled){viewport.revealElement(target);target.focus({preventScroll:true});}
  else if(['pill-plus','pill-minus'].includes(focus.action))container.querySelector('#pill-slider')?.focus({preventScroll:true});
}
const currentCardsTab=()=>screen==='collection'?'codex':screen==='bag'?bagView.tab:null;
const canAnimateNav=()=>!experience.reducedMotion()&&experience.getPreferences().pace!=='fast'&&document.hidden!==true;
function queueNavMotion(fromScreen,toScreen,{fromCardsTab=null,toCardsTab=null}={}) {
  const next=resolveNavigationMotion(fromScreen,toScreen,{fromCardsTab,toCardsTab});
  if(next.kind!=='none')pendingNavMotion=next;
  return next;
}
function parseElements(html) {
  const template=document.createElement('template');template.innerHTML=html.trim();
  return [...template.content.children];
}
function parseElement(html) {
  return parseElements(html)[0]||null;
}
function mountShellFrame({shellClass,headerHtml,bannerHtml,hubHtml,mainHtml,dockHtml,motion}) {
  const existingShell=app.firstElementChild;
  if(!existingShell?.classList?.contains?.('game-shell')||typeof existingShell.querySelector!=='function'){
    app.innerHTML=`<div class="${shellClass}">${headerHtml}${bannerHtml}${hubHtml}${mainHtml}${dockHtml}</div>`;
    return {main:app.querySelector('main'),dock:app.querySelector('.game-dock'),dockMounted:false};
  }
  existingShell.className=shellClass;
  const existingHeader=existingShell.querySelector(':scope > .game-header');
  if(existingHeader)patchMarkup(existingHeader,headerHtml);
  else existingShell.prepend(parseElement(headerHtml));
  // Clear all transient screen siblings (banners, save notices, previous main) while preserving persistent shell chrome.
  for(const stale of [...existingShell.children]){
    if(!stale.classList.contains('game-header')&&!stale.classList.contains('cards-hub-tabs')&&!stale.classList.contains('game-dock'))stale.remove();
  }
  const headerNode=existingShell.querySelector(':scope > .game-header');
  let anchorAfter=headerNode;
  const bannerNodes=bannerHtml.trim()?parseElements(bannerHtml):[];
  if(bannerNodes.length){
    headerNode.after(...bannerNodes);
    anchorAfter=bannerNodes.at(-1);
  }
  const existingHub=existingShell.querySelector(':scope > .cards-hub-tabs');
  if(hubHtml){
    if(existingHub){patchMarkup(existingHub,hubHtml);if(anchorAfter.nextElementSibling!==existingHub)anchorAfter.after(existingHub);anchorAfter=existingHub;}
    else{const nextHub=parseElement(hubHtml);anchorAfter.after(nextHub);anchorAfter=nextHub;}
  }else if(existingHub)existingHub.remove();
  const existingDock=existingShell.querySelector(':scope > .game-dock');
  let dockNode=existingDock,dockMounted=false;
  if(dockHtml){
    if(existingDock){patchMarkup(existingDock,dockHtml);dockNode=existingDock;}
    else{dockNode=parseElement(dockHtml);existingShell.append(dockNode);dockMounted=true;}
  }else if(existingDock){existingDock.remove();dockNode=null;}
  const mainNodes=parseElements(mainHtml);
  if(mainNodes.length){
    if(dockNode)dockNode.before(...mainNodes);
    else anchorAfter.after(...mainNodes);
  }
  return {main:mainNodes.find(node=>node.tagName==='MAIN')||existingShell.querySelector(':scope > main'),dock:dockNode,dockMounted};
}
function render() {
  mapStage?.destroy();mapStage=null;
  mapTravel?.destroy();mapTravel=null;
  const focus=captureFocus(app);
  const previousMap=app.querySelector('.world-map[data-world]');
  if(previousMap)worldScrollPositions.set(previousMap.dataset.world,previousMap.parentElement.scrollLeft);
  profile=refreshDaily(profile);
  if(screen==='bag'&&bagView.tab==='decks'&&!deckDraftReady)loadBagDeck(profile.activeDeckId);
  bindScreenProfile();
  const motion=pendingNavMotion||{kind:'none',direction:'none'};pendingNavMotion=null;
  const pages={home:homeMarkup,collection:collectionMarkup,battle:()=>revealPending||match.status==='finished'?roundHoldMarkup():battleMarkup(),world:()=>worldMarkup(profile,selectedNode,{pieceId:worldPieces.get(getWorldForNode(selectedNode).id),oathId:protagonistOath}),market:()=>marketMarkup(profile,cardMarkup,selectedPack,{tradingPost:tradingPostShown()}),arena:()=>arenaMarkup(profile),bag:()=>backpackMarkup(profile,bagView,cardMarkup,{showTabs:false}),account:()=>`<main><button class="text-button game-back" data-action="account-back">← 返回旅途</button>${accountMarkup(account.getState(),profile)}${saveToolsMarkup(saves.status())}${recoveryMarkup()}</main>`};
  const cardsScreen=['bag','collection'].includes(screen);
  const shellClass=`shell game-shell screen-${screen}${screen==='battle'&&isMistGate()?' is-mist-gate':''}`;
  const bannerHtml=screen==='battle'?'':screen==='home'?((profile.wx01.receipt||profile.expansion.fireMountain.run)?pendingBanner():''):pendingBanner();
  const {main:mainEl,dock:dockEl,dockMounted}=mountShellFrame({
    shellClass,headerHtml:header(),bannerHtml,hubHtml:cardsScreen?cardsHubTabs():'',
    mainHtml:(pages[screen]||homeMarkup)(),dockHtml:gameDockMarkup(screen,profile),motion,
  });
  const guideCommit=applyGuide(app,'screen',guideScreenKey(screen,bagView.tab));
  prepareScene(app,{screen});viewport.refresh({key:viewKey(),root:app});guideCommit();fitAttackFormula();
  // Stamp transition motion strictly after viewport.refresh() measures neutral 1.0x layout.
  if(mainEl&&motion.kind!=='none'&&canAnimateNav()){
    mainEl.dataset.navMotion=motion.kind;mainEl.dataset.navDir=motion.direction;
    mainEl.addEventListener?.('animationend',()=>{delete mainEl.dataset.navMotion;delete mainEl.dataset.navDir;},{once:true});
  }
  if(dockEl&&dockMounted&&motion.kind==='portal-out'&&canAnimateNav()){
    dockEl.dataset.dockEnter='portal-out';
    dockEl.addEventListener?.('animationend',()=>{delete dockEl.dataset.dockEnter;},{once:true});
  }
  const currentMap=app.querySelector('.world-map[data-world]');
  if(currentMap){
    currentMap.parentElement.scrollLeft=worldScrollPositions.get(currentMap.dataset.world)||0;
    const worldId=currentMap.dataset.world, world=getWorldForNode(selectedNode);
    const realmNodes=world.nodeIds.map(id=>NODES.find(node=>node.id===id));
    worldPieces.set(worldId,currentMap.querySelector('.map-piece').dataset.pieceNode);
    mapStage=createMapStage({map:currentMap,nodes:realmNodes,clearedIds:profile.cleared,isUnlocked:id=>isNodeUnlocked(profile,id),sanctuaryStage,reducedMotion:()=>experience.reducedMotion(),document,window});
    mapTravel=createMapTravel({map:currentMap,nodes:realmNodes,window,
      reducedMotion:()=>experience.reducedMotion(),onStep:stepId=>{experience.cue('step');mapStage?.sparkPin(stepId);},
      onArrive:(id,{silent})=>{if(screen!=='world'||!currentMap.isConnected)return;mapStage?.sparkPin(id);selectedNode=id;worldPieces.set(worldId,id);render();if(!silent)announce(`行旅棋已落在${NODES.find(node=>node.id===id).name}。可查看此境。`);}});
  }
  refreshOverlay();
  syncExperienceScene();
  restoreFocus(app,focus);
  if(screen==='account'&&account.getState().confirmation)viewport.selectModule({key:viewKey(),moduleId:'confirmation'});
  battleEntering=false;
  nav.queue();
}
function announce(message) { announcer.textContent = message; }
function toast(message) {
  document.querySelector('.toast')?.remove();
  const el = document.createElement('div'); el.className='toast'; el.textContent=message; document.body.append(el);
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>el.remove(),2600); announce(message);
}
function playTone(kind='select', options=null) {
  experience.cue(kind, options);
  sanctuaryStage?.onCue(kind, options);
}
function closeModal({silent=false}={}) {
  const wasOpen=Boolean(overlay.firstElementChild);
  if(modalProfile)modalProfile.active=false;modalProfile=null;modalContent=null;passportQuote=null;
  invalidateImport();
  inheritanceView=null;
  packStage?.destroy();packStage=null;
  packOpening?.destroy();packOpening=null;
  experience.finishReveal();experienceReturn=null;
  overlay.innerHTML=''; document.body.style.overflow='';delete document.body.dataset.modalOpen;app.inert=false;modalKind=null;guide.leave('dialog');retryGuide();
  if(wasOpen&&!silent&&screen!=='battle')playTone('sheetClose');
  // A preparation-to-battle transition stays in the same soundscape.
  queueMicrotask(syncExperienceScene);
  if(lastFocus?.isConnected) lastFocus.focus({preventScroll:true});
  else if(modalOrigin?.screen===screen)restoreFocus(app,modalOrigin.focus);
  if(modalOrigin?.screen===screen)window.scrollTo({top:modalOrigin.scroll,behavior:'instant'});
  lastFocus=null;modalOrigin=null;
  nav.queue();
}
// stage(dialog) runs before anything measures the new dialog, so a staged reveal's
// first phase is the first style its content ever has: nothing transitions out of
// the resolved markup (heading, damage line, life ring) into the sealed state.
function modal(content, className='', dismissible=true, kind=null, stage=null, refresh=false) {
  const freshOpen=!overlay.firstElementChild;
  if(modalKind==='import-review'&&kind!=='import-review')invalidateImport();
  bindModalProfile({refresh:Boolean(overlay.firstElementChild)&&modalKind===kind&&(refresh||modalContent===content)});
  modalContent=content;
  mapTravel?.finish({silent:true});
  if(!kind?.startsWith('inheritance-'))inheritanceView=null;
  packStage?.destroy();packStage=null;
  packOpening?.destroy();packOpening=null;
  experience.finishReveal();
  if(freshOpen){lastFocus=document.activeElement;modalOrigin={screen,focus:captureFocus(app),scroll:window.scrollY};}
  modalKind=kind;
  overlay.innerHTML=`<div class="modal-backdrop" data-dismissible="${dismissible}"><section class="modal ${className}" role="dialog" aria-modal="true" aria-label="萬象契對話框">${dismissible?'<button class="modal-close" data-action="close-modal" aria-label="關閉">×</button>':''}${content}</section></div>`;
  document.body.style.overflow='hidden';document.body.dataset.modalOpen='true';app.inert=true;
  stage?.(overlay.querySelector('.modal'));
  fitOverlay();
  if(freshOpen&&canAnimateNav()){
    const backdrop=overlay.firstElementChild;
    if(backdrop?.dataset){
      backdrop.dataset.modalEnter='true';
      backdrop.addEventListener?.('animationend',event=>{if(event.target===backdrop||event.target?.classList?.contains?.('modal'))delete backdrop.dataset.modalEnter;},{once:true});
    }
  }
  // Subtle museum-lacquer pointer sheen strictly on inspected collector passports (never in battle hand).
  const passportCard=overlay.querySelector?.('.bag-passport-art > .card');
  if(passportCard&&typeof passportCard.addEventListener==='function'&&platformInfo.input==='pointer'){
    passportCard.addEventListener('pointermove',event=>{
      if(!canAnimateNav()||event.pointerType==='touch')return;
      const rect=passportCard.getBoundingClientRect();if(!rect.width||!rect.height)return;
      const rx=(event.clientX-rect.left)/rect.width, ry=(event.clientY-rect.top)/rect.height;
      passportCard.dataset.luster='active';
      passportCard.style.setProperty('--tilt-y',`${((rx-.5)*8).toFixed(2)}deg`);
      passportCard.style.setProperty('--tilt-x',`${((.5-ry)*8).toFixed(2)}deg`);
      passportCard.style.setProperty('--sheen-x',`${(rx*100).toFixed(1)}%`);
      passportCard.style.setProperty('--sheen-y',`${(ry*100).toFixed(1)}%`);
    });
    const resetLuster=()=>{delete passportCard.dataset.luster;passportCard.style.removeProperty('--tilt-x');passportCard.style.removeProperty('--tilt-y');};
    passportCard.addEventListener('pointerleave',resetLuster);
    passportCard.addEventListener('pointercancel',resetLuster);
  }
  if(freshOpen&&screen!=='battle')playTone('sheetOpen');
  syncExperienceScene();
  requestAnimationFrame(focusDialogStart);
  // Every dialog is a layer: a dismissible one gets its own history entry on this user turn.
  nav.queue();
}
function focusDialogStart() {
  [...overlay.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),[tabindex="0"]')]
    .find(node=>node.tabIndex>=0&&!node.closest('[hidden],[inert]')&&node.getClientRects().length)?.focus({preventScroll:true});
}
function fitOverlay() {
  const dialog=overlay.querySelector('.modal');if(!dialog)return;
  dialog.classList.add('viewport-dialog');
  const guideCommit=applyGuide(dialog,'dialog',modalKind);
  if(modalKind==='pack-receipt')preparePack(dialog);
  else prepareDialog(dialog,{kind:modalKind});
  const receiptId=dialog.querySelector('[data-receipt-id]')?.dataset.receiptId;
  viewport.refresh({key:`modal-${modalKind||'dialog'}${receiptId?`-${receiptId}`:''}`,root:overlay});
  guideCommit();
}
function dismissModal() {
  const origin=experienceReturn;
  if(['result-card','experience-settings'].includes(modalKind)&&origin?.kind){
    experienceReturn=null;
    if(origin.kind==='round-result')resultModal();
    else if(origin.kind==='match-result')matchEndModal({returning:true});
    else if(origin.kind==='preparation'&&preparation)prepareEncounter(preparation.kind,preparation.nodeId,preparation.route);
    else return closeModal();
    if(modalKind===origin.kind)requestAnimationFrame(()=>{
      restoreFocus(overlay,origin.focus);
      const dialog=overlay.querySelector('.modal');if(dialog)dialog.scrollTop=origin.scroll;
      if(overlay.firstElementChild)overlay.firstElementChild.scrollTop=origin.backdropScroll;
    });
    return;
  }
  closeModal();
}
function captureModalReturn() {
  return {kind:modalKind,focus:captureFocus(overlay),scroll:overlay.querySelector('.modal')?.scrollTop||0,backdropScroll:overlay.firstElementChild?.scrollTop||0};
}
function experienceSettingsModal(preserveReturn=false) {
  if(!preserveReturn)experienceReturn=captureModalReturn();
  const p=experience.getPreferences(),curLocale=getActiveLocale(),unlocked=resolveUnlockedCosmetics(profile),lockedTag=t('settings.lockedSuffix');
  const playmatOptions=PLAYMAT_ORDER.map(key=>{const m=resolvePlaymat(key),ok=unlocked.playmats[key];return `<option value="${safe(key)}" ${cosmeticLoadout.playmat===key?'selected':''} ${ok?'':'disabled'}>${safe(cosmeticName(m,curLocale))}${ok?'':safe(lockedTag)}</option>`;}).join('');
  const sleeveOptions=CARD_SLEEVE_ORDER.map(key=>{const s=resolveCardSleeve(key),ok=unlocked.sleeves[key];return `<option value="${safe(key)}" ${cosmeticLoadout.sleeve===key?'selected':''} ${ok?'':'disabled'}>${safe(cosmeticName(s,curLocale))}${ok?'':safe(lockedTag)}</option>`;}).join('');
  modal(`<div class="eyebrow">${safe(t('settings.eyebrow'))}</div><h2>${safe(t('settings.title'))}</h2><p>${safe(t('settings.intro'))}</p>
    <label class="experience-field"><span>${safe(t('settings.sound'))}<small>${safe(t('settings.soundHint'))}</small></span><input id="experience-sound" type="checkbox" ${p.sound?'checked':''}></label>
    <label class="experience-field"><span>${safe(t('settings.ambience'))} <output id="experience-ambience-value">${Math.round(p.ambience*100)}%</output></span><input id="experience-ambience" aria-label="${safe(t('settings.ambienceAria'))}" type="range" min="0" max="1" step="0.05" value="${p.ambience}"></label>
    <label class="experience-field"><span>${safe(t('settings.effects'))} <output id="experience-effects-value">${Math.round(p.effects*100)}%</output></span><input id="experience-effects" aria-label="${safe(t('settings.effectsAria'))}" type="range" min="0" max="1" step="0.05" value="${p.effects}"></label>
    <label class="experience-field"><span>${safe(t('settings.motion'))}</span><select id="experience-motion"><option value="system" ${p.motion==='system'?'selected':''}>${safe(t('settings.motionSystem'))}</option><option value="reduce" ${p.motion==='reduce'?'selected':''}>${safe(t('settings.motionReduce'))}</option></select></label>
    <label class="experience-field"><span>${safe(t('settings.pace'))}</span><select id="experience-pace"><option value="normal" ${p.pace==='normal'?'selected':''}>${safe(t('settings.paceNormal'))}</option><option value="fast" ${p.pace==='fast'?'selected':''}>${safe(t('settings.paceFast'))}</option></select></label>
    ${localePickerMarkup(curLocale)}
    <label class="experience-field"><span>${safe(t('settings.playmat'))}</span><select id="experience-playmat">${playmatOptions}</select></label>
    <label class="experience-field"><span>${safe(t('settings.sleeve'))}</span><select id="experience-sleeve">${sleeveOptions}</select></label>
    ${screen==='battle'?'':`<label class="experience-field"><span>${safe(t('settings.hints'))}<small>${safe(t('settings.hintsHint'))}</small></span><input id="guide-hints" type="checkbox" ${guide.enabled()?'checked':''}></label>`}
    <p class="panel-footnote">${safe(t('settings.footnote'))}${platformInfo.input==='pointer'?safe(t('settings.shortcuts')):''}</p><div class="modal-actions"><button class="primary" data-action="close-modal">${safe(screen==='battle'?t('settings.closeBattle'):t('settings.closeJourney'))} →</button></div>`,'experience-settings',true,'experience-settings');
}
function questsModal(tab=questTab) {
  questTab=tab==='weekly'?'weekly':'daily';
  syncProfile(loadProfile());
  modal(`<div class="quest-content">${dailyMarkup(profile,trainingId,questTab)}</div>`,'quest-scroll',true,'quests');
}
function showPackReceipt(recovered=false) {
  syncProfile(loadProfile());
  const receipt=profile.wx01.receipt;
  if(!receipt){render();return toast('這份畫作已收入行囊。');}
  if(!recovered&&['pack','box','ticket'].includes(receipt.kind))saves.packOpened();
  modal(packReceiptMarkup(receipt,cardMarkup),'pack-modal',true,'pack-receipt');
  const packEl=overlay.querySelector('.pack-opening');
  packOpening=createPackOpeningController({element:packEl,receipt,
    reducedMotion:()=>experience.reducedMotion(),pace:()=>experience.getPreferences().pace,announce,window,document,
    onOpen:()=>{
      const mode=resolveActivePackMode(receipt,packOpening?.getState?.().packIndex||0);
      sanctuaryStage?.setMood({packMode:mode});
      playTone('packUnseal',{mode});
      packStage?.sync();
    },
    onReveal:(entry,index)=>{
      const print=cardPresentation(getCard(entry.cardId),{printId:entry.printId});
      const slotRect=packEl?.querySelector?.(`[data-pack-slot="${index}"]`)?.getBoundingClientRect?.();
      const x=slotRect&&slotRect.width?slotRect.left+slotRect.width*0.5:null;
      const y=slotRect&&slotRect.height?slotRect.top+slotRect.height*0.5:null;
      playTone(entry.rarity==='epic'||print.treatment!=='base'?'rarityEpic':entry.rarity==='rare'?'rarityRare':'rarityCommon',{treatment:print.treatment,x,y});
    },
    onLayout:fitOverlay,revealElement:element=>viewport.revealElement(element)});
  packStage=createPackStage({root:packEl,receipt,sanctuaryStage,reducedMotion:()=>experience.reducedMotion(),onUnseal:()=>packOpening?.open(),document,window});
  if(recovered)packOpening.finish();
  else if(!shouldHoldSealed(receipt,{recovered,reducedMotion:experience.reducedMotion(),pace:experience.getPreferences().pace}))packOpening.open();
  else {
    syncExperienceScene();
    requestAnimationFrame(()=>packEl?.querySelector('[data-action="pack-open"]')?.focus({preventScroll:true}));
  }
}
function showWX01Choice({story=false,treatment='aa'}={}) {
  syncProfile(loadProfile());
  if(profile.wx01.receipt)return showPackReceipt(true);
  modal(wx01RedeemMarkup(profile,cardMarkup,{story,treatment}),'',true,'wx01-choice');
}
function refreshOverlay() {
  if(modalKind?.startsWith('inheritance-'))return refreshInheritance();
  if(modalKind==='codex-detail'&&codexDetailId){
    const focus=captureFocus(overlay),scroll=overlay.querySelector('.modal')?.scrollTop||0,backdropScroll=overlay.firstElementChild.scrollTop;
    detailModal(codexDetailId);
    requestAnimationFrame(()=>{restoreFocus(overlay,focus);const dialog=overlay.querySelector('.codex-detail');if(dialog){dialog.scrollTop=scroll;overlay.firstElementChild.scrollTop=backdropScroll;}});return;
  }
  if(['activity','activity-supply'].includes(modalKind))return openActivity(false,{refresh:true});
  if(modalKind==='expansion-rewards')return openExpansionRewards({refresh:true});
  if(!['quests','preparation'].includes(modalKind))return;
  const focus=captureFocus(overlay),dialog=overlay.querySelector('.modal'),scroll=dialog.scrollTop,backdropScroll=overlay.firstElementChild.scrollTop;
  if(modalKind==='quests')overlay.querySelector('.quest-content').innerHTML=dailyMarkup(profile,trainingId,questTab);
  if(modalKind==='preparation')overlay.querySelector('.prep-content').innerHTML=preparationContent();
  bindModalProfile({refresh:true});
  fitOverlay();
  restoreFocus(overlay,focus);
  if(focus&&!overlay.contains(document.activeElement))focusDialogStart();
  dialog.scrollTop=scroll;overlay.firstElementChild.scrollTop=backdropScroll;
}
function nextJourneyNode() {
  const current=NODES.find(n=>n.id===selectedNode)||NODES.find(n=>n.id===profile.location)||NODES[0];
  const world=getWorldForNode(current.id),nodes=NODES.filter(n=>world.nodeIds.includes(n.id));
  return nodes.find(n=>isNodeUnlocked(profile,n.id)&&!profile.cleared.includes(n.id))||current;
}
function storyArrivalMarkup(node) {
  if(!node||node.worldId==='shanhai')return '';
  const world=getWorldForNode(node.id);
  return `<div class="story-arrival" data-world="${world.id}" style="--story-map:url('${world.map}')"><div class="eyebrow">${safe(world.name)} · 第 ${node.order+1} 章</div><h2>${safe(node.name)}</h2><p>${safe(node.description)}</p></div>`;
}
function storyResultMarkup() {
  if(encounter?.kind!=='expedition')return '';
  const node=NODES.find(n=>n.id===encounter.nodeId);if(!node||node.id==='mist-gate')return '';
  const world=getWorldForNode(node.id),won=match.winner==='player';
  const complete=won&&world.nodeIds.every(id=>profile.cleared.includes(id));
  const nextNode=NODES.find(item=>item.id===nextNodeInWorld(node.id))||null;
  return storyEpilogueMarkup({node,world,won,complete,oathId:protagonistOath,nextNode});
}
function openActivity(preparing=false, {refresh=false}={}) {
  syncProfile(loadProfile());
  const run=profile.expansion.fireMountain.run;
  if(run?.phase==='supply')return modal(activitySupplyMarkup(profile),'expansion-modal',true,'activity-supply',null,refresh);
  modal(activityMarkup(profile,{route:activityRoute,cardMarkup,preparation:preparing}),'expansion-modal',true,'activity',null,refresh);
}
function openExpansionRewards({refresh=false}={}) {
  syncProfile(loadProfile());
  modal(expansionRewardsMarkup(profile,cardMarkup),'expansion-modal',true,'expansion-rewards',null,refresh);
}
function claimJourneyGrant(id) {
  const proof=quoteProfile(p=>p.expansion.grants.find(grant=>grant.id===id)||null);
  try{const current=loadProfile();assertProfileView(current,proof);syncProfile(current);}catch(error){return toast(error.message);}
  if(profile.wx01.receipt)return showPackReceipt(true);
  const grant=profile.expansion.grants.find(item=>item.id===id);
  if(!grant)return toast('這份獎勵已領取，請重新查看獎勵架。');
  if(grant.kind==='aa')return modal(wx01RedeemMarkup(profile,cardMarkup,{grant}),'',true,'wx01-choice');
  return economy(p=>claimExpansionGrant(p,{id}),'',()=>showPackReceipt(),null,proof);
}
async function launchActivity({route, supply, expectedRunId, expectedStage}={}) {
  if(economyBusy)return;
  economyBusy=true;
  try{
    const result=await transact(p=>{
      const started=supply===undefined?startActivity(p,{route}):advanceActivity(p,{supply,expectedRunId,expectedStage});
      return {...started,nextMatch:createMatch(started.battleOptions)};
    },null,quoteProfile(p=>({battle:supply===undefined&&route!=='loaner'?battleSelection(p):null,run:p.expansion.fireMountain.run})));
    enterStartedBattle(result);
  }catch(error){toast(error.message);}
  finally{economyBusy=false;}
}
function enterStartedBattle(result) {
  const originScreen=screen;
  encounter=result.encounter;match=result.nextMatch;recorded=false;lastReward=null;
  guardian=guardianStyle({encounter,played:profile.stats.played,cleared:profile.cleared});
  closeModal({silent:true});preparation=null;preparationReturn=null;screen='battle';
  queueNavMotion(originScreen,'battle');
  prepareRound();startCoach({fresh:true});battleEntering=true;render();window.scrollTo({top:0,behavior:'instant'});announce('對局開始。選一張戰卡，再分配仙丹。');playTone('portal');
}
function preparationContent() {
  const kind=preparation.kind,node=NODES.find(n=>n.id===preparation.nodeId),deck=getActiveDeck(profile);
  const loaner=preparation.route==='loaner'&&node?.loanerDeck;
  const valid=loaner?validateDeck(loaner).valid:validateInstanceDeck(profile,deck?.instanceIds).valid;
  const cards=loaner?loaner.map(cardId=>({cardId,level:1,printId:undefined})):(deck?.instanceIds||[]).map(uid=>profile.instances.find(i=>i.uid===uid)).filter(Boolean);
  const mist=isMistGate(preparation),style=guardianStyle({encounter:preparation,played:profile.stats.played,cleared:profile.cleared});
  const roleplay=kind==='expedition'&&node?storyOathRoleplayMarkup({node,world:getWorldForNode(node.id),oathId:protagonistOath,cleared:profile.cleared.includes(node.id)}):'';
  return `${storyArrivalMarkup(node)||(mist?mistGateArrivalMarkup({returning:profile.cleared.includes(node.id),guardian:style}):`<div class="eyebrow">${modeName(kind)} · 出發前整備</div><h2>${safe(node?.name||modeName(kind))}</h2>`)}${roleplay}<p class="prep-opponent">${safe(node?.enemyName||'山海弈者')} · AI 對手<br>${style?`${mistGateRuleMarkup(style)}<br>`:''}${kind==='expedition'?'四回合 · 此張戰卡的修練加成生效':'四回合 · 使用基礎能力對弈'}</p>${node?`${mist||node.worldId!=='shanhai'?'':`<p>${safe(node.description)}</p>`}<p class="destination-rewards">勝利獎勵 · ${rewardText(node.winReward)}</p>`:''}<div class="prep-deck-heading"><h3>${safe(loaner?'借用同行牌組':deck?.name||'尚未選擇牌組')}</h3>${loaner?`<button class="text-button" data-action="travel" data-id="${node.id}">改用自家牌組 →</button>`:'<button class="text-button" data-action="prep-deck">更換／整備牌組 →</button>'}</div><div class="prep-deck-strip">${cards.map(i=>`<div>${cardMarkup(getCard(i.cardId),{printId:i.printId})}<small>Lv.${i.level}</small></div>`).join('')}</div><p class="panel-footnote">從這八張卡隨機抽四張出戰。${loaner?'借牌固定 Lv.1；戰卡不入藏，亦不獲卡牌 EXP。':kind==='practice'?'自由切磋不獲金幣或卡牌 EXP。':''}</p>${valid?'':'<p class="account-message is-error">先儲存並啟用八張不同角色、總星數不超過 25 的牌組。</p>'}<div class="modal-actions"><button class="secondary" data-action="close-modal">稍後出發</button><button class="primary" data-action="confirm-start" ${valid?'':'disabled'}>${mist?'踏上渡口':'進入對局'} →</button></div>${mist?'<button class="text-button" data-action="experience-settings">聲息與節奏 · 設定</button>':''}`;
}
function prepareEncounter(kind='practice',nodeId=null,route='owned') {
  if(economyBusy)return;
  syncProfile(loadProfile());
  if(profile.pending)return pendingModal();
  if(profile.expansion.fireMountain.run)return openActivity();
  if(kind==='expedition'&&!isNodeUnlocked(profile,nodeId))return toast('先踏破上一境，方可繼續遊歷。');
  preparation={kind,nodeId,route};
  modal(`<div class="prep-content">${preparationContent()}</div>`,`encounter-prep${isMistGate(preparation)?' is-mist-prep':''}`,true,'preparation');
}
/** T1 and T1.1 (docs/TUTORIAL-T1.md §1, T1.1): a first visit's rules or 任務手札 lead to 霧隱渡口's
 * preparation on 遊歷. navigate() removes the control that was tapped, so focus moves to the
 * dock's 遊歷 first, and cancelling the preparation returns it there; nothing is written until
 * 踏上渡口. */
function openFirstExpedition(nodeId) {
  selectedNode=nodeId;navigate('world');
  app.querySelector('.game-dock [data-action="world"]')?.focus({preventScroll:true});
  return prepareEncounter('expedition',nodeId);
}
function openPreparationDeck() {
  if(!preparation)return;
  const origin={screen,scroll:modalOrigin?.scroll??window.scrollY,focus:modalOrigin?.focus||captureFocus(app)};
  closeModal();screenScroll.set(screen,origin.scroll);
  preparationReturn=origin;screen='bag';bagView.tab='decks';if(!deckDraftReady)loadBagDeck(profile.activeDeckId);render();window.scrollTo({top:0,behavior:'instant'});
}
function returnToPreparation() {
  if(!preparationReturn||!preparation)return;
  const origin=preparationReturn;
  closeModal();screen=origin.screen;preparationReturn=null;render();window.scrollTo({top:origin.scroll,behavior:'instant'});restoreFocus(app,origin.focus);
  prepareEncounter(preparation.kind,preparation.nodeId,preparation.route);
}
function nextEncounterIntent() {
  const kind=encounter?.kind||'practice';
  if(kind!=='expedition')return {kind,nodeId:null};
  const next=NODES.find(n=>n.id===nextNodeInWorld(encounter.nodeId));
  return {kind,nodeId:match.winner==='player'&&next&&isNodeUnlocked(profile,next.id)?next.id:encounter.nodeId};
}
function prepareNextEncounter({editDeck=false}={}) {
  const intent=nextEncounterIntent();
  if(intent.kind==='activity')return openActivity();
  const route=!editDeck&&intent.nodeId===encounter?.nodeId?(encounter?.route||'owned'):'owned';
  if(intent.kind==='expedition')selectedNode=intent.nodeId;
  navigate(intent.kind==='expedition'?'world':'arena');
  prepareEncounter(intent.kind,intent.nodeId,route);
  if(editDeck&&modalKind==='preparation')openPreparationDeck();
}
// The privacy policy's public address, linked from the rules now that https://mythseal.com/privacy.html
// is live (v0.5.2 privacy-only deploy, 2026-12-01). An https link opens Safari in the app.
const PRIVACY_URL='https://mythseal.com/privacy.html';
/** The rules dialog: 弈道, and since T1 its second module 詞彙 (docs/TUTORIAL-T1.md §3). Opened
 * at a term (the header resources), it opens on 詞彙 at that term, under its own heading. */
function rulesModal({term=null}={}) {
  const battle=screen==='battle',open=!battle&&GLOSSARY_IDS.includes(term)?term:null;
  const [eyebrow,title]=open?['WORDS ON THE ROAD','識其名，知其用。']:['THE ART OF THE DUEL','入局，先知取捨。'];
  const [action,label]=battle?['close-modal','明白，返回對局']:open?['close-modal','明白了']:['rules-start','知其道，入其局'];
  // 弈道 always opens on its own first page, even if the dialog was last left on 詞彙.
  if(!open)viewport.forget('modal-rules');
  modal(`<div class="eyebrow">${eyebrow}</div><h2>${title}</h2><p class="rules-hero"><span class="rules-hero-copy">每局 12 生命、12 仙丹。從八張牌中隨機抽四張，最多交手四回合。牌用過就不能再出，仙丹也要留給後面。</span><span class="rules-hero-frame"><img class="rules-hero-art" src="assets/derived/display/scenes/key-art.webp" alt="" width="1120" height="752" decoding="async"><span class="rules-hero-scrim" aria-hidden="true"></span><span class="rules-hero-seal" aria-hidden="true"></span></span></p>
    <div class="rules-grid"><div class="rule"><div class="rule-vignette"><img src="assets/derived/display/rules/cangfeng.webp" alt="" width="640" height="430" decoding="async"></div><div class="rule-copy"><span class="rule-number">01 / 藏鋒</span><h3>力量 ×（1 ＋ 仙丹）</h3><p>加丹提高攻擊，不直接提高傷害。零丹亦有基礎攻擊，可以試探、留力，甚至以技能取勝。</p></div></div>
    <div class="rule"><div class="rule-vignette"><img src="assets/derived/display/rules/juesheng.webp" alt="" width="640" height="430" decoding="async"></div><div class="rule-copy"><span class="rule-number">02 / 決勝</span><h3>高攻得勝，按傷扣血</h3><p>攻擊相同時，低星卡勝；星數亦相同，先手勝。生命歸零即結束，四回合後剩餘生命較高者勝。</p></div></div>
    <div class="rule"><div class="rule-vignette"><img src="assets/derived/display/rules/gongming.webp" alt="" width="640" height="430" decoding="async"></div><div class="rule-copy"><span class="rule-number">03 / 共鳴</span><h3>同族同行，天賦甦醒</h3><p>抽出的四張牌中，至少兩張不同角色同族，便啟動該族加成。已出過的卡仍計入共鳴。</p></div></div>
    <div class="rule"><div class="rule-vignette"><img src="assets/derived/display/rules/poju.webp" alt="" width="640" height="430" decoding="async"></div><div class="rule-copy"><span class="rule-number">04 / 破局</span><h3>明牌暗丹，交替先後</h3><p>先手先亮卡，仙丹一直保密。雙方輪換先手。怒擊另付 3 丹，贏得該回合時傷害 +2。</p></div></div></div>
    <div class="rules-note">第一回合：四張牌總星數較高的一方先手，相同則隨機。<br>攻擊預估只包含己方效果；對手的封鎖、減力、減攻可能改變結果。</div>
    ${glossaryMarkup({open})}${PRIVACY_URL?`<p class="rules-privacy"><a href="${PRIVACY_URL}">私隱政策 · Privacy</a></p>`:''}<div class="modal-actions"><button class="primary" data-action="${action}">${label} <span>↗</span></button></div>`,'rules-dialog',true,'rules');
  // After modal()'s own focusDialogStart frame: open the page that holds the term and focus it.
  if(open)requestAnimationFrame(()=>viewport.revealElement(overlay.querySelector(`[data-glossary-term="${open}"]`),{focus:true}));
}
function detailModal(id, side='player') {
  const c=screen==='battle'?getBattleCard(match,side,id):getCard(id), f=faction(c);
  const inCodex=screen==='collection',collected=isCharacterCollected(profile,id),held=profile.inventory[id]>0;
  const printId=screen==='battle'?(side==='player'?encounter?.cardPrints?.[id]:undefined):inCodex&&collectionSet==='wx01'?WX01_PRINTINGS.find(print=>print.cardId===id&&print.treatment==='base')?.id:undefined;
  if(inCodex)codexDetailId=id;
  const action=held?(inCodex?'bag-card':'upgrade'):'market',label=held?(inCodex?'展開我的藏卡 →':'修練此卡 →'):'前往市集尋訪 →';
  modal(`${inCodex&&!collected?'<p class="codex-detail-note">未入藏 · 墨影待現<br>可先翻閱人物與弈道，取得卡牌後便會亮起彩繪。</p>':''}<div class="eyebrow">THE ARCHIVE · ${f.name}</div><div class="detail-layout">${cardMarkup(c,{printId})}<div><div class="eyebrow" style="font-size:8px">${c.title}</div><h2>${c.name}</h2><p class="detail-rank" style="color:var(--gold);font-size:11px;margin:5px 0">${c.stars} 星 · 力量 ${c.power} · 傷害 ${c.damage}${screen==='battle'&&match.mode==='expedition'?` · 出戰 Lv.${c.level}`:''}</p><p class="detail-source">${safe(c.source||'山海原創')} · ${RARITIES[CARD_RARITIES[c.id]].name}${screen==='battle'?'':held?` · 已入藏 ${profile.inventory[c.id]} 張`:collected?' · 商旅保管中':' · 尚未入藏'}</p><p class="detail-lore">${c.lore}</p><div class="detail-ability"><b>${c.ability.label}</b><p>${c.ability.description}</p></div><div class="detail-ability"><b>${f.bonus.label}</b><p>${f.bonus.description}本局抽出兩位同族角色即可啟動。</p></div></div></div>${screen==='battle'?'':`<div class="modal-actions"><button class="secondary" data-action="${action}" data-id="${c.id}">${label}</button></div>`}`,inCodex?`codex-detail${collected?'':' is-uncollected'}`:'',true,inCodex?'codex-detail':null);
}

function preferredInstance(reference){
  const exact=profile.instances.find(i=>i.uid===reference);if(exact)return exact;
  const active=getActiveDeck(profile);
  return active?.instanceIds.map(uid=>getInstance(profile,uid)).find(i=>i.cardId===reference)||getPreferredInstance(profile,reference);
}
function showInstance(reference){
  try{
    const item=preferredInstance(reference);if(!item)throw Error('這張卡暫時不在行囊。');
    // Same profile object for the painted cost and the captured request.
    passportQuote=previewCommand(profile,{type:'care.upgrade',uid:item.uid});
    modal(instanceMarkup(profile,item.uid,cardMarkup),'instance-modal',true,'instance');
  }
  catch(error){passportQuote=null;toast(error.message);}
}
/** care.upgrade through local-commands.mjs: one locked write of effects plus receipt. */
async function runUpgrade(uid){
  if(economyBusy)return;
  const quote=passportQuote;
  if(quote?.selectedUids?.[0]===uid&&!quote.request)return toast(quote.blockers[0]?.message||COMMAND_MESSAGES.invalid);
  if(quote?.request?.intent.uid!==uid){
    try{syncProfile(loadProfile());}catch(error){return toast(error.message);}
    showInstance(uid);return toast(COMMAND_MESSAGES.stale);
  }
  const lock=profileLock();
  if(!lock)return toast(COMMAND_MESSAGES['no-lock']);
  const view=modalProfile;
  let viewError=null;
  const guardedLock=callback=>lock(()=>{
    try{assertProfileView(loadProfile(),view);}
    catch(error){viewError=error;throw error;}
    return callback();
  });
  economyBusy=true;
  const button=overlay.querySelector('[data-action="instance-upgrade"]');
  if(button){button.disabled=true;button.setAttribute('aria-busy','true');}
  try{
    let result=await commitCommand(quote.request,{store:profileStore,lock:guardedLock});
    if(viewError)throw viewError;
    if(result.status==='unknown'){
      toast(result.message);
      // One lookup of the same request; never resubmit or mint a new ID for it.
      const lookup=await readCommandReceipt(quote.request,{store:profileStore,lock:profileLock()});
      if(lookup.status==='committed')result={status:'committed',duplicate:false,receipt:lookup.receipt,profile:loadProfile()};
      else result={...result,message:lookup.status==='not-committed'?COMMAND_MESSAGES['not-committed']:result.message};
    }
    if(result.status==='committed'){
      syncProfile(loadProfile());
      if(!result.duplicate)account.markLocalChanged();
      const follow=modalProfile===view&&viewIsActive(view);
      render();if(follow)showInstance(uid);
      toast(result.duplicate?duplicateMessage(result.receipt):COMMAND_MESSAGES.committed);playTone('select');
      return;
    }
    try{syncProfile(loadProfile());render();if(modalProfile===view&&view?.active)showInstance(uid);}catch(error){return toast(error.message);}
    toast(result.message||COMMAND_MESSAGES['write-failed']);
  }catch(error){toast(error.message||COMMAND_MESSAGES['write-failed']);}
  finally{
    economyBusy=false;
    const retry=overlay.querySelector('[data-action="instance-upgrade"][aria-busy="true"]');
    if(retry){retry.disabled=false;retry.removeAttribute('aria-busy');}
  }
}
function openBagGroup(cardId,{fromCodex=false}={}) {
  try {
    syncProfile(loadProfile());getCard(cardId);
    if(!profile.instances.some(copy=>copy.cardId===cardId))return toast('這位角色暫時不在行囊。');
    if(fromCodex){
      const scroll=modalOrigin?.scroll??window.scrollY;closeModal();screenScroll.set(viewKey(),scroll);
      screen='bag';bagView.tab='cards';bagView.query='';bagView.filter='all';bagView.faction='all';bagGroupReturn=null;
    }else bagGroupReturn={scroll:window.scrollY,focus:captureFocus(app)};
    bagView.layout='groups';bagView.expandedCardId=cardId;bagView.printId='all';
    render();window.scrollTo({top:0,behavior:'instant'});app.querySelector('[data-action="bag-close-group"]')?.focus({preventScroll:true});
  }catch(error){toast(error.message);}
}
function closeBagGroup() {
  const origin=bagGroupReturn;bagView.expandedCardId=null;bagView.printId='all';bagGroupReturn=null;
  render();window.scrollTo({top:origin?.scroll||0,behavior:'instant'});
  if(origin?.focus)restoreFocus(app,origin.focus);
  if(!app.contains(document.activeElement))app.querySelector('[data-action="bag-layout"][data-id="groups"]')?.focus({preventScroll:true});
}
function inheritanceContent() {
  const view=inheritanceView;
  if(view.phase==='result')return inheritanceResultMarkup(profile,view.result,cardMarkup);
  if(view.phase==='confirm')return inheritanceConfirmMarkup(profile,view.quote,cardMarkup);
  return `${view.notice?`<p class="inheritance-notice" role="status">${safe(view.notice)}</p>`:''}${inheritanceMarkup(profile,view.targetUid,view.selectedUids,cardMarkup)}`;
}
function paintInheritance({open=false}={}) {
  if(!inheritanceView)return;
  const kind=`inheritance-${inheritanceView.phase}`;
  if(open)return modal(`<div class="inheritance-content">${inheritanceContent()}</div>`,'inheritance-modal',true,kind);
  const content=overlay.querySelector('.inheritance-content');if(!content)return;
  const focus=captureFocus(overlay),dialog=overlay.querySelector('.modal'),scroll=dialog.scrollTop,backdropScroll=overlay.firstElementChild.scrollTop;
  modalKind=kind;content.innerHTML=inheritanceContent();fitOverlay();restoreFocus(overlay,focus);
  bindModalProfile({refresh:true});
  if(!overlay.contains(document.activeElement))focusDialogStart();
  dialog.scrollTop=scroll;overlay.firstElementChild.scrollTop=backdropScroll;
}
function refreshInheritance() {
  const view=inheritanceView;if(!view||view.phase==='result')return;
  try {
    const available=new Set(getInheritanceMaterials(profile,view.targetUid).filter(row=>row.eligible).map(row=>row.instance.uid));
    let changed=view.selectedUids.some(uid=>!available.has(uid));
    if(view.quote){
      try{changed ||= previewInheritance(profile,view.targetUid,view.selectedUids).fingerprint!==view.quote.fingerprint;}
      catch{changed=true;}
    }
    if(changed){view.selectedUids=[];view.quote=null;view.phase='select';view.notice='卡牌狀態已更新，請重新選擇並確認。';announce(view.notice);}
    paintInheritance();
  } catch(error) { closeModal();toast(error.message); }
}
function openInheritance(uid) {
  if(economyBusy)return;
  try {
    const current=loadProfile();assertProfileView(current,quoteProfile(p=>instanceState(p,uid)));
    syncProfile(current);getInstance(profile,uid);
    inheritanceView={targetUid:uid,selectedUids:[],quote:null,phase:'select',notice:''};
    paintInheritance({open:true});
  } catch(error) { toast(error.message); }
}
function pickInheritance(uid) {
  if(economyBusy||inheritanceView?.phase!=='select')return;
  try {
    const target=inheritanceView.targetUid;
    const current=loadProfile();assertProfileView(current,quoteProfile(p=>[instanceState(p,target),instanceState(p,uid)]));
    syncProfile(current);refreshInheritance();
    const view=inheritanceView;if(!view)return;
    const material=getInheritanceMaterials(profile,view.targetUid).find(row=>row.instance.uid===uid);
    if(!material?.eligible)return toast(material?.reason||'這張卡暫時不能用作傳承。');
    view.selectedUids=view.selectedUids.includes(uid)?view.selectedUids.filter(id=>id!==uid):[...view.selectedUids,uid];
    view.notice='';view.quote=null;paintInheritance();playTone('select');
  } catch(error) { toast(error.message); }
}
function reviewInheritance() {
  if(economyBusy||inheritanceView?.phase!=='select')return;
  try {
    const ids=[inheritanceView.targetUid,...inheritanceView.selectedUids];
    const current=loadProfile();assertProfileView(current,quoteProfile(p=>ids.map(uid=>instanceState(p,uid))));
    syncProfile(current);
    const view=inheritanceView;view.quote=previewInheritance(profile,view.targetUid,view.selectedUids);
    view.phase='confirm';paintInheritance({open:true});
  } catch(error) { refreshInheritance();toast(error.message); }
}
async function confirmInheritance() {
  const view=inheritanceView;
  if(economyBusy||view?.phase!=='confirm'||!view.quote)return;
  if(!navigator.locks)return toast('請用支援安全儲存的新版瀏覽器進行傳承；卡牌未有消耗。');
  economyBusy=true;
  const button=overlay.querySelector('[data-action="inherit-confirm"]');
  if(button){button.disabled=true;button.setAttribute('aria-busy','true');}
  const quote=view.quote;
  const confirmation={view:modalProfile,message:'傳承已取消，卡牌未有消耗。'};
  try {
    const result=await transact(current=>{
      if(inheritanceView!==view||view.phase!=='confirm'||view.quote!==quote)throw Error('傳承已取消，卡牌未有消耗。');
      return inheritInstances(current,quote);
    },result=>{
      view.phase='result';view.result=result;view.quote=null;
      const consumed=new Set(quote.materialUids);
      bagView.draftInstanceIds=bagView.draftInstanceIds.filter(uid=>!consumed.has(uid));
      if(consumed.has(trainingId))trainingId=view.targetUid;
    },confirmation);
    render();if(viewIsActive(confirmation)&&inheritanceView===view)paintInheritance({open:true});playTone('recovery');
    announce(`同名傳承完成，獲得 ${result.gainedXP} EXP，主卡 Lv.${result.afterLevel}。`);
  } catch(error) {
    try{syncProfile(loadProfile());refreshInheritance();render();}catch{}
    toast(error.message||'未能儲存，卡牌未有消耗。');
  } finally {
    economyBusy=false;
    const retry=overlay.querySelector('[data-action="inherit-confirm"]');
    if(retry){retry.disabled=false;retry.removeAttribute('aria-busy');}
  }
}
function loadBagDeck(id){
  const slot=profile.deckSlots.find(s=>s.id===id)||getActiveDeck(profile);
  if(slot){deckDraftProfile=profileView();deckDraftReady=true;bagView.editingSlotId=slot.id;bagView.draftInstanceIds=[...slot.instanceIds];bagView.deckName=slot.name;}
}
function sellInstanceModal(uid){
  try{
    const item=getInstance(profile,uid), sale=getInstanceSale(profile,uid), card=getCard(item.cardId);
    if(sale.reason)return toast(sale.reason);
    modal(`<div class="eyebrow">PASS ON A STORY</div><h2>讓這張卡，暫別行囊？</h2><p><b>${card.name}</b> · ${safe(printLabel(card,{printId:item.printId}))} · Lv.${item.level} · ${item.xp} EXP<br>卡牌編號 <span class="instance-serial">#${safe(item.uid)}</span></p><p>商旅出價 <b>${sale.sellPrice} 金幣</b>。這張卡的等級、歷練及出戰紀錄會保留；之後可付 ${sale.buybackPrice} 金幣原卡回購。</p><div class="modal-actions"><button class="secondary" data-action="close-modal">留在行囊</button><button class="primary" data-action="confirm-instance-sell" data-id="${safe(uid)}">出售這張卡 →</button></div>`);
  }catch(error){toast(error.message);}
}
function cardExperienceMarkup(){
  const changes=lastReward?.cardXP||[];
  if(!changes.length)return '';
  return `<div class="card-xp-results"><h3>同行者的歷練</h3>${changes.map(change=>`<div><span>${isMistGate()?`<button type="button" class="text-button result-card-link" data-action="result-card" data-id="${safe(change.uid)}" aria-label="查看${safe(getCard(change.cardId).name)}的同行記，編號 ${safe(change.uid)}">${getCard(change.cardId).name} <span aria-hidden="true">↗</span></button>`:getCard(change.cardId).name} <small>#${safe(change.uid)}</small></span><b>${change.afterLevel>change.beforeLevel?`Lv.${change.beforeLevel} → ${change.afterLevel} ✧`:`Lv.${change.afterLevel}`} <em>+${change.gainedXP} EXP</em></b></div>`).join('')}<p>歷練只記在今場真正出戰的那張卡。修練能力在遊歷生效。</p></div>`;
}
function resultCardModal(uid) {
  if(!recorded||match?.status!=='finished'||!lastReward?.cardXP?.some(change=>change.uid===uid))return;
  experienceReturn=captureModalReturn();
  modal(`${instanceMarkup(profile,uid,cardMarkup,{readOnly:true})}<div class="modal-actions"><button class="primary" data-action="return-result">返回此局結果 →</button></div>`,'instance-modal',true,'result-card');
}

function opponentDeck(node) {
  if(node?.opponentDeck&&validateDeck(node.opponentDeck).valid)return [...node.opponentDeck];
  for(let n=0;n<60;n++){
    const pool=[...LEGACY_CARDS];
    for(let i=pool.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[pool[i],pool[j]]=[pool[j],pool[i]];}
    const ids=pool.slice(0,8).map(c=>c.id);if(validateDeck(ids).valid)return ids;
  }
  return [...defaultDeckIds];
}
/** Every AI commitment goes through here: the battle's disclosed style is its only option. */
const aiChoose=(revealedCardId=null)=>chooseAIMove(match,Math.random,revealedCardId,aiOptions(guardian));
function prepareRound() {
  selected=match.player.hand.find(id=>!match.player.used.includes(id));pills=0;fury=false;busy=false;revealPending=false;
  lastRoundPresentation=null;
  // The AI commits before any human choice on its opening turn.
  aiMove=match.initiative==='opponent'?aiChoose():null;
  persistBattle();
}
/** A leading AI commits from public state before the player plans. Old or damaged
 * snapshots can lack that commitment: create it now, never from the player's draft. */
function ensureLeadingCommitment() {
  if(revealPending||match?.status!=='playing'||match.initiative!=='opponent')return false;
  try{if(permittedAnnouncement(match,aiMove,{revealPending}))return false;}catch{}
  aiMove=aiChoose();persistBattle();return true;
}
async function startMatch(kind='practice',nodeId=null,route='owned') {
  if(economyBusy)return;
  if(loadProfile().pending)return pendingModal();
  if(loadProfile().expansion.fireMountain.run)return openActivity();
  economyBusy=true;
  try{
    const node=NODES.find(n=>n.id===nodeId);
    const result=await transact(p=>{
      const started=beginBattle(p,{kind,nodeId,route});
      const nextMatch=createMatch(started.battleOptions||{deckIds:p.deck,opponentDeckIds:opponentDeck(node),mode:kind,playerLevels:getDeckLevels(p),opponentLevels:Object.fromEntries(CARDS.map(c=>[c.id,kind==='expedition'?Math.min(3,node.level):1])),opponentName:node?.enemyName||'山海弈者'});
      return {...started,nextMatch};
    },null,quoteProfile(route==='loaner'?()=>null:battleSelection));
    enterStartedBattle(result);
  }catch(error){toast(error.message);}
  finally{economyBusy=false;}
}
function pendingModal(){
  const current=loadProfile();
  if(current.expansion.fireMountain.run&&!current.pending)return openActivity();
  const expected=current.pending?.id||'';
  modal(`<div class="eyebrow">A DUEL AWAITS</div><h2>還有一局，等你落子。</h2><p>已保留上次對局。繼續旅程，或放棄這局再出發；放棄不會獲得對局獎勵。</p><div class="modal-actions"><button class="secondary" data-action="discard-pending" data-encounter="${expected}">放棄未完對局</button><button class="primary" data-action="resume">繼續對局 →</button></div>`);
}
async function resumeBattle(){
  const p=loadProfile(), saved=read(BATTLE_KEY,null);
  if(!p.pending){syncProfile(p);if(p.expansion.fireMountain.run)return openActivity();closeModal();render();return toast('這局已結束，旅程已更新。');}
  try{
    if(saved?.encounter?.id!==p.pending.id&&p.pending.battleSeed!==undefined){
      syncProfile(p);enterStartedBattle({encounter:p.pending,nextMatch:createMatch(getPendingBattleOptions(p))});return;
    }
    if(saved?.encounter?.id!==p.pending.id||!saved.match?.player?.hand||!Array.isArray(saved.match.history))throw Error('對局記錄不完整，請放棄這局後重新出發。');
    for(const side of ['player','opponent']){
      const who=saved.match[side];
      if(!Array.isArray(who.hand)||who.hand.length!==4||!Array.isArray(who.used)||who.hand.some(id=>!CARDS.some(c=>c.id===id)))throw Error('對局記錄不完整，請重新出發。');
    }
    syncProfile(p);match=saved.match;encounter=p.pending;selected=saved.selected;pills=saved.pills||0;fury=!!saved.fury;aiMove=saved.aiMove;revealPending=!!saved.revealPending;recorded=false;lastReward=null;busy=revealPending;
    // The style this battle started with; a snapshot from before O1 names none and plays today's AI.
    guardian=styleById(saved.guardian);
    if(encounter.kind==='expedition')selectedNode=encounter.nodeId;
    const originScreen=screen;
    closeModal({silent:true});screen='battle';queueNavMotion(originScreen,'battle');lastRoundPresentation=null;battleEntering=false;
    if(match.status==='finished'){await recordFinishedMatch();render();return matchEndModal();}
    if(!revealPending&&(!match.player.hand.includes(selected)||match.player.used.includes(selected)))selected=match.player.hand.find(id=>!match.player.used.includes(id));
    ensureLeadingCommitment();startCoach();
    render();playTone('portal');if(revealPending)resultModal();announce('已返回未完對局。');
  }catch(error){pendingModal();toast(error.message);}
}
function requestNavigation(destination) {
  if(NATIVE_SHELL&&destination==='account')return;
  if(screen==='battle'&&match?.status==='playing'){
    modal(`<div class="eyebrow">LEAVE THE DUEL</div><h2>暫別此局？</h2><p>可以保留對局稍後繼續，或放棄本局。放棄不會獲得獎勵；牌組與修練進度會保留。</p><div class="modal-actions"><button class="secondary" data-action="navigate-confirm" data-id="${destination}">保留並離開</button><button class="primary" data-action="abandon-navigate" data-id="${destination}" data-encounter="${encounter.id}">放棄此局</button></div>`);
  }else navigate(destination);
}
function navigate(destination) {
  // 旅程閣 does not exist in a store build: no screen, no account lookup, whoever asks.
  if(NATIVE_SHELL&&destination==='account')return;
  if(destination==='daily'){closeModal({silent:true});questsModal('daily');return;}
  const originScreen=screen,originTab=currentCardsTab(),originScroll=modalOrigin?.scroll??window.scrollY;
  closeModal({silent:true});screenScroll.set(viewKey(),originScroll);
  if(destination==='account'&&originScreen!=='account')accountReturn=originScreen==='battle'?'home':originScreen;
  screen=destination==='classics'?'collection':destination;
  if(destination==='classics'){collectionSet='classics';sourceFilter='all';filter='all';codexStatus='all';}
  preparation=null;preparationReturn=null;
  if(screen==='bag'&&bagView.tab==='decks'&&!deckDraftReady)loadBagDeck(profile.activeDeckId);
  const motion=queueNavMotion(originScreen,screen,{fromCardsTab:originTab,toCardsTab:currentCardsTab()});
  if(motion.kind==='lateral')playTone('navStep',{direction:motion.direction});
  else if(motion.kind==='subtab')playTone('navTab',{direction:motion.direction});
  else if(motion.kind==='portal-out')playTone('navStep',{direction:'back'});
  render();window.scrollTo({top:screenScroll.get(viewKey())||0,behavior:'instant'});
  if(screen==='account') account.init();
  else if(screen==='market') askTradingPost();
}
function viewKey(){return screen==='bag'?`bag-${bagView.tab}${bagView.tab==='cards'?`-${bagView.expandedCardId||bagView.layout}`:''}`:screen;}
// Back model (docs/NAVIGATION.md, "Back model"). The layers are read from the existing return
// state; Back calls the function each layer's own close control already calls, so it never
// settles, pays or writes. State-only history entries: the URL never changes.
// True only while recordFinishedMatch saves a finished match's settlement. `busy` is not
// that signal: a resumed finished match keeps it set after a failed save.
let settling=false;
function navView() {
  const open=overlay.firstElementChild,chained=open&&['result-card','experience-settings'].includes(modalKind)&&['round-result','match-result','preparation'].includes(experienceReturn?.kind);
  return {screen,accountReturn,battle:screen!=='battle'?null:settling?'settling':match?.status||null,coach:tableCoach()?'table':dialogCoach()?'dialog':null,
    bagGroup:bagView.tab==='cards'&&Boolean(bagView.expandedCardId),preparationDeck:preparationReturn&&preparation?{screen:preparationReturn.screen}:null,
    modal:open?{kind:modalKind,dismissible:open.dataset.dismissible==='true'}:null,
    modalReturn:chained?{kind:experienceReturn.kind,dismissible:experienceReturn.kind==='preparation'}:null};
}
function navBack() {
  const decision=backDecision(navView());
  if(decision.action===BACK.DISMISS_MODAL)dismissModal();
  else if(decision.action===BACK.CLOSE_GROUP)closeBagGroup();
  else if(decision.action===BACK.RETURN_PREPARATION)returnToPreparation();
  else if(decision.action===BACK.ACCOUNT_BACK)navigate(accountReturn);
  else if(decision.action===BACK.BATTLE_MENU)requestNavigation('home');
  else if(decision.action===BACK.HOME)navigate('home');
  else if(decision.action===BACK.DISMISS_COACH)endCoach('skipped');
  // BACK.HOLD: a result (or a commit being saved) stays on screen; the guard entry is re-armed.
  return decision;
}
// Pushes only on a user turn with transient activation: Chrome's history-manipulation
// intervention lets Back skip entries a page adds without one.
const nav=createNavHistory({history,depth:()=>navLayers(navView()).length,signature:()=>navSignature(navView()),back:navBack,
  canPush:()=>{try{return navigator.userActivation?navigator.userActivation.isActive:true;}catch{return true;}}});
function switchCardsTab(tab) {
  const originScreen=screen,originTab=currentCardsTab();
  screenScroll.set(viewKey(),window.scrollY);
  if(tab==='codex')screen='collection';
  else{screen='bag';bagView.tab=tab==='decks'?'decks':'cards';if(bagView.tab==='decks'&&!deckDraftReady)loadBagDeck(profile.activeDeckId);}
  const motion=queueNavMotion(originScreen,screen,{fromCardsTab:originTab,toCardsTab:currentCardsTab()});
  if(motion.kind==='subtab')playTone('navTab',{direction:motion.direction});
  render();window.scrollTo({top:screenScroll.get(viewKey())||0,behavior:'instant'});
}
function updateMovePanel() {
  const panel=app.querySelector('.move-panel');
  if(panel){const focus=captureFocus(panel);panel.outerHTML=movePanel();fitAttackFormula();restoreFocus(app.querySelector('.move-panel'),focus);}
  updateResourcePreview();
}
async function commitMove() {
  if(busy||economyBusy||!match||match.status!=='playing')return;busy=true;
  try{
    if(loadProfile().pending?.id!==encounter.id)throw Error('這場對局已在另一頁結束，請返回山海。');
    const playerMove={cardId:selected,pills,fury};
    // The responding AI sees only the revealed card, never the hidden bid. A
    // leading AI committed in prepareRound; it never sees the player's card.
    if(match.initiative==='player')aiMove=aiChoose(selected);
    else if(ensureLeadingCommitment()){busy=false;render();return toast('對手剛亮出本輪戰卡，請確認後再落子。');}
    const before={player:{hp:match.player.hp,pills:match.player.pills},opponent:{hp:match.opponent.hp,pills:match.opponent.pills}};
    // resolveRound advances round/initiative; the old move must not outlive it.
    match=resolveRound(match,playerMove,aiMove);aiMove=null;revealPending=true;coachEvent('commit','',{paint:false,move:playerMove});
    lastRoundPresentation=createRoundPresentation(before,match);
    persistBattle();playTone('commit');
    sanctuaryStage?.onBattleCommit({playerCost:match.lastResult.player.cost,opponentCost:match.lastResult.opponent.cost,playerFury:match.lastResult.player.fury,opponentFury:match.lastResult.opponent.fury,root:app});
    // The inert table behind the reveal switches to the lastResult view at once.
    // Commit leaves with the planning table, so focus moves to the reveal table's
    // own action first; the dialog records that as its origin instead of <body>.
    const hadFocus=app.contains(document.activeElement);
    await recordFinishedMatch();render();
    if(hadFocus)app.querySelector('[data-action="show-result"]')?.focus({preventScroll:true});
    resultModal({animate:true});
  }catch(error){busy=false;toast(error.message);}
}
async function recordFinishedMatch() {
  if(match.status!=='finished'||recorded)return;
  const settledId=encounter.id;
  settling=true;
  try{
    const result=await transact(p=>finishBattle(p,{encounterId:settledId,winner:match.winner,playedCardIds:match.player.used,finalResources:{hp:match.player.hp,pills:match.player.pills}}),()=>clearBattleSnapshot(settledId));
    lastReward=result.reward;recorded=true;
    saves.battleFinished(match.winner);
  }finally{settling=false;}
}
function resultModal({animate=false}={}) {
  const r=match.lastResult, won=r.winner==='player';
  const tie=r.tieReason==='stars'?'攻擊相同，低星卡獲勝。':r.tieReason==='initiative'?'攻擊、星數相同，先手獲勝。':'';
  const effectList=side=>r.notes[side].map(n=>`<p>· ${safe(n)}</p>`).join('');
  const mist=isMistGate();
  const presentation=lastRoundPresentation||createRoundPresentation(null,match);
  modal(`${mist?mistGateRevealMarkup({round:r.round}):`<div class="eyebrow">ROUND ${r.round} · THE CARDS ARE REVEALED</div>`}<h2>${won?'此局，你勝。':'此局，暫退。'}</h2>
    <p class="battle-reveal-status" data-reveal-status>雙方落子，準備揭曉。</p>${revealPairMarkup(createRevealView(match))}
    ${battleClashMarkup({playerCard:r.player.card,opponentCard:r.opponent.card,playerAttack:r.player.attack,opponentAttack:r.opponent.attack,playerPills:r.player.pills,opponentPills:r.opponent.pills,playerFury:r.player.fury,opponentFury:r.opponent.fury,winner:r.winner,damage:r.damage,tieReason:r.tieReason,cardMarkup:(card,{side}={})=>cardMarkup(card,{printId:side==='player'?encounter?.cardPrints?.[card.id]:undefined})})}
    <div class="battle-resource-results" aria-label="本回合生命與仙丹">${['player','opponent'].map(side=>battleResourcesMarkup({side,hp:match[side].hp,pills:match[side].pills,compact:true,label:side==='player'?'你':'對手'})).join('')}</div>
    <div class="resolution">${tie}${won?'對手':'你'}受到 <strong>${r.damage}</strong> 點傷害。<br>當前生命：你 <strong>${match.player.hp}</strong> · 對手 <strong>${match.opponent.hp}</strong>　｜　剩餘仙丹：你 ${match.player.pills} · 對手 ${match.opponent.pills}</div>
    <div class="result-effects"><div><h4>你的技能與共鳴</h4>${effectList('player')}</div><div><h4>對手的技能與共鳴</h4>${effectList('opponent')}</div></div>
    <div class="battle-reveal-footer"><div class="modal-actions"><button class="primary" data-action="next-round">${match.status==='finished'?'查看對局結果':'繼續 · 下一回合'} <span>→</span></button></div><div class="mist-reveal-controls battle-reveal-controls">${revealTeachingMarkup()}<button class="text-button" data-action="skip-reveal">直接看結果</button><button class="text-button" data-action="experience-settings">聲息與節奏</button></div></div>`,`result-modal battle-reveal${mist?' mist-reveal':''}`,false,'round-result',dialog=>experience.reveal(dialog,{animate:Boolean(animate&&presentation?.canAnimate),battle:true,onPhase:(phase,element)=>{
    paintRoundResources(element,presentation,phase);
    if(phase==='impact')sanctuaryStage?.onBattleImpact({winner:r.winner,damage:r.damage,fury:r[r.winner].fury,factionColor:FACTIONS[r.cards[r.winner].faction]?.color||'#f0ca78',dialog:element});
    if(phase==='complete'&&coach?.step==='reveal')nav.queue();
    if(phase==='recovery'&&presentation&&['player','opponent'].some(side=>presentation[side].hpRecovered>0||presentation[side].pillsRecovered>0))playTone('recovery');
  }}));
  announce(`第 ${r.round} 回合，${won?'你':'對手'}獲勝，造成 ${r.damage} 點傷害。`);
}
function matchEndModal({celebrate=false,returning=false}={}) {
  // D3: a new result opens on 勝負已定 (the outcome and its advice), even after a loss and
  // whichever page the last result was left on; a return from a card or settings keeps its page.
  if(!returning)viewport.forget('modal-match-result');
  const win=match.winner==='player', draw=match.winner==='draw';
  const next=nextEncounterIntent();
  const activity=encounter?.kind==='activity', run=profile.expansion.fireMountain.run;
  const nextLabel=activity?(run?.phase==='supply'?'前往山間補給':'再入火焰山'):encounter?.kind==='expedition'?(next.nodeId!==encounter.nodeId?'前往下一境':win?'重遊此境':'再戰此境'):'再弈一局';
  if(celebrate)playTone(draw?'draw':win?'win':'lose');
  modal(`<div class="eyebrow">THE DUEL IS COMPLETE</div><div class="match-symbol">${draw?'和':win?'勝':'悟'}</div><h2>${draw?'山海之間，不分高下。':win?'此局山海，盡入你手。':'一局有盡，弈道無窮。'}</h2><p>${draw?'棋逢對手，何妨再弈。':win?'藏鋒有時，出手有度。這一場，是你的傳說。':guardian?'十二丹撐四回合，莫一次押盡。下一次，換你掌握勝負。':'記住對手的出丹節奏，下一次，換你掌握勝負。'}</p><div class="match-score"><div><span>你的生命</span><br><strong>${match.player.hp}</strong></div><span>—</span><div><span>對手生命</span><br><strong>${match.opponent.hp}</strong></div></div>${lastReward?`<div class="earned-rewards"><span>${lastReward.firstClear?'首次踏破 · ':''}${lastReward.dailyCache?'今日秘藏 · ':''}旅程已儲存</span><p>${rewardText(lastReward)}</p>${cardExperienceMarkup()}</div>`:''}${historyMarkup()}${activity?activityResultMarkup():storyResultMarkup()}${isMistGate()?mistGateResultMarkup({outcome:match.winner,firstClear:!!lastReward?.firstClear,nextName:NODES.find(n=>n.id===next.nodeId)?.name||''}):''}<div class="modal-actions match-next">${activity?'':'<button class="secondary" data-action="result-deck">調整牌組</button>'}<button class="primary" data-action="next-encounter">${nextLabel} <span>↗</span></button></div><div class="match-return"><button class="text-button" data-action="end-home">返回洞府</button><button class="text-button" data-action="${encounter?.kind==='expedition'?'world':'arena'}">${encounter?.kind==='expedition'?'查看山海圖':'返回對弈'}</button>${profile.expansion.grants.length||profile.expansion.tickets?'<button class="text-button" data-action="expansion-rewards">旅途獎勵架 →</button>':''}${isMistGate()?'<button class="text-button" data-action="experience-settings">聲息與節奏</button>':''}</div>`,`result-modal${isMistGate()?' mist-complete':''}`,false,'match-result');
}
function activityResultMarkup() {
  const result=lastReward?.activity,run=profile.expansion.fireMountain.run;
  if(!result)return '';
  const loot=result.loot, print=loot?.printId?WX01_PRINTINGS.find(item=>item.id===loot.printId):null;
  const extra=print?`${safe(getCard(print.cardId).name)}本畫已送到獎勵架${loot.forced?' · 二十勝之約':''}`:loot?.kind==='dust'?'額外靈砂 +2':loot?.kind==='coins'?'額外金幣 +30':'';
  return `<section class="story-result activity-result"><div class="eyebrow">火焰山 · 第 ${result.stage+1} 戰</div><h3>${result.complete?'三重火盡，借得一陣風。':run?'先歇一息，再接下一戰。':'山路仍在，稍後再來。'}</h3><p>${extra||'已贏得的獎勵會保留。'}${run?`<br>歇息後：生命 ${run.hp} · 仙丹 ${run.pills}，下一步選一項補給。`:''}${result.complete?'<br>首通牛魔王本畫與每週秘匣券，可到獎勵架查看。':''}</p></section>`;
}
function historyMarkup() {
  return `<div class="round-history">${match.history.map(r=>`<div class="history-row"><span>第 ${r.round} 局</span><span>${r.player.card.name} ${r.player.attack} : ${r.opponent.attack} ${r.opponent.card.name}</span><strong>${r.winner==='player'?'你':'對手'}勝 · ${r.damage} 傷</strong></div>`).join('')}</div>`;
}

function roundHoldMarkup(){
  const view=createRevealView(match);
  return battleTableMarkup(view,battleTableOptions(view,`<div class="battle-reveal-actions"><p>${match.status==='finished'?'此局已定，來路可期。':'雙方落子，勝負揭曉。'}</p><button class="primary" data-action="show-result">${match.status==='finished'?'查看對局結果':'查看本回合結果'} <span aria-hidden="true">→</span></button></div>`));
}

document.addEventListener('click', event=>{
  const button=event.target.closest('[data-action]');if(!button||button.disabled)return;
  const {action,id}=button.dataset;if(NATIVE_SHELL&&action.startsWith('account'))return;
  experience.unlockAudio().catch(()=>{});
  if(action==='activity-open'||action==='activity-route'){if(action==='activity-route')activityRoute=id==='loaner'?'loaner':'owned';return openActivity(action==='activity-route');}
  if(action==='activity-start')return launchActivity({route:id});
  if(action==='activity-resume')return loadProfile().pending?resumeBattle():openActivity();
  if(action==='activity-supply')return launchActivity({supply:id,expectedRunId:button.dataset.run,expectedStage:Number(button.dataset.stage)});
  if(action==='activity-save-exit')return navigate('arena');
  if(action==='activity-abandon'){
    const run=loadProfile().expansion.fireMountain.run;if(!run)return openActivity();
    return modal(`<div class="eyebrow">火焰山 · 暫別山路</div><h2>結束這次三連戰？</h2><p>已贏得的獎勵會保留。這段未完成的山路會結束，下次由第一戰重新出發。</p><div class="modal-actions"><button class="secondary" data-action="activity-resume">繼續旅程</button><button class="primary" data-action="activity-abandon-confirm" data-id="${safe(run.id)}" data-encounter="${safe(loadProfile().pending?.id||'')}">結束這次旅程</button></div>`,'',true,'activity-abandon');
  }
  if(action==='activity-abandon-confirm')return economy(p=>abandonActivity(p,{expectedRunId:id}),'已放下此程，所得獎勵已保留。',()=>{match=null;encounter=null;navigate('arena');},()=>clearBattleSnapshot(button.dataset.encounter));
  if(action==='expansion-rewards')return openExpansionRewards();
  if(action==='expansion-claim')return claimJourneyGrant(id);
  if(action==='expansion-claim-print')return economy(p=>claimExpansionGrant(p,{id:button.dataset.grant,printId:id}),'',()=>showPackReceipt(),null,quoteProfile(p=>p.expansion.grants.find(grant=>grant.id===button.dataset.grant)||null));
  if(action==='ticket-open'){
    if(loadProfile().wx01.receipt)return showPackReceipt(true);
    return economy(p=>openWX01Ticket(p),'',()=>showPackReceipt());
  }
  if(action==='pack-resume')return showPackReceipt(true);
  if(action==='pack-open')return packOpening?.open();
  if(action==='box-next')return packOpening?.nextPack();
  if(action==='pack-card-reveal')return packOpening?.reveal(Number(button.dataset.index));
  if(action==='pack-skip'||action==='pack-show-all')return packOpening?.finish({focus:true});
  if(action==='pack-ack')return economy(p=>acknowledgeWX01Receipt(p,id),'',()=>closeModal(),null,quoteProfile(p=>p.wx01.receipt));
  if(action==='buy-box'){
    if(loadProfile().wx01.receipt)return showPackReceipt(true);
    const packs=Number(button.dataset.packs);
    return economy(p=>buyWX01Box(p,{packs}),'',()=>showPackReceipt());
  }
  if(action==='wx01-odds')return modal(wx01OddsMarkup(loadProfile()),'',true,'wx01-odds');
  if(action==='wx01-redeem'||action==='wx01-redeem-tab')return showWX01Choice({treatment:id||'aa'});
  if(action==='wx01-story-choice')return showWX01Choice({story:true});
  if(action==='redeem-print')return economy(p=>redeemWX01Print(p,id),'',()=>showPackReceipt(),null,quoteProfile(p=>p.wx01.seals));
  if(action==='claim-story-print')return economy(p=>claimWX01StoryPrint(p,id),'',()=>showPackReceipt(),null,quoteProfile(p=>p.wx01.storyClaimed));
  if(action==='set-leader')return economy(p=>setLeaderInstance(p,id||null),id?'領契已相伴洞府。':'已收起領契。',()=>closeModal(),null,quoteProfile(p=>({target:instanceIdentity(instanceState(p,id||p.wx01.leaderInstanceId)),leader:p.wx01.leaderInstanceId})));
  if(action==='experience-settings')return experienceSettingsModal();
  if(action==='skip-reveal')return experience.finishReveal();
  if(action==='result-card')return resultCardModal(id);
  if(action==='return-result')return dismissModal();
  if(action==='account-open')return requestNavigation('account');
  if(action==='trading-post-open')return openTradingPost();
  if(action==='account-back')return navigate(accountReturn);
  if(action==='quests')return questsModal(id==='weekly'?'weekly':'daily');
  if(action==='quest-tab'){
    questTab=id==='weekly'?'weekly':'daily';refreshOverlay();
    overlay.querySelector(`[data-action="quest-tab"][data-id="${questTab}"]`)?.focus({preventScroll:true});return;
  }
  if(action==='cards-tab')return switchCardsTab(id);
  if(action==='bag'&&preparationReturn){closeModal();return switchCardsTab(bagView.tab);}
  if(action==='continue-journey'){
    if(loadProfile().pending)return resumeBattle();
    selectedNode=nextJourneyNode().id;navigate('world');return prepareEncounter('expedition',selectedNode);
  }
  if(action==='story-unlock'){
    selectedNode='mist-gate';navigate('world');return prepareEncounter('expedition',selectedNode);
  }
  if(action==='lobby-deck'){navigate('bag');return switchCardsTab('decks');}
  if(action==='world-deck'){
    if(!isNodeUnlocked(profile,selectedNode)){navigate('bag');return switchCardsTab('decks');}
    prepareEncounter('expedition',selectedNode);if(modalKind==='preparation')openPreparationDeck();return;
  }
  if(action==='prep-deck')return openPreparationDeck();
  if(action==='return-prep')return returnToPreparation();
  if(action==='confirm-start'){if(preparation)return startMatch(preparation.kind,preparation.nodeId,preparation.route);return;}
  if(action==='next-encounter')return prepareNextEncounter();
  if(action==='result-deck')return prepareNextEncounter({editDeck:true});
  if(action==='battle-menu')return requestNavigation('home');
  // T1.1: on a first visit, a task any battle counts toward leads to 霧隱渡口, as the rules do.
  if(action==='quest-go'){
    const latest=loadProfile(),route=questGoRoute(latest,{destination:id,field:button.dataset.field});
    if(route.kind!=='expedition')return requestNavigation(route.destination);
    if(economyBusy)return;
    syncProfile(latest);return openFirstExpedition(route.nodeId);
  }
  if(['home','collection','world','daily','market','arena','classics','bag','account'].includes(action))return requestNavigation(action);
  const accountActions = {
    'account-retry': () => account.init(),
    'account-refresh': () => account.refreshCloud(),
    'account-upload': () => account.upload().then(saved => { if (saved) backupMade(); }),
    'account-confirm-restore': () => account.setConfirmation('restore'),
    'account-confirm-restore-older': () => account.setConfirmation('restore', { version: Number(id) }),
    'account-confirm-delete': () => account.setConfirmation('delete'),
    'account-confirm-delete-account': () => account.setConfirmation('delete-account'),
    'account-cancel-confirmation': () => {account.cancelConfirmation();viewport.selectModule({key:viewKey(),moduleId:'cloud'});},
    'account-restore': () => account.restore(),
    'account-delete': () => account.deleteBackup().then(deleted => { if (deleted) backupDeleted(); }),
    'account-delete-account': async () => { await account.deleteAccount(); accountChannel?.postMessage({type:'session-changed'}); },
    'account-poll-deletion': async () => { await account.pollDeletionStatus(); },
    'account-stepup-otp': () => account.requestStepUpCode('delete'),
    'account-toggle-erase-local': () => account.setEraseLocalOnDelete(Boolean(button.checked)),
    'account-load-sessions': () => account.loadSessions(),
    'account-revoke-session': () => account.revokeSession(id),
    'account-load-shelf': () => account.loadShelf(),
    'account-shelf-restore': () => account.restoreFromShelf(id),
    'account-shelf-delete': () => account.deleteShelfItem(id),
    'account-export': async () => {
      const exported = await account.exportAccount();
      if (exported) await saveFile({ name: exported.filename, text: exported.text });
    },
    'account-change-email': () => account.changeEmail(),
    'account-dismiss-update': () => {
      if (account.dismissUpdateNotice()) {
        requestAnimationFrame(() => {
          const cloud = app.querySelector('.account-panel.cloud');
          const visible = el => el && !el.closest('[hidden],[inert]');
          const selectedTab = app.querySelector('[data-viewport-surface="account"] [data-viewport-action="module"][aria-selected="true"]');
          const signedOut = Boolean(cloud?.querySelector('.account-auth, .account-welcome'));
          const target = [
            ...(signedOut ? [] : [...(cloud?.querySelectorAll('button:not(:disabled), a[href]') || [])]),
            selectedTab,
            app.querySelector('[data-action="account-back"]'),
          ].find(visible);
          target?.focus?.({ preventScroll: true });
        });
      }
    },
    'account-reload': () => globalThis.location?.reload?.(),
    'account-logout': async () => { await account.logout(); accountChannel?.postMessage({type:'session-changed'}); },
    'account-logout-others': () => account.logout({ scope: 'others' }),
  };
  if(accountActions[action]) { Promise.resolve(accountActions[action]()).catch(error=>toast(error.message)); return; }
  if(action==='export-recovery'){
    const saved=read(RECOVERY_KEY,null);if(!saved?.snapshot)return toast('未有本機回復備份。');
    // A download on the web, the share sheet in the store app (native-shell.mjs), using compact exportText (F2).
    saveFile({name:'萬象契旅程-本機回復備份.json',text:exportText(saved.snapshot.profile)}).catch(error=>toast(error.message||'未能匯出回復備份。'));return;
  }
  if(action==='saves-open')return openSavePanel();
  if(action==='export-kept-copy'){
    // A copy a launch did not restore, from 旅程存檔: one set aside (named), or one still held in
    // place (no name). Through the share sheet, as every export in the app; the copy stays.
    const stamp=/refused-(\d{8}T\d{9}Z)/.exec(id||'')?.[1];
    Promise.resolve(mirror&&(id?mirror.readSetAside(id):mirror.read())).then(text=>{
      if(typeof text!=='string')throw Error('未能讀取這份副本；副本仍原樣保留。');
      return saveFile({name:`萬象契旅程-未能還原副本${stamp?`-${stamp}`:''}.json`,text});
    }).then(saved=>toast(saved?.via==='dialog'?'已匯出副本。':'已經分享選單送出副本；請確認檔案已存好。')).catch(error=>toast(error.message||'未能匯出副本。'));return;
  }
  if(action==='restore-recovery'){
    if(profile.pending||economyBusy)return toast('請先完成或放棄未完對局。');
    const saved=read(RECOVERY_KEY,null);if(!saved?.snapshot)return toast('未有本機回復備份。');
    // A dialog reopened while a restore is in flight keeps that restore's draft, so a press in
    // it is ignored too, not queued as a second restore that is refused after the first lands;
    // it opens held, as that restore's dialog is (holdRestore).
    if(!recoveryDraft?.restoring)recoveryDraft={snapshot:saved.snapshot,savedAt:saved.savedAt,fingerprint:fingerprintProfile(loadProfile())};
    modal(recoveryConfirmMarkup({cloud:!NATIVE_SHELL}),'',true,'recovery-restore');
    if(recoveryDraft.restoring)holdRestore('recovery-restore',true);
    return;
  }
  if(action==='confirm-restore-recovery'){
    const saved=read(RECOVERY_KEY,null),draft=recoveryDraft;
    if(draft?.restoring)return;
    if(!draft||saved?.savedAt!==draft.savedAt)return toast('回復備份已更新，請重新查看。');
    // A refusal changes nothing and leaves this dialog open, so the draft stays for a press
    // again: after a fence refusal that asks for a retry, it restores once the fence passes,
    // and every retry runs the backup and fingerprint checks again (docs/LOCAL-COMMANDS.md §11).
    draft.restoring=true;holdRestore('recovery-restore',true);
    restoreLocalProfile(draft.snapshot,draft.fingerprint).then(()=>{if(recoveryDraft===draft)recoveryDraft=null;if(modalKind==='recovery-restore')closeModal();account.markLocalChanged();render();toast('已復原上次本機旅程。');}).catch(error=>{draft.restoring=false;holdRestore('recovery-restore',false);toast(error.message);});return;
  }
  if(action==='bag-tab')return switchCardsTab(id);
  if(action==='bag-card')return openBagGroup(id,{fromCodex:true});
  if(action==='bag-open-group')return openBagGroup(id);
  if(action==='bag-close-group')return closeBagGroup();
  if(action==='bag-layout'){
    if(!['groups','copies'].includes(id))return;
    bagView.layout=id;bagView.expandedCardId=null;bagView.printId='all';bagGroupReturn=null;render();viewport.selectModule({key:viewKey(),moduleId:'cards'});return;
  }
  if(action==='bag-print-filter'){bagView.printId=id;render();viewport.selectModule({key:viewKey(),moduleId:'cards'});return;}
  if(action==='codex-status'){if(!['all','collected','missing'].includes(id))return;codexStatus=id;render();return;}
  if(action==='instance-inspect')return showInstance(id);
  if(action==='instance-inherit')return openInheritance(id);
  if(action==='inherit-pick')return pickInheritance(id);
  if(action==='inherit-review')return reviewInheritance();
  if(action==='inherit-back'){
    if(economyBusy||!inheritanceView)return;
    inheritanceView.phase='select';inheritanceView.quote=null;
    try{syncProfile(loadProfile());refreshInheritance();}catch(error){toast(error.message);}return;
  }
  if(action==='inherit-confirm')return confirmInheritance();
  if(action==='inherit-done'){
    if(economyBusy||!inheritanceView)return;
    try{const uid=inheritanceView.targetUid;syncProfile(loadProfile());showInstance(uid);}catch(error){toast(error.message);}return;
  }
  if(action==='instance-lock')return economy(p=>toggleInstanceLock(p,id),'卡牌保護設定已更新。',()=>{if(overlay.firstElementChild)showInstance(id);},null,quoteProfile(p=>({instance:instanceIdentity(instanceState(p,id)),locked:instanceState(p,id)?.locked})));
  if(action==='instance-sell')return sellInstanceModal(id);
  if(action==='confirm-instance-sell')return economy(p=>sellInstance(p,id),'這張卡已交予商旅，歷練與編號一同保留。',()=>closeModal(),null,quoteProfile(p=>instanceState(p,id),modalProfile,{close:true}));
  if(action==='buyback-instance')return economy(p=>buybackInstance(p,id),'原卡已回到行囊，等級與 EXP 保留。',null,null,quoteProfile(p=>p.merchantVault.find(row=>row.instance.uid===id)||null,screenProfile));
  if(action==='bag-edit-deck'){bagView.tab='decks';loadBagDeck(id);render();return;}
  if(action==='bag-new-deck'){
    const next=['deck-1','deck-2','deck-3'].find(id=>!profile.deckSlots.some(slot=>slot.id===id));
    if(!next)return toast('三個牌組欄已齊備，可編輯現有牌組。');
    deckDraftProfile=profileView();deckDraftReady=true;bagView={...bagView,tab:'decks',editingSlotId:next,draftInstanceIds:[],deckName:`旅途牌組 ${next.at(-1)}`};render();return;
  }
  if(action==='bag-pick-instance'){
    const instance=profile.instances.find(item=>item.uid===id);
    const ids=bagView.draftInstanceIds.filter(uid=>profile.instances.some(item=>item.uid===uid));
    bagView.draftInstanceIds=ids;
    if(!instance){render();return toast('這張卡已離開行囊，草稿已更新。');}
    if(ids.includes(id))bagView.draftInstanceIds=ids.filter(uid=>uid!==id);
    else{
      const same=ids.find(uid=>profile.instances.find(item=>item.uid===uid)?.cardId===instance.cardId);
      if(same)bagView.draftInstanceIds=ids.map(uid=>uid===same?id:uid);
      else if(ids.length<8)bagView.draftInstanceIds=[...ids,id];
      else return toast('牌組已滿八張，先移除一張再加入。');
    }
    render();playTone('select');return;
  }
  if(action==='bag-save-deck'){
    const draft={slotId:bagView.editingSlotId,name:bagView.deckName,instanceIds:[...bagView.draftInstanceIds]};
    return economy(p=>saveInstanceDeck(p,draft),'牌組已儲存。每個位置都記住了你選的那張卡。',()=>{loadBagDeck(draft.slotId);render();},null,quoteDeck(draft));
  }
  if(action==='bag-activate-deck')return economy(p=>activateDeck(p,id),'出戰牌組已切換；未完對局會繼續使用原本戰卡。',null,null,quoteProfile(p=>deckSelection(p,id),screenProfile));
  if(action==='bag-delete-deck'){
    try{
      const current=loadProfile();assertProfileView(current,quoteProfile(p=>deckSelection(p,id),screenProfile));syncProfile(current);
      const slot=profile.deckSlots.find(slot=>slot.id===id);if(!slot)return;
      modal(`<div class="eyebrow">DECK ARCHIVE</div><h2>收起「${safe(slot.name)}」？</h2><p>只移除牌組配置，行囊中的卡牌及歷練會保留。</p><div class="modal-actions"><button class="secondary" data-action="close-modal">保留</button><button class="primary" data-action="confirm-delete-deck" data-id="${safe(id)}">收起牌組</button></div>`);
    }catch(error){syncProfile(loadProfile());render();toast(error.message);}
    return;
  }
  if(action==='confirm-delete-deck')return economy(p=>deleteDeck(p,id),'牌組已收起，所有卡牌仍在行囊。',()=>{closeModal();loadBagDeck(profile.activeDeckId);render();},null,quoteProfile(p=>deckSelection(p,id)));
  if(action==='collection-set'){collectionSet=id;sourceFilter='all';render();return;}
  if(action==='bag-classics-deck'){
    const instances=classicsDeck.map(id=>preferredInstance(id));
    if(instances.some(i=>!i))return toast('群英初陣需要悟空、關羽、黛玉、孔子與四位山海同伴。');
    bagView.draftInstanceIds=instances.map(i=>i.uid);deckDraftReady=true;render();toast('群英初陣已備妥：四族共鳴，合共 24 星。儲存後即可出戰。');return;
  }
  if(action==='pack-set'){selectedPack=id;render();viewport.selectModule({key:viewKey(),moduleId:'packs',focus:false});return;}
  if(action==='world-select'){
    const world=WORLDS.find(item=>item.id===id);if(!world)return;
    worldSelections.set(getWorldForNode(selectedNode).id,selectedNode);
    selectedNode=worldSelections.get(id)||(world.nodeIds.includes(profile.location)?profile.location:null)
      ||world.nodeIds.find(nodeId=>isNodeUnlocked(profile,nodeId)&&!profile.cleared.includes(nodeId))||world.nodeIds[0];
    render();viewport.selectModule({key:viewKey(),moduleId:'map'});return;
  }
  if(action==='map-inspect'){
    if(!NODES.some(node=>node.id===id))return;
    selectedNode=id;render();viewport.selectModule({key:viewKey(),moduleId:'chapter'});return;
  }
  if(action==='map-select'||action==='story-stage'){
    const node=NODES.find(node=>node.id===id);if(!node||screen!=='world')return;
    const state=mapTravel?.getState();
    if(!isNodeUnlocked(profile,id)||(state?.current===id&&!state.moving)){
      selectedNode=id;render();viewport.selectModule({key:viewKey(),moduleId:'chapter'});return;
    }
    selectedNode=id;worldPieces.set(node.worldId,id);
    viewport.selectModule({key:viewKey(),moduleId:'map',focus:false});
    if(action==='story-stage')app.querySelector(`.map-pin[data-id="${id}"]`)?.focus({preventScroll:true});
    mapTravel?.moveTo(id);return;
  }
  if(action==='travel-loaner')return prepareEncounter('expedition',id,'loaner');
  if(action==='story-oath'){
    protagonistOath=saveOath(id,localStorage);
    playTone('select');
    const panel=overlay.querySelector('[data-story-roleplay]');
    if(panel&&preparation?.nodeId){
      const node=NODES.find(item=>item.id===preparation.nodeId);
      const {oath,guardianReply}=resolveChapterRoleplay({node,world:getWorldForNode(node.id),oathId:protagonistOath,cleared:profile.cleared.includes(node.id)});
      panel.dataset.oath=oath.id;
      for(const btn of panel.querySelectorAll('[data-action="story-oath"]')){
        const active=btn.dataset.id===oath.id;
        btn.classList.toggle('is-selected',active);
        btn.setAttribute('aria-pressed',String(active));
      }
      const replyEl=panel.querySelector('[data-story-reply]');
      if(replyEl)replyEl.textContent=guardianReply;
      const chip=app.querySelector('.story-oath-chip');
      if(chip)chip.textContent=`心念 · ${oath.name}`;
      announce(`此程心念已定：${oath.name}。${guardianReply}`);
    }
    return;
  }
  if(action==='travel')return prepareEncounter('expedition',id);
  if(action==='ranked')return prepareEncounter('arena');
  if(action==='resume')return resumeBattle();
  if(action==='discard-pending'||action==='abandon-navigate'){
    const expected=button.dataset.encounter;
    return economy(p=>{if(!expected||p.pending?.id!==expected)throw Error('這局已在另一頁改變，請關閉對話框再繼續。');return abandonBattle(p);},'已放下此局，隨時可以再出發。',()=>{match=null;encounter=null;navigate(id||'home');},()=>clearBattleSnapshot(expected));
  }
  if(action==='claim-login')return economy(p=>claimLogin(p),'朝露之贈已收入行囊。',null,null,quoteProfile(p=>p.daily.date));
  if(action==='claim-task')return economy(p=>claimTask(p,id),'日課已成，獎勵已收入行囊。',null,null,quoteProfile(p=>p.daily.date));
  if(action==='claim-weekly-task')return economy(p=>claimWeeklyTask(p,id),'週課已成，獎勵已收入行囊。',null,null,quoteProfile(p=>p.weekly.week));
  if(action==='arena-chest')return economy(p=>claimArenaChest(p),'三戰之約已成，寶箱已開啟。',null,null,quoteProfile(p=>p.daily.date));
  if(action==='daily-train')return economy(p=>trainCard(p,id),'這張卡的修練提升了！',null,null,quoteProfile(p=>({instance:instanceState(p,id),date:p.daily.date,used:p.daily.trainingUsed})));
  // upgrade-card names a cardId; it opens that card's page instead of spending directly.
  if(action==='upgrade'||action==='upgrade-card'){const instance=preferredInstance(id);if(instance)showInstance(instance.uid);return;}
  if(action==='instance-upgrade')return runUpgrade(id);
  if(action==='buy-card')return economy(p=>buyCard(p,id),`已購入一張${getCard(id).name}。`);
  if(action==='sell-card'){navigate('bag');bagView.query=getCard(id).name;render();return;}
  if(action==='buy-pack'){if(loadProfile().wx01.receipt)return showPackReceipt(true);const packSet=button.dataset.set||selectedPack;return economy(p=>buyPack(p,{set:packSet}),'',result=>{
    if(result.receipt)return showPackReceipt();
    saves.packOpened();
    modal(`<div class="eyebrow">${PACK_SETS[result.set].name} · THREE FATES</div><h2>三份緣，已入藏。</h2><p>卡牌已加入收藏。多出的卡可到商旅市集出售。</p><div class="pack-reveal">${result.cards.map(({cardId,rarity,instanceId,printId})=>`<div class="pack-result" style="--rarity:${RARITIES[rarity].color}">${cardMarkup(getCard(cardId),{printId})}<span class="rarity-label">${RARITIES[rarity].name}</span><p>${getCard(cardId).name} · Lv.1<br><span class="instance-serial">#${safe(instanceId)}</span></p></div>`).join('')}</div><div class="modal-actions"><button class="secondary" data-action="close-modal">收入行囊 ✓</button><button class="primary" data-action="buy-pack" data-set="${result.set}" ${profile.coins<PACK_PRICE?'disabled':''}>再開一匣 · ${PACK_PRICE} 金幣</button></div>`,'pack-modal');
  });}
  if(action==='export-save')return exportSave();
  if(action==='import-save')return pickJourneyFile();
  if(action==='import-confirm')return confirmImport();
  if(action==='save-notice-dismiss'){if(id==='restore-offer')saves.closeRestoreOffer();else saveNotice=null;render();return;}
  if(action==='restore-offer-cloud'){
    // 旅程閣 looks the account up (navigate's own init finds this one busy and sends nothing):
    // a signed-in player with a cloud backup lands on its restore confirmation, anyone else
    // on the 雲端旅程 tab (a guest's sign-in, the cloud panel, or the offline note), never
    // on 此裝置, which would show only the new journey.
    const looked=account.init();navigate('account');viewport.selectModule({key:viewKey(),moduleId:'cloud'});
    looked.then(()=>{const state=account.getState();if(screen==='account'&&state.backup&&!state.confirmation)account.setConfirmation('restore');});
    return;
  }
  if(action==='backup-prompt-cloud'){
    // A backup prompt's 旅程閣 opens where the backup is: the 雲端旅程 tab, with a guest's
    // sign-in, or 備份此裝置 brought onto its page once 旅程閣 knows the account; never the
    // header's default 此裝置 tab, which has neither.
    const looked=account.init();navigate('account');viewport.selectModule({key:viewKey(),moduleId:'cloud'});
    looked.then(()=>{const upload=screen==='account'&&app.querySelector('[data-action="account-upload"]');if(upload&&!upload.closest('[data-viewport-module]')?.hidden)viewport.revealElement(upload);});
    return;
  }
  if(action==='navigate-confirm'){try{persistBattle();navigate(id);}catch(error){toast(error.message);}return;}
  if(action==='rules')return rulesModal();
  // T1: a header resource opens 詞彙 at its term. WebKit does not focus a tapped button; focusing
  // it here makes closing the dialog, or Back, return to it (as the inspect branch does).
  if(action==='glossary'){button.focus({preventScroll:true});return rulesModal({term:id});}
  if(action==='close-modal')return dismissModal();
  if(action==='start')return prepareEncounter();
  // T1: a first visit's rules lead to 霧隱渡口, where D3's first-battle coach runs (docs/TUTORIAL-T1.md §1).
  if(action==='rules-start'){
    if(economyBusy)return;
    syncProfile(loadProfile());
    const route=rulesStartRoute(profile);
    if(route.kind!=='expedition')return prepareEncounter();
    return openFirstExpedition(route.nodeId);
  }
  if(action==='end-home')return navigate('home');
  // WebKit does not focus a clicked button; record the origin so closing returns to it.
  if(action==='inspect'){if(screen==='battle')button.focus({preventScroll:true});return detailModal(id,button.dataset.side||'player');}
  if(action==='show-result')return match.status==='finished'?matchEndModal():resultModal();
  if(action==='sound'){experience.setPreferences({sound:!sound});experience.unlockAudio().then(()=>playTone('select'));return;}
  if(action==='select'){
    if(busy||revealPending||match.status!=='playing'||!match.player.hand.includes(id)||match.player.used.includes(id))return;selected=id;playTone('select');
    updateBattleDraft();announce(`已選擇 ${getCard(id).name}。`);coachEvent('select',`已選擇 ${getCard(id).name}。`);return;
  }
  if(action==='pill-minus'||action==='pill-plus'){
    const max=match.player.pills-(fury?3:0);pills=Math.max(0,Math.min(max,pills+(action==='pill-plus'?1:-1)));updateMovePanel();playTone('pill',{step:pills});coachEvent('pills');return;
  }
  if(action==='fury'){fury=!fury;pills=Math.min(pills,match.player.pills-(fury?3:0));updateMovePanel();syncExperienceScene();playTone(fury?'fury':'select',{active:fury});coachEvent('fury');return;}
  if(action==='coach-skip')return endCoach('skipped');
  // 知道了 reads ④ as 繼續 does: it completes the coach, or hands over to an owed ②.
  if(action==='coach-done')return coachEvent('continue',coach?.owed&&match.status==='playing'?'下一回合，再說仙丹。':'新手指引完成。');
  if(action==='commit')return commitMove();
  if(action==='next-round'){
    coachEvent('continue','',{paint:false});
    if(match.status==='finished')return matchEndModal({celebrate:true});closeModal();prepareRound();battleEntering=true;render();
    // The reveal table and its action are gone: keep keyboard and screen-reader
    // players on the new table's Commit rather than dropping them to <body>.
    if(!app.contains(document.activeElement))app.querySelector('.battle-table [data-action="commit"]')?.focus({preventScroll:true});
    const announced=permittedAnnouncement(match,aiMove,{revealPending});
    announce(`第 ${match.round} 回合開始。${announced?`對手亮出「${getCard(announced).name}」。`:'你持先手。'}${tableCoach()?coachText(coach.step).text:''}`);return;
  }
  if(action==='history'){if(screen==='battle')button.focus({preventScroll:true});modal(`<div class="eyebrow">THE STORY SO FAR</div><h2>對弈紀錄</h2>${match.history.length?historyMarkup():'<p>勝負未定，故事才剛開始。</p>'}`);return;}
  if(action==='filter'){filter=id;render();return;}

});
document.addEventListener('change',event=>{
  if(event.target.id==='experience-sound'){
    experience.setPreferences({sound:event.target.checked});experience.unlockAudio().then(()=>playTone('select'));return;
  }
  // T1's switch (docs/TUTORIAL-T1.md §5.6): off removes the hint behind the dialog at once; on
  // leaves the visits in progress quiet, so hints return from each next visit.
  if(event.target.id==='guide-hints'){guide.setEnabled(event.target.checked);if(!event.target.checked)render();return;}
  if(event.target.id==='experience-motion'||event.target.id==='experience-pace'){
    experience.setPreferences({[event.target.id==='experience-motion'?'motion':'pace']:event.target.value});return;
  }
  if(event.target.id==='experience-locale'){
    const next=setActiveLocale(event.target.value,{storage:localStorage,document});
    render();
    experienceSettingsModal(true);
    overlay.querySelector('#experience-locale')?.focus({preventScroll:true});
    announce(t('settings.localeAnnounce',[localeLabel(next)]));
    return;
  }
  if(event.target.id==='experience-playmat'||event.target.id==='experience-sleeve'){
    const isMat=event.target.id==='experience-playmat';
    const unlocked=resolveUnlockedCosmetics(profile);
    const val=event.target.value;
    if(isMat&&!unlocked.playmats[val])return;
    if(!isMat&&!unlocked.sleeves[val])return;
    const saved=saveCosmeticLoadout({...cosmeticLoadout,[isMat?'playmat':'sleeve']:val},localStorage);
    applyCosmeticLoadout(saved);
    if(typeof CustomEvent==='function')window.dispatchEvent(new CustomEvent('mythseal:cosmetics-changed',{detail:saved}));
    const label=cosmeticName(isMat?resolvePlaymat(saved.playmat):resolveCardSleeve(saved.sleeve));
    announce(t(isMat?'settings.playmatAnnounce':'settings.sleeveAnnounce',[label]));
    return;
  }
  const bagField={'bag-sort':'sort','bag-filter':'filter','bag-faction':'faction'}[event.target.id];
  if(bagField){bagView[bagField]=event.target.value;if(bagField!=='sort')bagView.printId='all';render();return;}

  if(event.target.id==='training-select'){trainingId=event.target.value;render();}
  if(event.target.id==='source-filter'){sourceFilter=event.target.value;render();}
});
window.addEventListener('pagehide',()=>{if(match?.status==='playing')try{persistBattle();}catch{}});
// Input that gives user activation (Escape gives none) opens a user turn for history pushes.
for(const type of ['pointerdown','keydown','touchend','click','submit'])window.addEventListener(type,event=>{if(event.isTrusted&&!(type==='keydown'&&event.key==='Escape'))nav.noteInput();},{capture:true,passive:true});
window.addEventListener('popstate',event=>nav.popstate(event.state));
window.addEventListener('pageshow',event=>nav.pageshow(event.persisted));
window.addEventListener('pagehide',event=>nav.pagehide(event.persisted));
function reloadLocalJourney() {
  if(!startupReady)return;
  try {
    syncProfile(loadProfile());
    if(packOpening&&packOpening.getState().receiptId!==profile.wx01.receipt?.id)closeModal();
    render();
  } catch(error) { toast(error.message); }
}
window.addEventListener('storage',event=>{if(event.key===PROFILE_KEY){reloadLocalJourney();account.markLocalChanged();}});
document.addEventListener('visibilitychange',()=>{document.body.dataset.pageHidden=String(document.hidden);if(!document.hidden)reloadLocalJourney();});
setInterval(()=>{if(!startupReady)return;const next=refreshDaily(profile);if(next.daily.date!==profile.daily.date||next.weekly.week!==profile.weekly.week){syncProfile(loadProfile());render();announce('任務手札與商旅貨架已更新。');}},30000);
document.addEventListener('input',event=>{
  if(event.target.id==='experience-ambience'||event.target.id==='experience-effects'){
    const name=event.target.id==='experience-ambience'?'ambience':'effects';
    experience.setPreferences({[name]:Number(event.target.value)});
    document.getElementById(`${event.target.id}-value`).textContent=`${Math.round(experience.getPreferences()[name]*100)}%`;return;
  }
  if(event.target.closest('[data-account-form]')){
    account.setDraft(event.target.name,event.target.value);return;
  }
  if(event.target.id==='bag-search'){
    const cursor=event.target.selectionStart;bagView.query=event.target.value;bagView.printId='all';render();const input=document.querySelector('#bag-search');input?.setSelectionRange(cursor,cursor);return;
  }
  if(event.target.id==='bag-deck-name'){bagView.deckName=event.target.value;return;}

  if(event.target.id!=='pill-slider')return;
  pills=Number(event.target.value);const max=match.player.pills-(fury?3:0);
  app.querySelector('#pill-amount').textContent=pills;patchMarkup(app.querySelector('.move-panel .attack-preview'),attackPreviewMarkup());fitAttackFormula();
  app.querySelector('[data-action="pill-minus"]').disabled=pills===0;app.querySelector('[data-action="pill-plus"]').disabled=pills===max;
  updateResourcePreview();sliderCoachEvent();
  experience.unlockAudio().then(()=>playTone('pill',{step:pills}));
});
document.addEventListener('submit',event=>{
  const kind=event.target.dataset.accountForm;if(!kind)return;
  event.preventDefault();
  const fields=new FormData(event.target);
  const action=kind==='email'?account.requestCode(String(fields.get('email')||'')):kind==='step-up'?account.verifyStepUpCode(String(fields.get('stepUpCode')||''),'delete'):account.verifyCode(String(fields.get('token')||''));
  Promise.resolve(action).then(()=>{if(kind==='verify'&&account.getState().account)accountChannel?.postMessage({type:'session-changed'});}).catch(error=>toast(error.message));
});
overlay.addEventListener('click',event=>{if(event.target.classList.contains('modal-backdrop')&&event.target.dataset.dismissible==='true')dismissModal();});
document.addEventListener('keydown',event=>{
  const target=event.target, editable=target?.matches?.('input,textarea,select,[contenteditable]')||target?.isContentEditable;
  const active=overlay.querySelector('.modal');
  if(!active){
    if(editable||event.ctrlKey||event.metaKey||event.altKey||event.repeat)return;
    if(screen==='battle'&&match?.status==='playing'&&!revealPending&&!busy){
      if(/^[1-4]$/.test(event.key)){
        const cardId=match.player.hand[Number(event.key)-1];
        if(cardId&&!match.player.used.includes(cardId)){
          event.preventDefault();
          app.querySelector(`.player-hand [data-action="select"][data-id="${cardId}"]`)?.click();
        }
        return;
      }
      if(event.key==='-'||event.key==='_'||event.key==='['){
        event.preventDefault();app.querySelector('[data-action="pill-minus"]:not(:disabled)')?.click();return;
      }
      if(event.key==='='||event.key==='+'||event.key===']'){
        event.preventDefault();app.querySelector('[data-action="pill-plus"]:not(:disabled)')?.click();return;
      }
      if(event.key==='f'||event.key==='F'){
        event.preventDefault();app.querySelector('[data-action="fury"]:not(:disabled)')?.click();return;
      }
      if(event.key==='Enter'&&selected&&!target?.matches?.('button,a,input,select')){
        event.preventDefault();app.querySelector('[data-action="commit"]:not(:disabled)')?.click();return;
      }
    }
    return;
  }
  if(!editable&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.repeat){
    if(modalKind==='pack-receipt'&&/^[1-3]$/.test(event.key)){
      const backs=[...active.querySelectorAll('[data-action="pack-card-reveal"]:not([hidden]):not(:disabled)')];
      const chosen=backs.find(node=>Number(node.dataset.index)%3===Number(event.key)-1)||backs[Number(event.key)-1];
      if(chosen){event.preventDefault();chosen.click();return;}
    }
    if(modalKind==='round-result'&&event.key===' '&&!target?.matches?.('button,a,input,select')){
      event.preventDefault();
      if(active.dataset.revealState==='animating')experience.finishReveal();
      else active.querySelector('[data-action="next-round"]:not(:disabled)')?.click();
      return;
    }
  }
  if(modalKind==='quests'&&event.target.matches('[data-action="quest-tab"]')&&['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){
    event.preventDefault();
    const tabs=[...active.querySelectorAll('[data-action="quest-tab"]')],index=tabs.indexOf(event.target);
    const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
    tabs[next]?.click();return;
  }
  if(event.key==='Escape'&&overlay.firstElementChild.dataset.dismissible==='true')dismissModal();
  if(event.key==='Tab'){
    const nodes=[...active.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),[tabindex="0"]')].filter(el=>el.tabIndex>=0&&el.getClientRects().length&&!el.hidden&&getComputedStyle(el).visibility!=='hidden');const first=nodes[0],last=nodes.at(-1);
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
  }
});
await transact(p=>p);
if(mirror){
  await launchMirror();
  // What earlier launches set aside, for 旅程存檔's export; listed once, after this launch's own decision.
  mirror.setAsideCopies().then(list=>{mirrorSetAside=list;if(modalKind==='saves-panel')openSavePanel();});
}
saves.launch({fresh:freshJourney,standalone:isStandalone()}).catch(()=>{});
nav.start();
startupReady=true;
render();
// A copy saved mid-battle or mid-run comes back with that battle or run given up, worded as
// the game's own 放棄未完對局 and 放下此程 are (platform.mjs settleMirrorCopy).
const forfeitNote={battle:'；副本中的未完對局已放棄，不會獲得對局獎勵',activity:'；副本中的火焰山三連戰已放下，所得獎勵已保留'};
if(mirrorNote?.state==='restored')toast(`已由此裝置的保存副本還原旅程${forfeitNote[mirrorNote.forfeited]??''}。`);
else if(mirrorNote?.state==='refused')toast('此裝置的保存副本未能還原，已另行保留，可在旅程存檔匯出；這是新的旅程。');
else if(mirrorNote?.state==='kept')toast('此裝置的保存副本未能還原，原樣保留，新的旅程暫不寫入副本；可在旅程存檔匯出。');
