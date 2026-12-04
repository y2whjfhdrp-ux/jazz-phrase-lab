// 楽譜の描画（B1で本番化）。VexFlow 4.2.5 で正本を描き、「画面の位置→音符・時間・音高」の対応表を返す。
// POC-02・03 の render.js の方式を引き継いだ：
//  - 小節の幅を中身の量で決めて、入るだけ横に並べて折り返す（一段表示は全部を1段に）
//  - 段をまたぐタイは半分ずつ描く。段の頭の弧は、音符を少し右に寄せて長めに描く（POC-02・03の持ち越し）
//  - 対応表の四角は符頭だけ（前打音・奏法を含むまとまり全体だと主音の位置がずれる）
//  - コードネームは音符と独立に、時間の位置（前後の符頭の間を比例で割る）に文字の左端を合わせる
// 対応表を引く道具（タップ位置→音符・音高・時間）は hit.ts。
import {
  Accidental,
  Articulation,
  Barline,
  Beam,
  Curve,
  Dot,
  Formatter,
  GraceNote,
  GraceNoteGroup,
  Modifier,
  Renderer,
  Stave,
  StaveNote,
  StaveTie,
  Tuplet,
  Voice,
  type Note,
} from 'vexflow/bravura';
import { keyAlter } from '../core/model/key';
import type { ChordEvent, GraceNote as GraceEvent, Measure, NoteEvent, Score } from '../core/model/score';
import { BEAT_GROUPS, measureLength, writeAs, type NoteType } from '../core/model/tick';
import { chordText } from './chord-text';
import { locate } from './hit';
import type { ChordHit, HitMap, NoteHit, RenderOptions, RenderResult, StaffRow, TimeColumn } from './types';

export { locate } from './hit';

const SVG_NS = 'http://www.w3.org/2000/svg';
/** 段1つの高さ・段の中の五線の位置（内部の単位。倍率をかける前） */
const ROW = 160;
const TOP = 50;
/** 倍率の範囲（POC-02のR13で確かめた75〜150%） */
export const ZOOM_MIN = 0.75;
export const ZOOM_MAX = 1.5;
/** 段の頭のタイの弧のために、音符を右に寄せる幅 */
const TIE_ROOM = 18;
const DURATION: Record<NoteType, string> = {
  whole: 'w', half: 'h', quarter: 'q', eighth: '8', '16th': '16', '32nd': '32', '64th': '64',
};
const TYPE_LEN: Record<NoteType, number> = {
  whole: 3840, half: 1920, quarter: 960, eighth: 480, '16th': 240, '32nd': 120, '64th': 60,
};
const KEY_NAMES: Record<number, string> = {
  [-7]: 'Cb', [-6]: 'Gb', [-5]: 'Db', [-4]: 'Ab', [-3]: 'Eb', [-2]: 'Bb', [-1]: 'F',
  0: 'C', 1: 'G', 2: 'D', 3: 'A', 4: 'E', 5: 'B', 6: 'F#', 7: 'C#',
};
const ACC: Record<number, string> = { [-2]: 'bb', [-1]: 'b', 0: 'n', 1: '#', 2: '##' };
const ARTIC = { accent: 'a>', staccato: 'a.', tenuto: 'a-' } as const;
const BARLINE: Record<string, number> = {
  'light-light': Barline.type.DOUBLE,
  'light-heavy': Barline.type.END,
};

function fifthsAt(score: Score, measure: number): number {
  let f = 0;
  for (const k of score.keys) if (k.measure <= measure) f = k.fifths;
  return f;
}

interface Bar {
  i: number;
  m: Measure;
  events: NoteEvent[];
  /** 中身に必要な幅（段の頭の記号の分は別） */
  min: number;
  row: number;
  stave?: Stave;
  /** 段の頭のタイの弧の始まり（音符を右に寄せたときだけ） */
  tieFrom?: number;
}
interface Glyph {
  e: NoteEvent;
  bar: number;
  row: number;
  n: StaveNote;
  graces: { g: GraceEvent; n: GraceNote; acc: boolean }[];
  /** 臨時記号を書いたか */
  acc: boolean;
}

