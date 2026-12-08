// どちらのSupabaseにつなぐかを、組み立て（vite build）のときに決める（Phase 3 H0、設計§6.2）。
// - 本番（prod）につながるのは、環境変数 JPL_DB=prod を付けて組み立てたときだけ（GitHubでmainから本番を公開するとき）
// - 何も付けなければ試し用（test）：PRの試し版・手元の開発・自動テストは、本物のフレーズに触れない
// - 書き間違い（production など）は組み立てを止める。黙ってどちらかにしない
export type DbTarget = 'prod' | 'test';

export function resolveDbTarget(value: string | undefined): DbTarget {
  if (value === 'prod') return 'prod';
  if (value === undefined || value === '' || value === 'test') return 'test';
  throw new Error(`JPL_DB は prod か test です（今の値：${JSON.stringify(value)}）`);
}
