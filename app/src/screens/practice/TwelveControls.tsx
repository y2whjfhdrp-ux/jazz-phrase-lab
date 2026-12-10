// 12キー練習の操作（Phase 5設計§2.1、R2）。練習タブの「再生」の下に置く。差し込み口はQ0。
// - 12キーで鳴らす（オン／オフ）。オンのときだけ細かい設定を出し、いつもの再生ボタンが12キーで鳴らす（PlayButton.tsx）
// - 順番・開始キー・任意の順（上下のボタンで並べ替え。ドラッグはiPadで誤操作しやすいので使わない）・各キーの反復・カウントインの頻度・終わったら
// - 鳴っている間は「4/12 E♭（2回目）」と今の位置を出す。楽譜は練習タブが session.twelve の楽譜を描く
// - 再生中の変更：反復・カウントインは次のキーの頭から、オン・オフ・順番・開始キー・任意の順・ループを変えたら止める（practice/twelve-play.ts の twelveChange）
import { useEffect } from 'react';
import { useStore } from 'zustand';
import { practiceSession, usePracticeSession } from '../../practice/session';
import { twelveOf, TWELVE_REPEAT, type CountInEvery, type TwelveOrder, type TwelveSetting } from '../../practice/settings';
import { keyLabel } from '../../practice/transpose-view';
import { baseKeyOf, keyOf } from '../../practice/twelve';
import { bindTwelve, twelveChange, twelvePlaying, updateTwelve } from '../../practice/twelve-play';
import { Icon } from '../../ui/Icon';
import type { PracticeSlotProps } from './slots';
import './twelve.css';

const ORDERS: [TwelveOrder, string][] = [
  ['fourths', '4度圏'],
  ['fifths', '5度圏'],
  ['up', '半音上'],
  ['down', '半音下'],
  ['random', 'ランダム'],
  ['custom', '任意'],
];
const COUNT_IN: [CountInEvery, string][] = [
  ['first', '最初だけ'],
  ['key', '各キー'],
  ['repeat', '各反復'],
];
const PCS = Array.from({ length: 12 }, (_, i) => i);

