// mythseal-watch: route-less cron Worker (PLATFORM-AUTH-DESIGN-2026-12.md §6.6; config A5).
//
// Every 5 minutes it probes, for each origin in WATCH_SITES:
//   GET <origin>/release.json     must answer 200 (the site is up)
//   GET <origin>/api/v1/health    must answer 200 {"ok":true} (the Worker reaches the database)
// and, when the owner has set WATCH_SUPABASE_URL:
//   GET <supabase>/auth/v1/health must answer 200, or 401/403 when no WATCH_SUPABASE_KEY is set
//                                 (the gateway answered; a paused project does not)
// Each probe's state is kept in a SQLite-backed Durable Object (WATCH_STATE). A new state counts
// only after WATCH_CONFIRM_RUNS consecutive runs (default 2), so one network blip sends nothing.
// The owner is emailed only when a confirmed state changes; a first run reports only probes that
// are not ok. Mail goes through Resend with two owner-set secrets: WATCH_RESEND_KEY (a sending-only
// key) and WATCH_ALERT_TO (the owner's address, kept out of this public repo). If either is
// missing, or the Durable Object is unbound, it sends nothing and logs a fixed code.
//
// Deviation from the design: §6.6 names a `send_email` binding. Resend is used instead because
// the project already sends through it and it needs no Email Routing setup; the watcher holds its
// own key, never the apex Worker's secrets. WATCH_SUPABASE_URL is a secret only so the production
// project ref stays in wrangler.jsonc alone (PR0.3).
//
// Owner deploy (config: wrangler.watch.jsonc; nothing here is deployed by agents):
//   printf '%s' "$KEY" | npx wrangler secret put WATCH_RESEND_KEY   --config wrangler.watch.jsonc
//   printf '%s' "$ADDR" | npx wrangler secret put WATCH_ALERT_TO    --config wrangler.watch.jsonc
//   printf '%s' "$URL" | npx wrangler secret put WATCH_SUPABASE_URL --config wrangler.watch.jsonc
//   (optional) WATCH_SUPABASE_KEY = the publishable key, for a definite auth health read
//   npx wrangler deploy --config wrangler.watch.jsonc
// Add https://staging.mythseal.com to WATCH_SITES once the staging Worker is deployed; its health
// probe calls the staging database every 5 minutes, which should also keep a Free project from
// pausing for inactivity (inferred, not verified).

