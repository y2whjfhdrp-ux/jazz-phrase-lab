// 編集画面で共有する状態（Zustand）。設計文書§4.1の state。
// 今のフレーズ・カーソル・選んだ音価・保存状態・再生中かを1か所で持つ。
// Undo/Redo・コピー・区間の選択（A5）：編集が成功するたびに、前の楽譜をまるごと履歴に積む（設計文書§2。上限100回）。
import { createStore } from 'zustand/vanilla';
import { apply } from '../core/edit/apply';
import type { Command } from '../core/edit/commands';
import { copyClip, type Clip } from '../core/edit/handlers/a5-clip';
import { joinSpans, selectionSpan } from '../core/edit/selection';
import type { Selection } from '../core/edit/types';
import type { Score } from '../core/model/score';
import type { Player } from '../audio/types';
import type { InputAction } from '../input/types';
import type { HitMap } from '../render/types';
import type { Phrase, PhraseStore } from '../storage/types';

/** 編集が止まってから自動保存するまで（設計文書§3.5） */
export const AUTOSAVE_MS = 2000;
/** S2の再生の速さ（BPMの設定はPhase 3） */
export const DEFAULT_BPM = 120;

/** Undoで戻れる回数 */
export const HISTORY_LIMIT = 100;

/** 履歴の1つ分：楽譜と、そのときの選択 */
export interface Snapshot {
  score: Score;
  selection: Selection;
}

export type SaveStatus = 'loading' | 'saved' | 'dirty' | 'saving' | 'error';

export interface EditorState {
  phrase: Phrase | null;
  selection: Selection;
  /** 選んでいる音価（Tick） */
  duration: number;
  mode: 'overwrite' | 'insert';
  status: SaveStatus;
  /** 画面に出すお知らせ（断った理由・エラー） */
  message: string;
  playing: boolean;
  /** 最後に描いた対応表（入力部品がタップ位置を調べるのに使う） */
  hits: HitMap | undefined;
  /** Undoの履歴（古い順）とRedoの履歴（次に戻すものが最後） */
  past: Snapshot[];
  future: Snapshot[];
  /** コピーした中身（フレーズを替えても残る） */
  clip: Clip | null;
  /** iPadの「ここから区間」：区間の始まり。次に選んだ音までを区間にする */
  rangeFrom: number | null;

  /** フレーズを開く（D1：一覧から）。履歴・選択は空から */
  open(id: string): Promise<void>;
  /** 保存してから閉じる（一覧へ戻るとき） */
  close(): Promise<void>;
  /** フレーズ名を変える（自動保存される） */
  rename(title: string): void;
  /** 入力部品から来たものを処理する */
  dispatch(action: InputAction): void;
  run(command: Command): boolean;
  save(): Promise<void>;
  /** 再生・停止の切り替え。ボタンを押した流れの中で呼ぶこと（iPad） */
  togglePlay(): void;
  setHits(hits: HitMap): void;
  undo(): void;
  redo(): void;
  /** 選んでいる区間（音）をコピーする */
  copy(): void;
  /** コピーした中身を選択の頭に貼る */
  paste(): void;
  /** iPad：今の選択の頭から区間を始める（次に選んだ音までが区間になる） */
  startRange(): void;
}

export interface EditorDeps {
  store: PhraseStore;
  player: Player;
  now?: () => Date;
}

