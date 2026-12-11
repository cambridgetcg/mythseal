#!/usr/bin/env node
// Owner-only helper to derive the Cloudflare Worker secret `REVIEW_CODE_HMAC`
// in the W6 `<64-hex hmac>.<16-hex key check>` format from hidden input
// (docs/HOSTING.md, docs/ACCOUNTS.md, docs/STAGING-RUNBOOK.md, server/auth-guard.mjs).
//
// Usage:
//   node tools/review-code-hmac.mjs
//   node tools/review-code-hmac.mjs | npx wrangler secret put REVIEW_CODE_HMAC
//   printf '%s\n%s\n%s\n' "$EMAIL" "$CODE" "$KEY" | node tools/review-code-hmac.mjs --stdin
//
// Security rules:
// - Never accepts secrets on the command line (argv appears in process lists and shell history).
// - Prompts go to stderr with zero character echo; stdout emits ONLY the derived secret value.
// - Never prints or logs REVIEW_EMAIL, the 6-digit review code, or EMAIL_HMAC_KEY.
// - Self-verifies the derived value through reviewPathConfig() and matchesReviewCredentials()
//   before writing anything to stdout.

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatReviewCodeSecret, reviewPathConfig } from '../server/auth-guard.mjs';
import { matchesReviewCredentials } from '../server/auth-proofs.mjs';

const REVIEW_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REVIEW_CODE_RE = /^\d{6}$/;
const REVIEW_SECRET_WITH_CHECK_RE = /^[0-9a-f]{64}\.[0-9a-f]{16}$/;
const MAX_STDIN_BYTES = 16 * 1024;
const BRACKETED_PASTE_RE = /\x1b\[20[01]~/g;

export class ReviewCodeHmacError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ReviewCodeHmacError';
  }
}

const stop = message => { throw new ReviewCodeHmacError(message); };

export const USAGE = [
  'Usage:',
  '  node tools/review-code-hmac.mjs',
  '  node tools/review-code-hmac.mjs | npx wrangler secret put REVIEW_CODE_HMAC',
  '  node tools/review-code-hmac.mjs --stdin [--no-newline]',
  '',
  'Derives REVIEW_CODE_HMAC (<64-hex hmac>.<16-hex key check>) for OD9(b) App Review sign-in.',
  'Reads REVIEW_EMAIL, 6-digit review code, and EMAIL_HMAC_KEY from hidden TTY input (or 3 lines',
  'with --stdin). Secrets are never accepted via command-line arguments and are never echoed.',
].join('\n');

export function parseArgs(argv = []) {
  const opts = { help: false, stdin: false, noNewline: false };
  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--stdin') opts.stdin = true;
    else if (arg === '--no-newline') opts.noNewline = true;
    else {
      // Never echo `arg` in case the caller mistakenly passed a secret on argv.
      stop('Unexpected argument. Secrets must never be passed on the command line; run interactively in a TTY or pass --stdin.');
    }
  }
  return opts;
}

export async function deriveReviewCodeSecret({ email, code, emailHmacKey } = {}) {
  if (typeof email !== 'string') stop('REVIEW_EMAIL is required.');
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || normalizedEmail.length > 254 || !REVIEW_EMAIL_RE.test(normalizedEmail)) {
    stop('REVIEW_EMAIL must be a valid email address (at most 254 characters).');
  }

  if (typeof code !== 'string') stop('Review code is required.');
  const normalizedCode = code.trim();
  if (!REVIEW_CODE_RE.test(normalizedCode)) {
    stop('Review code must be exactly 6 ASCII digits.');
  }

  if (typeof emailHmacKey !== 'string' || emailHmacKey.trim() === '') {
    stop('EMAIL_HMAC_KEY is required.');
  }
  if (emailHmacKey !== emailHmacKey.trim()) {
    stop('EMAIL_HMAC_KEY must not contain leading or trailing whitespace.');
  }

  const secret = await formatReviewCodeSecret(emailHmacKey, normalizedEmail, normalizedCode);
  if (!REVIEW_SECRET_WITH_CHECK_RE.test(secret)) {
    stop('Derived REVIEW_CODE_HMAC did not match the expected <64-hex>.<16-hex> format.');
  }

  // Self-verify round-trip against the live Worker config and credential verifier.
  const dummyPassword = 'self-check-placeholder-password-32ch';
  const cfg = await reviewPathConfig({
    EMAIL_HMAC_KEY: emailHmacKey,
    REVIEW_EMAIL: normalizedEmail,
    REVIEW_CODE_HMAC: secret,
    REVIEW_PASSWORD: dummyPassword,
  });
  if (cfg.state !== 'ready' || !cfg.codeHmac) {
    stop(`Derived REVIEW_CODE_HMAC failed reviewPathConfig self-check (state=${cfg.state}).`);
  }
  const matched = await matchesReviewCredentials(
    {
      EMAIL_HMAC_KEY: emailHmacKey,
      REVIEW_EMAIL: normalizedEmail,
      REVIEW_CODE_HMAC: cfg.codeHmac,
      REVIEW_PASSWORD: dummyPassword,
    },
    normalizedEmail,
    normalizedCode,
  );
  if (!matched) {
    stop('Derived REVIEW_CODE_HMAC failed matchesReviewCredentials self-check.');
  }

  return {
    secret,
    shortKeyWarning: emailHmacKey.length < 32,
  };
}

