// 「新しい版があります・再読み込み」の帯（Phase 2 G1、設計§3.3の④）。全画面の上に出す。
// タブに戻ったとき・新しい版のデータが届いたときに、公開中の版（build-info.json）と比べる（sync/app-version.ts）。
// 再読み込みの前に、編集中のフレーズを保存する（onReload）。
import { useEffect, useState } from 'react';
import { checkForUpdate, onUpdate, updateAvailable } from '../sync/app-version';
import { Icon } from '../ui/Icon';
import './update-banner.css';

export function UpdateBanner({ onReload }: { onReload: () => Promise<void> }) {
  const [shown, setShown] = useState(updateAvailable());
  const [later, setLater] = useState(false);
  useEffect(() => {
    const stop = onUpdate(() => setShown(true));
    const onVisible = () => {
      if (document.visibilityState === 'visible') void checkForUpdate();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  if (!shown || later) return null;
  return (
    <div className="update-banner" role="status" data-testid="update-banner">
      <Icon name="info" size={20} />
      <span>新しい版のアプリがあります。再読み込みすると更新されます（編集中のフレーズは保存してから読み込みます）。</span>
      <button type="button" data-testid="update-reload" onClick={() => void onReload().finally(() => location.reload())}>
        <Icon name="refresh" />
        再読み込み
      </button>
      <button type="button" data-testid="update-later" onClick={() => setLater(true)}>
        あとで
      </button>
    </div>
  );
}
