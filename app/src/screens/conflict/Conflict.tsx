// 競合の見比べ（#/phrase/<id>/conflict、Phase 2設計§4.3、G2）。
// - 「いまの版」（クラウドの今の版）と「別の版」（重なって別に残された競合の版）の楽譜を並べる。
//   PC・iPad横は左右、iPad縦・狭い画面は上下（CSSで切り替え）。
// - 違う小節を番号で示し（色は使わない：判断点②）、名前・メタデータの違いを表で並べる。保存した日時と端末名も出す。
// - 「こちらを残す」で採用。選ばなかった版もクラウドに残る。通信がつながっていないときは理由つきで断る（判断点①）。
// - 競合の版が2つ以上あれば、古い順に1つずつ見比べる（判断点⑤）。
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Score } from '../../core/model/score';
import { go } from '../../library/route';
import { renderScore } from '../../render/score-render';
import type { ConflictVersion, Phrase, PhraseStore } from '../../storage/types';
import { useTheme } from '../view-settings';
import { differentFields, differentMeasures } from './diff';
import { Icon } from '../../ui/Icon';
import './conflict.css';

const when = (iso: string) =>
  new Date(iso).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/** 楽譜の絵（読むだけ）。描ける幅に合わせて折り返す */
function ScoreImage({ score, testId }: { score: Score; testId: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const theme = useTheme();
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setWidth(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || width < 50) return;
    try {
      const r = renderScore(score, { layout: 'wrap', zoom: 0.75, width: width - 4, theme });
      r.svg.setAttribute('aria-hidden', 'true');
      el.replaceChildren(r.svg);
    } catch (e) {
      el.textContent = `楽譜を描けません：${(e as Error).message}`;
    }
  }, [score, width, theme]);
  return <div ref={ref} className="conflict-score" data-testid={testId} />;
}

interface Loaded {
  cur: Phrase | null;
  versions: ConflictVersion[];
}

export function Conflict({ id, phrases }: { id: string; phrases: PhraseStore }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [got, versions] = await Promise.all([phrases.get(id), phrases.conflicts(id)]);
      setData({ cur: got?.phrase ?? null, versions });
    } catch (e) {
      setError(`読み込めません：${(e as Error).message}`);
    }
  }, [id, phrases]);

  useEffect(() => {
    void load();
    // 別の端末で選ばれた・今の版が変わった：読み直す
    return phrases.subscribe(id, () => void load());
  }, [id, phrases, load]);

  const back = () => go({ name: 'phrase', id });

  if (!data) return <p data-testid="screen-conflict">読み込み中…</p>;
  if (!data.cur)
    return (
      <div className="conflict" data-testid="screen-conflict">
        <p>このフレーズは見つかりません。</p>
        <button type="button" data-testid="back" onClick={() => go({ name: 'library' })}>
          <Icon name="back" />
          一覧
        </button>
      </div>
    );
  const cur = data.cur;
  const v = data.versions[0];
  if (!v)
    return (
      <div className="conflict" data-testid="screen-conflict">
        <p className="conflict-none" data-testid="conflict-none">
          <Icon name="check" />
          このフレーズの競合はもうありません。
        </p>
        <button type="button" data-testid="conflict-back" onClick={back}>
          <Icon name="back" />
          フレーズに戻る
        </button>
      </div>
    );

  const measures = differentMeasures(cur.score, v.score);
  const fields = differentFields(cur, v);
  const by = typeof cur.sync.by === 'string' ? cur.sync.by : '';
  const keep = async (which: 'current' | 'other') => {
    setBusy(true);
    setError('');
    try {
      await phrases.resolve(v.conflictId, which, cur.sync.rev);
      const rest = await phrases.conflicts(id);
      if (rest.length === 0) back();
      else await load();
    } catch (e) {
      setError((e as Error).message);
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="conflict" data-testid="screen-conflict" data-phrase-id={id}>
      <header className="conflict-head">
        <button type="button" data-testid="conflict-back" onClick={back}>
          <Icon name="back" />
          フレーズに戻る
        </button>
        <h1>競合の見比べ</h1>
        {data.versions.length > 1 && <span data-testid="conflict-count">古い順に 1 / {data.versions.length} 件目</span>}
      </header>
      <p>同じフレーズを2つの端末で直したので、2つの版ができました。残す方を選んでください。選ばなかった版もクラウドに残ります。</p>

      <div className="conflict-diff" data-testid="conflict-diff">
        <p className="conflict-measures" data-testid="conflict-measures">
          <Icon name="conflict" />
          {measures.length ? `違う小節：${measures.join('・')}` : '楽譜は同じです'}
        </p>
        {fields.length > 0 && (
          <table className="conflict-fields" data-testid="conflict-fields">
            <thead>
              <tr>
                <th>項目</th>
                <th>いまの版</th>
                <th>別の版</th>
              </tr>
            </thead>
            <tbody>
              {fields.map((f) => (
                <tr key={f.label}>
                  <th>{f.label}</th>
                  <td>{f.a}</td>
                  <td>{f.b}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {error && (
        <p className="message" role="alert" data-testid="conflict-error">
          {error}
        </p>
      )}

      <div className="conflict-pair">
        <section className="conflict-side" data-testid="conflict-current">
          <h2>いまの版</h2>
          <p className="conflict-title">{cur.title}</p>
          <p className="conflict-when">
            {when(cur.updatedAt)}
            {by && `・${by}`}
          </p>
          <ScoreImage score={cur.score} testId="conflict-score-current" />
          <button type="button" className="keep" data-testid="keep-current" disabled={busy} onClick={() => void keep('current')}>
            <Icon name="check" />
            こちらを残す
          </button>
        </section>
        <section className="conflict-side" data-testid="conflict-other">
          <h2>別の版</h2>
          <p className="conflict-title">{v.title}</p>
          <p className="conflict-when">
            {when(v.savedAt)}
            {v.device && `・${v.device}`}
          </p>
          <ScoreImage score={v.score} testId="conflict-score-other" />
          <button type="button" className="keep" data-testid="keep-other" disabled={busy} onClick={() => void keep('other')}>
            <Icon name="check" />
            こちらを残す
          </button>
        </section>
      </div>
    </div>
  );
}