/** 楽譜を描く。対応表を測るため、描くあいだだけ画面の外に置く */
export function renderScore(score: Score, options: RenderOptions): RenderResult {
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-100000px;top:0;visibility:hidden';
  document.body.appendChild(host);
  try {
    return draw(host, score, options);
  } finally {
    host.remove();
  }
}

/** 段の頭（音部記号・調号）と途中の拍子・調号の変わり目に要る幅 */
function headWidth(score: Score, b: Bar, first: boolean, bars: Bar[]): number {
  const f = fifthsAt(score, b.i);
  const prev = bars[b.i - 1];
  let w = 0;
  if (first) w += 40 + Math.abs(f) * 11;
  else if (prev && f !== fifthsAt(score, b.i - 1)) w += 14 + Math.abs(f) * 11;
  if (!prev || prev.m.time !== b.m.time) w += 30;
  return w;
}

function draw(host: HTMLElement, score: Score, opt: RenderOptions): RenderResult {
  const zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, opt.zoom));
  const inner = Math.max(200, opt.width / zoom);
  const color = opt.theme === 'dark' ? '#f5f5f7' : '#1d1d1f';
  const bars: Bar[] = score.measures.map((m, i) => {
    const events = score.events.filter((e) => e.at >= m.at && e.at < m.at + m.len);
    const graces = events.reduce((v, e) => v + (e.graces?.length ?? 0), 0);
    let min = Math.max(110, 50 + events.length * 30 + graces * 16);
    // コードネームが重ならないだけの幅（文字幅は1文字9pxの見積もり）
    const cs = score.chords.filter((c) => !c.hidden && c.at >= m.at && c.at < m.at + m.len);
    if (cs.length) {
      const widths = cs.map((c) => chordText(c).length * 9 + 14);
      min = Math.max(min, 40 + widths.reduce((a, b) => a + b, 0));
      const last = cs[cs.length - 1]!;
      min = Math.max(min, 30 + widths[widths.length - 1]! / Math.max(0.15, 1 - (last.at - m.at) / m.len));
    }
    return { i, m, events, min, row: 0 };
  });

  // 段に分ける：折り返しは入るだけ横に並べる。一段は全部を1段に
  const rows: Bar[][] = [[]];
  let used = 0;
  for (const b of bars) {
    const cur = rows[rows.length - 1]!;
    const need = b.min + headWidth(score, b, cur.length === 0, bars);
    if (opt.layout === 'wrap' && cur.length && used + need > inner - 8) {
      rows.push([]);
      used = 0;
    }
    const row = rows[rows.length - 1]!;
    b.row = rows.length - 1;
    used += b.min + headWidth(score, b, row.length === 0, bars);
    row.push(b);
  }

  // 幅：折り返しは段を描ける幅いっぱいに広げる（最後の段は広げすぎない）。一段は少しゆとりを持たせて横に伸ばす
  const widths = rows.map((row) => row.map((b, j) => ({ b, need: b.min + headWidth(score, b, j === 0, bars) })));
  const sums = widths.map((r) => r.reduce((v, x) => v + x.need, 0));
  const total = opt.layout === 'line' ? Math.max(inner, sums[0]! * 1.15 + 8) : inner;
  const fills = sums.map((sum, ri) =>
    opt.layout === 'line'
      ? (total - 8) / sum
      : ri < rows.length - 1
        ? (inner - 8) / sum
        : Math.min(1.4, (inner - 8) / sum),
  );

  const renderer = new Renderer(host as HTMLDivElement, Renderer.Backends.SVG);
  const height = rows.length * ROW + 20;
  renderer.resize(total * zoom, height * zoom);
  const ctx = renderer.getContext();
  ctx.scale(zoom, zoom);
  ctx.setFillStyle(color);
  ctx.setStrokeStyle(color);
  const svg = host.querySelector('svg')!;
  svg.setAttribute('xmlns', SVG_NS);
  svg.setAttribute('data-testid', 'score-svg');
  svg.setAttribute('data-layout', opt.layout);

  const glyphs: Glyph[] = [];
  const staffRows: StaffRow[] = [];
  rows.forEach((row, ri) => {
    let x = 4;
    widths[ri]!.forEach(({ b, need }, j) => {
      const w = need * fills[ri]!;
      const stave = new Stave(x, ri * ROW + TOP, w);
      const fifths = fifthsAt(score, b.i);
      const prev = bars[b.i - 1];
      if (j === 0) stave.addClef(score.clef);
      if (j === 0 || fifths !== fifthsAt(score, b.i - 1)) stave.addKeySignature(KEY_NAMES[fifths] ?? 'C');
      if (!prev || prev.m.time !== b.m.time) stave.addTimeSignature(b.m.time);
      const end = b.i === bars.length - 1 ? Barline.type.END : BARLINE[b.m.barRight ?? ''];
      if (end !== undefined) stave.setEndBarType(end);
      stave.setContext(ctx).draw();
      stave.getSVGElement?.()?.setAttribute('data-measure', String(b.i));
      // 段の頭がタイの続きなら、弧の分だけ音符を右へ寄せる
      if (j === 0 && ri > 0 && b.events[0]?.tie?.stop) {
        b.tieFrom = stave.getNoteStartX() - 2;
        stave.setNoteStartX(stave.getNoteStartX() + TIE_ROOM);
      }
      b.stave = stave;

      const notes: StaveNote[] = [];
      // 小節の中の臨時記号の状態（音名＋オクターブごと）
      const state = new Map<string, number>();
      const needAcc = (p: { step: string; octave: number; alter: number }, forced: boolean) => {
        const slot = p.step + p.octave;
        const shown = state.get(slot) ?? keyAlter(fifths, p.step as 'C');
        state.set(slot, p.alter);
        return forced || p.alter !== shown;
      };
      for (const e of b.events) {
        const n = makeNote(e, score.clef);
        n.setLedgerLineStyle({ strokeStyle: color, fillStyle: color });
        const graces: Glyph['graces'] = [];
        if (e.graces) {
          const gs = e.graces.map((g) => {
            const gn = new GraceNote({
              keys: [`${g.pitch.step.toLowerCase()}/${g.pitch.octave}`],
              duration: DURATION[(g.type as NoteType | undefined) ?? 'eighth'],
              slash: !!g.slash,
              clef: score.clef,
            });
            gn.setLedgerLineStyle({ strokeStyle: color, fillStyle: color });
            const acc = needAcc(g.pitch, !!g.acc);
            if (acc) gn.addModifier(new Accidental(ACC[g.pitch.alter]!), 0);
            graces.push({ g, n: gn, acc });
            return gn;
          });
          const group = new GraceNoteGroup(gs, false);
          if (gs.length > 1) group.beamNotes();
          n.addModifier(group, 0);
        }
        let acc = false;
        if (e.pitch) {
          // タイで続く片には臨時記号を書かない（MuseScoreと同じ）
          const show = needAcc(e.pitch, !!e.acc);
          if (show && !e.tie?.stop) {
            acc = true;
            const a = new Accidental(ACC[e.pitch.alter]!);
            if (e.acc?.parentheses || e.acc?.cautionary) a.setAsCautionary();
            n.addModifier(a, 0);
          }
        }
        // 奏法は符頭の側（棒の反対）に置く
        const side = n.getStemDirection() > 0 ? Modifier.Position.BELOW : Modifier.Position.ABOVE;
        for (const a of e.artic ?? []) n.addModifier(new Articulation(ARTIC[a]).setPosition(side), 0);
        notes.push(n);
        glyphs.push({ e, bar: b.i, row: ri, n, graces, acc });
      }
      // 連符（同じgroupの音符をまとめる）
      const groups = new Map<string, { notes: StaveNote[]; actual: number; normal: number }>();
      b.events.forEach((e, k) => {
        if (!e.tuplet) return;
        const g = groups.get(e.tuplet.group) ?? { notes: [], actual: e.tuplet.actual, normal: e.tuplet.normal };
        g.notes.push(notes[k]!);
        groups.set(e.tuplet.group, g);
      });
      const tuplets = [...groups.values()].map(
        (g) => new Tuplet(g.notes, { num_notes: g.actual, notes_occupied: g.normal, bracketed: true }),
      );
      const beams = beamRuns(b, notes).map((run) => new Beam(run, true));
      const voice = new Voice({ num_beats: 4, beat_value: 4 }).setMode(Voice.Mode.SOFT).addTickables(notes);
      new Formatter().joinVoices([voice]).formatToStave([voice], stave);
      voice.draw(ctx, stave);
      beams.forEach((bm) => bm.setContext(ctx).draw());
      tuplets.forEach((t) => {
        ctx.openGroup('jpl-tuplet');
        t.setContext(ctx).draw();
        ctx.closeGroup();
      });
      x += w;
    });
    const first = row[0]!.stave!;
    const last = row[row.length - 1]!;
    staffRows.push({
      measures: row.map((b) => b.i),
      topLineY: first.getYForLine(0) * zoom,
      lineGap: first.getSpacingBetweenLines() * zoom,
      x0: first.getX() * zoom,
      x1: (last.stave!.getX() + last.stave!.getWidth()) * zoom,
      y0: ri * ROW * zoom,
      y1: (ri + 1) * ROW * zoom,
      from: row[0]!.m.at,
      to: last.m.at + last.m.len,
    });
  });

  const group = (cls: string, attrs: Record<string, string>, fn: () => void) => {
    const g = ctx.openGroup(cls) as SVGGElement;
    for (const [k, v] of Object.entries(attrs)) g.setAttribute(k, v);
    fn();
    ctx.closeGroup();
  };

  // タイ：段をまたぐときは半分ずつ。段の頭の弧は寄せた分だけ長く描く
  const byId = new Map(glyphs.map((g) => [g.e.id, g]));
  const soundOf = new Map<string, string>();
  for (let i = 0; i < glyphs.length; i++) {
    const a = glyphs[i - 1], c = glyphs[i]!;
    const tied = a && a.e.tie?.start && c.e.tie?.stop && a.e.pitch && c.e.pitch && samePitch(a.e, c.e);
    soundOf.set(c.e.id, tied ? soundOf.get(a.e.id)! : c.e.id);
    if (!tied) continue;
    const attrs = { 'data-tie-from': a.e.id, 'data-tie-to': c.e.id };
    const ends = { first_indices: [0], last_indices: [0] };
    if (a.row === c.row) {
      group('jpl-tie', attrs, () => new StaveTie({ first_note: a.n, last_note: c.n, ...ends }).setContext(ctx).draw());
      continue;
    }
    group('jpl-tie', { ...attrs, 'data-part': 'end' }, () =>
      new StaveTie({ first_note: a.n, ...ends }).setContext(ctx).draw(),
    );
    const startX = bars[c.bar]!.tieFrom ?? c.n.checkStave().getTieStartX();
    group('jpl-tie', { ...attrs, 'data-part': 'start' }, () => {
      const t = new StaveTie({ last_note: c.n, ...ends }).setContext(ctx);
      t.renderTie({
        first_x_px: startX,
        last_x_px: c.n.getTieLeftX() + t.render_options.tie_spacing,
        first_ys: c.n.getYs(),
        last_ys: c.n.getYs(),
        direction: c.n.getStemDirection(),
      });
    });
  }

  // スラー（音符か前打音のidからidまで）。段をまたぐときは半分ずつ
  const noteFor = (id: string): { n: Note; row: number } | undefined => {
    const g = byId.get(id);
    if (g) return { n: g.n, row: g.row };
    for (const x of glyphs) {
      const gr = x.graces.find((y) => y.g.id === id);
      if (gr) return { n: gr.n, row: x.row };
    }
    return undefined;
  };
  for (const s of score.slurs) {
    const f = noteFor(s.from), t = noteFor(s.to);
    if (!f || !t) continue;
    const opts = { cps: [{ x: 0, y: 10 }, { x: 0, y: 10 }] };
    const none = null as unknown as Note;
    group('jpl-slur', { 'data-slur-from': s.from, 'data-slur-to': s.to }, () => {
      if (f.row === t.row) new Curve(f.n, t.n, opts).setContext(ctx).draw();
      else {
        new Curve(f.n, none, opts).setContext(ctx).draw();
        new Curve(none, t.n, opts).setContext(ctx).draw();
      }
    });
  }

  // 対応表：音符・休符・前打音
  const notes: NoteHit[] = [];
  const columns: TimeColumn[] = [];
  /** コードの位置を割り出すための、符頭の左端の列 */
  const heads: TimeColumn[] = [];
  /** 小節の終わり（次の段へ折り返す所でも、その段の右端までで割れるように） */
  const ends: TimeColumn[] = [];
  for (const g of glyphs) {
    const el = g.n.getSVGElement();
    const sound = soundOf.get(g.e.id)!;
    el?.setAttribute('data-note-id', g.e.id);
    el?.setAttribute('data-sound-id', sound);
    el?.setAttribute('aria-label', label(g.e));
    if (g.e.rest) el?.setAttribute('data-rest', 'true');
    // 書いた臨時記号・奏法（テストと読み上げ用。VexFlowはこれらに目印を付けないため）
    if (g.acc) el?.setAttribute('data-acc', String(g.e.pitch!.alter));
    if (g.e.artic) el?.setAttribute('data-artic', g.e.artic.join(' '));
    const base = { soundId: sound, at: g.e.at, len: g.e.len, measure: g.bar, row: g.row };
    const box = g.e.rest ? restBox(g.n) : headBox(g.n);
    notes.push({ id: g.e.id, ...base, ...scaleBox(box, zoom), ...(g.e.rest && { rest: true as const }) });
    for (const { g: ge, n, acc } of g.graces) {
      n.getSVGElement()?.setAttribute('data-note-id', ge.id);
      if (acc) n.getSVGElement()?.setAttribute('data-acc', String(ge.pitch.alter));
      n.getSVGElement()?.setAttribute('data-grace-of', g.e.id);
      notes.push({ id: ge.id, graceOf: g.e.id, ...base, soundId: ge.id, len: 0, ...scaleBox(headBox(n), zoom) });
    }
    columns.push({ at: g.e.at, x: g.n.getAbsoluteX() * zoom, row: g.row });
    heads.push({ at: g.e.at, x: (g.e.measureRest ? g.n.checkStave().getNoteStartX() + 8 : box.x) * zoom, row: g.row });
  }
  for (const b of bars) {
    const st = b.stave!;
    if (!b.events.some((e) => e.at === b.m.at)) {
      columns.push({ at: b.m.at, x: (st.getNoteStartX() + 8) * zoom, row: b.row });
      heads.push({ at: b.m.at, x: (st.getNoteStartX() + 8) * zoom, row: b.row });
    }
    ends.push({ at: b.m.at + b.m.len, x: (st.getNoteEndX() - 4) * zoom, row: b.row });
  }
  const lastBar = bars[bars.length - 1]!;
  columns.push({ at: lastBar.m.at + lastBar.m.len, x: (lastBar.stave!.getNoteEndX() - 6) * zoom, row: lastBar.row });
  columns.sort((a, b) => a.at - b.at || a.x - b.x);
  heads.sort((a, b) => a.at - b.at || a.row - b.row || a.x - b.x);

  // コードネーム：文字の左端を時間の位置に合わせる。高さは段ごとにそろえ、高い音符にかぶらないようにする
  const chords: ChordHit[] = [];
  if (score.chords.length) {
    const top = rows.map((_, ri) => {
      // 臨時記号・加線まで含めた、実際に描いた形の上端
      const ys = glyphs.filter((g) => g.row === ri).map((g) => (g.n.getSVGElement() as SVGGraphicsElement | undefined)?.getBBox().y ?? Infinity);
      return Math.min(staffRows[ri]!.topLineY / zoom - 16, Math.min(...ys) - 8);
    });
    for (const c of [...score.chords].sort((a, b) => a.at - b.at)) {
      if (c.hidden) continue;
      const pos = chordX(heads, ends, c);
      if (!pos) continue;
      // 前のコードの文字に重なるときは、重ならない所まで右へずらす（順番は変えない）
      const before = chords[chords.length - 1];
      if (before && before.row === pos.row) pos.x = Math.max(pos.x, before.x + before.w + 6 * zoom);
      const t = document.createElementNS(SVG_NS, 'text');
      t.textContent = chordText(c);
      t.setAttribute('x', String(pos.x / zoom));
      t.setAttribute('y', String(top[pos.row]!));
      // ♭・♯・△はArialにないので、記号の入ったフォントを後ろに並べる（iPadはApple Symbols）
      t.setAttribute('font-family', "Arial, Helvetica, 'Apple Symbols', 'Segoe UI Symbol', 'Noto Sans Symbols 2', sans-serif");
      t.setAttribute('font-size', '16');
      t.setAttribute('font-weight', 'bold');
      t.setAttribute('fill', color);
      t.setAttribute('class', 'chord');
      t.setAttribute('data-chord-id', c.id);
      t.setAttribute('data-at', String(c.at));
      svg.appendChild(t);
      const bb = t.getBBox();
      chords.push({ id: c.id, at: c.at, row: pos.row, ...scaleBox({ x: bb.x, y: bb.y, w: bb.width, h: bb.height }, zoom) });
    }
  }
  const hits: HitMap = { notes, chords, rows: staffRows, columns };

  // カーソルと再生位置（上に重ねる。内部の単位で描く）
  const overlay = document.createElementNS(SVG_NS, 'g');
  overlay.setAttribute('class', 'overlay');
  svg.appendChild(overlay);
  const mark = (at: number, cls: string, fill: string) => {
    const pos = locate(hits, at);
    const row = staffRows[pos.row];
    if (!row) return;
    const r = document.createElementNS(SVG_NS, 'rect');
    r.setAttribute('x', String(pos.x / zoom - 1.5));
    r.setAttribute('y', String(row.topLineY / zoom - 14));
    r.setAttribute('width', '3');
    r.setAttribute('height', String((row.lineGap * 4) / zoom + 28));
    r.setAttribute('fill', fill);
    r.setAttribute('class', cls);
    r.setAttribute('data-testid', cls);
    r.setAttribute('data-at', String(at));
    overlay.appendChild(r);
  };
  if (opt.cursor !== undefined) mark(opt.cursor, 'cursor', '#0a84ff');
  if (opt.playhead !== undefined) mark(opt.playhead, 'playhead', '#ff9f0a');

  return { svg, width: total * zoom, height: height * zoom, hits };
}

