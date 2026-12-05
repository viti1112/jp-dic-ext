// Downloads and decompresses the raw JMdict XML that `npm run build:dictionary`
// (parse-jmdict.ts) needs - using Node's built-in fetch() and zlib instead of
// shell commands (curl, gunzip, mkdir -p), which don't exist as such on
// Windows. Works identically on Windows/macOS/Linux.
//
// Also used by scripts/kanjidic/fetch-kanjidic.mjs: `fetchGzipped(urls, out)`.
import { gunzipSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Seconds to wait before each retry; one more attempt than there are waits.
const RETRY_DELAYS_S = [5, 15, 30, 60];

// EDRDG is a small academic server that sometimes times out or hangs - in CI
// its ftp.edrdg.org name once stopped accepting connections from GitHub's
// runners for a while, while www.edrdg.org (same files) still answered. So
// attempts rotate through every given URL, waiting longer each time. A real
// HTTP error (404, etc.) isn't retried; only "never got a response at all".
async function fetchWithRetries(urls) {
  const attempts = RETRY_DELAYS_S.length + 1;
  for (let attempt = 1; ; attempt++) {
    const url = urls[(attempt - 1) % urls.length];
    try {
      console.log(`Fetching ${url} (attempt ${attempt}/${attempts})...`);
      return { url, response: await fetch(url) };
    } catch (error) {
      if (attempt === attempts) throw error;
      const delay = RETRY_DELAYS_S[attempt - 1];
      console.log(`  ...failed (${error.message}), retrying in ${delay}s.`);
      await new Promise((resolve) => setTimeout(resolve, delay * 1000));
    }
  }
}

/** Downloads a .gz file from EDRDG (the first of `urls` that answers) and writes it, decompressed, to `out`. */
export async function fetchGzipped(urls, out) {
  const { url, response } = await fetchWithRetries(Array.isArray(urls) ? urls : [urls]);
  if (!response.ok) throw new Error(`Failed to fetch ${url}: HTTP ${response.status}`);
  const gzipped = Buffer.from(await response.arrayBuffer());

  console.log('Decompressing...');
  const xml = gunzipSync(gzipped);

  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, xml);
  console.log(`Wrote ${xml.byteLength.toLocaleString()} bytes to ${out}`);
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  await fetchGzipped(
    ['https://www.edrdg.org/pub/Nihongo/JMdict_e.gz', 'http://ftp.edrdg.org/pub/Nihongo/JMdict_e.gz'],
    process.argv[2] ?? 'data/raw/JMdict_e',
  );
}
