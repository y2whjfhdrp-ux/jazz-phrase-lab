// 競合の見比べ（#/phrase/<id>/conflict）：2つの版の楽譜を並べて「こちらを残す」（G2）。PhraseStore の conflicts・resolve を使う。
import { Placeholder } from '../Placeholder';

export function Conflict({ id }: { id: string }) {
  return (
    <div data-phrase-id={id}>
      <Placeholder testId="screen-conflict" title="競合の見比べ" owner="G2" />
    </div>
  );
}