const samePitch = (a: NoteEvent, b: NoteEvent) =>
  a.pitch!.step === b.pitch!.step && a.pitch!.alter === b.pitch!.alter && a.pitch!.octave === b.pitch!.octave;

interface RawBox {
  x: number;
  y: number;
  w: number;
  h: number;
}
const scaleBox = (b: RawBox, z: number) => ({ x: b.x * z, y: b.y * z, w: b.w * z, h: b.h * z });

/** 符頭の四角（内部の単位） */
function headBox(n: StaveNote): RawBox {
  const x = n.getNoteHeadBeginX();
  const w = n.getNoteHeadEndX() - x;
  const gap = n.checkStave().getSpacingBetweenLines() * (n instanceof GraceNote ? 0.66 : 1);
  return { x, y: n.getYs()[0]! - gap / 2, w, h: gap };
}
function restBox(n: StaveNote): RawBox {
  const bb = n.getBoundingBox();
  return bb ? { x: bb.getX(), y: bb.getY(), w: bb.getW(), h: bb.getH() } : { x: n.getAbsoluteX(), y: 0, w: 10, h: 10 };
}

/**
 * コードの時刻 → 文字の左端のx。前後の符頭の左端の間を比例で割る（POC-02のR05の方式）。
 * 次の符頭が次の段にあるときは、その小節の終わり（段の右端）までで割る。
 */
