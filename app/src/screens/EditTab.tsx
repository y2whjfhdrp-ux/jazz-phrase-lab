// 編集タブ。設計文書§2の並び：上のバー → 入力ツールバー → 楽譜（PCは右にパネル）→ 画面鍵盤（→ iPadは下のシート）。
// 骨組みはS2、配置（iPad横・縦、PCの右パネル、下のシート、表示の切り替え、鍵盤の折りたたみ）はC3。
// 並べ方を書き換えるのはC3だけ（設計文書§6.4）。ほかの作業は、自分の部品を決まった場所（下の各 <section>）に差し込む。
// Phase 2：上のバーの差し込み口（同期の状態・情報・書き出し・競合の帯）は screens/phrase/slots.tsx。F0の後はこのファイルを書き換えない
// （例外：Phase 3 H0で「編集｜練習」の切り替え PhraseTabs を1行足した。P2で再生ボタンを練習タブと同じ部品 PlayButton にした。
//  Phase 4 V4で文字の代用をアイコンにし、上のバーの右側を1つのまとまり topbar-actions で包んだ）。
import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import type { Player } from '../audio/types';
import { selectionStart } from '../core/edit/selection';
import { keyboardInput } from '../input/keyboard';
import { Piano } from '../input/piano';
import { touchInput } from '../input/touch-input';
import type { InputContext } from '../input/types';
import type { HitMap } from '../render/types';
import type { EditorStore, SaveStatus } from '../state/editor';
import type { PhraseStore } from '../storage/types';
import { PhraseTabs } from './phrase/PhraseTabs';
import { PlayButton } from './practice/PlayButton';
import { ReadOnlyBanner } from './phrase/ReadOnlyBanner';
import { ConflictBanner, ExportButton, InfoButton, SyncStatus } from './phrase/slots';
import { HistoryButtons } from './EditTools';
import { TitleEditor } from './TitleEditor';
import { BottomSheet, Inspector } from './Inspector';
import { ScoreView } from './ScoreView';
import { Toolbar, type Tool } from './Toolbar';
import { useCoarse, useSidePanel, useTheme, useViewSettings } from './view-settings';
import { Icon } from '../ui/Icon';
import './edit-tab.css';

const STATUS_TEXT: Record<SaveStatus, string> = {
  loading: '読み込み中…',
  saved: '● 保存済み',
  dirty: '○ 未保存',
  saving: '保存中…',
  error: '× 保存できません',
};
export function EditTab({ store, phrases, player, onBack }: { store: EditorStore; phrases: PhraseStore; player: Player; onBack(): void }) {
  const s = useStore(store);
  const coarse = useCoarse();
  const side = useSidePanel();
  const theme = useTheme();
  const [view, setView] = useViewSettings(coarse);
  // 入力（タップで音を入れる）か選択（タップで音を選ぶ）か（E1）。入力部品は最初の ctx を持ち続けるので ref で渡す
  const [tool, setToolState] = useState<Tool>('input');
  const toolRef = useRef<Tool>('input');
  const setTool = (t: Tool) => {
    toolRef.current = t;
    setToolState(t);
  };

  // 入力部品に渡す「今の状態の窓口」
  const ctx: InputContext = {
    score: () => store.getState().phrase!.score,
    selection: () => store.getState().selection,
    duration: () => store.getState().duration,
    mode: () => store.getState().mode,
    hits: () => store.getState().hits,
    tool: () => toolRef.current,
  };
  // 上書き／挿入（E1）。A5で作った dispatch の setMode に送る
  const setMode = (mode: 'overwrite' | 'insert') => store.getState().dispatch({ kind: 'setMode', mode });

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

  const slot = { editor: store, phrases };
  const onHits = useCallback((h: HitMap) => store.getState().setHits(h), [store]);

  if (!s.phrase) {
    return (
      <main className="edit" data-testid="edit-tab">
        <header className="topbar">
          <button type="button" className="back" data-testid="back" onClick={onBack}>
            <Icon name="back" />
            一覧
          </button>
          <p className="status" data-testid="save-status">{STATUS_TEXT[s.status]}</p>
        </header>
        {s.message && <p className="message" role="alert">{s.message}</p>}
      </main>
    );
  }

  const sel = s.selection;
  // 下のシートの「閉じる」：選択をやめて、選んでいた音の頭にカーソルを戻す（Escと同じ）
  const closeSheet = () => {
    const first = selectionStart(s.phrase!.score, sel);
    s.dispatch({ kind: 'select', selection: { kind: 'cursor', at: first ?? 0 } });
  };

  // A3・A4：右パネル・下のシートの部品が選択を戻すとき
  const select = (selection: typeof sel) => s.dispatch({ kind: 'select', selection });

  return (
    <main className="edit" data-testid="edit-tab" data-panel={side ? 'side' : 'sheet'} data-theme={theme}>
      {/* 上のバー：一覧へ戻る・フレーズ名（押すと名前を変える）・保存状態・保存（D1）・Undo/Redo（A5）・再生 */}
      <header className="topbar">
        <button type="button" className="back" data-testid="back" onClick={onBack}>
          <Icon name="back" />
          一覧
        </button>
        <TitleEditor title={s.phrase.title} onRename={s.rename} />
        <PhraseTabs id={s.phrase.id} current="edit" />
        {/* V4：右のまとまり（状態・保存・情報・書き出し・戻す・再生）。狭いときはまとまりごと次の段へ折り返す */}
        <div className="topbar-actions">
        <span className={`status status-${s.status}`} data-testid="save-status">
          {s.readOnly ? '🔒 読むだけ' : STATUS_TEXT[s.status]}
        </span>
        <SyncStatus {...slot} />
        <button
          type="button"
          data-testid="save"
          disabled={s.readOnly || s.status === 'saved' || s.status === 'saving'}
          onClick={() => s.dispatch({ kind: 'save' })}
        >
          {/* 保存に失敗したとき（閉じられなかったときも）は、やり直しを促す（不具合7） */}
          <Icon name="save" />
          {s.status === 'error' ? 'もう一度保存' : '保存'}
        </button>
        <InfoButton {...slot} />
        <ExportButton {...slot} />
        <HistoryButtons editor={store} />
        {/* 再生ボタンは練習タブと同じ部品（P2）。そのフレーズのBPM・Swing・メトロノームで鳴らす */}
        <PlayButton editor={store} mode="edit" />
        </div>
      </header>

      {s.readOnly && <ReadOnlyBanner />}
      <ConflictBanner {...slot} />

      {/* 入力ツールバー（E1）。中身は Toolbar.tsx */}
      <Toolbar s={s} ctx={ctx} tool={tool} setTool={setTool} setMode={setMode} view={view} setView={setView} />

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
          <Icon name={view.pianoOpen ? 'down' : 'next'} />
          {view.pianoOpen ? '鍵盤をしまう' : '鍵盤を出す'}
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
