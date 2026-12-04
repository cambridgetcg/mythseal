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
]);

/** Computes the secret bindings required before deploying a Worker config (§6.5). */
export function requiredSecretsForConfig(settings) {
  const required = ['SUPABASE_PUBLISHABLE_KEY'];
  const hasAuthGuard = Array.isArray(settings?.durable_objects?.bindings)
    && settings.durable_objects.bindings.some(binding => binding?.name === 'AUTH_GUARD');
  if (hasAuthGuard) {
    required.push('EMAIL_HMAC_KEY', 'STEPUP_KEY', 'RPC_PROOF_KEY');
  }
  if (settings?.vars?.NATIVE_ENABLED === 'true') {
    required.push('NATIVE_SESSION_KEYS');
  }
  return required;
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
  if (args.some(arg => !['--dry-run', '--staging'].includes(arg)) || new Set(args).size !== args.length) {
    stop('Usage: npm run deploy -- [--dry-run] | npm run deploy:staging -- [--dry-run]');
  }
  const dryRun = args.includes('--dry-run');
  const staging = args.includes('--staging');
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
    log(`Verified Mythseal account access and existing ${staging ? 'staging' : 'publishable-key'} binding metadata (${requiredSecrets.length} required secrets present).`);
  }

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
