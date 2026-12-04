// 形（Zod）だけでは分からない楽譜データの約束を確かめる。
// 保存データの読み込み時と、編集コマンドのあと（apply）に使う。
import { Score, type Pitch } from './score';
import { MAX_NORMAL_MEASURES, measureLength } from './tick';

export interface Problem {
  /** 機械向けの短い名前（テストで使う） */
  code: string;
  /** 人向けの説明（日本語） */
  message: string;
}

const samePitch = (a?: Pitch, b?: Pitch) =>
  !!a && !!b && a.step === b.step && a.alter === b.alter && a.octave === b.octave;

/** 約束を破っているところを全部返す（空なら合格） */
export function checkScore(s: Score): Problem[] {
  const out: Problem[] = [];
  const add = (code: string, message: string) => out.push({ code, message });

  // 小節：隙間なく並ぶ・拍子どおりの長さ・弱起は曲頭だけ・通常16小節まで
  let pos = 0;
  s.measures.forEach((m, i) => {
    const no = `${i + 1}番目の小節`;
    if (m.at !== pos) add('measure-gap', `${no}の開始位置がずれています`);
    const full = measureLength(m.time);
    if (m.pickup) {
      if (i !== 0) add('pickup-not-first', `${no}：弱起は曲頭の小節だけです`);
      if (m.len >= full) add('pickup-length', `${no}：弱起は拍子の長さより短くします`);
    } else if (m.len !== full) add('measure-length', `${no}の長さが拍子と合いません`);
    if (m.beams && m.beams.reduce((a, b) => a + b, 0) !== m.len)
      add('beams-sum', `${no}：拍のまとめ方の合計が小節の長さと合いません`);
    pos = m.at + m.len;
  });
  const end = pos;
  const normal = s.measures.filter((m) => !m.pickup).length;
  if (normal > MAX_NORMAL_MEASURES)
    add('too-many-measures', `通常小節が${normal}あります（上限${MAX_NORMAL_MEASURES}）`);

  // 調号・分析用調性の区間：0番目の小節から、小節順に1つずつ
  const spans = (list: { measure: number }[], name: string, mustStartAt0: boolean) => {
    list.forEach((k, i) => {
      if (k.measure >= s.measures.length) add('span-range', `${name}が小節の外にあります`);
      if (i > 0 && k.measure <= list[i - 1]!.measure) add('span-order', `${name}の並びが小節順ではありません`);
    });
    if (mustStartAt0 && list[0]?.measure !== 0) add('span-start', `${name}は曲頭（0番目の小節）から始めます`);
  };
  spans(s.keys, '調号', true);
  spans(s.analysisKeys, '分析用調性', false);

  // 音符・休符：曲頭から隙間も重なりもなく並び、小節線をまたがない（記譜どおり）
  const ids = new Set<string>();
  const useId = (id: string) => {
    if (ids.has(id)) add('duplicate-id', `ID「${id}」が重なっています`);
    ids.add(id);
  };
  pos = 0;
  let mi = 0;
  s.events.forEach((e, i) => {
    useId(e.id);
    e.graces?.forEach((g) => useId(g.id));
    if (e.at !== pos) add('event-gap', `音符${e.id}の位置に隙間か重なりがあります`);
    pos = e.at + e.len;
    while (mi < s.measures.length && e.at >= s.measures[mi]!.at + s.measures[mi]!.len) mi++;
    const m = s.measures[mi];
    if (!m || pos > m.at + m.len) add('event-crosses-bar', `音符${e.id}が小節線をまたいでいます（タイで分けます）`);
    else if (e.measureRest && (e.at !== m.at || e.len !== m.len)) add('measure-rest', `休符${e.id}は小節全体ではありません`);
    if (e.rest && (e.tie || e.graces || e.artic)) add('rest-mark', `休符${e.id}にタイ・前打音・奏法は付けられません`);
    const next = s.events[i + 1];
    if (e.tie?.start && !(next?.tie?.stop && samePitch(e.pitch, next.pitch)))
      add('tie-start', `音符${e.id}のタイの行き先が同じ高さの次の音ではありません`);
    const prev = s.events[i - 1];
    if (e.tie?.stop && !(prev?.tie?.start && samePitch(e.pitch, prev.pitch)))
      add('tie-stop', `音符${e.id}のタイの出どころが同じ高さの前の音ではありません`);
  });
  if (pos !== end) add('events-length', '音符・休符の合計が小節の合計と合いません');

  // コード：曲の中に、位置の順に、同じ位置に1つまで
  s.chords.forEach((c, i) => {
    useId(c.id);
    if (c.at >= end) add('chord-range', `コード${c.id}が曲の外にあります`);
    if (i > 0 && c.at <= s.chords[i - 1]!.at) add('chord-order', `コード${c.id}の位置が前のコードと同じか前です`);
  });

  // スラー：あるIDからあるIDへ、前から後ろへ
  const order = new Map<string, number>();
  let n = 0;
  for (const e of s.events) {
    for (const g of e.graces ?? []) order.set(g.id, n++);
    order.set(e.id, n++);
  }
  for (const sl of s.slurs) {
    const a = order.get(sl.from), b = order.get(sl.to);
    if (a === undefined || b === undefined) add('slur-id', `スラー${sl.from}→${sl.to}の音符がありません`);
    else if (a >= b) add('slur-order', `スラー${sl.from}→${sl.to}が後ろから前に向いています`);
  }
  return out;
}

export type ParseResult = { ok: true; score: Score } | { ok: false; problems: Problem[] };

/** 外から来たデータ（保存データ・テストの譜例）を、形と約束の両方で確かめて楽譜にする */
export function parseScore(data: unknown): ParseResult {
  const r = Score.safeParse(data);
  if (!r.success)
    return {
      ok: false,
      problems: r.error.issues.map((i) => ({ code: 'shape', message: `${i.path.join('.')}: ${i.message}` })),
    };
  const problems = checkScore(r.data);
  return problems.length ? { ok: false, problems } : { ok: true, score: r.data };
}
