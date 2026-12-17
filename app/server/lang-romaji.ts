// Kana → Hepburn romaji (shinbun, kyō, chotto, gakkō → gakkō), for readings and whole sentences.
const BASE: Record<string, string> = {
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o', か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko', さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so',
  た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to', な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no', は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo', や: 'ya', ゆ: 'yu', よ: 'yo', ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro', わ: 'wa', ゐ: 'i', ゑ: 'e', を: 'o', ん: 'n',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go', ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo', だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do',
  ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo', ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po', ゔ: 'vu',
  ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o', ゃ: 'ya', ゅ: 'yu', ょ: 'yo', ゎ: 'wa',
};
const toHira = (s: string) => s.replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
const LONG: Record<string, string> = { a: 'ā', i: 'ī', u: 'ū', e: 'ē', o: 'ō' };

export function romaji(kana: string, verb = false): string {
  const s = toHira(kana);
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i], next = s[i + 1];
    if (c === 'っ') { // doubled consonant: っち → tch, other → doubled first letter
      const r = (next && BASE[next]) || '';
      out += r.startsWith('ch') ? 't' : r[0] || '';
      continue;
    }
    if (c === 'ー') { const v = out.slice(-1); if (LONG[v]) out = out.slice(0, -1) + LONG[v]; continue; }
    if (next && /[ゃゅょ]/.test(next) && BASE[c]?.endsWith('i')) { // きゃ → kya, しゃ → sha
      const stem = BASE[c].slice(0, -1), y = BASE[next];
      out += /(sh|ch|j)$/.test(stem) ? stem + y.slice(1) : stem + y;
      i++; continue;
    }
    if (c === 'ん' && next && /[あいうえおやゆよ]/.test(next)) { out += "n'"; continue; }
    out += BASE[c] ?? c;
  }
  // Long vowels written with う/お after o and u: とう → tō, きょう → kyō, くう → kū. A verb's own ending
  // う stays (思う → omou, 吸う → suu).
  const tail = verb && /[ou]u$/.test(out) ? out.slice(-1) : '';
  const body = tail ? out.slice(0, -1) : out;
  return body.replace(/ou/g, 'ō').replace(/oo/g, 'ō').replace(/uu/g, 'ū') + tail;
}

/** Romaji for a tokenised sentence: particles は/へ/を read wa/e/o, words separated by spaces. */
export function sentenceRomaji(tokens: { surface: string; reading: string; pos: string }[]) {
  const words: string[] = [];
  let double = false; // the last word ended in っ: double the next consonant (行っ+て → itte)
  for (const t of tokens) {
    if (/^[\s　]+$/.test(t.surface)) continue;
    if (/^[、。！？!?…「」『』（）()・〜~]+$/.test(t.surface)) { double = false; words.push(t.surface.replace(/。/g, '.').replace(/、/g, ',').replace(/！/g, '!').replace(/？/g, '?').replace(/[「」『』]/g, '"')); continue; }
    if (t.pos === '助詞' && t.surface === 'は') { words.push('wa'); double = false; continue; }
    if (t.pos === '助詞' && t.surface === 'へ') { words.push('e'); double = false; continue; }
    const reading = toHira(t.reading || t.surface);
    let r = romaji(reading.replace(/っ$/, ''), t.pos === '動詞');
    if (double && r) r = (r.startsWith('ch') ? 't' : r[0]) + r;
    double = reading.endsWith('っ');
    // Verb endings, auxiliaries and the te/de that joins verbs stay on the word before: 見え+た → mieta, 行っ+て → itte.
    const joins = t.pos === '助動詞' || (t.pos === '助詞' && /^(て|で|ば|たり|だり|ちゃ|じゃ)$/.test(t.surface)) || (t.pos === '動詞' && /^(れる|られる|せる|させる|ちゃう|しまう|いる|る)$/.test(t.surface));
    if (words.length && joins) words[words.length - 1] += r;
    else words.push(r);
  }
  return words.join(' ').replace(/ ([,.!?"])/g, '$1');
}
