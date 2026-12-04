/**
 * iPad Safariの2本指拡大（ピンチ）を止める。
 * Safariは viewport の user-scalable=no を無視するため、gesture イベントで止める。細かい調整（楽譜の拡大との両立）はC1で行う。
 */
export function preventPinchZoom(target: Document = document): void {
  const stop = (e: Event) => e.preventDefault();
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    target.addEventListener(type, stop, { passive: false });
  }
}
