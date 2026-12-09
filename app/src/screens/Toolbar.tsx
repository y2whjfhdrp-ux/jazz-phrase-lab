// E1 入力ツールバー（設計文書§3の表「入力ツールバー」）。POC-03のボタン構成：
//   入力／選択 ｜ 上書き／挿入 ｜ 音価・付点 ｜ 休符・削除 ｜ 半音上下・♯♭♮・綴り ｜ タイ・三連 ｜（右端）表示の切り替え
// V4：切り替え（radiogroup）はつながった形（segmented）、まとまりの間に区切り線（edit-tab.css）。
// ボタンは編集コマンドを1つ出すだけ。中身は toolbar-actions.ts、処理は core/edit（A1・A2）。
// 小節（A3）・コード（A4）・区間とUndo（A5）の操作は、右パネル／下のシートと上のバーに置く。
import type { ReactNode } from 'react';
import type { InputAction, InputContext } from '../input/types';
import type { EditorState } from '../state/editor';
import {
  accidentalAction,
  deleteAction,
  dotActions,
  durationActions,
  respellAction,
  restAction,
  shiftAction,
  tieAction,
  tripletAction,
} from './toolbar-actions';
import { Icon } from '../ui/Icon';
import { ViewControls } from './ViewControls';
import type { ViewSettings } from './view-settings';

export type Tool = 'input' | 'select';

const DURATIONS: { len: number; label: string; key: string }[] = [
  { len: 3840, label: '全', key: '7' },
  { len: 1920, label: '2分', key: '6' },
  { len: 960, label: '4分', key: '5' },
  { len: 480, label: '8分', key: '4' },
  { len: 240, label: '16分', key: '3' },
];

interface Props {
  s: EditorState;
  ctx: InputContext;
  tool: Tool;
  setTool(t: Tool): void;
  setMode(m: 'overwrite' | 'insert'): void;
  view: ViewSettings;
  setView(v: Partial<ViewSettings>): void;
}

export function Toolbar({ s, ctx, tool, setTool, setMode, view, setView }: Props) {
  const send = (a: InputAction | InputAction[] | undefined) => {
    for (const x of Array.isArray(a) ? a : a ? [a] : []) s.dispatch(x);
  };
  // 付点込みの今の音価：付点を外した長さでボタンを光らせる
  const dotted = !DURATIONS.some((d) => d.len === s.duration);
  const plain = dotted ? (s.duration * 2) / 3 : s.duration;

  const btn = (id: string, label: ReactNode, title: string, onClick: () => void, extra: Record<string, unknown> = {}) => (
    <button type="button" data-testid={id} title={title} onClick={onClick} {...extra}>
      {label}
    </button>
  );

  return (
    <section className="toolbar" aria-label="入力" data-testid="toolbar">
      <div className="group segmented" role="radiogroup" aria-label="入力か選択か">
        {(['input', 'select'] as const).map((t) => (
          <button key={t} type="button" role="radio" data-testid={`tool-${t}`} aria-checked={tool === t} onClick={() => setTool(t)}>
            {t === 'input' ? '入力' : '選択'}
          </button>
        ))}
      </div>
      <div className="group segmented" role="radiogroup" aria-label="上書きか挿入か">
        {(['overwrite', 'insert'] as const).map((m) => (
          <button key={m} type="button" role="radio" data-testid={`mode-${m}`} aria-checked={s.mode === m} onClick={() => setMode(m)}>
            {m === 'overwrite' ? '上書き' : '挿入'}
          </button>
        ))}
      </div>
      <div className="group segmented" role="radiogroup" aria-label="音価">
        {DURATIONS.map((d) => (
          <button
            key={d.len}
            type="button"
            role="radio"
            data-testid={`dur-${d.len}`}
            aria-checked={plain === d.len}
            title={`キー ${d.key}`}
            onClick={() => send(durationActions(ctx, d.len))}
          >
            {d.label}
          </button>
        ))}
        {btn('dot', '付点', 'キー .', () => send(dotActions(ctx)), { 'aria-pressed': dotted })}
      </div>
      <div className="group">
        {btn('rest', '休符', 'キー 0', () => send(restAction(ctx)))}
        {btn('delete', '削除', 'Delete', () => send(deleteAction(ctx)))}
      </div>
      <div className="group" aria-label="音の高さ">
        {btn('shift-up', <Icon name="up" />, '半音上げ（↑）', () => send(shiftAction(ctx, 1)), { 'aria-label': '半音上げ' })}
        {btn('shift-down', <Icon name="down" />, '半音下げ（↓）', () => send(shiftAction(ctx, -1)), { 'aria-label': '半音下げ' })}
        {btn('acc-sharp', '♯', '♯にする', () => send(accidentalAction(ctx, 1)))}
        {btn('acc-flat', '♭', '♭にする', () => send(accidentalAction(ctx, -1)))}
        {btn('acc-natural', '♮', '♮にする', () => send(accidentalAction(ctx, 0)))}
        {btn('respell', '綴り', '綴り替え（J）', () => send(respellAction(ctx)))}
      </div>
      <div className="group" aria-label="記譜">
        {btn('tie', 'タイ', '入力中は直前の2音をつなぐ。音を選んでいれば次の音へのタイを付ける・外す', () => {
          // 入力中に押したときは、入力カーソルを元の場所に戻して続けて入れられるようにする
          // 断られたときは選択を触らない（選び直すと、断った理由のお知らせが消えてしまう）
          const before = ctx.selection();
          const a = tieAction(ctx);
          if (a?.kind !== 'command') return send(a);
          if (s.run(a.command) && before.kind === 'cursor') s.dispatch({ kind: 'select', selection: before });
        })}
        {btn('triplet', '3連', '3連符にする・やめる', () => send(tripletAction(ctx)))}
      </div>
      {/* 表示の切り替え（C3）。右端に寄せる */}
      <ViewControls view={view} onChange={setView} />
    </section>
  );
}
