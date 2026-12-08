// 音符の列を移調する・臨時記号の表示を付け直す（POC-05の applyInterval・respellAccidentals の音符の部分）。
// アプリの楽譜（Score）とMusicXML読込の途中の形（RawScore）はどちらも「id・位置・音高・タイ・前打音・臨時記号」を
// 同じ名前で持つので、その共通の形だけを見て動かす。どちらから呼んでも同じ規則になる。
import { ACC_NAME, keyAlters, midi, simplifyIfNew, addTo, type Iv } from './spell';

interface P { step: string; alter: number; octave: number }
interface Acc { value: string; parentheses?: boolean; bracket?: boolean; cautionary?: boolean; editorial?: boolean }
interface G { id: string; pitch?: P; acc?: Acc }
/** 音符・休符の共通の形 */
export interface Ev { id: string; at?: number; pitch?: P; rest?: true; tie?: { start: boolean; stop: boolean }; graces?: G[]; acc?: Acc }

/**
 * dst（src の写し）の音高を、位置ごとの音程 ivAt で動かす。src は読むだけ。
 * 新しく生まれたダブル♯・ダブル♭は簡単な綴りに直す。タイで続く同じ高さの音は、前の音と同じ綴りにする
 */
export function moveNotes(dst: Ev[], src: readonly Ev[], ivAt: (at: number) => Iv): void {
  const one = (p: P, iv: Iv) => simplifyIfNew(p, addTo(p, iv));
  let prev: { src: Ev; res: Ev } | null = null; // 直前の音高のある主音（元・結果）
  dst.forEach((e, i) => {
    const se = src[i]!;
    if (e.graces) e.graces.forEach((g, j) => { if (g.pitch) g.pitch = one(se.graces![j]!.pitch!, ivAt(e.at!)); });
    if (!e.pitch) return;
    const tiedFromPrev = e.tie?.stop && prev && prev.src.tie?.start && midi(prev.src.pitch!) === midi(se.pitch!);
    if (tiedFromPrev) e.pitch = { ...prev!.res.pitch! };
    else e.pitch = one(se.pitch!, ivAt(e.at!));
    prev = { src: se, res: e };
  });
}

/**
 * 表示する臨時記号を、調号と小節の中の状態から付け直す（同じオクターブだけ。小節線をまたぐタイの音は表示しないが状態は変える）。
 * 元の音の注意書き（かっこ付きなど）は新しい値で引き継ぐ。bars は小節ごとの位置・長さ・調号
 */
export function refreshAccidentals(events: Ev[], src: readonly Ev[], bars: readonly { at: number; len: number; fifths: number }[]): void {
  const srcAcc = new Map<string, Acc | undefined>();
  for (const e of src) { srcAcc.set(e.id, e.acc); for (const g of e.graces || []) srcAcc.set(g.id, g.acc); }
  let ei = 0;
  let prevMain: Ev | null = null;
  for (const m of bars) {
    const keyAlt = keyAlters(m.fifths);
    const state = new Map<string, number>();
    const end = m.at + m.len;
    const setAcc = (n: Ev | G, overBar: boolean) => {
      const p = n.pitch!;
      const k = p.step + p.octave;
      const carried = state.has(k) ? state.get(k) : keyAlt[p.step];
      const old = srcAcc.has(n.id) ? srcAcc.get(n.id) : n.acc;
      const courtesy = old && (old.parentheses || old.bracket || old.cautionary || old.editorial);
      delete n.acc;
      if (overBar) { if (p.alter !== carried) state.set(k, p.alter); return; }
      if (p.alter !== carried) { n.acc = { value: ACC_NAME[p.alter]! }; state.set(k, p.alter); }
      else if (courtesy) n.acc = { value: ACC_NAME[p.alter]! };
      if (n.acc && courtesy) for (const f of ['parentheses', 'bracket', 'cautionary', 'editorial'] as const) if (old![f]) n.acc[f] = true;
    };
    while (ei < events.length && events[ei]!.at! < end) {
      const e = events[ei++]!;
      for (const g of e.graces || []) if (g.pitch) setAcc(g, false);
      if (e.pitch) {
        const pm: Ev | null = prevMain;
        const overBar = !!(e.tie?.stop && pm && pm.tie?.start && pm.at! < m.at && midi(pm.pitch!) === midi(e.pitch));
        setAcc(e, overBar);
        prevMain = e;
      } else if (e.rest) {
        if (e.acc) delete e.acc;
      }
    }
  }
}
