// 自己テスト（#/selftest）：本物のSupabaseで9項目を確かめる開発用の画面（F1。POC-10のM2と同じ）。一覧からは見えない。
import { Placeholder } from '../Placeholder';

export function SelfTest() {
  return <Placeholder testId="screen-selftest" title="自己テスト" owner="F1" />;
}
