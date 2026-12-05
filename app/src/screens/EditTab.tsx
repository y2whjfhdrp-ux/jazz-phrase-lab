// 編集タブ。設計文書§2の並び：上のバー → 入力ツールバー → 楽譜（PCは右にパネル）→ 画面鍵盤（→ iPadは下のシート）。
// 骨組みはS2、配置（iPad横・縦、PCの右パネル、下のシート、表示の切り替え、鍵盤の折りたたみ）はC3。
// 並べ方を書き換えるのはC3だけ（設計文書§6.4）。ほかの作業は、自分の部品を決まった場所（下の各 <section>）に差し込む。
import { useCallback, useEffect, useRef } from 'react';
import { useStore } from 'zustand';
import type { Player } from '../audio/types';
import { enterCommand, keyboardInput } from '../input/keyboard';
import { Piano } from '../input/piano';
import { touchInput } from '../input/touch-input';
import type { InputContext } from '../input/types';
import type { HitMap } from '../render/types';
import type { EditorStore, SaveStatus } from '../state/editor';
import { HistoryButtons } from './EditTools';
import { BottomSheet, Inspector } from './Inspector';
import { ScoreView } from './ScoreView';
import { ViewControls } from './ViewControls';
import { useCoarse, useSidePanel, useTheme, useViewSettings } from './view-settings';

const STATUS_TEXT: Record<SaveStatus, string> = {
  loading: '読み込み中…',
  saved: '● 保存済み',
  dirty: '○ 未保存',
  saving: '保存中…',
  error: '× 保存できません',
};
const DURATIONS: { len: number; label: string; key: string }[] = [
  { len: 3840, label: '全', key: '7' },
  { len: 1920, label: '2分', key: '6' },
  { len: 960, label: '4分', key: '5' },
  { len: 480, label: '8分', key: '4' },
  { len: 240, label: '16分', key: '3' },
];

export function EditTab({ store, player }: { store: EditorStore; player: Player }) {
  const s = useStore(store);
  const coarse = useCoarse();
  const side = useSidePanel();
  const theme = useTheme();
  const [view, setView] = useViewSettings(coarse);

  // 入力部品に渡す「今の状態の窓口」
  const ctx: InputContext = {
    score: () => store.getState().phrase!.score,
    selection: () => store.getState().selection,
    duration: () => store.getState().duration,
    mode: () => store.getState().mode,
    hits: () => store.getState().hits,
  };

  useEffect(() => {
    if (!s.phrase) return;
    return keyboardInput.start(document.body, ctx, store.getState().dispatch);
    // ctx は store から毎回読むので、フレーズが開いたら1回だけ始めればよい
  }, [!!s.phrase, store]);

  // タッチ入力（C1）：楽譜の場所で指・マウスを受ける
  const scoreArea = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!s.phrase || !scoreArea.current) return;
    return touchInput.start(scoreArea.current, ctx, store.getState().dispatch);
  }, [!!s.phrase, store]);

  const onHits = useCallback((h: HitMap) => store.getState().setHits(h), [store]);

  if (!s.phrase) {
    return (
      <main className="edit" data-testid="edit-tab">
        <p className="status" data-testid="save-status">{STATUS_TEXT[s.status]}</p>
        {s.message && <p className="message" role="alert">{s.message}</p>}
      </main>
    );
  }

  const sel = s.selection;
  // 下のシートの「閉じる」：選択をやめて、選んでいた音の頭にカーソルを戻す（Escと同じ）
  const closeSheet = () => {
    const first =
      sel.kind === 'range' ? sel.from : sel.kind === 'items' ? s.phrase!.score.events.find((e) => sel.ids.includes(e.id))?.at : sel.at;
    s.dispatch({ kind: 'select', selection: { kind: 'cursor', at: first ?? 0 } });
  };

  // A3・A4：右パネル・下のシートの部品が選択を戻すとき
  const select = (selection: typeof sel) => s.dispatch({ kind: 'select', selection });

  return (
    <main className="edit" data-testid="edit-tab" data-panel={side ? 'side' : 'sheet'} data-theme={theme}>
      {/* 上のバー：フレーズ名・保存状態・Undo/Redo（A5）・再生。編集／分析／練習のタブはC3 */}
      <header className="topbar">
        <h1 className="title">{s.phrase.title}</h1>
        <span className={`status status-${s.status}`} data-testid="save-status">
          {STATUS_TEXT[s.status]}
        </span>
        <HistoryButtons editor={store} />
        <button
          type="button"
          className="play"
          data-testid="play"
          aria-pressed={s.playing}
          // iPad：押した流れの中で、何も待たずに再生を始める（POC-14）
          onClick={() => s.togglePlay()}
        >
          {s.playing ? '■ 停止' : '▶ 再生'}
        </button>
      </header>

      {/* 入力ツールバー：音価。本番の並び（付点・♯♭・▲▼・挿入など）はA1・C3 */}
      <section className="toolbar" aria-label="入力">
        <div className="group" role="radiogroup" aria-label="音価">
          {DURATIONS.map((d) => (
            <button
              key={d.len}
              type="button"
              role="radio"
              aria-checked={s.duration === d.len}
              title={`キー ${d.key}`}
              onClick={() => s.dispatch({ kind: 'setDuration', len: d.len })}
            >
              {d.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          data-testid="rest"
          title="キー 0"
          onClick={() => {
            const command = enterCommand(ctx, null);
            if (command) s.dispatch({ kind: 'command', command });
          }}
        >
          休符
        </button>
        {/* 表示の切り替え（C3）。右端に寄せる */}
        <ViewControls view={view} onChange={setView} />
      </section>

      {s.message && (
        <p className="message" role="alert" data-testid="message">
          {s.message}
        </p>
      )}

      <div className="workspace">
        {/* 楽譜 */}
        <section className="score-area" aria-label="楽譜" ref={scoreArea}>
          <ScoreView
            score={s.phrase.score}
            selection={sel}
            player={player}
            layout={view.layout}
            zoom={view.zoom}
            theme={theme}
            onHits={onHits}
          />
        </section>

        {/* PC：右パネル（常に出す） */}
        {side && (
          <aside className="side-panel" aria-label="詳細" data-testid="side-panel">
            <Inspector score={s.phrase.score} selection={sel} run={s.run} select={select} editor={store} />
          </aside>
        )}
      </div>

      {/* 画面鍵盤（C2）。折りたたみはC3 */}
      <section className="piano-slot" aria-label="画面鍵盤" data-testid="piano-slot" data-open={view.pianoOpen}>
        <button
          type="button"
          className="piano-toggle"
          data-testid="piano-toggle"
          aria-expanded={view.pianoOpen}
          onClick={() => setView({ pianoOpen: !view.pianoOpen })}
        >
          {view.pianoOpen ? '▾ 鍵盤をしまう' : '▸ 鍵盤を出す'}
        </button>
        {view.pianoOpen && <Piano ctx={ctx} emit={s.dispatch} />}
      </section>

      {/* iPad：音か区間を選んだときだけ下のシート */}
      {!side && sel.kind !== 'cursor' && (
        <BottomSheet score={s.phrase.score} selection={sel} onClose={closeSheet} run={s.run} select={select} editor={store} />
      )}
    </main>
  );
}
