// 編集画面で共有する状態（Zustand）。設計文書§4.1の state。
// 今のフレーズ・カーソル・選んだ音価・保存状態・再生中かを1か所で持つ。
// S2の最小版：Undo/Redo（A5）・選択（B2・A5）・挿入モード（A1）はまだない。
import { createStore } from 'zustand/vanilla';
import { apply } from '../core/edit/apply';
import type { Command } from '../core/edit/commands';
import type { Selection } from '../core/edit/types';
import { newScore } from '../core/model/new-score';
import type { Score } from '../core/model/score';
import type { Player } from '../audio/types';
import type { InputAction } from '../input/types';
import type { HitMap } from '../render/types';
import type { Phrase, PhraseStore } from '../storage/types';

/** 編集が止まってから自動保存するまで（設計文書§3.5） */
export const AUTOSAVE_MS = 2000;
/** S2の再生の速さ（BPMの設定はPhase 3） */
export const DEFAULT_BPM = 120;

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

  load(): Promise<void>;
  /** 入力部品から来たものを処理する */
  dispatch(action: InputAction): void;
  run(command: Command): boolean;
  save(): Promise<void>;
  /** 再生・停止の切り替え。ボタンを押した流れの中で呼ぶこと（iPad） */
  togglePlay(): void;
  setHits(hits: HitMap): void;
}

export interface EditorDeps {
  store: PhraseStore;
  player: Player;
  now?: () => Date;
  newId?: () => string;
}

export function createEditorStore({ store, player, now = () => new Date(), newId = () => crypto.randomUUID() }: EditorDeps) {
  let timer: ReturnType<typeof setTimeout> | undefined;

  return createStore<EditorState>()((set, get) => {
    const scheduleSave = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void get().save(), AUTOSAVE_MS);
    };
    const setScore = (score: Score, selection: Selection) => {
      const p = get().phrase!;
      set({ phrase: { ...p, score }, selection, status: 'dirty', message: '' });
      scheduleSave();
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

      async load() {
        try {
          // S2：最後に直したフレーズを開く。なければ新しく作る（一覧・新規作成の画面はD1）
          const [latest] = await store.list();
          let phrase = latest && (await store.get(latest.id));
          if (!phrase) {
            const t = now().toISOString();
            phrase = { id: newId(), title: '無題のフレーズ', score: newScore(), createdAt: t, updatedAt: t };
            await store.save(phrase);
          }
          set({ phrase, selection: { kind: 'cursor', at: 0 }, status: 'saved', message: '' });
        } catch (e) {
          set({ status: 'error', message: `フレーズを開けません：${(e as Error).message}` });
        }
      },

      run(command) {
        const p = get().phrase;
        if (!p) return false;
        const r = apply(p.score, command);
        if (!r.ok) {
          set({ message: r.message });
          return false;
        }
        setScore(r.score, r.selection);
        return true;
      },

      dispatch(action) {
        switch (action.kind) {
          case 'command':
            get().run(action.command);
            break;
          case 'setDuration':
            set({ duration: action.len });
            break;
          case 'select':
            set({ selection: action.selection });
            break;
          case 'save':
            clearTimeout(timer);
            void get().save();
            break;
          default:
            // setMode・undo・redo・copy は A1・A5 で作る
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
          if (get().phrase?.score === p.score) set({ phrase: { ...get().phrase!, updatedAt: saving.updatedAt }, status: 'saved' });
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
