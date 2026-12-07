// 設定：バックアップ・復元（Phase 3設計§5、最小版）。中身はK1。H0では空の枠だけ。
// ファイルの形は src/backup/format.ts。
export function Backup() {
  return (
    <section aria-labelledby="settings-backup" data-testid="settings-backup">
      <h2 id="settings-backup">バックアップ・復元</h2>
      <p className="status">準備中です（K1で作ります）。</p>
    </section>
  );
}
