// 設定：バックアップ・復元（Phase 3設計§5、最小版。K1）。ファイルの形は src/backup/format.ts。
// - 書き出す：全フレーズ（ゴミ箱も）を1つのファイルに。PCはダウンロード。iPadは用意してから「ファイルに保存」で共有シートを開く
//   （共有シートは押した流れの中で、何も待たずに開く決まりがあるため。端末のDBを読む間に待つので2回押す）
// - 戻す：ファイルを選ぶ→件数を見せる→「戻す」で、まず同期を1回試し、送れていない変更・競合が残っていれば戻さない（判断点1）
// - 最後に書き出した日を出す（この端末だけに覚える：判断点4）
// - 形式2（Phase 5 B2）：練習の記録と設定も入る。記録は件数を出して足す。設定は「設定も戻す」を選んだときだけ戻す（既定はオフ）
import { useEffect, useRef, useState } from 'react';
import { buildBackup, backupText, lastBackupAt, markBackedUp } from '../../backup/export';
import type { BackupFile, BackupReadError, RestorePlan } from '../../backup/format';
import { backupFileName } from '../../backup/format';
import { applyRestore, applySettings, eventIdsOf, planRestore, readBackup, type RestoreDone } from '../../backup/restore';
import { buildInfo } from '../../build-info';
import { Icon } from '../../ui/Icon';
import { download, useShareSheet } from '../../io/save-file';
import type { LocalInternals, Raw } from '../../storage/local';
import type { PhraseStore } from '../../storage/types';
import { setThemeChoice } from './theme';

/** 端末のDBを直接読み書きする入口（createLocalStore と、それを包んだ withSync・試験用DBにある） */
function localOf(store: PhraseStore): LocalInternals | null {
  const i = (store as { internals?: LocalInternals }).internals;
  return i && i.db && typeof i.put === 'function' ? i : null;
}

const when = (iso: string) => new Date(iso).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', dateStyle: 'medium', timeStyle: 'short' });

export function readErrorText(e: BackupReadError): string {
  switch (e.kind) {
    case 'not-json':
      return 'このファイルはバックアップではありません（JSONの形ではありません）。';
    case 'not-backup':
      return 'このファイルはJazz Phrase Labのバックアップではありません。';
    case 'format-too-new':
      return `このファイルは新しい版のアプリで書き出されています（形の版${e.format}）。アプリを更新してから戻してください。`;
    case 'broken':
      return `ファイルが壊れているため戻せません：${e.message}`;
  }
}

interface Pending {
  name: string;
  file: BackupFile;
  plan: RestorePlan;
}

