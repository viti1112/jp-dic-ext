import type { AddCardOutcome } from '@/components/lookup-popup.ts';
import { LookupPopup, type ExampleSources } from '@/components/lookup-popup.ts';
import { basicCardFromEntry } from '@/utils/anki.ts';
import { type Box, isInHoverZone } from '@/utils/content/hover-zone.ts';
import { characterIndexAtPoint, charRect, extractTextRun, isInteractiveElement } from '@/utils/content/text-run.ts';
import { createThrottle } from '@/utils/content/throttle.ts';
import { isTrustedEvent } from '@/utils/content/trusted-event.ts';
import { entryDisplayFields } from '@/utils/dictionary/display.ts';
import { MAX_LOOKUP_LENGTH } from '@/utils/dictionary/lookup.ts';
import type { LookupMatch } from '@/utils/dictionary/lookup.ts';
import type { DictionaryEntry } from '@/utils/dictionary/types.ts';
import { requestAddToAnki, requestAddToSrs, requestExamples, requestGenerateExamples, requestLookup, requestSrsGroups } from '@/utils/messaging.ts';
import { getSettings, isActivationHeld, onSettingsChanged, updateSettings } from '@/utils/settings.ts';
import { createCard } from '@/utils/srs/scheduler.ts';

const ANKI_UNREACHABLE_MESSAGE =
  'Could not reach AnkiConnect — is Anki running with the AnkiConnect add-on installed, and is this extension allowed in its webCorsOriginList?';

async function addEntryViaAnki(entry: DictionaryEntry, deckName: string): Promise<AddCardOutcome> {
  const result = await requestAddToAnki(basicCardFromEntry(entry, deckName));
  if (result.ok) return { ok: true };
  return { ok: false, message: result.reason === 'unreachable' ? ANKI_UNREACHABLE_MESSAGE : result.message };
}

async function addEntryViaSrs(entry: DictionaryEntry, groupId: number | null): Promise<AddCardOutcome> {
  try {
    const { headword, reading, glosses } = entryDisplayFields(entry);
    await requestAddToSrs(createCard(entry.id, headword, reading, glosses.join('; ')), groupId);
    return { ok: true };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'Could not add to the review queue.' };
  }
}

/** Tatoeba's sentences (offline, no API key needed) show at once; Claude writes some on request for words Tatoeba lacks. */
const examplesForEntry: ExampleSources = {
  tatoeba: (entry) => requestExamples(entry.id, POPUP_EXAMPLES),
  generate: (entry) => {
    const { headword, reading, glosses } = entryDisplayFields(entry);
    return requestGenerateExamples(headword, reading, glosses[0] ?? '');
  },
};

/** The popup is small: two sentences, the word page shows the rest. */
const POPUP_EXAMPLES = 2;

const THROTTLE_MS = 60;

/** The on-screen box of the character at `index`, or null if it has no layout (e.g. a collapsed or zero-size glyph). */
function anchorBox(node: Text, index: number): Box | null {
  if (index >= node.length) return null;
  const rect = charRect(node, index);
  if (!rect || (rect.width === 0 && rect.height === 0)) return null;
  return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
}

// `caretRangeFromPoint` is a non-standard Chromium/WebKit API with no
// Firefox equivalent (Firefox has `caretPositionFromPoint`, a different
// shape) — this extension's manifest target defaults to chrome-mv3 (see
// CLAUDE.md), so rather than build a cross-engine abstraction for a
// `dev:firefox`/`build:firefox` target that isn't the primary one yet, this
// feature-detects and simply does nothing on engines without it.
const SUPPORTS_CARET_RANGE_FROM_POINT = typeof document.caretRangeFromPoint === 'function';

