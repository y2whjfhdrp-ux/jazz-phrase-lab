// ゴミ箱（#/trash）。消したフレーズの一覧と「戻す」（L3）。PhraseStore の heads()（deleted: true）と restore を使う。
import { Placeholder } from '../Placeholder';

export function Trash() {
  return <Placeholder testId="screen-trash" title="ゴミ箱" owner="L3" />;
}
