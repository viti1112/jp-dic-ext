# KanjiFlow

A Manifest V3 browser extension that gives you a contextual Japanese dictionary on any web page: hold a modifier key (configurable — Shift, Alt, or always-on), hover over Japanese text, and get the dictionary-form lookup, reading, and meaning — even when the text is conjugated, deinflects correctly for verbs and i-adjectives, and ranks homographs by real-world frequency.

Everything runs locally by default: the dictionary lives in IndexedDB (no network calls at lookup time), and the only outbound request this extension makes is to AnkiConnect on `127.0.0.1`. The one opt-in exception is the example-sentence feature, which sends the matched word to Anthropic's API using your own API key if you choose to set one up — nothing else ever leaves the machine.

![Hovering over 読みました with Shift held shows the dictionary-form lookup (読む) with its kanji readings and Tatoeba example sentences, then adds it to the mini-SRS queue](./demo/kanjiflow-demo.gif)

## Features

- **Contextual lookup** — Shift+hover (or Alt / always-on, your choice) over any Japanese text, on any page — including text inside iframes, and local `file://` pages once you allow file access for the extension.
- **Deinflection engine** — a from-scratch rule table covering every godan class, ichidan, suru, the irregular kuru (both 来る and くる spellings), and i-adjectives, with chaining (causative + passive + negative resolves correctly, e.g. 食べさせられない → 食べる).
- **Longest-match segmentation** — Japanese has no spaces; this tries substrings of decreasing length from the cursor so a short accidental match never wins over a longer conjugated word that's actually there.
- **Kanji readings** — the popup lists every kanji of the word with its on (Chinese-derived) and kun (native) readings, meanings, stroke count and school grade, and highlights the reading this word actually uses (学校 がっこう → 学 **ガク**, 校 **コウ**; 読む → 読 **よ**む), following compound sound changes like がく → がっ. Words read as a whole (今日 きょう) get no highlight rather than a wrong one.
- **Homograph frequency ranking** — when multiple entries share a reading (e.g. 橋/箸/端, all はし), they're ranked using JMdict's own frequency tags, and each gets its own clearly-separated card.
- **Built-in mini-SRS, or Anki export** — click to pin a lookup, then add it to a built-in SM-2 spaced-repetition queue (the default - works right away, nothing to install). If you already use Anki, switch to it on the options page to add cards via [AnkiConnect](https://ankiweb.net/shared/info/2055492159) instead. A dedicated review page has four tabs: **Review** (due cards as multiple choice — pick the right meaning among wrong ones, and a wrong answer brings the word back later in the session), **My words** (every saved word, kept until you delete it), **Groups** (your own named groups of words — pick a group right in the popup when adding a word, open a group to remove words from it, delete them entirely, or practice just that group) and **Practice** (repeat any words as often as you like without touching the review schedule).
- **Word pages with grammar and forms** — click a word in My words (or the link a quiz card shows with its answer) for everything about it: each kanji with its on and kun readings (the one this word uses highlighted), what kind of word it is and its conjugation group in plain words ("Verb · Group 1 (godan)", transitive or not, "becomes a verb with する"), every meaning, a table of its forms written both ways (読みます / よみます, 読まない, 読んで, 読める, ...), and example sentences from Tatoeba (more from Claude on request).
- **Text-to-speech** — hear the reading via the browser's built-in Web Speech API.
- **Example sentences, offline** — the popup shows them right away, and each word page lists more: real sentences from the [Tatoeba](https://tatoeba.org/) project with English translations (about 32,500 sentences for 29,000 words, bundled - no account or API key). For words Tatoeba doesn't cover, the popup's "Example" button lets Claude write some instead if you've added your own Anthropic API key in the options page.
- **JLPT courses** — ready-made N5 – N1 word lists (about 7,700 words, in study order) on the review page's **Courses** tab. Start a level and its words go into a "JLPT N5" (etc.) group and your review a batch at a time; a progress bar shows how many you've added and learned, and words you already saved simply join the course.
- **KanjiFlow Pro (test mode)** — a **Pro** page with Free and Pro plans (monthly $4.99 or yearly $39.99), a test checkout and subscription management (switch billing, cancel, resume). Free includes the whole dictionary and the N5 course, 10 words per batch; Pro unlocks N4 – N1 and batches of up to 50. **No payment provider is connected yet**: the checkout takes no money and asks for no card - it only switches Pro on in this browser, so the paid features can be tried end to end.
- **Backup and restore** — your words and groups live only in this browser and disappear with the extension, so the options page can save them to a JSON file and restore them (merging, never overwriting) in this or another browser.
- **Toolbar popup + options page** — the popup shows AnkiConnect connectivity / due-card count and recently-added cards at a glance; the activation key, deck name, Anki/mini-SRS mode, and Claude API key live on a dedicated options page (gear icon in the popup).

## Installation (as a regular extension)

The extension doesn't need `npm run dev` running to work - that's only for
active development (hot reload on save). To install it like any other
unpacked extension, with nothing left running in a terminal:

```bash
npm install
npm run fetch:dictionary  # downloads JMdict (cross-platform - works on Windows too)
npm run build:dictionary
npm run fetch:kanjidic    # downloads KANJIDIC2 (kanji readings)
npm run build:kanjidic
npm run fetch:examples    # downloads JMdict with Tatoeba example sentences
npm run build:examples
npm run build              # -> .output/chrome-mv3/
```

Then in Chrome/Edge: open `chrome://extensions`, enable **Developer mode**
(top right), click **Load unpacked**, and select the `.output/chrome-mv3/`
folder. The extension now behaves exactly like one installed from the Chrome
Web Store - it keeps working after closing the terminal, and survives
browser restarts.

**Firefox is not currently a real option**, despite `npm run build:firefox`
and `dev:firefox` existing: the cursor-detection API this extension's core
feature depends on (`document.caretRangeFromPoint`) has no Firefox
implementation (Firefox has a different API, `caretPositionFromPoint`, not
yet wired up here - see `entrypoints/content.ts`'s top-of-file comment). A
Firefox build loads and the popup/options/review pages work, but Shift+hover
lookup - the whole point of the extension - is a silent no-op. Don't rely on
the Firefox scripts until that's addressed.

`npm run zip` (or `zip:firefox`) packages the same build into a single
`.output/*.zip` - the format the Chrome Web Store / AMO expect for
publishing, or just a convenient way to hand the built extension to someone
else without the source tree.

Rebuilding later (e.g. after `git pull`) just needs `npm run build` again,
then **Reload** on the extension's card in `chrome://extensions`.

## Architecture

```mermaid
flowchart TB
    subgraph page["Any web page"]
        CS["Content script<br/>(cursor detection, popup, TTS)"]
    end

    subgraph ext["Extension (background service worker)"]
        BG["Message handlers"]
        DICT[("IndexedDB<br/>JMdict (~219k entries)")]
        SRS[("IndexedDB<br/>mini-SRS cards")]
    end

    subgraph ui["Toolbar popup / Options / Review page"]
        POPUP["popup.html"]
        OPTIONS["options.html"]
        REVIEW["review.html"]
    end

    ANKI["AnkiConnect<br/>(127.0.0.1:8765)"]
    CLAUDE["Claude API<br/>(api.anthropic.com)"]

    CS <-- "runtime messaging<br/>(utils/messaging.ts)" --> BG
    POPUP <-- "runtime messaging" --> BG
    REVIEW <-- "runtime messaging" --> BG
    BG --> DICT
    BG --> SRS
    BG -- "HTTP POST (localhost only)" --> ANKI
    BG -. "HTTPS, user's own API key" .-> CLAUDE

    CS -. "deinflect + longest-match<br/>(utils/deinflect/, utils/dictionary/lookup.ts)" .-> DICT
```

The background service worker is the only context that holds the two IndexedDB connections open — the content script, popup, and review page all go through the typed message-passing layer (`utils/messaging.ts`) rather than opening their own connections, so there's a single source of truth for both the dictionary and the review queue. Every message is validated first (`utils/message-guard.ts`): its shape and sizes are checked, and content scripts — which run inside arbitrary web pages — may only look words up, add them, list groups and ask for example sentences; reading back, editing or deleting saved words is reserved for the extension's own pages. The lookup popup's shadow root is closed, so the page it appears on can't read which words you look up.

## Tech stack

- **[WXT](https://wxt.dev)** (Vite-based MV3 framework) + TypeScript, no UI framework (vanilla DOM)
- **IndexedDB** via [`idb`](https://github.com/jakearchibald/idb) for both the dictionary and the mini-SRS
- **[JMdict](https://www.edrdg.org/jmdict/j_jmdict.html)** as the dictionary source, parsed by a custom XML→JSON pipeline (`scripts/jmdict/`)
- **Vitest** + `fake-indexeddb` + `jsdom` for the test suite
- **AnkiConnect** for Anki export; the **Web Speech API** for pronunciation — both used directly, no extra dependency

## Development

For active development (hot reload on save, instead of the one-time build above):

```bash
npm install
npm run fetch:dictionary   # downloads JMdict's raw XML (cross-platform, no curl/gunzip needed)
npm run build:dictionary   # parses it into public/dictionary/jmdict-en.json
npm run fetch:kanjidic     # downloads KANJIDIC2's raw XML
npm run build:kanjidic     # parses it into public/dictionary/kanjidic.json (~1.7 MB, ~12.6k kanji)
npm run fetch:examples     # downloads JMdict_e_examp (JMdict + Tatoeba sentences)
npm run build:examples     # parses it into public/dictionary/examples.json (~5 MB)
npm run dev                # opens Chrome with the extension loaded, rebuilds on save
```

`npm run fetch:dictionary` (`scripts/jmdict/fetch-jmdict.mjs`) and `npm run build:dictionary` (`scripts/jmdict/parse-jmdict.ts`) are both plain Node scripts - no shell-specific commands, so they work the same on Windows, macOS, and Linux.

Other useful commands:

```bash
npm run compile    # type-check
npm run test       # run the Vitest suite (fast - uses a tiny fixture dictionary, not the real one)
npm run test:coverage # the same, with coverage - fails below 80% (CI runs this)
npm run build      # production build -> .output/chrome-mv3/
npm run build:e2e  # the build the e2e tests use -> .output/chrome-mv3-e2e/ (popup shadow root open for Playwright)
npm run test:e2e   # Playwright tests against that build in a real Chromium (run npm run build:e2e first)
npm run demo:record # re-records the GIF above (demo/record.mjs) - see its own log output for the ffmpeg conversion step
```

See [`CLAUDE.md`](./CLAUDE.md) for a deeper tour of the codebase's structure and the reasoning behind specific design decisions.

## Dictionary data attribution

This software uses the JMdict dictionary file. This file is the property of the [Electronic Dictionary Research and Development Group](https://www.edrdg.org/), and is used in conformance with the Group's [licence](https://www.edrdg.org/edrdg/licence.html).

Kanji readings and meanings come from the [KANJIDIC2](https://www.edrdg.org/wiki/index.php/KANJIDIC_Project) file, also the property of the Electronic Dictionary Research and Development Group and used under the same licence (Creative Commons Attribution-ShareAlike 4.0).

JLPT word lists are Jonathan Waller's [JLPT Resources](http://www.tanos.co.uk/jlpt/) (CC BY), matched to JMdict entries by [stephenmk/yomitan-jlpt-vocab](https://github.com/stephenmk/yomitan-jlpt-vocab) (CC BY-SA 4.0); `public/jlpt/jlpt.json` is generated from it with `npm run fetch:jlpt && npm run build:jlpt`. Official JLPT vocabulary lists don't exist - these are the community lists most tools use.

Example sentences come from the [Tatoeba](https://tatoeba.org/) project, licensed [CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/), as linked to words in EDRDG's JMdict_e_examp file. Each sentence on a word page links back to its Tatoeba page.

## License

**All rights reserved.** The source is public so it can be read and reviewed, but it is not open source: you may not use, copy, modify or distribute it, or publish it as an extension, without written permission - see [`LICENSE`](./LICENSE). The JMdict, KANJIDIC2, JLPT list and Tatoeba data keep their own licences, as described above.
