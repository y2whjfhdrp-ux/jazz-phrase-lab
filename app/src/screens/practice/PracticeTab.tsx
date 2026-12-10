// 練習タブ（#/phrase/<id>/practice、Phase 3設計§2）。枠はH0、中身はP2（再生の操作）・T2（移調の操作）。
// - 楽譜は見るだけ。音を直したいときは編集タブに戻る
// - 開いているフレーズの編集の状態（state/editor.ts）は編集タブと同じものを使うので、タブを切り替えても未保存の編集を失わない
// - 配置：PCは楽譜の右のパネル、iPadは楽譜の下（Phase 1のC3と同じ規則。iPadの下のシートにするかはP2・T2で決める）
// H0の後は、このファイルを書き換えない（Phase 5 Q0で12キー・習熟度の差し込み口を足した。Q0の後も書き換えない）。各作業は screens/practice/slots.tsx の自分の部品のファイルだけを書く。
// 例外（P2、T2と取り決め）：練習タブの状態 practice/session.ts を開き、楽譜は「一時移調した楽譜（view）か正本」を描く。
// 楽譜の音をタップすると、その音を選ぶ（picked。T2の一時の綴り直しに使う）。キー入力では何も変わらない（見るだけ）。
import { useCallback, useLayoutEffect, useMemo, useRef, type PointerEvent } from 'react';
import { useStore } from 'zustand';
import type { Player } from '../../audio/types';
import type { Selection } from '../../core/edit/types';
import { practiceSession, usePracticeSession } from '../../practice/session';
import { noteAt } from '../../render/hit';
import type { HitMap } from '../../render/types';
import type { EditorStore } from '../../state/editor';
import type { PhraseStore } from '../../storage/types';
import { PhraseTabs } from '../phrase/PhraseTabs';
import { ScoreView } from '../ScoreView';
import { useCoarse, useSidePanel, useTheme, useViewSettings } from '../view-settings';
import { MasteryControls, PlayControls, TransposeControls, TwelveControls } from './slots';
import './practice.css';
import { Icon } from '../../ui/Icon';


export function PracticeTab({ id, store, phrases, player, onBack }: { id: string; store: EditorStore; phrases: PhraseStore; player: Player; onBack(): void }) {
  const s = useStore(store);
  const coarse = useCoarse();
  const side = useSidePanel();
  const theme = useTheme();
  const [layout] = useViewSettings(coarse);
  const slot = { editor: store, phrases, player };
  // 開き終わるまで（または別のフレーズを開いている間）は楽譜を出さない
  const phrase = s.phrase?.id === id ? s.phrase : null;

  // 練習タブを開くたびに、このフレーズの練習の設定を読み直す（一時移調の楽譜・選んだ音は空に戻る）
  useLayoutEffect(() => {
    practiceSession.getState().open(id);
  }, [id]);
  const ready = usePracticeSession((p) => p.phraseId === id);
  const view = usePracticeSession((p) => p.view);
  const twelve = usePracticeSession((p) => p.twelve); // Phase 5 R2：12キーで鳴っている間は今のキーの楽譜（判断点1で了解）
  const picked = usePracticeSession((p) => p.picked);
  const selection = useMemo<Selection>(() => ({ kind: 'items', ids: picked ? [picked] : [] }), [picked]);

  // 音のタップで選ぶ（編集タブと同じ当たり判定。休符・何もない所は選ばない）
  const hits = useRef<HitMap | undefined>(undefined);
  const onHits = useCallback((h: HitMap) => {
    hits.current = h;
  }, []);
  const onPick = (e: PointerEvent<HTMLElement>) => {
    const svg = e.currentTarget.querySelector('[data-testid="score"] svg');
    const h = hits.current;
    if (!svg || !h) return;
    const r = svg.getBoundingClientRect();
    const n = noteAt(h, e.clientX - r.left, e.clientY - r.top, h.rows[0]?.lineGap ?? 10);
    practiceSession.getState().pick(n && !n.rest ? n.id : null);
  };

  const controls = (
    <>
      <PlayControls {...slot} />
      <TwelveControls {...slot} />
      <MasteryControls {...slot} />
      <TransposeControls {...slot} />
    </>
  );

  return (
    <main className="edit practice" data-testid="practice-tab" data-panel={side ? 'side' : 'sheet'} data-theme={theme}>
      <header className="topbar">
        <button type="button" className="back" data-testid="back" onClick={onBack}>
          <Icon name="back" />
          一覧
        </button>
        <h1 className="title" data-testid="practice-title">
          {phrase?.title ?? '読み込み中…'}
        </h1>
        <PhraseTabs id={id} current="practice" />
      </header>

      {s.message && (
        <p className="message" role="alert" data-testid="message">
          {s.message}
        </p>
      )}

      {phrase && (
        <div className="workspace">
          <section className="score-area" aria-label="楽譜" data-testid="practice-score" onPointerDown={onPick}>
            <ScoreView score={twelve?.score ?? view ?? phrase.score} selection={selection} player={player} layout={layout.layout} zoom={layout.zoom} theme={theme} onHits={onHits} />
          </section>
          {side && ready && (
            <aside className="side-panel practice-panel" aria-label="練習の操作" data-testid="practice-panel">
              {controls}
            </aside>
          )}
        </div>
      )}
      {phrase && !side && ready && (
        <section className="practice-panel" aria-label="練習の操作" data-testid="practice-panel">
          {controls}
        </section>
      )}
    </main>
  );
}
