// Downloads and decompresses the raw JMdict XML that `npm run build:dictionary`
// (parse-jmdict.ts) needs - using Node's built-in fetch() and zlib instead of
// shell commands (curl, gunzip, mkdir -p), which don't exist as such on
// Windows. Works identically on Windows/macOS/Linux.
//
// Also used by scripts/kanjidic/fetch-kanjidic.mjs: `fetchGzipped(url, out)`.
import { gunzipSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_ATTEMPTS = 3;

// EDRDG's FTP mirror is a small academic server that occasionally times out
// or hangs under load - seen twice in CI in one session, both transient
// (a retry a few seconds later succeeded). A real HTTP error (404, etc.)
// isn't retried; only "never got a response at all".
async function fetchWithRetries(URL) {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      console.log(`Fetching ${URL} (attempt ${attempt}/${MAX_ATTEMPTS})...`);
      return await fetch(URL);
    } catch (error) {
      if (attempt === MAX_ATTEMPTS) throw error;
      console.log(`  ...failed (${error.message}), retrying in 5s.`);
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
}

/** Downloads a .gz file from EDRDG and writes it, decompressed, to `out`. */
export async function fetchGzipped(url, out) {
  const response = await fetchWithRetries(url);
  if (!response.ok) throw new Error(`Failed to fetch ${url}: HTTP ${response.status}`);
  const gzipped = Buffer.from(await response.arrayBuffer());

  console.log('Decompressing...');
  const xml = gunzipSync(gzipped);

  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, xml);
  console.log(`Wrote ${xml.byteLength.toLocaleString()} bytes to ${out}`);
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  await fetchGzipped('http://ftp.edrdg.org/pub/Nihongo/JMdict_e.gz', process.argv[2] ?? 'data/raw/JMdict_e');
}