function chordX(heads: TimeColumn[], ends: TimeColumn[], c: ChordEvent): { x: number; row: number } | undefined {
  const exact = heads.find((h) => h.at === c.at);
  if (exact) return { x: exact.x, row: exact.row };
  let prevI = -1;
  heads.forEach((h, i) => {
    if (h.at < c.at) prevI = i;
  });
  if (prevI < 0) return heads[0] && { x: heads[0].x, row: heads[0].row };
  const prev = heads[prevI]!;
  const next = [...heads.slice(prevI + 1), ...ends]
    .filter((h) => h.row === prev.row && h.at > c.at)
    .sort((a, b) => a.at - b.at)[0];
  if (!next) return { x: prev.x, row: prev.row };
  return { x: prev.x + ((next.x - prev.x) * (c.at - prev.at)) / (next.at - prev.at), row: prev.row };
}

/** 書く音符の種類と付点（連符は「本来の長さ」に直してから） */
function written(e: NoteEvent): { type: NoteType; dots: number } | undefined {
  if (e.type) return { type: e.type as NoteType, dots: e.dots ?? 0 };
  const len = e.tuplet ? (e.len * e.tuplet.actual) / e.tuplet.normal : e.len;
  return writeAs(len);
}

/**
 * 連桁でつなぐ音符の組。小節の拍のまとめ方（measure.beams、なければ拍子の既定 BEAT_GROUPS）の中で、
 * 8分より短い音符が続く所をつなぐ。休符と4分以上の音符で切る。
 * 4/4・2/2などで16分以下を含むまとまりは、4分ごとに分ける（16分は1拍ずつつなぐ書き方）。
 */
