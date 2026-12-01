/** Execute the real app controller and event handlers in Node. Rendering, browser
 * services and DOM geometry are stubbed; rules, store, fence and file IO are real.
 * This is not browser evidence. No source rewrite of the handlers under test. */
import { readFile } from 'node:fs/promises';
import { createContext, runInContext } from 'node:vm';
import { createSnapshot } from '../../cloud-save.mjs';

const appURL = new URL('../../app.mjs', import.meta.url);
const source = await readFile(appURL, 'utf8');
const imports = {};
for (const match of source.matchAll(/^import \{([^}]+)\} from '([^']+)';/gm)) {
  const module = await import(new URL(match[2], appURL));
  for (const spec of match[1].split(',').map(name => name.trim()).filter(Boolean)) {
    const [exported, local = exported] = spec.split(/\s+as\s+/);
    imports[local] = module[exported];
  }
}
const controller = source.replace(/^import .*;\n/gm, '').split('\nawait transact(p=>p);')[0];
export const flush = () => new Promise(resolve => setImmediate(resolve));

export function appController(initial, { now = new Date().toISOString() } = {}) {
  const data = new Map([[imports.PROFILE_KEY, JSON.stringify(initial)]]), writes = [], toasts = [], downloads = [];
  const localStorage = {
    getItem: key => data.get(key) ?? null,
    setItem(key, value) { data.set(key, value); writes.push(key); },
    removeItem(key) { data.delete(key); writes.push(`-${key}`); },
  };
  const listeners = { document: new Map(), window: new Map() }, inputs = [];
  const add = (map, name, callback) => map.set(name, [...(map.get(name) || []), callback]);
  const node = () => ({ dataset: {}, style: {}, classList: { add() {} }, setAttribute() {}, removeAttribute() {}, toggleAttribute() {},
    focus() {}, querySelector() { return null; }, querySelectorAll() { return []; }, contains() { return false; } });
  const app = node(), overlay = node(), announcer = node(), dialog = node(), backdrop = node();
  backdrop.querySelector = selector => selector === '.modal' ? dialog : null;
  let markup = '';
  Object.defineProperties(overlay, {
    innerHTML: { get: () => markup, set(value) { markup = value; backdrop.dataset.dismissible = /data-dismissible="true"/.test(value) ? 'true' : 'false'; } },
    firstElementChild: { get: () => markup ? backdrop : null },
  });
  overlay.querySelector = selector => {
    if(!markup)return null;
    if(selector==='.modal')return dialog;
    if(selector==='[data-import-pick]'&&markup.includes('data-import-pick'))return node();
    if(['.quest-content','.inheritance-content','.prep-content'].includes(selector)){
      const opening=`<div class="${selector.slice(1)}">`,start=markup.indexOf(opening);
      if(start<0)return null;
      const content=node();
      Object.defineProperty(content,'innerHTML',{set(value){markup=markup.slice(0,start+opening.length)+value+markup.slice(markup.lastIndexOf('</div></section>'));}});
      return content;
    }
    return null;
  };
  overlay.addEventListener = () => {};
  const document = {
    body: { dataset: {}, style: {}, append() {} }, activeElement: null, hidden: false,
    querySelector: selector => ({ '#app': app, '#overlay-root': overlay, '#announcer': announcer }[selector] || null),
    querySelectorAll: () => [], addEventListener: (name, callback) => add(listeners.document, name, callback),
    createRange: () => ({}),
    createElement(tag) {
      const element = node();
      if (tag === 'input') {
        element.events = new Map(); element.addEventListener = (name, callback) => element.events.set(name, callback);
        element.click = () => {}; inputs.push(element);
      } else element.click = () => downloads.push({ filename: element.download, blob: blobs.get(element.href) });
      return element;
    },
  };
  const window = { scrollY: 0, scrollTo() {}, addEventListener: (name, callback) => add(listeners.window, name, callback) };
  let tail = Promise.resolve(), fenceRecord = null, settleGate = null;
  const request = (_name, callback) => { const result = tail.then(callback); tail = result.catch(() => {}); return result; };
  const blobs = new Map();
  const channels=[], broadcasts=[];
  class BroadcastChannel {
    constructor(name){this.name=name;channels.push(this);}
    addEventListener(type,callback){if(type==='message')this.receive=callback;}
    postMessage(data){broadcasts.push(data);}
  }
  const urls = { createObjectURL(blob) { const key = `blob:${blobs.size}`; blobs.set(key, blob); return key; }, revokeObjectURL() {} };
  const context = createContext({
    ...imports, document, window, localStorage, history: {}, navigator: { locks: { request } },
    Blob, TextEncoder, TextDecoder, structuredClone, console, queueMicrotask, BroadcastChannel,
    URL: urls,
    setTimeout() {}, clearTimeout() {}, setInterval() {}, requestAnimationFrame() {},
    saveFile: opts => imports.saveFile(opts, { scope: window, document, URL: urls, Blob, setTimeout() {} }),
    createProfileStore: options => imports.createProfileStore({ ...options, now: () => now }),
    createIndexedDBFence: () => ({ async read() { return fenceRecord; }, async write(record) {
      if (record?.state === 'settled' && settleGate) { const gate = settleGate; settleGate = null; gate.entered(); await gate.held; }
      fenceRecord = record;
    } }),
    createViewportController: () => ({ refresh() {}, forget() {}, selectModule() {} }),
    createExperienceController: () => ({ getPreferences: () => ({ sound: false }), reducedMotion: () => true,
      setScene() {}, finishReveal() {}, cue() {}, unlockAudio: async () => {} }),
    createAccountClient: () => ({ getState: () => ({}), markLocalChanged() {} }),
    createNavHistory: () => ({ queue() {}, sync() {}, noteInput() {} }),
    __toasts: toasts,
  });
  runInContext(controller, context, { filename: 'app.mjs' });
  runInContext(`
    render=()=>{if(typeof bindScreenProfile==='function')bindScreenProfile();};
    fitOverlay=()=>{}; captureFocus=()=>null; restoreFocus=()=>{};
    cardMarkup=()=>''; toast=message=>__toasts.push(message); startupReady=true;
  `, context);
  const evaluate = code => runInContext(code, context);
  return {
    data, writes, toasts, downloads, inputs, broadcasts, evaluate, set: (name, value) => { context[name] = value; }, markup: () => markup,
    broadcast: data => channels.forEach(channel=>channel.receive?.({data})),
    saved: () => JSON.parse(data.get(imports.PROFILE_KEY)),
    async click(action, id, extra = {}) {
      const button = { dataset: { action, id, ...extra }, disabled: false, focus() {} };
      for (const callback of listeners.document.get('click')) await callback({ target: { closest: () => button } });
    },
    async choose(file) { const input = inputs.at(-1); input.files = [file]; input.events.get('change')(); await flush(); },
    cancelPicker() { inputs.at(-1).events.get('cancel')(); },
    // Represents another tab's already-completed write; it is not counted as this tab's write.
    replace(profile, { recovery = false } = {}) {
      data.set(imports.PROFILE_KEY, JSON.stringify(profile));
      if (recovery) data.set(imports.RECOVERY_KEY, JSON.stringify({ savedAt: now, snapshot: createSnapshot(initial) }));
      fenceRecord = null;
    },
    storageEvent(key = imports.PROFILE_KEY) { for (const callback of listeners.window.get('storage')) callback({ key }); },
    async holdLock() {
      let release, entered;
      const ready = new Promise(resolve => { entered = resolve; });
      const held = new Promise(resolve => { release = resolve; });
      request('test', () => { entered(); return held; });
      await ready; return release;
    },
    holdSettle() {
      let release, entered;
      const ready = new Promise(resolve => { entered = resolve; });
      const held = new Promise(resolve => { release = resolve; });
      settleGate = { entered, held }; return { ready, release };
    },
  };
}
