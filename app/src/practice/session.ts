// 練習タブの小さな状態（P2。T2と取り決めた境目、Phase 3設計§2・§3.3・§4.3）。
// - settings：開いているフレーズの再生・一時移調の設定。変えるたびに端末に覚える（practice/settings.ts、同期しない）
// - view：一時移調・一時の綴り直しをした楽譜（T2が setView で入れる。null＝元の楽譜のまま）。保存も同期もしない
// - picked：練習タブの楽譜でタップして選んだ音のid（T2の一時の綴り直しに使う）。楽譜は見るだけのまま
// 練習タブの楽譜の表示と再生は、どちらも「view ?? 正本の楽譜」を使う（音符のidは移調しても変わらないので、再生位置の表示もそのまま効く）。
// 再生中に設定が変わったときの扱い（BPMなどは鳴らしたまま反映・移調で止める）は screens/practice/PlayControls.tsx。
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { Score } from '../core/model/score';
import type { TwelveNow } from './twelve-play';
import { DEFAULT_PRACTICE, loadPractice, normalizePractice, savePractice, type PracticeSettings, type SettingsStorage } from './settings';

export interface PracticeSessionState {
  /** 開いているフレーズ（練習タブを開く前は null） */
  phraseId: string | null;
  settings: PracticeSettings;
  /** 一時移調した楽譜（T2）。null＝元のまま */
  view: Score | null;
  /** 練習タブの楽譜で選んだ音のid */
  picked: string | null;
  /**
   * 12キー練習で今鳴っているキー（Phase 5 R2）。鳴っていなければ null。練習タブはこの楽譜を一番先に描く。
   * 書くのはR2（practice/twelve-play.ts）だけ。習熟度（M1）は twelve?.pc を読む（2026-12-10 取り決め）
   */
  twelve: TwelveNow | null;
  /** 練習タブを開いたときに呼ぶ。設定を端末から読み直し、view・picked を空にする（編集タブで楽譜が変わっているかもしれないので） */
  open(phraseId: string): void;
  /** 設定の一部を変える（範囲の外は端に寄せる）。開いていれば端末に覚える */
  setSettings(change: Partial<PracticeSettings>): void;
  setView(score: Score | null): void;
  pick(id: string | null): void;
  setTwelve(now: TwelveNow | null): void;
}

export function createPracticeSession(storage?: SettingsStorage) {
  return createStore<PracticeSessionState>()((set, get) => ({
    phraseId: null,
    settings: structuredClone(DEFAULT_PRACTICE),
    view: null,
    picked: null,
    twelve: null,
    open(phraseId) {
      set({ phraseId, settings: loadPractice(phraseId, storage), view: null, picked: null, twelve: null });
    },
    setSettings(change) {
      const { phraseId, settings } = get();
      const next = normalizePractice({ ...settings, ...change }, settings);
      set({ settings: next });
      if (phraseId) savePractice(phraseId, next, storage);
    },
    setView(view) {
      set({ view });
    },
    pick(picked) {
      set({ picked });
    },
    setTwelve(twelve) {
      set({ twelve });
    },
  }));
}

export type PracticeSession = ReturnType<typeof createPracticeSession>;

/** アプリに1つの練習タブの状態（練習タブは同時に1つしか開かないため） */
export const practiceSession: PracticeSession = createPracticeSession();

/** 練習タブの部品から使う（例：usePracticeSession((s) => s.settings.bpm)） */
export function usePracticeSession<T>(selector: (s: PracticeSessionState) => T): T {
  return useStore(practiceSession, selector);
}
