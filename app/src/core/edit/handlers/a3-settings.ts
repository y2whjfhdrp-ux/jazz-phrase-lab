// 調号・連桁のまとめ方・音部記号・分析用調性・基準キー。どれも音の位置と高さは変えない。
import type { Measure, NoteEvent, Score } from '../../model/score';
import { BEAT_GROUPS } from '../../model/tick';
import type { ApplyResult, Handler } from '../types';
import { draftOf, finish, refuse } from './a1-core';
import { putSpan } from './a3-spans';

const done = (score: Score, at: number): ApplyResult => ({ ok: true, score, selection: { kind: 'cursor', at } });
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * 調号を index 番目の小節から変える。音高は変えない（音名・臨時記号の見た目だけが変わる）。
 * 前の区間と同じ調になる区間は消す。変わった区間の臨時記号の印（MuseScoreから読んだ「ここに記号を書く」）は、
 * 新しい調では合わないので外して描画に任せる。注意の括弧などの意図した印は残す。
 */
export const setKey: Handler<'measure.setKey'> = (score, cmd) => {
  const ms = score.measures;
  const m = ms[cmd.index];
  if (!m) return refuse('out-of-range', 'その小節はありません');
  const keys = putSpan(score.keys, cmd.index, { measure: cmd.index, fifths: cmd.fifths }).filter(
    (k, i, a) => i === 0 || k.fifths !== a[i - 1]!.fifths,
  );
  const next = keys.find((k) => k.measure > cmd.index)?.measure ?? ms.length;
  const from = m.at, to = next < ms.length ? ms[next]!.at : Infinity;
  const plain = (a?: NoteEvent['acc']) => !!a && !a.parentheses && !a.bracket && !a.cautionary && !a.editorial;
  const events = score.events.map((e) => {
    if (e.at < from || e.at >= to) return e;
    let out = e;
    if (plain(e.acc)) {
      const { acc: _a, ...rest } = e;
      out = rest;
    }
    if (e.graces?.some((g) => plain(g.acc)))
      out = {
        ...out,
        graces: e.graces.map((g) => {
          if (!plain(g.acc)) return g;
          const { acc: _a, ...rest } = g;
          return rest;
        }) as NoteEvent['graces'],
      };
    return out;
  });
  return done({ ...score, keys, events }, m.at);
};

/** 拍のまとめ方（連桁）を変える。拍子の既定と同じなら既定に戻す。分け直しも新しいまとめ方で行う */
export const setBeams: Handler<'measure.setBeams'> = (score, cmd, ctx) => {
  const d = draftOf(score);
  const m = d.measures[cmd.index];
  if (!m) return refuse('out-of-range', 'その小節はありません');
  const { beams: _b, ...plain } = m;
  let next: Measure = plain;
  if (cmd.beams) {
    if (cmd.beams.reduce((a, b) => a + b, 0) !== m.len)
      return refuse('beams-sum', 'まとめ方の合計が小節の長さと合いません');
    if (m.pickup || !same(cmd.beams, BEAT_GROUPS[m.time])) next = { ...plain, beams: cmd.beams };
  }
  if (same(next, m)) return done(score, m.at);
  d.measures[cmd.index] = next;
  return finish(score, d, ctx, { kind: 'cursor', at: m.at });
};

/** 音部記号。音高は変えない */
export const setClef: Handler<'score.setClef'> = (score, cmd) => done({ ...score, clef: cmd.clef }, 0);

/** 分析用調性を index 番目の小節から変える。null でその小節の区間を消す */
export const setAnalysisKey: Handler<'measure.setAnalysisKey'> = (score, cmd) => {
  const m = score.measures[cmd.index];
  if (!m) return refuse('out-of-range', 'その小節はありません');
  const analysisKeys = putSpan(score.analysisKeys, cmd.index, cmd.key && { measure: cmd.index, key: cmd.key });
  return done({ ...score, analysisKeys }, m.at);
};

/** 移調の基準キー */
export const setReferenceKey: Handler<'score.setReferenceKey'> = (score, cmd) =>
  done({ ...score, referenceKey: cmd.key }, 0);
