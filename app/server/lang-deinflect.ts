// Japanese deinflection: turns 食べなかった into 食べる, 書いています into 書く, 高くない into 高い, so the
// dictionary (which only has dictionary forms) can find them. Rules chain, Yomichan style: each rule says
// which word type its input must be (empty = only the text as written) and which type it produces.

export type WordType = 'v1' | 'v5' | 'vk' | 'vs' | 'adj-i' | 'te' | 'masu' | 'nai' | 'tai';
type Rule = { from: string; to: string; in: WordType[]; out: WordType; why: string };
export type Candidate = { term: string; type: WordType | null; reasons: string[] };

const rules: Rule[] = [];
const add = (from: string, to: string, inTypes: WordType[], out: WordType, why: string) => rules.push({ from, to, in: inTypes, out, why });

// Godan stems: dictionary ending → [i, a, e, o] stems, and te/ta forms.
const GODAN: Record<string, { i: string; a: string; e: string; o: string; te: string; ta: string }> = {
  う: { i: 'い', a: 'わ', e: 'え', o: 'お', te: 'って', ta: 'った' },
  く: { i: 'き', a: 'か', e: 'け', o: 'こ', te: 'いて', ta: 'いた' },
  ぐ: { i: 'ぎ', a: 'が', e: 'げ', o: 'ご', te: 'いで', ta: 'いだ' },
  す: { i: 'し', a: 'さ', e: 'せ', o: 'そ', te: 'して', ta: 'した' },
  つ: { i: 'ち', a: 'た', e: 'て', o: 'と', te: 'って', ta: 'った' },
  ぬ: { i: 'に', a: 'な', e: 'ね', o: 'の', te: 'んで', ta: 'んだ' },
  ぶ: { i: 'び', a: 'ば', e: 'べ', o: 'ぼ', te: 'んで', ta: 'んだ' },
  む: { i: 'み', a: 'ま', e: 'め', o: 'も', te: 'んで', ta: 'んだ' },
  る: { i: 'り', a: 'ら', e: 'れ', o: 'ろ', te: 'って', ta: 'った' },
};
const MASU = [['ます', 'polite'], ['ました', 'polite past'], ['ません', 'polite negative'], ['ませんでした', 'polite past negative'], ['ましょう', 'polite volitional'], ['ませ', 'polite imperative']];

for (const [end, s] of Object.entries(GODAN)) {
  for (const [m, why] of MASU) add(s.i + m, end, [], 'v5', why);
  add(s.i, end, ['masu'], 'v5', 'stem');
  add(s.i + 'たい', end, ['adj-i'], 'v5', 'want to');
  add(s.i + 'ながら', end, [], 'v5', 'while');
  add(s.i + 'なさい', end, [], 'v5', 'command');
  add(s.i + 'そう', end, [], 'v5', 'looks like');
  add(s.a + 'ない', end, ['adj-i'], 'v5', 'negative');
  add(s.a + 'ず', end, [], 'v5', 'negative (formal)');
  add(s.a + 'ずに', end, [], 'v5', 'without doing');
  add(s.a + 'ぬ', end, [], 'v5', 'negative (archaic)');
  add(s.a + 'れる', end, ['v1'], 'v5', 'passive');
  add(s.a + 'せる', end, ['v1'], 'v5', 'causative');
  add(s.a + 'せられる', end, ['v1'], 'v5', 'causative passive');
  add(s.a + 'される', end, ['v1'], 'v5', 'causative passive');
  add(s.e + 'ば', end, [], 'v5', 'if');
  add(s.e + 'る', end, ['v1'], 'v5', 'potential');
  add(s.e, end, [], 'v5', 'imperative');
  add(s.o + 'う', end, [], 'v5', 'volitional');
  add(s.te, end, ['te'], 'v5', 'te form');
  add(s.ta, end, [], 'v5', 'past');
  add(s.ta + 'ら', end, [], 'v5', 'if / when');
  add(s.ta + 'り', end, [], 'v5', 'doing things like');
  if (s.te.endsWith('て')) add(s.te.slice(0, -1) + 'ちゃう', end, ['v5'], 'v5', 'end up doing');
  else add(s.te.slice(0, -1) + 'じゃう', end, ['v5'], 'v5', 'end up doing');
}
// 行く is irregular: 行って, 行った.
for (const base of ['行く', 'いく']) { const stem = base.slice(0, -1); add(stem + 'って', base, ['te'], 'v5', 'te form'); add(stem + 'った', base, [], 'v5', 'past'); add(stem + 'ったら', base, [], 'v5', 'if / when'); }

// Ichidan: drop る.
for (const [m, why] of MASU) add(m, 'る', [], 'v1', why);
add('', 'る', ['masu'], 'v1', 'stem');
for (const [suffix, inTypes, why] of [
  ['たい', ['adj-i'], 'want to'], ['ながら', [], 'while'], ['なさい', [], 'command'], ['そう', [], 'looks like'],
  ['ない', ['adj-i'], 'negative'], ['ず', [], 'negative (formal)'], ['ずに', [], 'without doing'], ['ぬ', [], 'negative (archaic)'],
  ['られる', ['v1'], 'passive / potential'], ['れる', ['v1'], 'potential'], ['させる', ['v1'], 'causative'], ['させられる', ['v1'], 'causative passive'],
  ['れば', [], 'if'], ['よう', [], 'volitional'], ['ろ', [], 'imperative'], ['よ', [], 'imperative'],
  ['て', ['te'], 'te form'], ['た', [], 'past'], ['たら', [], 'if / when'], ['たり', [], 'doing things like'], ['ちゃう', ['v5'], 'end up doing'],
] as [string, WordType[], string][]) add(suffix, 'る', inTypes, 'v1', why);

