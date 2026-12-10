// 練習の記録の1行（Phase 5設計§1.2・§4.2、Phase 2設計§3.6の形の例）。約束はQ0、記録を書くのはM2。
// - 端末のDB（storage/local.ts の表 practice_events）だけに置き、同期しない。足すだけで、直さない・消さない
// - バックアップ（形式2、B2）には入れる。戻すときは id で重ならないように足す
import { z } from 'zod';

export const PracticeEvent = z.looseObject({
  /** 1行のid（重ならない文字。戻すときの重なりの判定に使う） */
  id: z.string().min(1),
  phraseId: z.string().min(1),
  /** 始めた日時（ISO 8601） */
  startedAt: z.iso.datetime(),
  /** 鳴らした長さ（秒） */
  seconds: z.number().finite().nonnegative(),
  /** play＝ふつうの再生、twelve＝12キー練習（12キーではキーが変わるたびに1行） */
  kind: z.enum(['play', 'twelve']),
  /** 鳴らしたキー（主音のピッチクラス 0〜11） */
  key: z.number().int().min(0).max(11),
  bpm: z.number().finite().positive(),
  /** 何回鳴らしたか（ループ・反復の回数） */
  plays: z.number().int().nonnegative(),
  /** 最後まで鳴ったか（途中で止めたら false） */
  completed: z.boolean(),
  /** 端末の名前（どの端末で練習したか） */
  device: z.string(),
});
export type PracticeEvent = z.infer<typeof PracticeEvent>;
