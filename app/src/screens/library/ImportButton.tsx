// 「MusicXMLを読み込む」ボタン（X1）。中身はX1がこのファイルだけに書く。
// ファイルを選ぶ → 読み込む（io/musicxml）→ 新しいフレーズとして保存 → 開く。
// 断ったときは理由を一覧の上に出す。読み込まなかった記号があるとき・移調楽器を実音にしたときは、
// すぐには開かず、知らせの窓に一覧と「開く」を出す（黙って落とさない）。
import { useRef, useState } from 'react';
import { ACCEPT, importMusicXml, saveImported, type ImportWarning } from '../../io/musicxml/import';
import type { PhraseStore } from '../../storage/types';
import { Icon } from '../../ui/Icon';
import './import-button.css';

export interface ImportButtonProps {
  store: PhraseStore;
  /** 読み込んで作ったフレーズを開く */
  onOpen(id: string): void;
  /** 断った理由・警告を一覧の上に出す */
  onMessage(text: string): void;
}

interface Notice {
  id: string;
  title: string;
  concert: string | null;
  warnings: ImportWarning[];
}

export function ImportButton({ store, onOpen, onMessage }: ImportButtonProps) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  const load = async (file: File) => {
    setBusy(true);
    onMessage('');
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const r = importMusicXml(file.name, bytes);
      if (!r.ok) {
        onMessage(`「${file.name}」を読み込めません：${r.message}（${r.code}）`);
        return;
      }
      const p = await saveImported(store, r);
      if (!r.warnings.length && !r.concertMessage) onOpen(p.id);
      else setNotice({ id: p.id, title: p.title, concert: r.concertMessage, warnings: r.warnings });
    } catch (e) {
      onMessage(`「${file.name}」を保存できません：${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" data-testid="library-import" disabled={busy} onClick={() => input.current?.click()}>
        <Icon name="import" />
        {busy ? '読み込み中…' : 'MusicXMLを読み込む'}
      </button>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        hidden
        data-testid="library-import-file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = ''; // 同じファイルをもう一度選べるように
          if (f) void load(f);
        }}
      />
      {notice && (
        <div className="import-notice-back">
          <section className="import-notice" role="dialog" aria-modal="true" aria-labelledby="import-notice-title" data-testid="import-notice">
            <h2 id="import-notice-title">「{notice.title}」を読み込みました</h2>
            {notice.concert && <p data-testid="import-concert">{notice.concert}</p>}
            {notice.warnings.length > 0 && (
              <>
                <p>次の記号はアプリでは扱わないため、読み込んでいません。</p>
                <ul data-testid="import-warnings">
                  {notice.warnings.map((w) => (
                    <li key={w.label + w.element}>{w.message}</li>
                  ))}
                </ul>
              </>
            )}
            <div className="actions">
              <button type="button" className="primary" data-testid="import-open" onClick={() => onOpen(notice.id)}>
                開く
              </button>
              <button type="button" data-testid="import-close" onClick={() => setNotice(null)}>
                一覧に戻る
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
