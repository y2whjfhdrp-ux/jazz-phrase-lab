// 読み込みを断るときのエラー。code はPOC-04・05の拒否ID（J01〜J15）。
// 読み込みは「全部読めた」か「断る」かのどちらかで、途中までの楽譜は返さない。
export class ImportReject extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ImportReject';
  }
}
