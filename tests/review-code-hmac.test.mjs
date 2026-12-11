import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  computeReviewKeyCheck,
  formatReviewCodeSecret,
  reviewPathConfig,
} from '../server/auth-guard.mjs';
import { computeReviewCodeHmac, matchesReviewCredentials } from '../server/auth-proofs.mjs';
import {
  ReviewCodeHmacError,
  deriveReviewCodeSecret,
  parseArgs,
  runReviewCodeHmac,
} from '../tools/review-code-hmac.mjs';

const TOOL_PATH = fileURLToPath(new URL('../tools/review-code-hmac.mjs', import.meta.url));
const TEST_EMAIL = 'review-bot@example.invalid';
const TEST_CODE = '482913';
const TEST_KEY = 'synthetic-review-email-hmac-key-for-unit-tests-0123456789';

function createBufferStream({ isTTY = false } = {}) {
  const chunks = [];
  return {
    isTTY,
    write(chunk) {
      chunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
      return true;
    },
    text() {
      return chunks.join('');
    },
  };
}

function createMockTtyInput() {
  const stream = new PassThrough();
  stream.isTTY = true;
  stream.isRaw = false;
  stream.rawTransitions = [];
  stream.setRawMode = flag => {
    stream.isRaw = Boolean(flag);
    stream.rawTransitions.push(stream.isRaw);
  };
  return stream;
}

test('deriveReviewCodeSecret produces exact W6 <64-hex>.<16-hex> secret verified by Worker config and credential check', async () => {
  const { secret, shortKeyWarning } = await deriveReviewCodeSecret({
    email: '  Review-Bot@Example.Invalid  ',
    code: ` ${TEST_CODE} `,
    emailHmacKey: TEST_KEY,
  });
  assert.equal(shortKeyWarning, false);

  const expected = await formatReviewCodeSecret(TEST_KEY, TEST_EMAIL, TEST_CODE);
  assert.equal(secret, expected);
  assert.match(secret, /^[0-9a-f]{64}\.[0-9a-f]{16}$/);

  const [hmacPart, keyCheckPart] = secret.split('.');
  assert.equal(hmacPart, await computeReviewCodeHmac(TEST_KEY, TEST_EMAIL, TEST_CODE));
  assert.equal(keyCheckPart, await computeReviewKeyCheck(TEST_KEY));

  const env = {
    EMAIL_HMAC_KEY: TEST_KEY,
    REVIEW_EMAIL: TEST_EMAIL,
    REVIEW_CODE_HMAC: secret,
    REVIEW_PASSWORD: 'synthetic-review-password-32-chars!!',
  };
  const cfg = await reviewPathConfig(env);
  assert.equal(cfg.state, 'ready');
  assert.equal(cfg.email, TEST_EMAIL);
  assert.equal(cfg.codeHmac, hmacPart);
  assert.equal(await matchesReviewCredentials({ ...env, REVIEW_CODE_HMAC: cfg.codeHmac }, TEST_EMAIL, TEST_CODE), true);
  assert.equal(await matchesReviewCredentials({ ...env, REVIEW_CODE_HMAC: cfg.codeHmac }, TEST_EMAIL, '000000'), false);
});

test('deriveReviewCodeSecret flags short keys and rejects malformed inputs without echoing secrets', async () => {
  const short = await deriveReviewCodeSecret({
    email: TEST_EMAIL,
    code: TEST_CODE,
    emailHmacKey: 'short-test-key-16',
  });
  assert.equal(short.shortKeyWarning, true);

  const secretEmail = 'not-an-email-SENSITIVE-TOKEN';
  await assert.rejects(
    deriveReviewCodeSecret({ email: secretEmail, code: TEST_CODE, emailHmacKey: TEST_KEY }),
    err => err instanceof ReviewCodeHmacError && !err.message.includes(secretEmail),
  );

  for (const badCode of ['', '12345', '1234567', '12ab56']) {
    await assert.rejects(
      deriveReviewCodeSecret({ email: TEST_EMAIL, code: badCode, emailHmacKey: TEST_KEY }),
      err => err instanceof ReviewCodeHmacError && (!badCode || !err.message.includes(badCode)),
    );
  }

  const paddedKey = ' secret-key-with-leading-space-999 ';
  await assert.rejects(
    deriveReviewCodeSecret({ email: TEST_EMAIL, code: TEST_CODE, emailHmacKey: paddedKey }),
    err => err instanceof ReviewCodeHmacError && !err.message.includes('secret-key-with-leading-space'),
  );

  await assert.rejects(
    deriveReviewCodeSecret({ email: TEST_EMAIL, code: TEST_CODE, emailHmacKey: '   ' }),
    ReviewCodeHmacError,
  );
});

test('parseArgs accepts safe flags and rejects argv secrets without echoing them', () => {
  assert.deepEqual(parseArgs([]), { help: false, stdin: false, noNewline: false });
  assert.deepEqual(parseArgs(['--help']), { help: true, stdin: false, noNewline: false });
  assert.deepEqual(parseArgs(['-h']), { help: true, stdin: false, noNewline: false });
  assert.deepEqual(parseArgs(['--stdin', '--no-newline']), { help: false, stdin: true, noNewline: true });

  for (const bad of ['--key=LEAKED_SECRET_KEY', 'LEAKED_POSITIONAL', '--code', '482913']) {
    assert.throws(
      () => parseArgs([bad]),
      err => err instanceof ReviewCodeHmacError && !err.message.includes(bad),
    );
  }
});

