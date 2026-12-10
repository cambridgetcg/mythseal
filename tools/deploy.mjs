import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, readFile, writeFile } from 'node:fs/promises';
import { devNull } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from './build.mjs';
import {
  assertNotProductionOrigin,
  assertNotProductionRef,
  extractSupabaseRefFromUrl,
} from './supabase-guard.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const ACCOUNT_ID = 'cf4198e651bf3009877d49f688c9d88e';
const WRANGLER_VERSION = '4.136.1';
export const RELEASE_FENCE_COMMIT = '7a7d03e';
export const ALLOWED_APEX_SECRETS = Object.freeze([
  'SUPABASE_PUBLISHABLE_KEY',
  'STEPUP_KEY',
  'EMAIL_HMAC_KEY',
  'RPC_PROOF_KEY',
  'NATIVE_SESSION_KEYS',
  'REVIEW_EMAIL',
  'REVIEW_CODE_HMAC',
  'REVIEW_PASSWORD',
  'REVIEW_TRADER_COUNTERPARTY_ID',
  'MARKET_BETA_HEALTH_TOKEN',
]);

const REVIEW_SECRETS = Object.freeze(['REVIEW_EMAIL', 'REVIEW_CODE_HMAC', 'REVIEW_PASSWORD']);
const hasBinding = (list, name) => Array.isArray(list) && list.some(binding => (binding?.name ?? binding?.binding) === name);
export const isPlaceholderHyperdriveId = id => typeof id !== 'string' || !/^[0-9a-f]{32}$/i.test(id.trim());

/** Computes the secret bindings required before deploying a Worker config (§6.5, review O2).
 * Phase 3: a bound AUTH_GUARD makes every sign-in hash with EMAIL_HMAC_KEY and turns on step-up
 * and deletion (STEPUP_KEY, RPC_PROOF_KEY); a bound MAILER sends step-up codes (STEPUP_KEY).
 * Phase 5: NATIVE_ENABLED seals native sessions with NATIVE_SESSION_KEYS. Missing any of these
 * fails sign-in or deletion closed for every player, so the deploy stops instead. */
export function requiredSecretsForConfig(settings) {
  const required = ['SUPABASE_PUBLISHABLE_KEY'];
  const add = (...names) => { for (const name of names) if (!required.includes(name)) required.push(name); };
  if (hasBinding(settings?.durable_objects?.bindings, 'AUTH_GUARD')) {
    add('EMAIL_HMAC_KEY', 'STEPUP_KEY', 'RPC_PROOF_KEY');
  }
  if (hasBinding(settings?.services, 'MAILER')) add('STEPUP_KEY');
  if (settings?.vars?.NATIVE_ENABLED === 'true') add('NATIVE_SESSION_KEYS');
  return required;
}

/** Secrets that must travel together, judged from the names already set on the Worker:
 * the OD9(b) review sign-in needs all three REVIEW_* secrets plus EMAIL_HMAC_KEY. */
export function secretSetProblems(presentNames) {
  const present = new Set(presentNames);
  const review = REVIEW_SECRETS.filter(name => present.has(name));
  if (!review.length) return [];
  const missing = [...REVIEW_SECRETS, 'EMAIL_HMAC_KEY'].filter(name => !present.has(name));
  return missing.length ? [`review sign-in (OD9b) has ${review.join(', ')} but is missing ${missing.join(', ')}`] : [];
}

/** Configuration gaps worth a warning: they fail closed (503) rather than lock players out.
 * `secretNames` (the secret names already set on the Worker; empty on a dry run) lets it judge
 * secrets that only work alongside a binding. */
