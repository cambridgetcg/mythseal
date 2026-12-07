/** server/watch-worker.mjs (config A5): probes, confirmed transitions, transition-only mail. No network. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import watchWorker, {
  foldObservations,
  HEALTH_503_HINT,
  readWatchConfig,
  renderAlert,
  runProbe,
  runWatch,
  WatchState,
} from '../server/watch-worker.mjs';

const ADDRESS = 'owner-address@example.invalid';
const RESEND_KEY = 're_test_sending_only_key_value';
const SUPABASE = 'https://abcdefghij0123456789.supabase.co';
const ENV = {
  WATCH_SITES: 'https://mythseal.com',
  WATCH_MAIL_FROM: 'Mythseal watch <watch@auth.mythseal.com>',
  WATCH_CONFIRM_RUNS: '2',
  WATCH_RESEND_KEY: RESEND_KEY,
  WATCH_ALERT_TO: ADDRESS,
  WATCH_SUPABASE_URL: SUPABASE,
};

function memoryStore() {
  let probes = {};
  return { read: async () => structuredClone(probes), write: async next => { probes = structuredClone(next); }, peek: () => probes };
}

function world() {
  const w = {
    health: { status: 200, body: { ok: true } },
    release: 200,
    supabase: 200,
    supabaseThrows: false,
    mailStatus: 200,
    mails: [],
    requests: [],
  };
  w.fetchImpl = async (input, init = {}) => {
    const url = String(input);
    w.requests.push({ url, init });
    if (url === 'https://api.resend.com/emails') {
      w.mails.push({ headers: init.headers, body: JSON.parse(init.body) });
      return new Response('{}', { status: w.mailStatus });
    }
    if (url === 'https://mythseal.com/release.json') return new Response('{}', { status: w.release });
    if (url === 'https://mythseal.com/api/v1/health') return new Response(JSON.stringify(w.health.body), { status: w.health.status });
    if (url === `${SUPABASE}/auth/v1/health`) {
      if (w.supabaseThrows) throw new TypeError('fetch failed');
      return new Response('{}', { status: w.supabase });
    }
    throw new Error(`unexpected request ${url}`);
  };
  return w;
}

test('readWatchConfig builds release, health and Supabase probes and needs both mail secrets', () => {
  const config = readWatchConfig(ENV);
  assert.deepEqual(config.probes.map(p => [p.id, p.kind, p.url]), [
    ['mythseal.com release', 'release', 'https://mythseal.com/release.json'],
    ['mythseal.com health', 'health', 'https://mythseal.com/api/v1/health'],
    ['Supabase auth', 'supabase', `${SUPABASE}/auth/v1/health`],
  ]);
  assert.deepEqual(config.mail, { key: RESEND_KEY, from: ENV.WATCH_MAIL_FROM, to: ADDRESS });
  assert.deepEqual(config.problems, []);
  assert.equal(config.confirmRuns, 2);
  assert.deepEqual(readWatchConfig({ ...ENV, WATCH_ALERT_TO: '' }).problems, ['watch_mail_unconfigured']);
  assert.deepEqual(readWatchConfig({ ...ENV, WATCH_SITES: 'http://mythseal.com,https://x.example/path' }).problems, ['watch_site_invalid', 'watch_site_invalid']);
  assert.deepEqual(readWatchConfig({ ...ENV, WATCH_SUPABASE_URL: 'https://evil.example' }).problems, ['watch_supabase_url_invalid']);
  assert.equal(readWatchConfig({ ...ENV, WATCH_SUPABASE_URL: '' }).probes.length, 2);
  assert.equal(readWatchConfig({ ...ENV, WATCH_CONFIRM_RUNS: '0' }).confirmRuns, 2);
});

test('runProbe judges each kind and never returns provider text', async () => {
  const w = world();
  const [release, health, supabase] = readWatchConfig(ENV).probes;
  assert.deepEqual(await runProbe(health, { fetchImpl: w.fetchImpl }), { state: 'ok', detail: 'HTTP 200 ok' });
  w.health = { status: 503, body: { ok: false } };
  assert.deepEqual(await runProbe(health, { fetchImpl: w.fetchImpl }), { state: 'down', detail: 'HTTP 503' });
  w.health = { status: 200, body: { ok: false } };
  assert.deepEqual(await runProbe(health, { fetchImpl: w.fetchImpl }), { state: 'down', detail: 'HTTP 200 without ok:true' });
  w.release = 522;
  assert.deepEqual(await runProbe(release, { fetchImpl: w.fetchImpl }), { state: 'down', detail: 'HTTP 522' });
  w.supabase = 401;
  assert.equal((await runProbe(supabase, { fetchImpl: w.fetchImpl })).state, 'ok', 'no key: a 401 proves the gateway answered');
  assert.equal((await runProbe(supabase, { fetchImpl: w.fetchImpl, supabaseKey: 'sb_publishable_x' })).state, 'down');
  assert.equal(w.requests.at(-1).init.headers.apikey, 'sb_publishable_x');
  w.supabaseThrows = true;
  assert.deepEqual(await runProbe(supabase, { fetchImpl: w.fetchImpl }), { state: 'down', detail: 'no connection (paused, DNS or network)' });
});

test('foldObservations confirms a change only after N consecutive runs and starts from ok', () => {
  const t1 = '2026-12-07T10:00:00.000Z';
  const t2 = '2026-12-07T10:05:00.000Z';
  const down = { a: { state: 'down', detail: 'HTTP 503' } };
  const first = foldObservations({}, down, { confirmRuns: 2, nowIso: t1 });
  assert.deepEqual(first.changes, []);
  assert.equal(first.next.a.state, 'ok');
  const second = foldObservations(first.next, down, { confirmRuns: 2, nowIso: t2 });
  assert.deepEqual(second.changes, [{ id: 'a', from: 'ok', to: 'down', detail: 'HTTP 503' }]);
  assert.equal(second.next.a.since, t2);
  // A blip that recovers before confirmation sends nothing.
  const blip = foldObservations(first.next, { a: { state: 'ok', detail: 'HTTP 200' } }, { confirmRuns: 2, nowIso: t2 });
  assert.deepEqual(blip.changes, []);
  assert.equal(blip.next.a.pending, null);
  assert.deepEqual(foldObservations({}, down, { confirmRuns: 1, nowIso: t1 }).changes.length, 1);
});

test('runWatch mails only on confirmed transitions, keeps states when mail fails, and never logs secrets', async () => {
  const w = world();
  const store = memoryStore();
  const logs = [];
  let clock = Date.parse('2026-12-07T10:00:00.000Z');
  const run = () => runWatch(ENV, { fetchImpl: w.fetchImpl, store, now: () => new Date((clock += 300_000)), log: m => logs.push(m) });

  assert.equal((await run()).changes, 0);
  assert.equal(w.mails.length, 0, 'all ok on the first run: no mail');

  w.supabaseThrows = true;
  w.health = { status: 503, body: { ok: false } };
  assert.equal((await run()).changes, 0, 'first failing run is only pending');
  assert.equal(w.mails.length, 0);
  const confirmed = await run();
  assert.equal(confirmed.changes, 2);
  assert.equal(confirmed.mailed, true);
  assert.equal(w.mails.length, 1);
  const mail = w.mails[0];
  assert.deepEqual(mail.body.to, [ADDRESS]);
  assert.equal(mail.headers.Authorization, `Bearer ${RESEND_KEY}`);
  assert.match(mail.body.subject, /^\[Mythseal watch\] 2 down: /);
  assert.match(mail.body.text, /Supabase auth: ok -> down \(no connection/);
  assert.match(mail.body.text, /mythseal\.com health: ok -> down \(HTTP 503\)/);
  assert.ok(mail.body.text.includes(HEALTH_503_HINT));

  assert.equal((await run()).changes, 0, 'unchanged: no second mail');
  assert.equal(w.mails.length, 1);

  // Recovery, with the first alert attempt failing: the state is kept and the mail retried.
  w.supabaseThrows = false;
  w.health = { status: 200, body: { ok: true } };
  await run();
  w.mailStatus = 500;
  const failed = await run();
  assert.equal(failed.mailed, false);
  assert.equal(store.peek()['Supabase auth'].state, 'down', 'states not advanced when the alert was not delivered');
  w.mailStatus = 200;
  const retried = await run();
  assert.equal(retried.mailed, true);
  assert.match(w.mails.at(-1).body.subject, /^\[Mythseal watch\] recovered: /);
  assert.equal(store.peek()['Supabase auth'].state, 'ok');

  const joined = logs.join('\n');
  assert.ok(!joined.includes(ADDRESS) && !joined.includes(RESEND_KEY) && !joined.includes(SUPABASE));
});

test('runWatch without its Durable Object or mail secrets sends nothing', async () => {
  const w = world();
  w.health = { status: 503, body: {} };
  assert.deepEqual(await runWatch(ENV, { fetchImpl: w.fetchImpl, store: null, log: () => {} }), { ran: false, reason: 'watch_state_unbound' });
  const store = memoryStore();
  const env = { ...ENV, WATCH_RESEND_KEY: '', WATCH_CONFIRM_RUNS: '1' };
  const result = await runWatch(env, { fetchImpl: w.fetchImpl, store, log: () => {} });
  assert.equal(result.changes, 1);
  assert.equal(result.mailed, false);
  assert.deepEqual(result.problems, ['watch_mail_unconfigured']);
  assert.equal(w.mails.length, 0);
});

test('WatchState stores probe states and refuses other requests', async () => {
  const data = new Map();
  const state = new WatchState({ storage: { get: async k => data.get(k), put: async (k, v) => { data.set(k, v); } } });
  const post = (path, body) => state.fetch(new Request(`https://watch-state.internal${path}`, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) }));
  assert.deepEqual(await (await post('/read', {})).json(), { probes: {} });
  assert.equal((await post('/write', { probes: { a: { state: 'ok' } } })).status, 200);
  assert.deepEqual(await (await post('/read', {})).json(), { probes: { a: { state: 'ok' } } });
  assert.equal((await post('/write', { probes: [] })).status, 400);
  assert.equal((await post('/other', {})).status, 404);
  assert.equal((await state.fetch(new Request('https://watch-state.internal/read'))).status, 405);
});

test('scheduled() hands the run to waitUntil, and fetch() answers 404', async () => {
  const waits = [];
  await watchWorker.scheduled({}, { WATCH_SITES: '' }, { waitUntil: promise => waits.push(promise) });
  assert.equal(waits.length, 1);
  await waits[0];
  assert.equal((await watchWorker.fetch(new Request('https://x.example/'))).status, 404);
  const alert = renderAlert([{ id: 'a', from: 'down', to: 'ok', detail: 'HTTP 200' }], { a: { state: 'ok', since: 't', detail: 'HTTP 200' } });
  assert.match(alert.subject, /recovered/);
});

test('wrangler.watch.jsonc is a route-less 5-minute cron with a SQLite state object and no secrets', async () => {
  const config = JSON.parse(await readFile(new URL('../wrangler.watch.jsonc', import.meta.url), 'utf8'));
  assert.equal(config.name, 'mythseal-watch');
  assert.equal(config.main, 'server/watch-worker.mjs');
  assert.equal(config.workers_dev, false);
  assert.equal(config.routes, undefined);
  assert.deepEqual(config.triggers, { crons: ['*/5 * * * *'] });
  assert.deepEqual(config.durable_objects.bindings, [{ name: 'WATCH_STATE', class_name: 'WatchState' }]);
  assert.deepEqual(config.migrations, [{ tag: 'v1', new_sqlite_classes: ['WatchState'] }]);
  for (const name of ['WATCH_RESEND_KEY', 'WATCH_ALERT_TO', 'WATCH_SUPABASE_URL', 'WATCH_SUPABASE_KEY']) {
    assert.equal(name in config.vars, false, `${name} is an owner-set secret, not a var`);
  }
  assert.match(config.vars.WATCH_MAIL_FROM, /@auth\.mythseal\.com>$/);
  assert.deepEqual(readWatchConfig(config.vars).probes.map(p => p.kind), ['release', 'health']);
});
