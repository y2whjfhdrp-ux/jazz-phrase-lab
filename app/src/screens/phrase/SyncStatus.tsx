// 上のバーの「同期の状態」（Phase 2 F1、設計§2の表）：✓ 同期済み・↑ 送信待ち（理由）・⚠ 競合あり。
// 色だけに頼らず、記号と文字で出す。読むだけのフレーズは保存状態の欄に「🔒 読むだけ」が出るので、ここは出さない。
import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { REASON_TEXT } from '../../sync/remote';
import type { StoreStatus, SyncInfo } from '../../storage/types';
import type { SlotProps } from './slots';

/** 同期の理由を読み直す間隔（理由は端末全体のもので、変わっても知らせが来ないため） */
const POLL_MS = 3000;

export function SyncStatus({ editor, phrases }: SlotProps) {
  const id = useStore(editor, (s) => s.phrase?.id ?? null);
  const readOnly = useStore(editor, (s) => s.readOnly);
  const saveStatus = useStore(editor, (s) => s.status);
  const [sync, setSync] = useState<SyncInfo | null>(null);
  const [all, setAll] = useState<StoreStatus | null>(null);

  useEffect(() => {
    if (!id) return;
    let alive = true;
    const read = async () => {
      try {
        const [got, st] = await Promise.all([phrases.get(id), phrases.status()]);
        if (!alive) return;
        setSync(got?.phrase.sync ?? null);
        setAll(st);
      } catch {
        // 読めないときは前の表示のまま
      }
    };
    void read();
    const stop = phrases.subscribe(id, () => void read());
    const timer = setInterval(() => void read(), POLL_MS);
    return () => {
      alive = false;
      stop();
      clearInterval(timer);
    };
  }, [id, phrases, saveStatus]);

  if (!id || readOnly || !sync || !all || all.kind === 'local') return null;
  const reason = all.kind === 'pending' ? all.reason : undefined;
  let text: string;
  let kind: string;
  if (sync.conflict) {
    text = '⚠ 競合あり';
    kind = 'conflict';
  } else if (sync.dirty || sync.pendingOp || saveStatus === 'dirty' || saveStatus === 'saving') {
    text = `↑ 送信待ち${reason ? `（${REASON_TEXT[reason]}）` : ''}`;
    kind = 'pending';
  } else {
    text = '✓ 同期済み';
    kind = 'synced';
  }
  return (
    <span className={`status sync-${kind}`} data-testid="sync-status" data-sync={kind} title={reason ? REASON_TEXT[reason] : undefined}>
      {text}
      {reason === 'signed-out' && (
        <>
          {' '}
          <a href="#/login" data-testid="sync-login">
            ログイン
          </a>
        </>
      )}
    </span>
  );
}