function beamRuns(b: Bar, notes: StaveNote[]): StaveNote[][] {
  const full = measureLength(b.m.time);
  const offset = b.m.pickup ? full - b.m.len : 0;
  const bounds: number[] = [];
  let p = 0;
  for (const len of b.m.beams ?? BEAT_GROUPS[b.m.time]) bounds.push((p += len));
  const groupOf = (e: NoteEvent) => bounds.findIndex((x) => e.at - b.m.at + offset < x);
  const short = (e: NoteEvent) => {
    const w = written(e);
    return !!w && TYPE_LEN[w.type] <= 480;
  };
  const isQuarterBased = !b.m.time.endsWith('/8');
  const keys = b.events.map((e) => {
    const g = groupOf(e);
    if (!isQuarterBased) return `${g}`;
    const inGroup = b.events.filter((x) => groupOf(x) === g);
    const fine = inGroup.some((x) => !x.rest && !x.tuplet && (written(x) ? TYPE_LEN[written(x)!.type] <= 240 : false));
    return fine ? `${g}:${Math.floor((e.at - b.m.at + offset) / 960)}` : `${g}`;
  });
  const runs: StaveNote[][] = [];
  let run: StaveNote[] = [];
  let key = '';
  b.events.forEach((e, k) => {
    const ok = !e.rest && short(e);
    if (!ok || keys[k] !== key) {
      if (run.length > 1) runs.push(run);
      run = [];
    }
    key = keys[k]!;
    if (ok) run.push(notes[k]!);
  });
  if (run.length > 1) runs.push(run);
  return runs;
}

