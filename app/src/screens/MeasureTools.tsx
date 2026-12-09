// A3 右パネル（iPadは下のシート）の「小節」の欄。
// 今選んでいる位置（カーソル・選んだ音・区間の頭）の小節について、拍子・調号・連桁のまとめ方・弱起・音部記号を選び、
// 小節を足す・消す（A1の measure.add・measure.delete）。選んだら編集コマンドにして run に渡すだけ（楽譜は直接さわらない）。
import { Icon } from '../ui/Icon';
import { useEffect, useRef } from 'react';
import type { Command } from '../core/edit/commands';
import { selectionStart } from '../core/edit/selection';
import type { Selection } from '../core/edit/types';
import type { Score } from '../core/model/score';
import { BEAT_GROUPS, METERS, measureLength, subBeat, type Meter } from '../core/model/tick';

/** 調号の名前（♭7つ〜♯7つ）。長調の名前で出す */
export const KEY_LABELS: Record<number, string> = {
  [-7]: 'C♭（♭7）', [-6]: 'G♭（♭6）', [-5]: 'D♭（♭5）', [-4]: 'A♭（♭4）', [-3]: 'E♭（♭3）', [-2]: 'B♭（♭2）', [-1]: 'F（♭1）',
  0: 'C（なし）', 1: 'G（♯1）', 2: 'D（♯2）', 3: 'A（♯3）', 4: 'E（♯4）', 5: 'B（♯5）', 6: 'F♯（♯6）', 7: 'C♯（♯7）',
};
const NOTE_NAME: Record<number, string> = { 480: '8分', 960: '4分', 1440: '付点4分', 1920: '2分', 2880: '付点2分' };

/** 選んでいる位置の小節の番号 */
export function measureIndexOf(score: Score, sel: Selection): number {
  const at = selectionStart(score, sel) ?? 0;
  const i = score.measures.findIndex((m) => at >= m.at && at < m.at + m.len);
  return i < 0 ? score.measures.length - 1 : i;
}

/** 拍のまとめ方の候補（既定の並びの入れ替え。7/8なら2+2+3・2+3+2・3+2+2）。1通りしかなければ空 */
export function beamChoices(time: Meter): number[][] {
  const base = [...BEAT_GROUPS[time]];
  const seen = new Set<string>();
  const out: number[][] = [];
  const perm = (rest: number[], acc: number[]) => {
    if (!rest.length) {
      const k = acc.join('+');
      if (!seen.has(k)) (seen.add(k), out.push(acc));
      return;
    }
    rest.forEach((x, i) => perm([...rest.slice(0, i), ...rest.slice(i + 1)], [...acc, x]));
  };
  perm(base, []);
  return out.length > 1 ? out : [];
}

/** 「2+2+3」のように、まとまりを細かい拍（x/8は8分、ほかは4分）の数で書く */
const beamLabel = (time: Meter, g: readonly number[]) => g.map((x) => x / subBeat(time)).join('+');

/** 弱起の長さの候補：8分の倍数で、1小節より短いもの */
export function pickupChoices(time: Meter): number[] {
  const out: number[] = [];
  for (let l = 480; l < measureLength(time); l += 480) out.push(l);
  return out;
}
export const lenLabel = (len: number) => NOTE_NAME[len] ?? `8分×${len / 480}`;

export function MeasureTools({
  score,
  selection,
  run,
  select,
}: {
  score: Score;
  selection: Selection;
  run(command: Command): boolean;
  select?(selection: Selection): void;
}) {
  const index = measureIndexOf(score, selection);
  const m = score.measures[index]!;
  const hasPickup = !!score.measures[0]?.pickup;
  const no = m.pickup ? '弱起' : `${index + 1 - (hasPickup ? 1 : 0)}小節目`;
  let fifths = 0;
  for (const k of score.keys) if (k.measure <= index) fifths = k.fifths;
  const beams = beamChoices(m.time);
  const currentBeams = (m.beams ?? BEAT_GROUPS[m.time]).join('+');
  const pickupTime = (hasPickup ? score.measures[0]! : m).time;
  // 音を選んでいたら、変えた後も同じ位置の音を選び直す（iPadで下のシートが閉じないように）。
  // 分け直しで音のIDが変わることがあるので、位置（Tick）で探し直す
  const pending = useRef<number | null>(null);
  useEffect(() => {
    const t = pending.current;
    if (t === null || !select) return;
    pending.current = null;
    const e = score.events.find((x) => x.at <= t && t < x.at + x.len) ?? score.events.at(-1);
    if (e) select({ kind: 'items', ids: [e.id] });
  }, [score, select]);
  const exec = (command: Command, shift = 0) => {
    const picked = selection.kind === 'items' ? score.events.find((e) => selection.ids.includes(e.id)) : undefined;
    if (!run(command) || !picked || !select) return;
    select(selection);
    pending.current = Math.max(0, picked.at + shift);
  };
  const pickupLen = hasPickup ? score.measures[0]!.len : 0;

  return (
    <section className="measure-tools" aria-label="小節" data-testid="measure-tools" data-measure={index}>
      <h3>小節：{no}</h3>
      <label>
        拍子
        <select
          data-testid="measure-time"
          value={m.time}
          onChange={(e) => exec({ type: 'measure.setTime', index, time: e.target.value as Meter })}
        >
          {METERS.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </label>
      <label>
        調号
        <select
          data-testid="measure-key"
          value={fifths}
          onChange={(e) => exec({ type: 'measure.setKey', index, fifths: Number(e.target.value) })}
        >
          {Object.entries(KEY_LABELS)
            .sort((a, b) => Number(a[0]) - Number(b[0]))
            .map(([f, label]) => (
              <option key={f} value={f}>
                {label}
              </option>
            ))}
        </select>
      </label>
      {beams.length > 0 && !m.pickup && (
        <label>
          まとめ方
          <select
            data-testid="measure-beams"
            value={currentBeams}
            onChange={(e) => exec({ type: 'measure.setBeams', index, beams: e.target.value.split('+').map(Number) })}
          >
            {beams.map((g) => (
              <option key={g.join('+')} value={g.join('+')}>
                {beamLabel(m.time, g)}
                {g.join('+') === BEAT_GROUPS[m.time].join('+') ? '（既定）' : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        弱起
        <select
          data-testid="measure-pickup"
          value={pickupLen}
          onChange={(e) => {
            const len = Number(e.target.value);
            exec({ type: 'score.setPickup', len: len || null }, len - pickupLen);
          }}
        >
          <option value={0}>なし</option>
          {pickupChoices(pickupTime).map((l) => (
            <option key={l} value={l}>
              {lenLabel(l)}
            </option>
          ))}
        </select>
      </label>
      <div className="clef" role="radiogroup" aria-label="音部記号">
        {(['treble', 'bass'] as const).map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={score.clef === c}
            data-testid={`clef-${c}`}
            onClick={() => exec({ type: 'score.setClef', clef: c })}
          >
            {c === 'treble' ? 'ト音記号' : 'ヘ音記号'}
          </button>
        ))}
      </div>
      <div className="measure-edit">
        <button
          type="button"
          data-testid="measure-add"
          onClick={() => exec({ type: 'measure.add', after: index, count: 1 })}
        >
          <Icon name="plus" />
          後ろに小節
        </button>
        <button type="button" data-testid="measure-delete" onClick={() => exec({ type: 'measure.delete', index }, -m.len)}>
          この小節を削除
        </button>
      </div>
    </section>
  );
}
