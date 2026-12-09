/**
 * Submit all canonical sitemap URLs for mythseal.com to IndexNow
 * (Bing, Yandex, Seznam, Naver — directly feeding Bing & ChatGPT Search discovery).
 *
 * Usage:
 *   node tools/seo/indexnow.mjs --dry-run   Validate payload & check live key file without submitting
 *   node tools/seo/indexnow.mjs             Verify live key file and POST all sitemap URLs to api.indexnow.org
 */
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { INDEXNOW_KEY, INDEXNOW_KEY_FILE, SITE_ORIGIN } from './data.mjs';

const ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)));
export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';

export async function buildIndexNowPayload(root = ROOT) {
  const sitemap = await readFile(join(root, 'sitemap.xml'), 'utf8');
  const urlList = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  if (urlList.length === 0) throw new Error('sitemap.xml contains no <loc> URLs.');
  const host = new URL(SITE_ORIGIN).host;
  return {
    host,
    key: INDEXNOW_KEY,
    keyLocation: `${SITE_ORIGIN}/${INDEXNOW_KEY_FILE}`,
    urlList,
  };
}

export async function submitIndexNow({ root = ROOT, dryRun = false, fetchImpl = fetch } = {}) {
  const payload = await buildIndexNowPayload(root);
  if (dryRun) {
    return { dryRun: true, endpoint: INDEXNOW_ENDPOINT, urlCount: payload.urlList.length, keyLocation: payload.keyLocation };
  }

  // Confirm the public verification key file is live on mythseal.com before pinging IndexNow.
  const keyRes = await fetchImpl(payload.keyLocation, { signal: AbortSignal.timeout(15000) });
  const keyText = (await keyRes.text()).trim();
  if (keyRes.status !== 200 || keyText !== INDEXNOW_KEY) {
    throw new Error(`IndexNow key file not live yet at ${payload.keyLocation} (HTTP ${keyRes.status}). Deploy first.`);
  }

  const res = await fetchImpl(INDEXNOW_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000),
  });
  const body = await res.text();
  if (![200, 202].includes(res.status)) {
    throw new Error(`IndexNow submission failed (HTTP ${res.status}): ${body.slice(0, 300)}`);
  }
  return {
    ok: true,
    status: res.status,
    endpoint: INDEXNOW_ENDPOINT,
    keyLocation: payload.keyLocation,
    submittedUrls: payload.urlList.length,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dryRun = process.argv.includes('--dry-run');
  const result = await submitIndexNow({ dryRun });
  console.log(JSON.stringify(result, null, 2));
}
