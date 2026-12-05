// A4 コードの入力欄。右パネル（PC）・下のシート（iPad）の note-tools に入る。
// 文字で打つ（MuseScoreと同じ書き方）。iPad用に記号ボタンと種類の候補ボタンも並べる（設計文書§8の2）。
//   Enter       決めて欄を出る（空のまま Enter：その位置のコードを消す）
//   スペース    決めて次の拍へ（Shift＋スペースで前の拍へ）
//   Tab         決めて次の小節の頭へ
//   Esc         決めずに欄を出る
//   Ctrl＋K     この欄へ移る（どこからでも）
// 置く位置は、選んでいる音（またはコード）の頭、なければ入力カーソルの位置。拍の途中にも置ける。
// 打ち終えたら選択は元に戻す（PCはそのまま音を打ち続けられ、iPadはシートが閉じない）。
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { parseChord } from '../core/chord/parse';
import type { Command } from '../core/edit/commands';
import type { Selection } from '../core/edit/types';
import type { Score } from '../core/model/score';
import { subBeat } from '../core/model/tick';
import { chordText } from '../render/chord-text';
import { placeName } from './selection-info';
import './chord-tools.css';

const SYMBOLS = ['△', '-', 'ø', '°', '♭', '♯', '/', '(', ')'];
/** E1：根音ボタン（守谷さんの要望。異名同音も分けて1タップ）。上の段は幹音、下の段は♯・♭ */
const ROOTS_NATURAL = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const ROOTS_ALTERED = ['C♯', 'D♭', 'D♯', 'E♭', 'F♯', 'G♭', 'G♯', 'A♭', 'A♯', 'B♭'];
const ROOT_RE = /^\s*[A-Ga-g](?:bb|##|b|#|♭|♯)?/;

/** 欄の文字の根音だけを置き換える（種類・ベース音はそのまま。空なら根音だけ） */
export function withRoot(text: string, root: string): string {
  const m = ROOT_RE.exec(text);
  return m ? root + text.slice(m[0].length) : root + text.trimStart();
}

const KINDS = ['△7', '-7', '7', 'ø7', '°7', '6', '-6', '7sus4', '7(♭9)', '7(♯11)', '△7(♯11)', '-△7'];

/** 選択からコードを置く位置を決める */
export function anchorOf(score: Score, sel: Selection): number {
  if (sel.kind === 'cursor') return sel.at;
  if (sel.kind === 'range') return sel.from;
  const ats: number[] = [];
  for (const id of sel.ids) {
    const e = score.events.find((x) => x.id === id || x.graces?.some((g) => g.id === id));
    const c = score.chords.find((x) => x.id === id);
    if (e) ats.push(e.at);
    if (c) ats.push(c.at);
  }
  return ats.length ? Math.min(...ats) : 0;
}

/** 次（dir=1）・前（dir=-1）の拍の位置。x/8拍子は8分ごと。楽譜の外へは出ない */
export function stepBeat(score: Score, at: number, dir: 1 | -1): number {
  const ms = score.measures;
  const m = ms.find((x) => at >= x.at && at < x.at + x.len) ?? ms[ms.length - 1]!;
  const b = subBeat(m.time);
  const end = ms.reduce((t, x) => Math.max(t, x.at + x.len), 0);
  if (dir > 0) {
    const next = m.at + (Math.floor((at - m.at) / b) + 1) * b;
    const to = Math.min(next, m.at + m.len);
    return to >= end ? at : to;
  }
  const prev = m.at + (Math.ceil((at - m.at) / b) - 1) * b;
  if (prev >= m.at) return prev;
  // 前の小節の最後の拍
  const pm = ms[ms.indexOf(m) - 1];
  if (!pm) return at;
  const pb = subBeat(pm.time);
  return pm.at + Math.floor((pm.len - 1) / pb) * pb;
}

/** 次の小節の頭 */
function nextMeasure(score: Score, at: number): number {
  const m = score.measures.find((x) => x.at > at);
  return m ? m.at : at;
}

export function ChordTools({
  score,
  selection,
  run,
  select,
}: {
  score: Score;
  selection: Selection;
  run?: (command: Command) => boolean;
  select?: (s: Selection) => void;
}) {
  const [at, setAt] = useState(() => anchorOf(score, selection));
  const existing = score.chords.find((c) => c.at === at);
  const [text, setText] = useState(existing ? chordText(existing) : '');
  const input = useRef<HTMLInputElement>(null);

  // 選択が変わったら、その位置へ移る
  useEffect(() => setAt(anchorOf(score, selection)), [selection]);
  // 位置やコードが変わったら、その位置のコードを欄に出す
  const shown = existing ? chordText(existing) : '';
  useEffect(() => setText(shown), [at, shown]);

  // Ctrl＋K（Macは⌘＋K）：どこからでもこの欄へ
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const trimmed = text.trim();
  const parsed = trimmed ? parseChord(trimmed) : undefined;
  const changed = trimmed !== shown;

  /** 欄の中身を楽譜に入れる。うまくいけば（または変更なしなら）true */
  const commit = (): boolean => {
    if (!run || !changed) return true;
    const keep = selection;
    let ok: boolean;
    if (!trimmed) ok = existing ? run({ type: 'chord.delete', id: existing.id }) : true;
    else if (!parsed?.ok) return false;
    else ok = run({ type: 'chord.set', at, chord: parsed.chord });
    // 選択は打つ前に戻す
    if (ok) select?.(keep);
    return ok;
  };

  const onKeyDown = (e: ReactKeyEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (commit()) input.current?.blur();
    } else if (e.key === ' ' || e.key === 'Tab') {
      e.preventDefault();
      if (!commit()) return;
      setAt(e.key === 'Tab' ? nextMeasure(score, at) : stepBeat(score, at, e.shiftKey ? -1 : 1));
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setText(shown);
      input.current?.blur();
    }
  };

  /** 記号ボタン：打っている場所に記号を入れる（欄から指を離してもキーボードが閉じないよう、押した瞬間に処理） */
  const insert = (s: string) => {
    const el = input.current;
    const from = el?.selectionStart ?? text.length;
    const to = el?.selectionEnd ?? text.length;
    const next = text.slice(0, from) + s + text.slice(to);
    setText(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(from + s.length, from + s.length);
    });
  };
  /** 候補ボタン：根音はそのまま、種類だけ置き換える */
  const kind = (k: string) => {
    const root = ROOT_RE.exec(text)?.[0]?.trim() ?? '';
    setText(root + k);
    requestAnimationFrame(() => input.current?.focus());
  };
  /** 根音ボタン：根音だけ置き換える（D-7 で E♭ を押すと E♭-7） */
  const root = (r: string) => {
    setText(withRoot(text, r));
    requestAnimationFrame(() => input.current?.focus());
  };
  const keepFocus = (e: ReactPointerEvent) => e.preventDefault();

  return (
    <div className="chord-tools" data-testid="chord-tools">
      <label className="chord-row">
        <span className="chord-label">コード</span>
        <input
          ref={input}
          type="text"
          data-testid="chord-input"
          value={text}
          placeholder="例 D-7、C△7/E"
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="done"
          aria-invalid={parsed ? !parsed.ok : false}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
        />
      </label>
      <p className="chord-where" data-testid="chord-where">
        {placeName(score, at)}
        {parsed?.ok && changed && <span className="chord-preview"> → {chordText({ id: '', at, ...parsed.chord })}</span>}
      </p>
      {parsed && !parsed.ok && (
        <p className="chord-error" role="status" data-testid="chord-error">
          {parsed.message}
        </p>
      )}
      <div className="chord-buttons" aria-label="根音" data-testid="chord-roots">
        {ROOTS_NATURAL.map((r) => (
          <button key={r} type="button" data-testid={`chord-root-${r}`} onPointerDown={keepFocus} onClick={() => root(r)}>
            {r}
          </button>
        ))}
      </div>
      <div className="chord-buttons" aria-label="根音（♯・♭）">
        {ROOTS_ALTERED.map((r) => (
          <button key={r} type="button" data-testid={`chord-root-${r}`} onPointerDown={keepFocus} onClick={() => root(r)}>
            {r}
          </button>
        ))}
      </div>
      <div className="chord-buttons" aria-label="記号">
        {SYMBOLS.map((s) => (
          <button key={s} type="button" onPointerDown={keepFocus} onClick={() => insert(s)}>
            {s}
          </button>
        ))}
      </div>
      <div className="chord-buttons" aria-label="種類の候補">
        {KINDS.map((k) => (
          <button key={k} type="button" onPointerDown={keepFocus} onClick={() => kind(k)}>
            {k}
          </button>
        ))}
      </div>
      <div className="chord-actions">
        <button type="button" data-testid="chord-prev" onClick={() => commit() && setAt(stepBeat(score, at, -1))}>
          ← 前の拍
        </button>
        <button type="button" data-testid="chord-ok" disabled={!changed || (parsed && !parsed.ok)} onClick={() => commit()}>
          決定
        </button>
        <button type="button" data-testid="chord-next" onClick={() => commit() && setAt(stepBeat(score, at, 1))}>
          次の拍 →
        </button>
        {existing && (
          <button
            type="button"
            data-testid="chord-delete"
            onClick={() => {
              if (run?.({ type: 'chord.delete', id: existing.id })) select?.(selection);
            }}
          >
            消す
          </button>
        )}
      </div>
    </div>
  );
}
