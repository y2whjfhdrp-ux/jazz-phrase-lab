// 読むだけの帯（Phase 2設計§3.3の①）：新しい版のアプリで保存されたフレーズを開いたとき、理由と「再読み込みして更新」を出す。
export function ReadOnlyBanner() {
  return (
    <p className="message readonly" role="status" data-testid="readonly-banner">
      🔒 読むだけ：新しい版のアプリで保存されたフレーズです。編集するにはアプリを更新してください。
      <button type="button" data-testid="readonly-reload" onClick={() => window.location.reload()}>
        再読み込みして更新
      </button>
    </p>
  );
}