function makeNote(e: NoteEvent, clef: Score['clef']): StaveNote {
  const rest = !!e.rest;
  if (e.measureRest) {
    return new StaveNote({ clef, keys: [clef === 'bass' ? 'd/3' : 'b/4'], duration: 'wr', align_center: true });
  }
  const w = written(e);
  if (!w) throw new Error(`長さ${e.len}の音符は描けません（${e.id}）`);
  const keys = rest
    ? [w.type === 'whole' ? (clef === 'bass' ? 'f/3' : 'd/5') : clef === 'bass' ? 'd/3' : 'b/4']
    : [`${e.pitch!.step.toLowerCase()}/${e.pitch!.octave}`];
  const n = new StaveNote({ clef, keys, duration: DURATION[w.type] + (rest ? 'r' : ''), dots: w.dots, auto_stem: true });
  if (w.dots) Dot.buildAndAttach([n], { all: true });
  return n;
}

const ALTER_TEXT: Record<number, string> = { [-2]: '𝄫', [-1]: '♭', 0: '', 1: '♯', 2: '𝄪' };
/** 読み上げ・テスト用の名前（例：「C4 960」「休符 960」） */
function label(e: NoteEvent): string {
  return e.pitch ? `${e.pitch.step}${ALTER_TEXT[e.pitch.alter]}${e.pitch.octave} ${e.len}` : `休符 ${e.len}`;
}
