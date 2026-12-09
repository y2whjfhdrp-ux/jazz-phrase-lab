// 自己テスト（#/selftest）：本物のSupabaseで、同期の約束を短く確かめる開発用の画面（F1。POC-10のM2と同じ考え方）。一覧からは見えない。
// このクラウド環境からはSupabaseに通信できないので、守谷さんのブラウザーでボタンを押して結果を返してもらう。
// 作る行には "selftest": true を付ける（ふつうの取り込みには出ない）。最後に本当に消す。
import type { SupabaseClient } from '@supabase/supabase-js';
import { useState } from 'react';
import { buildInfo } from '../../build-info';
import { Icon } from '../../ui/Icon';
import './settings.css';
import { deviceName } from '../../auth/auth';
import type { PullResult, PushResult, Remote } from '../../sync/remote';

interface Step {
  name: string;
  ok: boolean;
  detail: string;
}

const doc = (id: string, title: string, schema = 2) => ({
  id,
  schema,
  title,
  selftest: true,
  meta: { performer: '', song: '', album: '', scales: [], techniques: [], tags: [], references: [], progression: '' },
  score: { selftest: true },
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  deleted: false,
});

export function SelfTest({ sb, remote }: { sb: SupabaseClient; remote: Remote }) {
  const [steps, setSteps] = useState<Step[]>([]);
  const [running, setRunning] = useState(false);
  const [copied, setCopied] = useState('');

  const run = async () => {
    setRunning(true);
    setCopied('');
    const out: Step[] = [];
    const step = async <T,>(name: string, f: () => Promise<T>, pass: (r: T) => boolean): Promise<T | null> => {
      try {
        const r = await f();
        const ok = pass(r);
        out.push({ name, ok, detail: JSON.stringify(r).slice(0, 200) });
        setSteps([...out]);
        return r;
      } catch (e) {
        out.push({ name, ok: false, detail: String((e as Error).message ?? e).slice(0, 200) });
        setSteps([...out]);
        return null;
      }
    };
    const dev = deviceName();
    const id = crypto.randomUUID();
    const op1 = crypto.randomUUID();
    const op3 = crypto.randomUUID();
    const d = doc(id, '[自己テスト]');

    await step('ログイン中', async () => (await sb.auth.getSession()).data.session?.user.email ?? null, (r) => !!r);
    await step('許可リストにいる', () => remote.whoami(), (r) => r.allowed);
    await step('新規（版0から）', () => remote.push({ op: op1, id, baseRev: 0, doc: d, device: dev }), (r: PushResult) => r.status === 'applied' && r.rev === 1);
    await step('同じ送信番号で再送→前の答え（重複しない）', () => remote.push({ op: op1, id, baseRev: 0, doc: d, device: dev }), (r: PushResult) => r.status === 'applied' && r.rev === 1 && !!r.replay);
    await step('更新（版1から）', () => remote.push({ op: crypto.randomUUID(), id, baseRev: 1, doc: doc(id, '[自己テスト]2'), device: dev }), (r: PushResult) => r.status === 'applied' && r.rev === 2);
    const c = await step('古い版（1）から→競合', () => remote.push({ op: op3, id, baseRev: 1, doc: doc(id, '[自己テスト]競合'), device: dev }), (r: PushResult) => r.status === 'conflict' && r.rev === 2);
    await step('競合を再送→同じ競合', () => remote.push({ op: op3, id, baseRev: 1, doc: doc(id, '[自己テスト]競合'), device: dev }), (r: PushResult) => r.status === 'conflict' && !!r.replay && !!c && c.status === 'conflict' && r.conflict_id === c.conflict_id);
    await step('取り込みに版2と競合が入る', () => remote.pull(0, 500, true), (r: PullResult) => r.phrases.some((p) => p.id === id && p.rev === 2) && r.conflicts.some((x) => x.phrase_id === id));
    await step('正本は版2のまま', () => remote.get(id), (r) => !!r && r.rev === 2 && r.title === '[自己テスト]2');
    const id3 = crypto.randomUUID();
    await step('新しい版（3）のアプリで保存', () => remote.push({ op: crypto.randomUUID(), id: id3, baseRev: 0, doc: doc(id3, '[自己テスト]版3', 3), device: dev }), (r: PushResult) => r.status === 'applied');
    await step('古い版（2）のアプリの上書きは断る', () => remote.push({ op: crypto.randomUUID(), id: id3, baseRev: 1, doc: doc(id3, '[自己テスト]古いアプリ'), device: dev }), (r: PushResult) => r.status === 'outdated' && r.schema === 3);
    await step('後片付け（自己テストの行を消す）', () => remote.selftestCleanup(), (r) => r.phrases === 2 && r.conflicts === 1);
    setRunning(false);
  };

  const all = steps.length > 0 && !running;
  const passed = steps.filter((s) => s.ok).length;
  const report = [
    `自己テスト ${new Date().toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })}・${deviceName()}・版 ${buildInfo.commit}`,
    `${passed}/${steps.length} 合格`,
    ...steps.map((s, i) => `${i + 1}. ${s.ok ? '✓' : '✗'} ${s.name}${s.ok ? '' : `：${s.detail}`}`), // 文字のまま（コピーして貼る報告）
  ].join('\n');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(report);
      setCopied('コピーしました');
    } catch {
      setCopied('コピーできませんでした。下の文字を長押しで選んでコピーしてください');
    }
  };

  return (
    <main className="library" data-testid="screen-selftest">
      <header className="topbar">
        <a className="back link-button" href="#/" data-testid="back">
          <Icon name="back" />
          一覧
        </a>
        <h1 className="title">自己テスト（クラウド）</h1>
      </header>
      <p>本物のクラウドで、同期の約束を確かめます（テスト用のフレーズを作り、最後に消します。一覧には出ません）。</p>
      <p>
        <button type="button" className="primary" data-testid="selftest-run" disabled={running} onClick={() => void run()}>
          {running ? '確かめています…' : '自己テストを始める'}
        </button>
      </p>
      <ol data-testid="selftest-steps">
        {steps.map((s, i) => (
          <li key={i} className={s.ok ? '' : 'status-error'}>
            <Icon name={s.ok ? 'check' : 'close'} size={16} />
            <span className="selftest-hidden">{s.ok ? '合格' : '不合格'}</span>
            {s.name}
            {!s.ok && <small>：{s.detail}</small>}
          </li>
        ))}
      </ol>
      {all && (
        <>
          <p className={passed === steps.length ? 'status' : 'status status-error'} data-testid="selftest-result">
            {passed === steps.length ? `すべて合格（${passed}項目）` : `${steps.length - passed}項目が不合格`}
          </p>
          <p>
            <button type="button" data-testid="selftest-copy" onClick={() => void copy()}>
              <Icon name="copy" />
              結果をコピー
            </button>{' '}
            {copied}
          </p>
          <pre className="selftest-report">{report}</pre>
        </>
      )}
    </main>
  );
}
