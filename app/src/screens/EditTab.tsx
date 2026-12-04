// 編集タブの骨組み（S2）。設計文書§2のiPad横の並び：上のバー → 入力ツールバー → 楽譜 → 画面鍵盤。
// 並べ方（配置・iPad縦・PCの右パネル・下のシート）を書き換えるのはC3だけ（設計文書§6.4）。
// ほかの作業は、自分の部品を決まった場所（下の各 <section>）に差し込む。
import { useCallback, useEffect } from 'react';
import { useStore } from 'zustand';
import type { Player } from '../audio/types';
import { enterCommand, keyboardInput } from '../input/keyboard';
import type { Letter } from '../input/pitch';
import type { InputContext } from '../input/types';
import type { HitMap } from '../render/types';
import type { EditorStore, SaveStatus } from '../state/editor';
import { ScoreView } from './ScoreView';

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
const LETTERS: Letter[] = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];

export function EditTab({ store, player }: { store: EditorStore; player: Player }) {
  const s = useStore(store);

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

  const onHits = useCallback((h: HitMap) => store.getState().setHits(h), [store]);

  if (!s.phrase) {
    return (
      <main className="edit" data-testid="edit-tab">
        <p className="status" data-testid="save-status">{STATUS_TEXT[s.status]}</p>
        {s.message && <p className="message" role="alert">{s.message}</p>}
      </main>
    );
  }

  const enter = (letter: Letter | null) => {
    const command = enterCommand(ctx, letter);
    if (command) s.dispatch({ kind: 'command', command });
  };
  const cursor = s.selection.kind === 'cursor' ? s.selection.at : undefined;

  return (
    <main className="edit" data-testid="edit-tab">
      {/* 上のバー：フレーズ名・保存状態・再生。編集／分析／練習のタブとUndo/RedoはA5・C3 */}
      <header className="topbar">
        <h1 className="title">{s.phrase.title}</h1>
        <span className={`status status-${s.status}`} data-testid="save-status">
          {STATUS_TEXT[s.status]}
        </span>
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

      {/* 入力ツールバー：音価と仮の音名ボタン。本番の並び（付点・♯♭・▲▼・挿入など）はA1・C2・C3 */}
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
        <div className="group" aria-label="音名（仮。C2で画面鍵盤に置き換える）">
          {LETTERS.map((l) => (
            <button key={l} type="button" data-testid={`note-${l}`} title={`キー ${l}`} onClick={() => enter(l)}>
              {l}
            </button>
          ))}
          <button type="button" data-testid="note-rest" title="キー 0" onClick={() => enter(null)}>
            休符
          </button>
        </div>
      </section>

      {s.message && (
        <p className="message" role="alert" data-testid="message">
          {s.message}
        </p>
      )}

      {/* 楽譜 */}
      <section className="score-area" aria-label="楽譜">
        <ScoreView score={s.phrase.score} cursor={cursor} player={player} onHits={onHits} />
      </section>

      {/* 画面鍵盤の場所（C2で中身、C3で折りたたみ） */}
      <section className="piano-slot" aria-label="画面鍵盤" data-testid="piano-slot" />
    </main>
  );
}