export function configWarnings(settings, { staging = false, secretNames = [] } = {}) {
  const warnings = [];
  const vars = settings?.vars ?? {};
  const secrets = new Set(secretNames);
  const authGuard = hasBinding(settings?.durable_objects?.bindings, 'AUTH_GUARD');
  if (authGuard && !hasBinding(settings?.kv_namespaces, 'ERASURE_LIST')) {
    warnings.push('AUTH_GUARD is bound but ERASURE_LIST is not: account deletion answers 503 deletion_unavailable (review D2).');
  }
  if (!authGuard && REVIEW_SECRETS.some(name => secrets.has(name))) {
    warnings.push('REVIEW_* secrets are set but AUTH_GUARD is not bound: review sign-in needs AUTH_GUARD and answers 503 guard_unavailable without it (review S1).');
  }
  if (authGuard && !hasBinding(settings?.ratelimits, 'ACCOUNT_SENSITIVE')) {
    warnings.push('AUTH_GUARD is bound but ACCOUNT_SENSITIVE is not: step-up and deletion routes answer 503.');
  }
  if (authGuard && !hasBinding(settings?.services, 'MAILER')) {
    warnings.push('AUTH_GUARD is bound but MAILER is not: step-up codes answer 503 email_unavailable.');
  }
  if (!hasBinding(settings?.ratelimits, 'PUBLIC_IP')) {
    warnings.push('PUBLIC_IP is not bound: /api/v1/health and the deletion status route answer 503, so the health route cannot show a paused backend.');
  }
  if (Array.isArray(settings?.hyperdrive) && settings.hyperdrive.some(h => isPlaceholderHyperdriveId(h?.id))) {
    warnings.push('HYPERDRIVE binding has a placeholder id: create the staging Hyperdrive config (game_api_worker role) and replace the id in wrangler.staging.jsonc before deploying.');
  }
  if (vars.MARKET_BETA_ENABLED === 'true' && !hasBinding(settings?.hyperdrive, 'HYPERDRIVE')) {
    warnings.push('MARKET_BETA_ENABLED is "true" but HYPERDRIVE is not bound: all /api/v1/ledger/* routes answer 503 TRADING_DB_UNAVAILABLE.');
  }
  if (!staging && vars.MARKET_BETA_ENABLED === 'true') {
    warnings.push('MARKET_BETA_ENABLED is "true": confirm the LG10 consolidated Phase T ledger migration is applied in production and G-T passed on staging before this deploy.');
  }
  const migrationNotes = [
    ['JOURNEY_V2_ENABLED', ['20260922210000']],
    ['JOURNEY_V3_ENABLED', ['20260923000000']],
    // M10: 20261212000000 goes in only together with 20261213000200 (shelf_known_writer_only).
    ['ACCOUNT_CONTROLS_ENABLED', ['20261212000000', '20261213000200']],
    // 20261213000500 adds mythseal_session_end, which sign-out calls best effort.
    ['SESSION_REGISTRY_ENABLED', ['20261212000000', '20261213000500']],
    // The purge is best effort: without its migration the call fails quietly after the reply.
    ['ACCOUNT_PURGE_ENABLED', ['20261213000400']],
  ];
  if (!staging) {
    for (const [flag, versions] of migrationNotes) {
      if (vars[flag] !== 'true') continue;
      const which = versions.length === 1 ? `migration ${versions[0]} is` : `migrations ${versions.join(' and ')} are`;
      warnings.push(`${flag} is "true": confirm ${which} applied in production before this deploy.`);
    }
  }
  return warnings;
}

/** Inline probe run as a child Node process through the deploy helper's `execute` seam, so tests
 * stub it like every other hosted contact. It resolves the SUPABASE_URL host and requests
 * /auth/v1/health (with SUPABASE_PUBLISHABLE_KEY from the environment as `apikey` when set), and
 * prints only { resolved, status, keyed } (config A5). */
export const SUPABASE_PROBE_SCRIPT = `
const out = { resolved: false, status: null, keyed: Boolean(process.env.SUPABASE_PUBLISHABLE_KEY) };
try {
  const url = new URL(process.argv[1]);
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) throw new Error('scheme');
  const { lookup } = await import('node:dns/promises');
  await lookup(url.hostname);
  out.resolved = true;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  const res = await fetch(new URL('/auth/v1/health', url), {
    headers: key ? { apikey: key } : {}, redirect: 'manual', signal: AbortSignal.timeout(10000),
  });
  out.status = res.status;
  await res.body?.cancel();
} catch {}
process.stdout.write(JSON.stringify(out));
`;

/** Classifies a probe result: healthy (200), reachable (401/403 without a key: the gateway
 * answered but needs one to report auth health), key_rejected (401/403 with a key), unresolved
 * (no DNS: deleted or, on Free, paused), unreachable (connection failed), unhealthy (any other
 * status), unknown (no usable result). */
