// 楽譜の描画の最小版（S2）。VexFlow 4.2.5 で正本を描き、「画面の位置→音符・時間・音高」の対応表を返す。
// POC-03 の render.js の方式（小節の幅を詰めて折り返す・段をまたぐタイは半分ずつ・音部記号は段の頭）を引き継いだ。
// B1 で本番化する：一段表示、前打音・奏法・コードネーム・スラー、連桁を拍子の既定に合わせる、段頭のタイの弧、など。
import {
  Accidental,
  Barline,
  Beam,
  Dot,
  Formatter,
  Renderer,
  Stave,
  StaveNote,
  StaveTie,
  Tuplet,
  Voice,
} from 'vexflow/bravura';
import { keyAlter } from '../core/model/key';
import type { Measure, NoteEvent, Pitch, Score } from '../core/model/score';
import { writeAs, type NoteType } from '../core/model/tick';
import type { HitMap, NoteHit, RenderOptions, RenderResult, StaffRow, TimeColumn } from './types';

const SVG_NS = 'http://www.w3.org/2000/svg';
/** 段1つの高さ・段の中の五線の位置（内部の単位。倍率をかける前） */
const ROW = 150;
const TOP = 40;
const DURATION: Record<NoteType, string> = {
  whole: 'w', half: 'h', quarter: 'q', eighth: '8', '16th': '16', '32nd': '32', '64th': '64',
};
const KEY_NAMES: Record<number, string> = {
  [-7]: 'Cb', [-6]: 'Gb', [-5]: 'Db', [-4]: 'Ab', [-3]: 'Eb', [-2]: 'Bb', [-1]: 'F',
  0: 'C', 1: 'G', 2: 'D', 3: 'A', 4: 'E', 5: 'B', 6: 'F#', 7: 'C#',
};
const ACC: Record<number, string> = { [-2]: 'bb', [-1]: 'b', 0: 'n', 1: '#', 2: '##' };

function fifthsAt(score: Score, measure: number): number {
  let f = 0;
  for (const k of score.keys) if (k.measure <= measure) f = k.fifths;
  return f;
}

interface Bar {
  i: number;
  m: Measure;
  events: NoteEvent[];
  min: number;
  row: number;
  stave?: Stave;
}
interface Glyph {
  e: NoteEvent;
  bar: number;
  row: number;
  n: StaveNote;
}

/** 楽譜を描く。対応表を測るため、描くあいだだけ画面の外に置く */
export function renderScore(score: Score, options: RenderOptions): RenderResult {
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-10000px;top:0;visibility:hidden';
  document.body.appendChild(host);
  try {
    return draw(host, score, options);
  } finally {
    host.remove();
  }
}