export default defineContentScript({
  // file:///* only takes effect once the user turns on "Allow access to file
  // URLs" for the extension; allFrames covers text inside iframes (embedded
  // articles, readers, comment widgets) too.
  matches: ['*://*/*', 'file:///*'],
  allFrames: true,
  async main() {
    if (!SUPPORTS_CARET_RANGE_FROM_POINT) return;

    let settings = await getSettings();
    // The user's word groups, offered next to "+ SRS". Kept as a cached
    // copy (groups live in the background's database). Fetched lazily, on
    // the first lookup in this frame - with allFrames, a page can carry
    // dozens of ad/widget iframes the user never hovers - and refreshed
    // when the tab comes back into view (e.g. after creating a group on the
    // review page) and when settings change.
    let groups: { id: number; name: string }[] = [];
    let groupsRequested = false;
    // The first fetch, which the first popup in this frame waits for so it
    // shows the group picker straight away.
    let firstGroupsLoad: Promise<void> | null = null;
    async function refreshGroups(): Promise<void> {
      if (settings.reviewBackend !== 'srs') return;
      groupsRequested = true;
      try {
        groups = (await requestSrsGroups({ op: 'list' })).map(({ id, name }) => ({ id, name }));
      } catch {
        // Keep the last known list; adding a word still works without one.
      }
    }
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && groupsRequested) void refreshGroups();
    });
    // The group picked in the popup. Kept here as well as in settings so a
    // popup redrawn right after a pick (a late lookup landing) shows it at
    // once, without waiting for the settings write to come back around.
    let selectedGroupId = settings.srsGroupId;
    onSettingsChanged((next) => {
      settings = next;
      selectedGroupId = next.srsGroupId;
      if (groupsRequested) void refreshGroups();
    });

    const popup = new LookupPopup(
      () => (settings.reviewBackend === 'anki' ? '+ Anki' : '+ SRS'),
      (entry, groupId) =>
        settings.reviewBackend === 'anki' ? addEntryViaAnki(entry, settings.deckName) : addEntryViaSrs(entry, groupId),
      examplesForEntry,
      () =>
        settings.reviewBackend === 'srs'
          ? {
              groups,
              selectedId: selectedGroupId,
              onSelect: (groupId) => {
                selectedGroupId = groupId;
                void updateSettings({ srsGroupId: groupId });
              },
            }
          : null,
    );
    let currentMatch: LookupMatch | null = null;
    // The box of the character the visible popup was looked up at - with
    // the popup's own box, it defines the area the cursor can move through
    // without the popup changing or closing (see isInHoverZone).
    let currentAnchor: Box | null = null;
    let lastRequestKey = '';
    // Guards against a slower, now-stale lookup response overwriting a
    // newer one if the user moves on before the first one resolves.
    let latestRequestId = 0;

    // The only place that hides the popup - always goes through here (never
    // `popup.hide()` directly) so `currentMatch` can never go stale while the
    // popup is hidden. A stale non-null `currentMatch` combined with a
    // hidden popup is exactly the state that previously let a click pin an
    // invisible popup stuck that way until Escape.
    function hide() {
      popup.hide();
      currentMatch = null;
      currentAnchor = null;
      lastRequestKey = '';
      latestRequestId++; // invalidate any lookup still in flight so it can't reopen the popup once it resolves
    }

    // Closing a pinned popup resets everything hide() does - not just
    // currentMatch - so hovering the very same character again looks it up
    // afresh instead of being skipped as the request just made.
    function closePinned() {
      popup.unpin();
      hide();
    }

    function lookUpAt(point: { clientX: number; clientY: number }) {
      // Re-checked here, not just in the mousemove listener: a trailing
      // throttled call runs up to THROTTLE_MS later, by which time a click
      // may already have pinned the popup.
      if (popup.isPinned()) return;
      if (!groupsRequested) firstGroupsLoad = refreshGroups(); // runs alongside the lookup itself

      const range = document.caretRangeFromPoint(point.clientX, point.clientY);
      if (!range) {
        hide();
        return;
      }

      const node = range.startContainer;
      const offset =
        node.nodeType === Node.TEXT_NODE
          ? characterIndexAtPoint(node as Text, range.startOffset, point.clientX, point.clientY)
          : range.startOffset;
      const run = extractTextRun(node, offset, MAX_LOOKUP_LENGTH);
      const anchor = node.nodeType === Node.TEXT_NODE && run ? anchorBox(node as Text, offset) : null;
      if (!run) {
        hide();
        return;
      }

      // Trim to the window lookupAtCursor actually reads before this crosses
      // the messaging boundary - a page can put an entire article's text in
      // one text node, and only the next MAX_LOOKUP_LENGTH characters from
      // the cursor are ever used downstream.
      const windowText = run.text.slice(run.cursorIndex, run.cursorIndex + MAX_LOOKUP_LENGTH);

      const requestKey = windowText;
      if (requestKey === lastRequestKey) return;
      lastRequestKey = requestKey;

      const requestId = ++latestRequestId;
      Promise.all([requestLookup(windowText, 0), firstGroupsLoad])
        .then(([match]) => match)
        .then((match) => {
          if (requestId !== latestRequestId) return; // a newer request has since superseded this one
          currentMatch = match;
          if (match) {
            currentAnchor = anchor;
            popup.show(match, point.clientX, point.clientY, anchor ?? undefined);
          } else {
            hide();
          }
        })
        .catch(() => {
          if (requestId === latestRequestId) hide();
        });
    }

    // Leading + trailing: mousemove can fire far more often than a lookup is
    // useful, but the position the cursor finally stops at must still be
    // looked up, even if it arrived mid-window.
    const throttledLookUp = createThrottle(lookUpAt, THROTTLE_MS);

    // Every listener below ignores untrusted (script-dispatched) events: a
    // page can synthesize a mousemove/click with shiftKey set, but it must
    // not be able to drive lookups, pin the popup, or dismiss it.
    document.addEventListener('mousemove', (event) => {
      if (!isTrustedEvent(event)) return;
      if (popup.isPinned()) return; // frozen on the pinned word until Escape

      // On the way from the word into the popup (or already inside it):
      // leave it exactly as it is, modifier held or not, so its buttons can
      // be reached and clicked without pinning it first.
      const popupBounds = popup.getBounds();
      if (currentAnchor && popupBounds && isInHoverZone(event.clientX, event.clientY, currentAnchor, popupBounds)) {
        throttledLookUp.cancel();
        return;
      }

      if (!isActivationHeld(settings.activationMode, event)) {
        throttledLookUp.cancel();
        hide();
        return;
      }

      throttledLookUp.call({ clientX: event.clientX, clientY: event.clientY });
    });

    // Clicking a matched word pins the popup open so its add-card button
    // becomes clickable; clicks on the (already-interactive) popup itself are
    // handled by its own buttons and never reach here (they stopPropagation).
    // Never hijacks a click on a link/button/form field the matched text
    // happens to sit inside of - that's a normal page click, not a pin.
    document.addEventListener('click', (event) => {
      if (!isTrustedEvent(event)) return;
      if (popup.isPinned()) {
        // Clicking anywhere outside the pinned popup dismisses it - the same
        // outcome as Escape, just via the other common way people expect a
        // pinned tooltip/dropdown to close. Not calling preventDefault()
        // here: whatever was actually clicked (a link, blank page, another
        // word) still gets its own normal click behavior: this only ever
        // suppresses accidentally re-pinning on the very same click.
        if (!popup.containsEventTarget(event.target)) {
          closePinned();
        }
        return;
      }
      if (!isActivationHeld(settings.activationMode, event)) return;
      if (!currentMatch) return;
      if (isInteractiveElement(event.target)) return;

      popup.pin();
      event.preventDefault();
    });

    document.addEventListener('keydown', (event) => {
      if (!isTrustedEvent(event)) return;
      if (event.key === 'Escape' && popup.isPinned()) {
        closePinned();
      }
    });
  },
});