export function classifySupabaseProbe(raw) {
  let result;
  try { result = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return { state: 'unknown', ok: false }; }
  if (!result || typeof result.resolved !== 'boolean') return { state: 'unknown', ok: false };
  if (!result.resolved) return { state: 'unresolved', ok: false };
  if (!Number.isInteger(result.status)) return { state: 'unreachable', ok: false };
  if (result.status === 200) return { state: 'healthy', ok: true, status: 200 };
  if (result.status === 401 || result.status === 403) {
    return result.keyed === true
      ? { state: 'key_rejected', ok: false, status: result.status }
      : { state: 'reachable', ok: true, status: result.status };
  }
  return { state: 'unhealthy', ok: false, status: result.status };
}
export const PRODUCTION_TARGETS = Object.freeze([
  { config: 'wrangler.jsonc', name: 'mythseal', keepVars: true },
  { config: 'wrangler.www.jsonc', name: 'mythseal-www', keepVars: false },
]);
export const STAGING_TARGETS = Object.freeze([
  { config: 'wrangler.staging.jsonc', name: 'mythseal-staging', keepVars: true },
]);
const PRODUCTION_NAMES = new Set(PRODUCTION_TARGETS.map(t => t.name));

class DeploymentError extends Error {}
const stop = message => { throw new DeploymentError(message); };

/** Stamps `X-Robots-Tag: noindex` into dist/_headers for staging builds without
 * modifying production hosting/_headers or tools/build.mjs (§6.1a, OD3c). */