function draw(host: HTMLElement, score: Score, opt: RenderOptions): RenderResult {
  const zoom = opt.zoom;
  const inner = Math.max(200, opt.width / zoom);
  const color = opt.theme === 'dark' ? '#f5f5f7' : '#1d1d1f';
  const bars: Bar[] = score.measures.map((m, i) => {
    const events = score.events.filter((e) => e.at >= m.at && e.at < m.at + m.len);
    return { i, m, events, min: Math.max(150, 70 + events.length * 30), row: 0 };
  });

  // 折り返し：入るだけ横に並べる（一段表示はB1）
  const rows: Bar[][] = [[]];
  let used = 0;
  for (const b of bars) {
    const extra = rows[rows.length - 1]!.length === 0 ? 90 : 0; // 段の頭の音部記号・調号の分
    if (used && used + b.min + extra > inner) {
      rows.push([]);
      used = 0;
    }
    b.row = rows.length - 1;
    rows[rows.length - 1]!.push(b);
    used += b.min + (rows[rows.length - 1]!.length === 1 ? 90 : 0);
  }

  const renderer = new Renderer(host as HTMLDivElement, Renderer.Backends.SVG);
  const height = rows.length * ROW + 20;
  renderer.resize(inner * zoom, height * zoom);
  const ctx = renderer.getContext();
  ctx.scale(zoom, zoom);
  ctx.setFillStyle(color);
  ctx.setStrokeStyle(color);
  const svg = host.querySelector('svg')!;
  svg.setAttribute('xmlns', SVG_NS);
  svg.setAttribute('data-testid', 'score-svg');

  const glyphs: Glyph[] = [];
  const staffRows: StaffRow[] = [];
  rows.forEach((row, ri) => {
    const heads = row.length ? 90 : 0;
    const sum = row.reduce((v, b) => v + b.min, 0) + heads;
    // 最後の段は広げすぎない
    const fill = ri < rows.length - 1 ? (inner - 8) / sum : Math.min(1.4, (inner - 8) / sum);
    let x = 4;
    row.forEach((b, j) => {
      const w = (b.min + (j === 0 ? heads : 0)) * fill;
      const stave = new Stave(x, ri * ROW + TOP, w);
      const fifths = fifthsAt(score, b.i);
      const prev = bars[b.i - 1];
      if (j === 0) stave.addClef(score.clef);
      if (j === 0 || fifths !== fifthsAt(score, b.i - 1)) stave.addKeySignature(KEY_NAMES[fifths] ?? 'C');
      if (!prev || prev.m.time !== b.m.time) stave.addTimeSignature(b.m.time);
      if (b.i === bars.length - 1) stave.setEndBarType(Barline.type.END);
      stave.setContext(ctx).draw();
      b.stave = stave;

      const notes: StaveNote[] = [];
      // 小節の中の臨時記号の状態（音名＋オクターブごと）
      const state = new Map<string, number>();
      for (const e of b.events) {
        const n = makeNote(e, score.clef);
        if (e.pitch) {
          const slot = e.pitch.step + e.pitch.octave;
          const shown = state.get(slot) ?? keyAlter(fifths, e.pitch.step);
          // タイで続く片には臨時記号を書かない（MuseScoreと同じ）
          if (e.pitch.alter !== shown && !e.tie?.stop) n.addModifier(new Accidental(ACC[e.pitch.alter]!), 0);
          state.set(slot, e.pitch.alter);
        }
        notes.push(n);
        glyphs.push({ e, bar: b.i, row: ri, n });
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
      const beams = Beam.generateBeams(notes.filter((n) => !n.isRest()));
      const voice = new Voice({ num_beats: 4, beat_value: 4 }).setMode(Voice.Mode.SOFT).addTickables(notes);
      new Formatter().joinVoices([voice]).formatToStave([voice], stave);
      voice.draw(ctx, stave);
      beams.forEach((bm) => bm.setContext(ctx).draw());
      tuplets.forEach((t) => t.setContext(ctx).draw());
      x += w;
    });
    const first = row[0]?.stave;
    if (first)
      staffRows.push({
        measures: row.map((b) => b.i),
        topLineY: first.getYForLine(0) * zoom,
        lineGap: first.getSpacingBetweenLines() * zoom,
        x0: first.getX() * zoom,
        x1: (row[row.length - 1]!.stave!.getX() + row[row.length - 1]!.stave!.getWidth()) * zoom,
      });
  });

  // タイ：段をまたぐときは半分ずつ
  for (let i = 0; i < glyphs.length - 1; i++) {
    const a = glyphs[i]!, c = glyphs[i + 1]!;
    if (!a.e.tie?.start || !c.e.tie?.stop) continue;
    const tie = (f: StaveNote | null, l: StaveNote | null) =>
      new StaveTie({
        ...(f && { first_note: f }),
        ...(l && { last_note: l }),
        first_indices: [0],
        last_indices: [0],
      })
        .setContext(ctx)
        .draw();
    if (a.row === c.row) tie(a.n, c.n);
    else {
      tie(a.n, null);
      tie(null, c.n);
    }
  }

  // 対応表
  const notes: NoteHit[] = [];
  const columns: TimeColumn[] = [];
  for (const g of glyphs) {
    const bb = g.n.getBoundingBox();
    const el = g.n.getSVGElement();
    el?.setAttribute('data-note-id', g.e.id);
    el?.setAttribute('aria-label', label(g.e));
    if (g.e.rest) el?.setAttribute('data-rest', 'true');
    if (bb && !g.e.rest) notes.push({ id: g.e.id, x: bb.getX() * zoom, y: bb.getY() * zoom, w: bb.getW() * zoom, h: bb.getH() * zoom });
    columns.push({ at: g.e.at, x: g.n.getAbsoluteX() * zoom, row: g.row });
  }
  for (const b of bars) {
    const st = b.stave!;
    if (!b.events.some((e) => e.at === b.m.at)) columns.push({ at: b.m.at, x: (st.getNoteStartX() + 8) * zoom, row: b.row });
  }
  const lastBar = bars[bars.length - 1]!;
  columns.push({ at: lastBar.m.at + lastBar.m.len, x: (lastBar.stave!.getNoteEndX() - 6) * zoom, row: lastBar.row });
  columns.sort((a, b) => a.at - b.at || a.x - b.x);
  const hits: HitMap = { notes, chords: [], rows: staffRows, columns };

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

  return { svg, width: inner * zoom, height: height * zoom, hits };
}

/** Tickの位置 → 画面のx（同じ段の前後の列の間を比例で割る）と段 */
export function locate(hits: HitMap, at: number): { x: number; row: number } {
  const cols = hits.columns;
  let prev = cols[0]!;
  for (const c of cols) {
    if (c.at === at) return { x: c.x - 10, row: c.row };
    if (c.at > at) {
      if (c.row !== prev.row || c.at === prev.at) return { x: prev.x - 10, row: prev.row };
      return { x: prev.x - 10 + ((c.x - prev.x) * (at - prev.at)) / (c.at - prev.at), row: prev.row };
    }
    prev = c;
  }
  return { x: prev.x, row: prev.row };
}

function makeNote(e: NoteEvent, clef: Score['clef']): StaveNote {
  const rest = !!e.rest;
  if (e.measureRest) {
    return new StaveNote({ clef, keys: [clef === 'bass' ? 'd/3' : 'b/4'], duration: 'wr', align_center: true });
  }
  const w = e.type ? { type: e.type as NoteType, dots: e.dots ?? 0 } : writeAs(e.len);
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
