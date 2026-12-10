// 上のバーの「書き出し」（X2、設計文書§6.2）。中身はX2がこのファイルだけに書く。
// 押すと小さな窓で形式（.mxl・.musicxml）を選ぶ。書き出すのは画面に出ている今の楽譜（保存前の直しも含む）。
// iPad（指で操作する画面で、ファイルの共有ができるとき）は共有シート（「ファイルに保存」など）を開く。
// それ以外（PCなど）と、共有シートが使えなかったときはダウンロードにする。
// Phase 5 D1：同じ窓に「PDFにする」を足した。今の楽譜を保存してから印刷用ページ（#/print）を開く。
import { useState } from 'react';
import { useStore } from 'zustand';
import { exportMusicXml, type ExportFormat } from '../../io/musicxml/export';
import { go, hrefOf } from '../../library/route';
import { download, useShareSheet } from '../../io/save-file';
import type { SlotProps } from './slots';
import { Icon } from '../../ui/Icon';
import './export-button.css';

const CHOICES: { format: ExportFormat; label: string; note: string }[] = [
  { format: 'mxl', label: '.mxl', note: '小さく圧縮した形。MuseScoreでそのまま開けます（おすすめ）' },
  { format: 'musicxml', label: '.musicxml', note: '圧縮しない形。ほかのソフトで開けないときに' },
];

export function ExportButton({ editor }: SlotProps) {
  const phrase = useStore(editor, (s) => s.phrase);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  if (!phrase) return null;

  const run = (format: ExportFormat) => {
    setMessage('');
    let file: File;
    try {
      const f = exportMusicXml(phrase, format);
      file = new File([f.bytes as BlobPart], f.fileName, { type: f.mime });
    } catch (e) {
      setMessage(`書き出せませんでした：${(e as Error).message}`);
      return;
    }
    // 共有シートは押した流れの中で、何も待たずに開く（iPad Safariの決まり）
    if (useShareSheet(file)) {
      navigator.share({ files: [file] }).then(
        () => setOpen(false),
        (e: unknown) => {
          // 自分で閉じた（AbortError）ときは何もしない。それ以外はダウンロードにする
          if ((e as Error)?.name === 'AbortError') return;
          download(file);
          setOpen(false);
        },
      );
      return;
    }
    download(file);
    setOpen(false);
  };

  // 保存してから開く（印刷用ページは保存したものを読む）。保存できなければ理由は画面の上に出る
  const toPdf = async () => {
    await editor.getState().save();
    go({ name: 'print', ids: [phrase.id], opts: { from: hrefOf({ name: 'phrase', id: phrase.id }) } });
  };

  return (
    <span className="export-box">
      <button type="button" data-testid="export" aria-expanded={open} onClick={() => { setOpen(!open); setMessage(''); }}>
        <Icon name="export" />
        書き出し
      </button>
      {open && (
        <div className="export-menu" role="menu" aria-label="書き出しの形式" data-testid="export-menu">
          <p className="export-head">MusicXMLで書き出す</p>
          {CHOICES.map((c) => (
            <button key={c.format} type="button" role="menuitem" data-testid={`export-${c.format}`} onClick={() => run(c.format)}>
              <strong>{c.label}</strong>
              <span>{c.note}</span>
            </button>
          ))}
          <p className="export-head">PDF（楽譜のみ）</p>
          <button type="button" role="menuitem" data-testid="export-pdf" onClick={() => void toPdf()}>
            <strong>PDFにする</strong>
            <span>A4縦・1段4小節の見本を開きます。そこから「PDFに保存」</span>
          </button>
          {message && <p className="export-error" role="alert" data-testid="export-error">{message}</p>}
        </div>
      )}
    </span>
  );
}