export function TwelveControls({ editor, player }: PracticeSlotProps) {
  const settings = usePracticeSession((s) => s.settings);
  const now = usePracticeSession((s) => s.twelve);
  const score = useStore(editor, (s) => s.phrase?.score);
  const playing = useStore(editor, (s) => s.playing);

  // 鳴っているセグメントを練習タブの状態へ（今のキー・表示・楽譜）
  useEffect(() => bindTwelve(player, practiceSession), [player]);
  // 再生中の変更を、鳴っている12キー練習に伝える
  useEffect(
    () =>
      practiceSession.subscribe((st, prev) => {
        if (st.settings === prev.settings) return;
        const ed = editor.getState();
        if (!ed.playing || !twelvePlaying()) return;
        const kind = twelveChange(prev.settings, st.settings);
        if (kind === 'stop') ed.togglePlay();
        else if (kind === 'live') updateTwelve(st.settings);
      }),
    [editor],
  );

  if (!score) return null;
  const tw = twelveOf(settings);
  const mode = baseKeyOf(score).key.mode;
  const name = (pc: number) => keyLabel(keyOf(pc, mode));
  const set = (change: Partial<TwelveSetting>) => practiceSession.getState().setSettings({ twelve: { ...tw, ...change } });
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j > 11) return;
    const custom = [...tw.custom];
    [custom[i], custom[j]] = [custom[j]!, custom[i]!];
    set({ custom });
  };

  return (
    <section className="practice-slot twelve" aria-labelledby="practice-twelve-h" data-testid="practice-twelve">
      <h2 id="practice-twelve-h">12キー</h2>
      <div className="practice-field" role="radiogroup" aria-label="12キーで鳴らす">
        <div className="practice-row">
          <button type="button" role="radio" aria-checked={!tw.enabled} data-testid="twelve-off" onClick={() => set({ enabled: false })}>
            オフ
          </button>
          <button type="button" role="radio" aria-checked={tw.enabled} data-testid="twelve-on" onClick={() => set({ enabled: true })}>
            12キーで鳴らす
          </button>
        </div>
      </div>

      {tw.enabled && (
        <>
          <p className="twelve-now" aria-live="polite" data-testid="twelve-now">
            {now ? now.label : playing ? '' : '再生すると、今のキーをここに出します'}
          </p>

          <div className="practice-field" role="radiogroup" aria-labelledby="twelve-order-label">
            <span id="twelve-order-label" className="practice-label">
              順番
            </span>
            <div className="practice-row">
              {ORDERS.map(([o, label]) => (
                <button key={o} type="button" role="radio" aria-checked={tw.order === o} data-testid={`twelve-order-${o}`} onClick={() => set({ order: o })}>
                  {label}
                </button>
              ))}
            </div>
          </div>

          {tw.order !== 'random' && (
            <div className="practice-field">
              <label className="practice-label" htmlFor="twelve-start">
                開始キー
              </label>
              <div className="practice-row">
                <select id="twelve-start" data-testid="twelve-start" value={tw.start ?? 'base'} onChange={(e) => set({ start: e.target.value === 'base' ? null : Number(e.target.value) })}>
                  <option value="base">基準キー（{name(baseKeyOf(score).pc)}）</option>
                  {PCS.map((pc) => (
                    <option key={pc} value={pc}>
                      {name(pc)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {tw.order === 'custom' && (
            <div className="practice-field">
              <span className="practice-label" id="twelve-custom-label">
                任意の順（上下のボタンで並べ替え）
              </span>
              <ol className="twelve-custom" aria-labelledby="twelve-custom-label" data-testid="twelve-custom">
                {tw.custom.map((pc, i) => (
                  <li key={pc} data-testid={`twelve-custom-${i}`}>
                    <span className="twelve-custom-key">{name(pc)}</span>
                    <button type="button" aria-label={`${name(pc)}を上へ`} data-testid={`twelve-custom-${i}-up`} disabled={i === 0} onClick={() => move(i, -1)}>
                      <Icon name="up" />
                    </button>
                    <button type="button" aria-label={`${name(pc)}を下へ`} data-testid={`twelve-custom-${i}-down`} disabled={i === 11} onClick={() => move(i, 1)}>
                      <Icon name="down" />
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          )}

          <div className="practice-field" role="group" aria-labelledby="twelve-repeat-label">
            <span id="twelve-repeat-label" className="practice-label">
              各キーの反復
            </span>
            <div className="practice-row">
              <button type="button" aria-label="反復を1回減らす" data-testid="twelve-repeat-down" disabled={tw.repeat <= TWELVE_REPEAT.min} onClick={() => set({ repeat: tw.repeat - 1 })}>
                <Icon name="minus" />
              </button>
              <span className="twelve-repeat" data-testid="twelve-repeat">
                {tw.repeat}回
              </span>
              <button type="button" aria-label="反復を1回増やす" data-testid="twelve-repeat-up" disabled={tw.repeat >= TWELVE_REPEAT.max} onClick={() => set({ repeat: tw.repeat + 1 })}>
                <Icon name="plus" />
              </button>
            </div>
          </div>

          <div className="practice-field" role="radiogroup" aria-labelledby="twelve-countin-label">
            <span id="twelve-countin-label" className="practice-label">
              カウントインを入れる所
            </span>
            <div className="practice-row">
              {COUNT_IN.map(([v, label]) => (
                <button key={v} type="button" role="radio" aria-checked={tw.countInEvery === v} data-testid={`twelve-countin-${v}`} onClick={() => set({ countInEvery: v })}>
                  {label}
                </button>
              ))}
            </div>
            {settings.countIn === 0 && (
              <span className="status" data-testid="twelve-countin-none">
                「再生」のカウントインが「なし」なので入りません
              </span>
            )}
          </div>

          <div className="practice-field" role="radiogroup" aria-labelledby="twelve-end-label">
            <span id="twelve-end-label" className="practice-label">
              12キー終わったら
            </span>
            <div className="practice-row">
              <button type="button" role="radio" aria-checked={tw.atEnd === 'stop'} data-testid="twelve-end-stop" onClick={() => set({ atEnd: 'stop' })}>
                止める
              </button>
              <button type="button" role="radio" aria-checked={tw.atEnd === 'loop'} data-testid="twelve-end-loop" onClick={() => set({ atEnd: 'loop' })}>
                最初から繰り返す
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