export function Backup({ store, onSettingsRestored }: { store: PhraseStore; onSettingsRestored?: () => void }) {
  const local = localOf(store);
  const input = useRef<HTMLInputElement>(null);
  const [last, setLast] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState<'' | 'export' | 'read' | 'restore'>('');
  const [ready, setReady] = useState<{ file: File; conflicts: number } | null>(null);
  const [exportNote, setExportNote] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState<(RestoreDone & { settings: boolean }) | null>(null);
  const [withSettings, setWithSettings] = useState(false);

  useEffect(() => {
    if (local) void lastBackupAt(local.db).then(setLast, () => setLast(null));
  }, [local]);

  if (!local) {
    return (
      <section aria-labelledby="settings-backup" data-testid="settings-backup">
        <h2 id="settings-backup">バックアップ・復元</h2>
        <p className="status">ログインすると使えます。</p>
      </section>
    );
  }

  const saved = async () => {
    const at = new Date();
    await markBackedUp(local.db, at).catch(() => {});
    setLast(at.toISOString());
  };

  const save = (file: File, conflicts: number) => {
    const note = conflicts > 0 ? `（片付いていない競合が${conflicts}件あります。競合の版はファイルに入りません）` : '';
    if (useShareSheet(file)) {
      navigator.share({ files: [file] }).then(
        () => {
          setReady(null);
          setExportNote(`書き出しました${note}`);
          void saved();
        },
        (e: unknown) => {
          // 自分で閉じた（AbortError）ときは、もう一度押せるように残す
          if ((e as Error)?.name === 'AbortError') return;
          download(file);
          setReady(null);
          setExportNote(`ダウンロードしました${note}`);
          void saved();
        },
      );
      return;
    }
    download(file);
    setReady(null);
    setExportNote(`ダウンロードしました：${file.name}${note}`);
    void saved();
  };

  const startExport = async () => {
    setBusy('export');
    setExportNote('');
    setReady(null);
    try {
      const now = new Date();
      const { file, conflicts } = await buildBackup(local.db, buildInfo, now);
      const f = new File([backupText(file)], backupFileName(now), { type: 'application/json' });
      // iPadの共有シートは押した流れの中でしか開けないので、用意ができたらもう一度押してもらう
      if (useShareSheet(f)) setReady({ file: f, conflicts });
      else save(f, conflicts);
    } catch (e) {
      setExportNote(`書き出せませんでした：${(e as Error).message}`);
    } finally {
      setBusy('');
    }
  };

  const pick = async (f: File) => {
    setBusy('read');
    setError('');
    setDone(null);
    setPending(null);
    setWithSettings(false);
    try {
      const r = readBackup(await f.text());
      if (!r.ok) {
        setError(readErrorText(r.error));
        return;
      }
      const ids = (r.file.phrases as unknown[]).flatMap((e) => (e && typeof e === 'object' && typeof (e as Raw).id === 'string' ? [(e as Raw).id] : []));
      const rows = await local.db.phrases.bulkGet(ids);
      const existing = new Map<string, Raw>();
      rows.forEach((row) => row && existing.set(row.id, row));
      const have = new Set((await local.db.practice_events.bulkGet(eventIdsOf(r.file))).flatMap((e) => (e ? [e.id] : [])));
      setPending({ name: f.name, file: r.file, plan: planRestore(r.file, existing, have) });
    } catch (e) {
      setError(`ファイルを読めません：${(e as Error).message}`);
    } finally {
      setBusy('');
    }
  };

  const restore = async () => {
    if (!pending) return;
    setBusy('restore');
    setError('');
    try {
      // 判断点1：戻す前に同期を1回試す。送れていない変更・競合が残っていれば戻さない（クラウドとぶつかって競合になるのを避ける）
      await store.syncNow?.().catch(() => {});
      const st = await store.status().catch(() => null);
      if (st?.kind === 'conflict') {
        setError(`競合が${st.count}件残っています。一覧で片付けてから戻してください。`);
        return;
      }
      if (st?.kind === 'pending' && st.count > 0) {
        setError(`まだ送れていない変更が${st.count}件あります。通信がつながり、送り終わってから戻してください。`);
        return;
      }
      const r = await applyRestore(local, pending.file);
      // 設定は「設定も戻す」を選んだときだけ（端末の覚え場所に書く。フレーズと記録を書けた後に）
      const settings = withSettings && !!pending.file.settings;
      if (settings) {
        applySettings(pending.file.settings!, { setTheme: setThemeChoice });
        onSettingsRestored?.();
      }
      setDone({ ...r, settings });
      setPending(null);
      // 戻したフレーズは送信待ち。すぐに送る
      void store.syncNow?.().catch(() => {});
    } catch (e) {
      setError(`戻せませんでした（何も変えていません）：${(e as Error).message}`);
    } finally {
      setBusy('');
    }
  };

  const plan = pending?.plan;
  const willWrite = plan ? plan.add.length + plan.rename.length : 0;
  const events = plan?.events;
  const hasEvents = !!pending?.file.practiceEvents;
  const settingsToo = withSettings && !!pending?.file.settings;
  const canApply = willWrite > 0 || (events?.add.length ?? 0) > 0 || settingsToo;
  const applyLabel =
    willWrite > 0 ? `${willWrite}件を戻す` : (events?.add.length ?? 0) > 0 ? `練習の記録${events!.add.length}件を戻す` : settingsToo ? '設定を戻す' : '戻すものはありません';
  return (
    <section aria-labelledby="settings-backup" data-testid="settings-backup" className="backup">
      <h2 id="settings-backup">バックアップ・復元</h2>
      <p className="status">
        全フレーズ（ゴミ箱の中も。習熟度・コレクションを含む）と、練習の記録・設定（既定の練習設定・音域・テーマ）を1つのファイルに書き出します。ときどき書き出して、「ファイル」やPCに残しておいてください。
      </p>
      <p className="status" data-testid="backup-last">
        {last === undefined ? '' : last ? `最後に書き出した日：${when(last)}` : 'まだ書き出していません'}
      </p>
      <div className="choices">
        <button type="button" data-testid="backup-export" disabled={busy !== ''} onClick={() => void startExport()}>
          <Icon name="export" />
          {busy === 'export' ? '用意しています…' : '書き出す'}
        </button>
        {ready && (
          <button type="button" data-testid="backup-save" onClick={() => save(ready.file, ready.conflicts)}>
            <Icon name="save" />
            ファイルに保存（{ready.file.name}）
          </button>
        )}
        <button type="button" data-testid="backup-restore" disabled={busy !== ''} onClick={() => input.current?.click()}>
          <Icon name="upload" />
          {busy === 'read' ? '読んでいます…' : 'ファイルから戻す'}
        </button>
        <input
          ref={input}
          type="file"
          accept="application/json,.json"
          hidden
          data-testid="backup-file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = ''; // 同じファイルをもう一度選べるように
            if (f) void pick(f);
          }}
        />
      </div>
      {exportNote && (
        <p className="status" role="status" data-testid="backup-export-note">
          {exportNote}
        </p>
      )}
      {error && (
        <p className="backup-error" role="alert" data-testid="backup-error">
          {error}
        </p>
      )}
      {pending && plan && (
        <div className="backup-plan confirm" data-testid="backup-plan">
          <p>
            「{pending.name}」（{when(pending.file.exportedAt)}に書き出し・{pending.file.phrases.length}件）
          </p>
          <ul>
            <li data-testid="plan-add">足す：{plan.add.length}件</li>
            <li data-testid="plan-skip">飛ばす（同じ中身がある）：{plan.skip.length}件</li>
            <li data-testid="plan-rename">別名で足す（同じフレーズで中身が違う。名前に「（復元）」を付ける）：{plan.rename.length}件</li>
            {plan.tooNew.length > 0 && (
              <li data-testid="plan-too-new">戻さない（新しい版のアプリのデータ。アプリを更新してから戻してください）：{plan.tooNew.length}件</li>
            )}
            {plan.broken.length > 0 && (
              <li data-testid="plan-broken">
                戻さない（読めない）：{plan.broken.length}件
                <ul>
                  {plan.broken.slice(0, 5).map((b, i) => (
                    <li key={i}>
                      {b.title ?? b.id ?? `${i + 1}件目`}：{b.reason}
                    </li>
                  ))}
                </ul>
              </li>
            )}
            {hasEvents && events && (
              <li data-testid="plan-events">
                練習の記録：足す{events.add.length}件・飛ばす（もうある）{events.skip}件{events.broken > 0 ? `・戻さない（読めない）${events.broken}件` : ''}
              </li>
            )}
          </ul>
          {pending.file.settings && (
            <label className="backup-settings" data-testid="plan-settings">
              <input type="checkbox" data-testid="backup-with-settings" checked={withSettings} onChange={(e) => setWithSettings(e.target.checked)} />
              設定も戻す（既定の練習設定・音域・テーマ。今のこの端末の設定を書きかえます）
            </label>
          )}
          <p className="status">今あるフレーズは上書きしません。戻したフレーズはほかの端末にも同期されます。練習の記録はこの端末だけに入ります。</p>
          <div className="choices">
            <button type="button" data-testid="backup-apply" disabled={busy !== '' || !canApply} onClick={() => void restore()}>
              <Icon name="restore" />
              {busy === 'restore' ? '戻しています…' : applyLabel}
            </button>
            <button type="button" data-testid="backup-cancel" disabled={busy === 'restore'} onClick={() => setPending(null)}>
              やめる
            </button>
          </div>
        </div>
      )}
      {done && (
        <p className="status" role="status" data-testid="backup-done">
          戻しました：足した{done.add}件・別名で足した{done.rename}件・飛ばした{done.skip}件
          {done.tooNew + done.broken > 0 ? `・戻さなかった${done.tooNew + done.broken}件` : ''}
          {done.events + done.eventsSkip + done.eventsBroken > 0 ? `／練習の記録：足した${done.events}件・飛ばした${done.eventsSkip}件` : ''}
          {done.eventsBroken > 0 ? `・戻さなかった${done.eventsBroken}件` : ''}
          {done.settings ? '／設定を戻しました' : ''}
        </p>
      )}
    </section>
  );
}
