import { describe, expect, it } from 'vitest';
import { parseEntryExamples, parseExamples } from './parse-examples.ts';

const XML = `<JMdict>
<entry>
<ent_seq>1000</ent_seq>
<k_ele><keb>読む</keb></k_ele>
<sense>
<pos>&v5m;</pos>
<gloss>to read</gloss>
<example>
<ex_srce exsrc_type="tat">100</ex_srce>
<ex_text>読みました</ex_text>
<ex_sent xml:lang="jpn">本を読みました。</ex_sent>
<ex_sent xml:lang="eng">I read a book &amp; a &quot;magazine&quot;.</ex_sent>
</example>
</sense>
<sense>
<gloss>to guess</gloss>
<example>
<ex_srce exsrc_type="tat">200</ex_srce>
<ex_text>読む</ex_text>
<ex_sent xml:lang="jpn">心を読む。</ex_sent>
<ex_sent xml:lang="eng">To read someone's mind.</ex_sent>
</example>
<example>
<ex_srce exsrc_type="tat">300</ex_srce>
<ex_text>読む</ex_text>
<ex_sent xml:lang="jpn">英語がない。</ex_sent>
</example>
</sense>
</entry>
<entry>
<ent_seq>2000</ent_seq>
<sense><gloss>no examples</gloss></sense>
</entry>
</JMdict>`;

describe('parseExamples', () => {
  it('keeps each complete Tatoeba example with the sense it belongs to, unescaping XML', () => {
    expect(parseExamples(XML)).toEqual({
      1000: [
        [0, 100, '読みました', '本を読みました。', 'I read a book & a "magazine".'],
        [1, 200, '読む', '心を読む。', "To read someone's mind."],
      ],
    });
  });

  it('skips an entry without an id', () => {
    expect(parseEntryExamples('<sense><example></example></sense>')).toBeNull();
  });
});
