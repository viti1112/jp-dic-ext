/**
 * True only for events the browser itself generated from real user input.
 * The content script and the lookup popup share the page's DOM, so a page
 * script can dispatch its own `mousemove`/`click` events (with `shiftKey`
 * set) or call `.click()` on the popup's buttons - its shadow root is
 * `open`, so the page can reach them. Without this check a page could, for
 * example, click "Example" on the user's behalf and spend their Anthropic API
 * credit, or add cards they never chose to add.
 *
 * Kept as its own module so jsdom-based unit tests (where every dispatched
 * event is untrusted) can mock it, while production code has no test switch.
 */
export function isTrustedEvent(event: Event): boolean {
  return event.isTrusted;
}
