#!/usr/bin/env node
/** Staging-only Supabase CLI guard wrapper (Phase 0 / PR0.3).
 * Refuses `db push`, `db reset`, and `migration repair` unless the resolved target
 * (--db-url, SUPABASE_DB_URL, --project-ref, or linked supabase/.temp/project-ref)
 * is explicitly non-production (does not match the production ref in wrangler.jsonc). */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { extractSupabaseRefFromUrl, isValidSupabaseRef, readProductionSupabaseRef } from './supabase-guard.mjs';

const DEFAULT_ROOT = fileURLToPath(new URL('../', import.meta.url));
const GUARDED_SUBCOMMANDS = new Set(['db:push', 'db:reset', 'migration:repair']);

function readLinkedProjectRef(rootDir) {
  const refPath = join(rootDir, 'supabase/.temp/project-ref');
  if (!existsSync(refPath)) return null;
  const raw = readFileSync(refPath, 'utf8').trim();
  return raw || null;
}

function getFlagValue(args, name) {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === name && i + 1 < args.length) return args[i + 1];
    if (args[i].startsWith(`${name}=`)) return args[i].slice(name.length + 1);
  }
  return null;
}

function isLoopbackDbUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    return ['postgres:', 'postgresql:'].includes(u.protocol) && ['localhost', '127.0.0.1', '[::1]', '::1'].includes(u.hostname);
  } catch {
    return false;
  }
}

/**
 * Pure validator for Supabase CLI arguments against the production project configured in wrangler.jsonc.
 * Returns { allowed: true, subcommand, targetKind } or throws an Error explaining why it was refused.
 */
export function validateSupabaseCliCommand(
  args,
  { rootDir = DEFAULT_ROOT, env = process.env, linkedRef = undefined } = {},
) {
  if (!Array.isArray(args) || args.length === 0) {
    throw new Error('Usage: node tools/supabase-safe.mjs <supabase subcommand...>');
  }
  const prodRef = readProductionSupabaseRef(rootDir);
  const positional = args.filter(a => !a.startsWith('-'));
  const subcommand = positional.length >= 2 ? `${positional[0]}:${positional[1]}` : positional[0] || '';

  const dbUrlFlag = getFlagValue(args, '--db-url');
  const projectRefFlag = getFlagValue(args, '--project-ref');
  const envDbUrl = typeof env?.SUPABASE_DB_URL === 'string' && env.SUPABASE_DB_URL.trim() ? env.SUPABASE_DB_URL.trim() : null;
  const resolvedLinkedRef = linkedRef !== undefined ? linkedRef : readLinkedProjectRef(rootDir);

  // Never permit the production project ref in any flag, URL, or environment variable for ANY subcommand.
  for (const [label, value] of [
    ['--db-url', dbUrlFlag],
    ['--project-ref', projectRefFlag],
    ['SUPABASE_DB_URL', envDbUrl],
  ]) {
    if (!value) continue;
    const lower = value.toLowerCase();
    const extracted = extractSupabaseRefFromUrl(lower);
    if (extracted === prodRef || lower.includes(prodRef)) {
      throw new Error(`Refusing supabase ${subcommand || 'command'}: ${label} targets the production project in wrangler.jsonc.`);
    }
  }
  if (args.some(a => a.toLowerCase().includes(prodRef))) {
    throw new Error(`Refusing supabase ${subcommand || 'command'}: argument references the production project in wrangler.jsonc.`);
  }

  if (!GUARDED_SUBCOMMANDS.has(subcommand)) {
    return { allowed: true, subcommand, targetKind: 'unguarded' };
  }

  const effectiveDbUrl = dbUrlFlag || envDbUrl;
  const usesLocal = args.includes('--local');

  if (usesLocal && !effectiveDbUrl && !args.includes('--linked')) {
    return { allowed: true, subcommand, targetKind: 'local' };
  }

  if (effectiveDbUrl) {
    if (isLoopbackDbUrl(effectiveDbUrl)) {
      return { allowed: true, subcommand, targetKind: 'loopback-db-url' };
    }
    const urlRef = extractSupabaseRefFromUrl(effectiveDbUrl);
    if (!urlRef) {
      throw new Error(`Refusing supabase ${subcommand}: could not verify a non-production Supabase ref in --db-url.`);
    }
    if (urlRef === prodRef) {
      throw new Error(`Refusing supabase ${subcommand}: --db-url targets the production project in wrangler.jsonc.`);
    }
    return { allowed: true, subcommand, targetKind: 'staging-db-url', targetRef: urlRef };
  }

  if (projectRefFlag) {
    if (!isValidSupabaseRef(projectRefFlag) || projectRefFlag.toLowerCase() === prodRef) {
      throw new Error(`Refusing supabase ${subcommand}: --project-ref must be a valid non-production staging ref.`);
    }
    return { allowed: true, subcommand, targetKind: 'staging-project-ref', targetRef: projectRefFlag.toLowerCase() };
  }

  if (!resolvedLinkedRef) {
    throw new Error(
      `Refusing supabase ${subcommand}: no explicit non-production --db-url or linked staging ref found. Pass --db-url for staging or --local.`,
    );
  }
  if (resolvedLinkedRef.toLowerCase() === prodRef || !isValidSupabaseRef(resolvedLinkedRef)) {
    throw new Error(
      `Refusing supabase ${subcommand}: linked project ref in supabase/.temp/project-ref is production or invalid. Unlink production and pass staging --db-url.`,
    );
  }
  return { allowed: true, subcommand, targetKind: 'staging-linked', targetRef: resolvedLinkedRef.toLowerCase() };
}

export function runSafeSupabase(args = process.argv.slice(2), { rootDir = DEFAULT_ROOT, env = process.env } = {}) {
  validateSupabaseCliCommand(args, { rootDir, env });
  const bin = join(rootDir, 'node_modules/.bin/supabase');
  const res = spawnSync(bin, args, { cwd: rootDir, env, stdio: 'inherit' });
  if (res.error) throw res.error;
  return res.status ?? 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    process.exitCode = runSafeSupabase();
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