export async function stampStagingNoIndexHeaders(root) {
  const headersPath = join(root, 'dist', '_headers');
  const stats = await lstat(headersPath).catch(() => null);
  if (!stats || !stats.isFile() || stats.isSymbolicLink()) return null;
  let content = await readFile(headersPath, 'utf8');
  if (!/^\s*X-Robots-Tag:/im.test(content)) {
    const suffix = content.endsWith('\n') ? '' : '\n';
    content = `${content}${suffix}  X-Robots-Tag: noindex\n`;
    await writeFile(headersPath, content, 'utf8');
  }
  const digest = createHash('sha256').update(Buffer.from(content, 'utf8')).digest('hex');
  const releasePath = join(root, 'dist', 'release.json');
  const releaseStats = await lstat(releasePath).catch(() => null);
  if (releaseStats && releaseStats.isFile() && !releaseStats.isSymbolicLink()) {
    const manifest = JSON.parse(await readFile(releasePath, 'utf8'));
    manifest.hostingHeadersSHA256 = digest;
    await writeFile(releasePath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  }
  return digest;
}

// Capture child output: provider failures and identity responses must never be
// forwarded verbatim, and deployment commands must never be retried implicitly.
export async function runDeploy({
  args = [], root = ROOT, env = process.env, execute = execFileSync,
  buildProject = build, log = console.log,
  stampStagingHeaders = stampStagingNoIndexHeaders,
} = {}) {
  if (args.some(arg => !['--dry-run', '--staging', '--require-supabase'].includes(arg)) || new Set(args).size !== args.length
    || (args.includes('--dry-run') && args.includes('--require-supabase'))) {
    stop('Usage: npm run deploy -- [--dry-run | --require-supabase] | npm run deploy:staging -- [--dry-run | --require-supabase]');
  }
  const dryRun = args.includes('--dry-run');
  const staging = args.includes('--staging');
  const requireSupabase = args.includes('--require-supabase');
  const targets = staging ? STAGING_TARGETS : PRODUCTION_TARGETS;
  const primaryConfig = targets[0].config;
  root = resolve(root);

  let primarySettings = null;
  for (const { config, name } of targets) {
    let settings;
    try { settings = JSON.parse(await readFile(join(root, config), 'utf8')); }
    catch { stop(`Cannot read ${config} as JSON; review the deployment configuration.`); }
    if (!primarySettings) primarySettings = settings;
    if (staging && PRODUCTION_NAMES.has(settings.name)) {
      stop(`Staging deploy refuses production Worker name ${settings.name} in ${config}; no deployment attempted.`);
    }
    if (!staging && settings.name === 'mythseal-staging') {
      stop(`Production deploy refuses staging Worker name in ${config}; no deployment attempted.`);
    }
    if (settings.name !== name || settings.account_id !== ACCOUNT_ID) {
      stop(`Unexpected Worker/account in ${config}; no deployment attempted.`);
    }
    if (settings.vars?.NATIVE_ENABLED === 'true') {
      if (!String(settings.vars?.NATIVE_SESSION_KID ?? '').trim() || !String(settings.vars?.NATIVE_ORIGINS ?? '').trim()) {
        stop(`Config ${config} enables NATIVE_ENABLED without NATIVE_SESSION_KID and NATIVE_ORIGINS; no deployment attempted.`);
      }
    }
    if (staging) {
      if (settings.vars?.ALLOW_INSECURE_LOCAL_AUTH === 'true') {
        stop(`Staging config ${config} must not enable ALLOW_INSECURE_LOCAL_AUTH; no deployment attempted.`);
      }
      try {
        assertNotProductionOrigin(settings.vars?.APP_ORIGIN, { rootDir: root, context: 'staging deploy' });
        assertNotProductionRef(settings.vars?.SUPABASE_URL, { rootDir: root, context: 'staging deploy' });
      } catch (error) {
        stop(error.message);
      }
      if (!dryRun && !extractSupabaseRefFromUrl(settings.vars?.SUPABASE_URL)) {
        stop(`Staging config ${config} still has placeholder SUPABASE_URL; set the staging Supabase project URL before deploying.`);
      }
      const placeholderHd = Array.isArray(settings.hyperdrive)
        ? settings.hyperdrive.find(h => isPlaceholderHyperdriveId(h?.id))
        : null;
      if (!dryRun && placeholderHd) {
        stop(`Staging config ${config} still has placeholder Hyperdrive id for ${placeholderHd.binding || 'HYPERDRIVE'}; create the staging Hyperdrive config and set its 32-hex id before deploying.`);
      }
    }
  }
  if ([env.CLOUDFLARE_ACCOUNT_ID, env.CF_ACCOUNT_ID].some(value => value && value !== ACCOUNT_ID)) {
    stop('Cloudflare account environment override does not match Mythseal; no deployment attempted.');
  }
  const childEnv = {
    ...env, CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID, CLOUDFLARE_ENV: '',
    WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true',
    WRANGLER_WRITE_LOGS: 'false', WRANGLER_LOG_SANITIZE: 'true',
  };
  const capture = (command, commandArgs, failure) => {
    try {
      return execute(command, commandArgs, {
        cwd: root, env: childEnv, encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 4 * 1024 * 1024,
      }).trim();
    } catch { stop(failure); }
  };
  const wrangler = (commandArgs, failure) => capture(process.execPath, [
    join(root, 'node_modules/wrangler/bin/wrangler.js'),
    ...commandArgs, '--env', '', '--env-file', devNull,
  ], failure);
  const requireClean = () => {
    if (capture('git', ['status', '--porcelain'], 'Cannot verify Git status; no deployment attempted.')) {
      stop('Commit or preserve outstanding work before deploying a recorded release.');
    }
  };
  if (!dryRun) {
    requireClean();
    capture('git', ['merge-base', '--is-ancestor', RELEASE_FENCE_COMMIT, 'HEAD'],
      `Refusing to deploy a build without the ${RELEASE_FENCE_COMMIT} release fence; no deployment attempted.`);
  }
  if (wrangler(['--version'], `Run npm ci to install project-local Wrangler ${WRANGLER_VERSION}.`) !== WRANGLER_VERSION) {
    stop(`Run npm ci to install project-local Wrangler ${WRANGLER_VERSION}.`);
  }

  let presentSecretNames = [];
  if (!dryRun) {
    const parse = (output, failure) => {
      try { return JSON.parse(output); } catch { stop(failure); }
    };
    const identity = parse(wrangler(['whoami', '--json', '--config', primaryConfig],
      'Cloudflare identity check failed; no deployment attempted.'),
    'Cloudflare identity response was invalid; no deployment attempted.');
    if (!identity?.loggedIn || !Array.isArray(identity.accounts) || !identity.accounts.some(account => account?.id === ACCOUNT_ID)) {
      stop('Authenticated Cloudflare identity cannot access the Mythseal account; no deployment attempted.');
    }
    const secrets = parse(wrangler(['secret', 'list', '--config', primaryConfig, '--format', 'json'],
      'Cannot verify existing account binding metadata; no deployment attempted.'),
    'Account binding metadata was invalid; no deployment attempted.');
    const requiredSecrets = requiredSecretsForConfig(primarySettings);
    const presentTextSecrets = new Set(
      Array.isArray(secrets)
        ? secrets.filter(secret => secret?.type === 'secret_text').map(secret => secret.name)
        : [],
    );
    const missingRequired = requiredSecrets.filter(name => !presentTextSecrets.has(name));
    if (!Array.isArray(secrets) || missingRequired.length > 0) {
      const verb = missingRequired.length === 1 ? 'is' : 'are';
      stop(`${missingRequired.join(', ')} ${verb} missing from the existing ${staging ? 'staging' : 'apex'} Worker; use secure owner setup before deploying.`);
    }
    const disallowed = secrets.filter(secret => !ALLOWED_APEX_SECRETS.includes(secret?.name));
    if (disallowed.length > 0) {
      stop(`Unexpected privileged secret binding found on the ${staging ? 'staging' : 'apex'} Worker; remove non-allowlisted secrets before deploying.`);
    }
    presentSecretNames = [...presentTextSecrets];
    const setProblems = secretSetProblems(presentTextSecrets);
    if (setProblems.length > 0) {
      stop(`Incomplete secret set on the ${staging ? 'staging' : 'apex'} Worker: ${setProblems.join('; ')}. Set or remove them together before deploying.`);
    }
    log(`Verified Mythseal account access and existing ${staging ? 'staging' : 'publishable-key'} binding metadata (${requiredSecrets.length} required secrets present).`);

    // Config A5: is the target Supabase project there at all? Warn by default so an incident
    // deploy (for example OTP_ENABLED off while the backend is down) can still go out.
    const supabaseUrl = primarySettings?.vars?.SUPABASE_URL;
    let probe = { state: 'unknown', ok: false };
    if (typeof supabaseUrl === 'string' && supabaseUrl) {
      try {
        probe = classifySupabaseProbe(execute(process.execPath, ['--input-type=module', '-e', SUPABASE_PROBE_SCRIPT, supabaseUrl], {
          cwd: root, env: childEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024, timeout: 30000,
        }));
      } catch { probe = { state: 'unknown', ok: false }; }
    }
    const probeText = {
      healthy: 'Supabase auth health answered 200.',
      reachable: `Supabase answered ${probe.status} without a key (reachable; set SUPABASE_PUBLISHABLE_KEY in the environment to read auth health).`,
      unresolved: 'Supabase project host does not resolve: the project may be paused or deleted. Check the dashboard.',
      unreachable: 'Supabase project host resolves but the request failed: check the network and the dashboard.',
      unhealthy: `Supabase auth health answered ${probe.status}: the project may be paused, restoring or down. Check the dashboard.`,
      key_rejected: `Supabase answered ${probe.status} to the SUPABASE_PUBLISHABLE_KEY in the environment: that key is wrong or revoked (check it matches the Worker's).`,
      unknown: 'Supabase reachability could not be checked.',
    }[probe.state];
    if (!probe.ok && requireSupabase) stop(`${probeText} --require-supabase was given; no deployment attempted.`);
    const consequence = ['unresolved', 'unreachable', 'unhealthy'].includes(probe.state) ? ' Sign-in and cloud backups fail until it is back.' : '';
    log(probe.ok ? probeText : `WARNING: ${probeText}${consequence}`);
  }
  for (const warning of configWarnings(primarySettings, { staging, secretNames: presentSecretNames })) log(`WARNING: ${warning}`);

  let release;
  try { release = await buildProject(root); }
  catch { stop('Public asset build failed; no deployment attempted. Check npm run build locally.'); }
  if (staging) {
    const digest = await stampStagingHeaders(root);
    if (digest && release) release.hostingHeadersSHA256 = digest;
  }
  if (!dryRun && !/^[a-f0-9]{40}$/.test(release.gitCommit ?? '')) {
    stop('Build has no valid source commit; no deployment attempted.');
  }
  const command = target => [
    'deploy', '--config', target.config,
    ...(target.keepVars ? ['--keep-vars'] : []),
    '--message', `Mythseal${staging ? ' staging' : ''} ${release.clientVersion} ${release.gitCommit}`,
  ];
  // Validate bundles before the first hosted mutation, even on a real release.
  for (const target of targets) {
    wrangler([...command(target), '--dry-run'], `Local bundle check failed for ${target.name}; no deployment attempted.`);
    log(`Local bundle check passed: ${target.name}.`);
  }
  if (dryRun) {
    log('Dry run complete. No hosted identity/binding checks or deployments were performed.');
    return { dryRun, staging, release };
  }
  requireClean();
  if (capture('git', ['rev-parse', 'HEAD'], 'Cannot recheck source commit; no deployment attempted.') !== release.gitCommit) {
    stop('Source commit changed during preflight; no deployment attempted.');
  }
  for (const target of targets) {
    wrangler(command(target), `Deployment command failed for ${target.name}. Inspect provider state before retrying; the Workers deploy independently.`);
    log(`Deployment command completed: ${target.name}.`);
  }
  log(`Deployed Mythseal${staging ? ' staging' : ''} ${release.clientVersion} from ${release.gitCommit}. Verify release.json and account readiness before recording success.`);
  return { dryRun, staging, release };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await runDeploy({ args: process.argv.slice(2) }); }
  catch (error) {
    console.error(error instanceof DeploymentError ? error.message : 'Deployment helper failed; inspect local configuration before retrying.');
    process.exitCode = 1;
  }
}