export function createEditorStore({ store, player, now = () => new Date() }: EditorDeps) {
  let timer: ReturnType<typeof setTimeout> | undefined;

  return createStore<EditorState>()((set, get) => {
    const scheduleSave = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void get().save(), AUTOSAVE_MS);
    };
    const setScore = (score: Score, selection: Selection, message = '') => {
      const p = get().phrase!;
      set({ phrase: { ...p, score }, selection, status: 'dirty', message, rangeFrom: null });
      scheduleSave();
    };
    const now_ = (): Snapshot => ({ score: get().phrase!.score, selection: get().selection });
    /** 選択の頭（貼る位置・区間の始まり） */
    const startOf = (sel: Selection) => {
      const p = get().phrase;
      return p ? selectionSpan(p.score, sel)?.from : undefined;
    };

    return {
      phrase: null,
      selection: { kind: 'cursor', at: 0 },
      duration: 960,
      mode: 'overwrite',
      status: 'loading',
      message: '',
      playing: false,
      hits: undefined,
      past: [],
      future: [],
      clip: null,
      rangeFrom: null,

      async open(id) {
        if (get().phrase?.id === id) return;
        await get().close();
        set({ phrase: null, status: 'loading', message: '' });
        try {
          const phrase = await store.get(id);
          if (!phrase) {
            set({ status: 'error', message: 'このフレーズは見つかりません（削除されたかもしれません）' });
            return;
          }
          set({ phrase, selection: { kind: 'cursor', at: 0 }, status: 'saved', message: '', past: [], future: [], rangeFrom: null });
        } catch (e) {
          set({ status: 'error', message: `フレーズを開けません：${(e as Error).message}` });
        }
      },

      async close() {
        if (get().playing) {
          player.stop();
          set({ playing: false });
        }
        if (get().phrase) await get().save();
        // 保存に失敗したら閉じない（編集した分を失わないように）
        if (get().status === 'error' && get().phrase) return;
        clearTimeout(timer);
        set({ phrase: null, status: 'loading', message: '', past: [], future: [], rangeFrom: null, hits: undefined });
      },

      rename(title) {
        const p = get().phrase;
        const t = title.trim();
        if (!p || !t || t === p.title) return;
        set({ phrase: { ...p, title: t }, status: 'dirty', message: '' });
        scheduleSave();
      },

      run(command) {
        const p = get().phrase;
        if (!p) return false;
        const r = apply(p.score, command);
        if (!r.ok) {
          set({ message: r.message });
          return false;
        }
        set({ past: [...get().past, now_()].slice(-HISTORY_LIMIT), future: [] });
        setScore(r.score, r.selection);
        return true;
      },

      undo() {
        const past = get().past;
        const prev = past[past.length - 1];
        if (!get().phrase || !prev) return;
        set({ past: past.slice(0, -1), future: [...get().future, now_()] });
        setScore(prev.score, prev.selection);
      },

      redo() {
        const future = get().future;
        const next = future[future.length - 1];
        if (!get().phrase || !next) return;
        set({ future: future.slice(0, -1), past: [...get().past, now_()].slice(-HISTORY_LIMIT) });
        setScore(next.score, next.selection);
      },

      copy() {
        const p = get().phrase;
        if (!p) return;
        const span = selectionSpan(p.score, get().selection);
        if (!span || span.from === span.to) {
          set({ message: 'コピーする音か区間を選んでください' });
          return;
        }
        const clip = copyClip(p.score, span.from, span.to);
        if ('ok' in clip) set({ message: clip.message });
        else set({ clip, message: 'コピーしました' });
      },

      paste() {
        const clip = get().clip;
        const at = startOf(get().selection);
        if (!clip) set({ message: '先にコピーしてください' });
        else if (at !== undefined) get().run({ type: 'clip.paste', at, mode: get().mode, clip });
      },

      startRange() {
        const at = startOf(get().selection);
        if (at !== undefined) set({ rangeFrom: at, message: '区間の終わりの音を選んでください' });
      },

      dispatch(action) {
        switch (action.kind) {
          case 'command':
            get().run(action.command);
            break;
          case 'setDuration':
            set({ duration: action.len });
            break;
          case 'select': {
            // Shift＋クリック：今の選択とつなぐ。「ここから区間」のあと：始まりから選んだ音まで
            const p = get().phrase;
            const from = get().rangeFrom;
            let sel: Selection | undefined = action.selection;
            if (p && from !== null) sel = joinSpans(p.score, { kind: 'cursor', at: from }, action.selection);
            else if (p && action.extend) sel = joinSpans(p.score, get().selection, action.selection);
            set({ selection: sel ?? action.selection, rangeFrom: null, message: '' });
            break;
          }
          case 'setMode':
            set({ mode: action.mode });
            break;
          case 'undo':
            get().undo();
            break;
          case 'redo':
            get().redo();
            break;
          case 'copy':
            get().copy();
            break;
          case 'paste':
            get().paste();
            break;
          case 'save':
            clearTimeout(timer);
            void get().save();
            break;
          default:
            set({ message: 'この操作はまだ作っていません' });
        }
      },

      async save() {
        clearTimeout(timer);
        const p = get().phrase;
        if (!p || get().status === 'saved') return;
        const saving = { ...p, updatedAt: now().toISOString() };
        set({ status: 'saving' });
        try {
          await store.save(saving);
          // 保存中に次の編集が入っていたら「未保存」のまま
          if (get().phrase?.score === p.score && get().phrase?.title === p.title) set({ phrase: { ...get().phrase!, updatedAt: saving.updatedAt }, status: 'saved' });
          else set({ status: 'dirty' });
        } catch (e) {
          set({ status: 'error', message: `保存できません：${(e as Error).message}` });
        }
      },

      togglePlay() {
        const p = get().phrase;
        if (!p) return;
        if (get().playing) {
          player.stop();
          set({ playing: false });
          return;
        }
        set({ playing: true, message: '' });
        // play の最初の行が同期で音の出口を起こす（awaitより前に呼ぶこと）
        player.play(p.score, { bpm: DEFAULT_BPM }).catch((e: unknown) => {
          set({ playing: false, message: `再生できません：${(e as Error).message}` });
        });
      },

      setHits(hits) {
        set({ hits });
      },
    };
  });
}
export type EditorStore = ReturnType<typeof createEditorStore>;
