// まだ中身のない画面（F0で全部の画面のURLを先に登録するための仮の画面）。担当の作業が自分のファイルで置き換える。
export function Placeholder({ testId, title, owner }: { testId: string; title: string; owner: string }) {
  return (
    <main className="placeholder" data-testid={testId}>
      <header className="topbar">
        <a className="back" href="#/" data-testid="back">
          ← 一覧
        </a>
        <h1 className="title">{title}</h1>
      </header>
      <p className="status">準備中です（{owner}で作ります）。</p>
    </main>
  );
}