test('runReviewCodeHmac reads hidden TTY prompts with zero echo, backspace/paste support, and raw stdout when piped', async () => {
  const stdin = createMockTtyInput();
  const stdout = createBufferStream({ isTTY: false });
  const stderrChunks = [];
  let promptCount = 0;

  const stderr = {
    isTTY: true,
    write(chunk) {
      const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      stderrChunks.push(text);
      if (text.includes('REVIEW_EMAIL')) {
        promptCount += 1;
        // Type with a typo + Backspace (\x7f) and CRLF split across chunks.
        queueMicrotask(() => {
          stdin.write(`${TEST_EMAIL}X\x7f\r`);
        });
      } else if (text.includes('6-digit review code')) {
        promptCount += 1;
        // Leading LF from previous CRLF + ignored control char + valid 6-digit code.
        queueMicrotask(() => {
          stdin.write(`\n\x01${TEST_CODE}\r\n`);
        });
      } else if (text.includes('EMAIL_HMAC_KEY')) {
        promptCount += 1;
        // Bracketed paste around key.
        queueMicrotask(() => {
          stdin.write(`\x1b[200~${TEST_KEY}\x1b[201~\r`);
        });
      }
      return true;
    },
  };

  const result = await runReviewCodeHmac({ args: [], stdin, stdout, stderr });
  const expected = await formatReviewCodeSecret(TEST_KEY, TEST_EMAIL, TEST_CODE);
  const keyCheck = await computeReviewKeyCheck(TEST_KEY);

  assert.equal(promptCount, 3);
  assert.equal(result.secret, expected);
  // Piped stdout (isTTY: false) omits trailing newline for `wrangler secret put`.
  assert.equal(stdout.text(), expected);
  assert.equal(stdin.isRaw, false, 'raw mode is restored after hidden prompts');
  assert.deepEqual(stdin.rawTransitions, [true, false, true, false, true, false]);

  const errText = stderrChunks.join('');
  assert.equal(errText.includes(TEST_EMAIL), false, 'email never echoed to stderr');
  assert.equal(errText.includes(TEST_CODE), false, 'review code never echoed to stderr');
  assert.equal(errText.includes(TEST_KEY), false, 'HMAC key never echoed to stderr');
  assert.equal(errText.includes(expected), false, 'derived secret never written to stderr');
  assert.equal(errText.includes(keyCheck), false, 'key check never written to stderr');
});

test('runReviewCodeHmac aborts cleanly on Ctrl+C and restores TTY raw mode', async () => {
  const stdin = createMockTtyInput();
  const stdout = createBufferStream({ isTTY: true });
  const stderr = {
    isTTY: true,
    write(chunk) {
      if (String(chunk).includes('REVIEW_EMAIL')) {
        queueMicrotask(() => stdin.write('partial-secret\x03'));
      }
      return true;
    },
  };

  await assert.rejects(
    runReviewCodeHmac({ args: [], stdin, stdout, stderr }),
    err => err instanceof ReviewCodeHmacError && /Aborted/.test(err.message),
  );
  assert.equal(stdin.isRaw, false, 'raw mode restored on Ctrl+C abort');
  assert.equal(stdout.text(), '', 'nothing written to stdout on abort');
});

test('CLI subprocess: --stdin derives exact secret with no trailing newline and rejects unsafe invocations', async () => {
  const expected = await formatReviewCodeSecret(TEST_KEY, TEST_EMAIL, TEST_CODE);

  // 1. Valid 3-line CRLF stdin with --stdin.
  const ok = spawnSync(process.execPath, [TOOL_PATH, '--stdin'], {
    input: `${TEST_EMAIL}\r\n${TEST_CODE}\r\n${TEST_KEY}\r\n`,
    encoding: 'utf8',
  });
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout, expected);
  assert.equal(ok.stderr.includes(TEST_KEY), false);
  assert.equal(ok.stderr.includes(TEST_CODE), false);
  assert.equal(ok.stderr.includes(TEST_EMAIL), false);

  // 2. Non-TTY stdin without --stdin fails closed.
  const noFlag = spawnSync(process.execPath, [TOOL_PATH], {
    input: `${TEST_EMAIL}\n${TEST_CODE}\n${TEST_KEY}\n`,
    encoding: 'utf8',
  });
  assert.equal(noFlag.status, 1);
  assert.equal(noFlag.stdout, '');
  assert.match(noFlag.stderr, /requires a TTY|--stdin/);

  // 3. Argv secret rejected without echoing secret.
  const argvSecret = spawnSync(process.execPath, [TOOL_PATH, '--key=DO_NOT_ECHO_ME_12345'], {
    input: '',
    encoding: 'utf8',
  });
  assert.equal(argvSecret.status, 1);
  assert.equal(argvSecret.stdout, '');
  assert.equal(argvSecret.stderr.includes('DO_NOT_ECHO_ME_12345'), false);
  assert.match(argvSecret.stderr, /never be passed on the command line/i);

  // 4. Wrong line count fails closed without echoing lines.
  const twoLines = spawnSync(process.execPath, [TOOL_PATH, '--stdin'], {
    input: `${TEST_EMAIL}\n${TEST_CODE}\n`,
    encoding: 'utf8',
  });
  assert.equal(twoLines.status, 1);
  assert.equal(twoLines.stdout, '');
  assert.equal(twoLines.stderr.includes(TEST_EMAIL), false);
  assert.match(twoLines.stderr, /Expected exactly 3 lines/);

  // 5. --help exits 0 and writes usage to stderr only.
  const help = spawnSync(process.execPath, [TOOL_PATH, '--help'], {
    input: '',
    encoding: 'utf8',
  });
  assert.equal(help.status, 0);
  assert.equal(help.stdout, '');
  assert.match(help.stderr, /REVIEW_CODE_HMAC/);
});
