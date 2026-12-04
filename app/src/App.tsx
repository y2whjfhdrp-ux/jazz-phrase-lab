import { buildInfo } from './build-info';

/** S0：中身が空の画面。S2で編集タブの骨組みに置き換える */
export function App() {
  const builtAt = new Date(buildInfo.builtAt).toLocaleString('ja-JP', {
    timeZone: 'Asia/Tokyo',
  });
  return (
    <main className="app" data-testid="app-root">
      <h1>Jazz Phrase Lab</h1>
      <p>楽譜エディター（準備中）</p>
      <p className="build" data-testid="build-info">
        版 {buildInfo.version}・{buildInfo.commit}・{builtAt}
      </p>
    </main>
  );
}