const RESEND_EMAILS_URL = 'https://api.resend.com/emails';
const PROBE_TIMEOUT_MS = 10_000;
const EMAIL_RE = /^[^\s@<>()[\]\\,;:"\r\n]+@[^\s@<>()[\]\\,;:"\r\n]+\.[^\s@<>()[\]\\,;:"\r\n]+$/;
const STATE_KEY = 'probes';

export const HEALTH_503_HINT = 'Until PUBLIC_IP is bound and migration 20261210000000 is applied, /api/v1/health answers 503 even when the database is healthy.';

function cleanOrigin(raw) {
  try {
    const url = new URL(String(raw).trim());
    return url.protocol === 'https:' && url.origin === String(raw).trim().replace(/\/$/, '') ? url.origin : null;
  } catch {
    return null;
  }
}

/** Builds the probe list from env. Invalid entries are skipped and reported as config problems. */
export function readWatchConfig(env = {}) {
  const problems = [];
  const probes = [];
  const sites = String(env.WATCH_SITES ?? '').split(',').map(s => s.trim()).filter(Boolean);
  if (!sites.length) problems.push('watch_sites_missing');
  for (const site of sites) {
    const origin = cleanOrigin(site);
    if (!origin) { problems.push('watch_site_invalid'); continue; }
    const host = new URL(origin).host;
    probes.push({ id: `${host} release`, kind: 'release', url: `${origin}/release.json` });
    probes.push({ id: `${host} health`, kind: 'health', url: `${origin}/api/v1/health` });
  }
  if (env.WATCH_SUPABASE_URL) {
    const supabase = cleanOrigin(env.WATCH_SUPABASE_URL);
    if (supabase && /\.supabase\.co$/.test(new URL(supabase).hostname)) {
      probes.push({ id: 'Supabase auth', kind: 'supabase', url: `${supabase}/auth/v1/health` });
    } else {
      problems.push('watch_supabase_url_invalid');
    }
  }
  const to = String(env.WATCH_ALERT_TO ?? '').trim();
  const key = String(env.WATCH_RESEND_KEY ?? '').trim();
  const from = String(env.WATCH_MAIL_FROM ?? '').trim();
  const mail = key && from && EMAIL_RE.test(to) ? { key, from, to } : null;
  if (!mail) problems.push('watch_mail_unconfigured');
  const confirmRuns = Math.min(Math.max(Number.parseInt(env.WATCH_CONFIRM_RUNS ?? '2', 10) || 2, 1), 12);
  return { probes, mail, confirmRuns, problems, supabaseKey: String(env.WATCH_SUPABASE_KEY ?? '').trim() || null };
}

/** Runs one probe. Returns { state: 'ok' | 'down', detail } with fixed, non-secret detail text. */
export async function runProbe(probe, { fetchImpl = fetch, supabaseKey = null } = {}) {
  let response;
  try {
    response = await fetchImpl(probe.url, {
      method: 'GET',
      redirect: 'manual',
      headers: probe.kind === 'supabase' && supabaseKey ? { apikey: supabaseKey } : {},
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
  } catch (error) {
    return { state: 'down', detail: error?.name === 'TimeoutError' ? 'timed out' : 'no connection (paused, DNS or network)' };
  }
  const status = response.status;
  if (probe.kind === 'health') {
    let body = null;
    try { body = await response.json(); } catch { /* Not JSON. */ }
    if (status === 200 && body?.ok === true) return { state: 'ok', detail: 'HTTP 200 ok' };
    return { state: 'down', detail: `HTTP ${status}${status === 200 ? ' without ok:true' : ''}` };
  }
  await response.body?.cancel?.();
  if (status === 200) return { state: 'ok', detail: 'HTTP 200' };
  if (probe.kind === 'supabase' && !supabaseKey && (status === 401 || status === 403)) {
    return { state: 'ok', detail: `HTTP ${status} (gateway answered; no key set)` };
  }
  return { state: 'down', detail: `HTTP ${status}` };
}

/**
 * Folds this run's observations into the stored states. A changed observation becomes the
 * reported state only after `confirmRuns` consecutive runs. Unknown probes start as 'ok', so a
 * first run reports only what is not ok. Returns { next, changes }.
 */
export function foldObservations(previous = {}, observed = {}, { confirmRuns = 2, nowIso = new Date().toISOString() } = {}) {
  const next = {};
  const changes = [];
  for (const [id, { state, detail }] of Object.entries(observed)) {
    const prior = previous[id] ?? { state: 'ok', since: nowIso, pending: null, count: 0 };
    if (state === prior.state) {
      next[id] = { state, detail, since: prior.since, pending: null, count: 0 };
      continue;
    }
    const count = prior.pending === state ? prior.count + 1 : 1;
    if (count >= confirmRuns) {
      next[id] = { state, detail, since: nowIso, pending: null, count: 0 };
      changes.push({ id, from: prior.state, to: state, detail });
    } else {
      next[id] = { ...prior, pending: state, count, detail: prior.detail ?? detail };
    }
  }
  return { next, changes };
}

export function renderAlert(changes, states, { nowIso = new Date().toISOString() } = {}) {
  const down = changes.filter(change => change.to !== 'ok');
  const subject = `[Mythseal watch] ${down.length ? `${down.length} down` : 'recovered'}: ${changes.map(c => `${c.id} ${c.to === 'ok' ? 'ok' : 'down'}`).join('; ')}`.slice(0, 180);
  const lines = [
    `Mythseal watch, ${nowIso}`,
    '',
    'Changed:',
    ...changes.map(c => `- ${c.id}: ${c.from} -> ${c.to} (${c.detail})`),
    '',
    'All probes now:',
    ...Object.entries(states).sort(([a], [b]) => a.localeCompare(b)).map(([id, s]) => `- ${id}: ${s.state} since ${s.since} (${s.detail})`),
  ];
  if (changes.some(c => c.to !== 'ok' && / health$/.test(c.id) && /HTTP 503/.test(c.detail))) lines.push('', HEALTH_503_HINT);
  lines.push('', 'Check the Supabase dashboard (project status) and Workers observability. This mail is sent only when a state changes.');
  return { subject, text: lines.join('\n') };
}

export async function sendAlert(mail, alert, { fetchImpl = fetch } = {}) {
  try {
    const response = await fetchImpl(RESEND_EMAILS_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${mail.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: mail.from, to: [mail.to], subject: alert.subject, text: alert.text }),
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    await response.body?.cancel?.();
    return response.ok;
  } catch {
    return false;
  }
}

/** Durable Object store client: read() and write(states) over the WATCH_STATE binding. */
export function createStateStore(env) {
  const namespace = env?.WATCH_STATE;
  if (!namespace || typeof namespace.idFromName !== 'function') return null;
  const stub = namespace.get(namespace.idFromName('mythseal-watch'));
  const call = async (path, body) => {
    const response = await stub.fetch(`https://watch-state.internal${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    });
    if (!response.ok) throw new Error('watch_state_failed');
    return response.json();
  };
  return {
    read: async () => (await call('/read')).probes ?? {},
    write: async probes => { await call('/write', { probes }); },
  };
}

/** One watch run. Returns a summary of fixed codes for the log; never secrets or addresses. */
export async function runWatch(env = {}, {
  fetchImpl = fetch,
  store = createStateStore(env),
  now = () => new Date(),
  log = message => console.log(message),
} = {}) {
  const config = readWatchConfig(env);
  const nowIso = now().toISOString();
  if (!store) {
    log(JSON.stringify({ watch: 'skipped', reason: 'watch_state_unbound' }));
    return { ran: false, reason: 'watch_state_unbound' };
  }
  const observed = {};
  await Promise.all(config.probes.map(async probe => {
    observed[probe.id] = await runProbe(probe, { fetchImpl, supabaseKey: config.supabaseKey });
  }));
  const previous = await store.read();
  const { next, changes } = foldObservations(previous, observed, { confirmRuns: config.confirmRuns, nowIso });
  let mailed = false;
  if (changes.length && config.mail) {
    mailed = await sendAlert(config.mail, renderAlert(changes, next, { nowIso }), { fetchImpl });
    if (!mailed) {
      // Keep the old states so the next run tries again; a lost alert is worse than a late one.
      log(JSON.stringify({ watch: 'alert_failed', changes: changes.length }));
      return { ran: true, changes: changes.length, mailed: false, problems: config.problems };
    }
  }
  await store.write(next);
  const summary = { ran: true, probes: config.probes.length, down: Object.values(next).filter(s => s.state !== 'ok').length, changes: changes.length, mailed, problems: config.problems };
  log(JSON.stringify({ watch: 'done', ...summary }));
  return summary;
}

/** SQLite-backed Durable Object holding the last confirmed state of each probe. */
export class WatchState {
  constructor(state) {
    this.state = state;
  }

  async fetch(request) {
    if (request.method !== 'POST') return new Response(null, { status: 405 });
    const path = new URL(request.url).pathname;
    if (path === '/read') {
      return Response.json({ probes: (await this.state.storage.get(STATE_KEY)) ?? {} });
    }
    if (path === '/write') {
      let body;
      try { body = await request.json(); } catch { return new Response(null, { status: 400 }); }
      if (!body || typeof body.probes !== 'object' || Array.isArray(body.probes)) return new Response(null, { status: 400 });
      await this.state.storage.put(STATE_KEY, body.probes);
      return Response.json({ ok: true });
    }
    return new Response(null, { status: 404 });
  }
}

export default {
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(runWatch(env).catch(() => console.log(JSON.stringify({ watch: 'failed' }))));
  },
  // Route-less: no route or workers.dev address reaches this; answer nothing useful if one does.
  async fetch() {
    return new Response('Not found', { status: 404 });
  },
};
