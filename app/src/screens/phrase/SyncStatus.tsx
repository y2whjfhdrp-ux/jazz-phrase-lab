// 上のバーの「同期の状態」（Phase 2 F1、設計§2の表）：✓ 同期済み・↑ 送信待ち（理由）・⚠ 競合あり。
// 色だけに頼らず、記号と文字で出す。読むだけのフレーズは保存状態の欄に「🔒 読むだけ」が出るので、ここは出さない。
// G1：送れない理由と「あと何秒で再試行」を出し、送信待ちのときは「今すぐ送る」ボタンを出す。
import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { NO_AUTO_RETRY } from '../../sync/engine';
import { REASON_TEXT } from '../../sync/remote';
import type { StoreStatus, SyncInfo } from '../../storage/types';
import type { SlotProps } from './slots';
import './sync-status.css';

/** 同期の理由を読み直す間隔（理由は端末全体のもので、変わっても知らせが来ないため） */
const POLL_MS = 3000;

export function SyncStatus({ editor, phrases }: SlotProps) {
  const id = useStore(editor, (s) => s.phrase?.id ?? null);
  const readOnly = useStore(editor, (s) => s.readOnly);
  const saveStatus = useStore(editor, (s) => s.status);
  const [sync, setSync] = useState<SyncInfo | null>(null);
  const [all, setAll] = useState<StoreStatus | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [sending, setSending] = useState(false);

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

  // 再試行までの秒数を1秒ごとに数え直す（予定があるときだけ）
  const retryAt = all?.kind === 'pending' ? all.retryAt : undefined;
  useEffect(() => {
    if (retryAt === undefined) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [retryAt]);

  const sendNow = async () => {
    if (!phrases.syncNow || sending) return;
    setSending(true);
    try {
      await phrases.syncNow();
      setAll(await phrases.status());
      if (id) setSync((await phrases.get(id))?.phrase.sync ?? null);
    } catch {
      // 理由は次の読み直しで出る
    } finally {
      setSending(false);
    }
  };

  if (!id || readOnly || !sync || !all || all.kind === 'local') return null;
  const reason = all.kind === 'pending' ? all.reason : undefined;
  let text: string;
  let kind: string;
  if (sync.conflict) {
    text = '⚠ 競合あり';
    kind = 'conflict';
  } else if (sync.dirty || sync.pendingOp || saveStatus === 'dirty' || saveStatus === 'saving') {
    const secs = retryAt !== undefined ? Math.max(0, Math.ceil((retryAt - now) / 1000)) : null;
    const parts = [reason ? REASON_TEXT[reason] : '', secs !== null && reason ? `あと${secs}秒で再試行` : ''].filter(Boolean);
    text = `↑ 送信待ち${parts.length ? `（${parts.join('・')}）` : ''}`;
    kind = 'pending';
  } else {
    text = '✓ 同期済み';
    kind = 'synced';
  }
  return (
    <span className={`status sync-status-box sync-${kind}`} data-testid="sync-status" data-sync={kind} title={reason ? REASON_TEXT[reason] : undefined}>
      {text}
      {kind === 'pending' && reason && !NO_AUTO_RETRY.has(reason) && phrases.syncNow && (
        <>
          {' '}
          <button type="button" className="sync-now" data-testid="sync-now" disabled={sending} onClick={() => void sendNow()}>
            {sending ? '送信中…' : '今すぐ送る'}
          </button>
        </>
      )}
      {reason === 'signed-out' && (
        <>
          {' '}
          <a className="link-button" href="#/login" data-testid="sync-login">
            ログイン
          </a>
        </>
      )}
    </span>
  );
}
