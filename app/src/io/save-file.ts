// ファイルを端末に保存する共通の道具（X2の「書き出し」から切り出し、K1のバックアップでも使う）。
// iPad（指で操作する画面で、ファイルの共有ができるとき）は共有シート（「ファイルに保存」など）、
// それ以外（PCなど）はダウンロードにする。

/** 指で操作する画面（iPad）で、ファイルの共有ができるときだけ共有シートを使う（PCのChromeの共有の窓は使わない） */
export function useShareSheet(file: File): boolean {
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return false;
  if (!matchMedia('(pointer: coarse)').matches) return false;
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

export function download(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // すぐに消すとダウンロードが始まらないブラウザーがあるので、少し待ってから
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