// する and 来る.
for (const [from, why, inTypes] of [
  ['します', 'polite', []], ['しました', 'polite past', []], ['しません', 'polite negative', []], ['しませんでした', 'polite past negative', []], ['しましょう', 'polite volitional', []],
  ['しない', 'negative', ['adj-i']], ['せず', 'negative (formal)', []], ['して', 'te form', ['te']], ['した', 'past', []], ['したら', 'if / when', []], ['したり', 'doing things like', []],
  ['したい', 'want to', ['adj-i']], ['される', 'passive', ['v1']], ['させる', 'causative', ['v1']], ['できる', 'can do', ['v1']], ['すれば', 'if', []], ['しよう', 'volitional', []],
  ['しろ', 'imperative', []], ['せよ', 'imperative', []], ['しながら', 'while', []], ['し', 'stem', ['masu']], ['しちゃう', 'end up doing', ['v5']],
] as [string, string, WordType[]][]) add(from, 'する', inTypes, 'vs', why);
for (const [from, why, inTypes] of [
  ['きます', 'polite', []], ['きました', 'polite past', []], ['きません', 'polite negative', []], ['きませんでした', 'polite past negative', []], ['きましょう', 'polite volitional', []],
  ['こない', 'negative', ['adj-i']], ['きて', 'te form', ['te']], ['きた', 'past', []], ['きたら', 'if / when', []], ['きたい', 'want to', ['adj-i']],
  ['こられる', 'passive / potential', ['v1']], ['こさせる', 'causative', ['v1']], ['くれば', 'if', []], ['こよう', 'volitional', []], ['こい', 'imperative', []], ['き', 'stem', ['masu']],
] as [string, string, WordType[]][]) {
  add(from, 'くる', inTypes, 'vk', why);
  add('来' + from.slice(1), '来る', inTypes, 'vk', why);
}

// い-adjectives.
for (const [from, why, inTypes] of [
  ['く', 'adverb', []], ['くない', 'negative', ['adj-i']], ['かった', 'past', []], ['くなかった', 'past negative', []], ['くて', 'te form', []], ['ければ', 'if', []],
  ['かったら', 'if / when', []], ['さ', 'noun (-ness)', []], ['そう', 'looks like', []], ['すぎる', 'too much', ['v1']], ['くなる', 'becomes', ['v5']], ['かろう', 'probably', []],
] as [string, string, WordType[]][]) add(from, 'い', inTypes, 'adj-i', why);
for (const [from, why] of [['よかった', 'past'], ['よくない', 'negative'], ['よくて', 'te form'], ['よければ', 'if'], ['よく', 'adverb'], ['よさそう', 'looks like']]) add(from, 'いい', [], 'adj-i', why);

// Helpers that sit on a te form: 食べている, 食べてる, 書いてしまった, 見ておく, 来てください.
for (const [from, why, inTypes] of [
  ['いる', 'ongoing', ['v1']], ['る', 'ongoing (casual)', ['v1']], ['います', 'ongoing', []], ['いた', 'was doing', []], ['いない', 'not doing', ['adj-i']], ['いました', 'was doing', []],
  ['しまう', 'completely / regret', ['v5']], ['おく', 'in advance', ['v5']], ['ください', 'please', []], ['くれる', 'for me', ['v1']], ['もらう', 'have someone', ['v5']], ['ある', 'has been done', ['v5']],
  ['みる', 'try', ['v1']],
] as [string, string, WordType[]][]) {
  add('て' + from, 'て', inTypes, 'te', why);
  add('で' + from, 'で', inTypes, 'te', why);
}
add('ちゃった', 'てしまう', [], 'v5', 'end up doing'); add('じゃった', 'でしまう', [], 'v5', 'end up doing');

rules.sort((a, b) => b.from.length - a.from.length);

/** Every dictionary-form guess for `text`, including `text` itself (type null: any word). */
export function deinflect(text: string): Candidate[] {
  const out: Candidate[] = [{ term: text, type: null, reasons: [] }];
  const seen = new Set([`${text}|`]);
  for (let i = 0; i < out.length && out.length < 200; i++) {
    const c = out[i];
    if (c.reasons.length >= 5) continue;
    for (const r of rules) {
      if (!c.term.endsWith(r.from)) continue;
      if (c.type !== null && !r.in.includes(c.type)) continue;
      const term = c.term.slice(0, c.term.length - r.from.length) + r.to;
      if (!term || term === r.to && r.to.length <= 1) continue;
      const key = `${term}|${r.out}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ term, type: r.out, reasons: [r.why, ...c.reasons] });
    }
  }
  return out;
}

/** Whether a dictionary entry's parts of speech fit a deinflected word type. */
export function fits(type: WordType | null, pos: string[]): boolean {
  if (type === null) return true;
  switch (type) {
    case 'v1': return pos.some(p => p.startsWith('v1'));
    case 'v5': return pos.some(p => p.startsWith('v5'));
    case 'vk': return pos.includes('vk');
    case 'vs': return pos.some(p => p === 'vs-i' || p === 'vs-s' || p === 'vs');
    case 'adj-i': return pos.some(p => p === 'adj-i' || p === 'adj-ix');
    default: return false; // te, masu, …: halfway forms, never a dictionary word
  }
}

export const toHiragana = (s: string) => s.replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60));
export const isJapanese = (ch: string) => /[぀-ヿ㐀-䶿一-鿿豈-﫿ｦ-ﾟ々〆ヵヶ]/.test(ch);
