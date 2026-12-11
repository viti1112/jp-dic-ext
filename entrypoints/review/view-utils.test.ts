// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { escapeHtml } from './view-utils.ts';

describe('escapeHtml', () => {
  it('escapes markup and both quote kinds, so it is safe inside an attribute too', () => {
    expect(escapeHtml(`<b>"x" & 'y'</b>`)).toBe('&lt;b&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/b&gt;');
  });

  it('cannot break out of a quoted attribute', () => {
    const input = document.createElement('div');
    input.innerHTML = `<input value="${escapeHtml('x" autofocus onfocus="alert(1)')}" />`;
    const field = input.querySelector('input')!;
    expect(field.value).toBe('x" autofocus onfocus="alert(1)');
    expect(field.hasAttribute('onfocus')).toBe(false);
  });
});
