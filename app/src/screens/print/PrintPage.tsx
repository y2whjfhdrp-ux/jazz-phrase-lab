// 印刷用ページ（#/print?ids=…、Phase 5設計§6）。URLと枠はQ0、中身はD1。
// - 画面には見本（A4縦の紙）を出し、「PDFに保存（印刷）」を押すとブラウザーの印刷の画面を開く（D1の判断点2）。
//   開いたとたんに印刷すると、iPadのSafariに止められることがあるため、1回押してもらう。
// - 楽譜は画面と同じ描き方（VexFlow）で、白黒・1段4小節（print/rows.ts）。テーマがダークでも紙は白地に黒（判断点3）。
// - フレーズごとに頭にタイトル・演奏者・出典曲・基準キー。フレーズが変わるところで改ページ、段の途中では切らない（print.css）。
// URLの項目（opts）：view=practice＝練習タブで一時移調した楽譜で出す、from＝「戻る」で帰る画面（#/phrase/… など）。
import { useEffect, useRef, useState } from 'react';
import { parseRoute } from '../../library/route';
import { practiceSession } from '../../practice/session';
import { loadPrintItems, printDocTitle, type PrintItem } from '../../print/load';
import { renderPrintRows } from '../../print/rows';
import type { PhraseStore } from '../../storage/types';
import { Icon } from '../../ui/Icon';
import { COLORS } from '../../ui/tokens';
import './print.css';

export interface PrintPageProps {
  /** 並べるフレーズのid（この順に印刷する） */
  ids: string[];
  /** ids 以外のURLの項目（view=practice・from） */
  opts: Record<string, string>;
  store: PhraseStore;
  onBack(): void;
}

/** 紙の色（ダークでも印刷は白地に黒）。決まりの正本（ui/tokens.ts）のライトの紙とインク */
const PAPER = {
  '--print-paper': COLORS.light.paper,
  '--print-ink': COLORS.light.ink,
  '--print-muted': COLORS.light.muted,
  '--print-line': COLORS.light.line,
} as React.CSSProperties;

type State = { kind: 'loading' } | { kind: 'ready'; items: PrintItem[]; problems: string[] } | { kind: 'error'; message: string };

export function PrintPage({ ids, opts, store, onBack }: PrintPageProps) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const key = ids.join(',') + (opts.view ?? '');

  useEffect(() => {
    let alive = true;
    setState({ kind: 'loading' });
    const s = practiceSession.getState();
    const src = opts.view === 'practice' ? { practice: { phraseId: s.phraseId, view: s.view } } : {};
    loadPrintItems(store, ids, src).then(
      (r) => alive && setState({ kind: 'ready', ...r }),
      (e: unknown) => alive && setState({ kind: 'error', message: (e as Error).message }),
    );
    return () => {
      alive = false;
    };
    // ids・opts は key にまとめた
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, key]);

  // 保存するPDFの名前（ブラウザーは文書の題名をファイル名にする）。ページを離れたら元に戻す
  useEffect(() => {
    if (state.kind !== 'ready' || !state.items.length) return;
    const before = document.title;
    document.title = printDocTitle(state.items);
    return () => {
      document.title = before;
    };
  }, [state]);

  const back = () => {
    const from = opts.from ? parseRoute(opts.from) : null;
    if (from && (from.name === 'phrase' || from.name === 'practice')) window.location.hash = opts.from!;
    else onBack();
  };

  const items = state.kind === 'ready' ? state.items : [];
  return (
    <main className="print-page" data-testid="print-page" data-count={ids.length} data-ready={state.kind === 'ready' ? 'true' : undefined}>
      <header className="topbar print-hide">
        <button type="button" className="back" data-testid="back" onClick={back}>
          <Icon name="back" />
          戻る
        </button>
        <h1 className="title">PDFにする</h1>
        <button type="button" className="primary" data-testid="print-run" disabled={!items.length} onClick={() => window.print()}>
          <Icon name="pdf" />
          PDFに保存（印刷）
        </button>
      </header>
      <div className="print-guide print-hide" data-testid="print-guide">
        <p>
          {items.length}件・A4縦。PCは印刷の画面で送り先を「PDFに保存」に。iPadは共有の「プリント」の画面で、見本を2本指で広げると
          PDFになり、「ファイルに保存」できます。
        </p>
        {state.kind === 'loading' && <p className="status">読み込み中…</p>}
        {state.kind === 'error' && (
          <p className="notice error" role="alert" data-testid="print-error">
            読み込めませんでした：{state.message}
          </p>
        )}
        {state.kind === 'ready' && !items.length && (
          <p className="notice error" role="alert" data-testid="print-empty">
            PDFにできるフレーズがありません
          </p>
        )}
        {state.kind === 'ready' &&
          state.problems.map((p) => (
            <p key={p} className="notice" role="status" data-testid="print-problem">
              {p}
            </p>
          ))}
      </div>
      <div className="print-sheets" style={PAPER}>
        {items.map((it) => (
          <PrintPhrase key={it.id} item={it} />
        ))}
      </div>
    </main>
  );
}

function PrintPhrase({ item }: { item: PrintItem }) {
  const ref = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  const [rows, setRows] = useState<number | null>(null);

  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    try {
      const made = renderPrintRows(item.score);
      box.replaceChildren(...made.map((r) => r.svg));
      setRows(made.length);
      setError('');
    } catch (e) {
      box.replaceChildren();
      setRows(0);
      setError((e as Error).message);
    }
  }, [item]);

  const sub = [item.performer && `演奏：${item.performer}`, item.song && `曲：${item.song}`, `キー：${item.key}${item.transposed ? '（移調）' : ''}`].filter(Boolean);
  return (
    <section className="print-phrase" data-testid="print-phrase" data-id={item.id} data-measure-count={item.score.measures.length} data-clef={item.score.clef} data-rows={rows ?? undefined}>
      <header className="print-head">
        <h2 data-testid="print-title">{item.title}</h2>
        <p data-testid="print-sub">{sub.join('　')}</p>
      </header>
      {error && (
        <p className="notice error" role="alert" data-testid="print-render-error">
          楽譜を描けませんでした：{error}
        </p>
      )}
      <div ref={ref} className="print-score" data-testid="print-score" />
    </section>
  );
}