/** Reads a single hidden line from a TTY stream without echoing any characters. */
export function readHiddenLine(input, promptOut, promptText, state = { skipLeadingLf: false }) {
  return new Promise((resolve, reject) => {
    const chars = [];
    const hasRawMode = typeof input.setRawMode === 'function';
    const wasRaw = hasRawMode ? Boolean(input.isRaw) : false;
    let settled = false;

    const cleanup = () => {
      input.off('data', onData);
      input.off('end', onEnd);
      input.off('error', onError);
      if (hasRawMode) {
        try { input.setRawMode(wasRaw); } catch {}
      }
      if (typeof input.pause === 'function') input.pause();
    };

    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      promptOut.write('\n');
      if (err) reject(err);
      else resolve(value);
    };

    const onError = err => finish(err instanceof Error ? err : new ReviewCodeHmacError('Failed to read hidden input.'));

    const onEnd = () => {
      if (chars.length > 0) finish(null, chars.join(''));
      else finish(new ReviewCodeHmacError('Unexpected end of input before completing hidden prompts.'));
    };

    const onData = raw => {
      const text = (typeof raw === 'string' ? raw : raw.toString('utf8')).replace(BRACKETED_PASTE_RE, '');
      for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];
        const code = ch.charCodeAt(0);
        if (state.skipLeadingLf) {
          state.skipLeadingLf = false;
          if (ch === '\n') continue;
        }
        if (ch === '\x03') {
          finish(new ReviewCodeHmacError('Aborted by user.'));
          return;
        }
        if (ch === '\x04') {
          if (chars.length > 0) finish(null, chars.join(''));
          else finish(new ReviewCodeHmacError('Unexpected end of input before completing hidden prompts.'));
          return;
        }
        if (ch === '\r' || ch === '\n') {
          if (ch === '\r' && text[i + 1] !== '\n') {
            state.skipLeadingLf = true;
          }
          finish(null, chars.join(''));
          return;
        }
        if (ch === '\x7f' || ch === '\x08') {
          chars.pop();
          continue;
        }
        if (code < 0x20) continue;
        chars.push(ch);
      }
    };

    promptOut.write(promptText);
    if (hasRawMode) input.setRawMode(true);
    if (typeof input.resume === 'function') input.resume();
    input.on('data', onData);
    input.on('end', onEnd);
    input.on('error', onError);
  });
}

/** Reads exactly 3 newline-separated lines from non-TTY stdin (`--stdin` mode). */
export function readLinesFromStdin(input) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      input.off('data', onData);
      input.off('end', onEnd);
      input.off('error', onError);
      if (err) reject(err);
      else resolve(value);
    };

    const onError = err => finish(err instanceof Error ? err : new ReviewCodeHmacError('Failed to read stdin.'));
    const onData = chunk => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
      totalBytes += buf.length;
      if (totalBytes > MAX_STDIN_BYTES) {
        finish(new ReviewCodeHmacError(`Stdin input exceeds ${MAX_STDIN_BYTES} bytes.`));
        return;
      }
      chunks.push(buf);
    };
    const onEnd = () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const lines = raw.split(/\r?\n/);
      if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
      if (lines.length !== 3) {
        finish(new ReviewCodeHmacError('Expected exactly 3 lines on stdin: REVIEW_EMAIL, 6-digit review code, and EMAIL_HMAC_KEY.'));
        return;
      }
      finish(null, { email: lines[0], code: lines[1], emailHmacKey: lines[2] });
    };

    if (typeof input.resume === 'function') input.resume();
    input.on('data', onData);
    input.on('end', onEnd);
    input.on('error', onError);
  });
}

export async function runReviewCodeHmac({
  args = [],
  stdin = process.stdin,
  stdout = process.stdout,
  stderr = process.stderr,
} = {}) {
  const opts = parseArgs(args);
  if (opts.help) {
    stderr.write(`${USAGE}\n`);
    return { help: true, secret: null };
  }

  let inputs;
  if (opts.stdin) {
    inputs = await readLinesFromStdin(stdin);
  } else {
    if (!stdin.isTTY) {
      stop('Interactive hidden input requires a TTY. Run in a terminal, or pass --stdin to read 3 lines (REVIEW_EMAIL, 6-digit code, EMAIL_HMAC_KEY).');
    }
    const ttyState = { skipLeadingLf: false };
    const email = await readHiddenLine(stdin, stderr, 'REVIEW_EMAIL (hidden): ', ttyState);
    const code = await readHiddenLine(stdin, stderr, '6-digit review code (hidden): ', ttyState);
    const emailHmacKey = await readHiddenLine(stdin, stderr, 'EMAIL_HMAC_KEY (hidden): ', ttyState);
    inputs = { email, code, emailHmacKey };
  }

  const { secret, shortKeyWarning } = await deriveReviewCodeSecret(inputs);
  if (shortKeyWarning) {
    stderr.write('Note: EMAIL_HMAC_KEY is shorter than 32 characters; production keys should be 32+ random characters.\n');
  }

  const appendNewline = !opts.noNewline && Boolean(stdout.isTTY);
  stdout.write(appendNewline ? `${secret}\n` : secret);
  if (stderr.isTTY) {
    stderr.write('Derived and verified REVIEW_CODE_HMAC (<64-hex>.<16-hex>).\n');
  }
  return { help: false, secret };
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isDirectRun) {
  runReviewCodeHmac({ args: process.argv.slice(2) }).catch(err => {
    const message = err instanceof ReviewCodeHmacError ? err.message : 'Failed to derive REVIEW_CODE_HMAC.';
    process.stderr.write(`Error: ${message}\n`);
    process.exitCode = 1;
  });
}
