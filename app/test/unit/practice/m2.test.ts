// Phase 5 M2：練習の記録（practice/log.ts、設計§4.2）。
// 2026-12-11 了解の判断点：①練習タブの再生だけ ②12キーはキーごとに1行（反復はまとめる、2巡目は別の行）
// ③5秒より短い行は捨てる ④習熟度の下に「キー：最後に練習した日・回数」 ⑤止まったときに書く
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import type { Player, PlaySession } from '../../../src/audio/types';
import { PracticeEvent } from '../../../src/practice/events';
import { bindPracticeLog, createPracticeLog, keySummary, lastPracticedText, MIN_SECONDS, type LogStart } from '../../../src/practice/log';
import { createLocalStore } from '../../../src/storage/local';
import { phrase } from '../storage/helpers';

/** 時計を手で進める */
function clock(start = Date.parse('2026-12-10T01:00:00.000Z')) {
  let t = start;
  return { now: () => t, go: (sec: number) => (t += sec * 1000) };
}

function setup() {
  const c = clock();
  const rows: PracticeEvent[] = [];
  let n = 0;
  const log = createPracticeLog({ now: c.now, id: () => `e${++n}`, device: () => 'PC' });
  const start = (o: Partial<LogStart> = {}): LogStart => ({
    phraseId: 'a',
    kind: 'play',
    key: 0,
    bpm: 120,
    write: async (e) => {
      rows.push(e);
    },
    ...o,
  });
  return { c, rows, log, start };
}
const seg = (pc: number, rep = 0, repeats = 2, cycle = 0) => ({ pc, rep, repeats, cycle });

describe('練習の記録の作り方（ふだんの再生）', () => {
  it('練習タブの再生を1行にする：始めた日時・秒・回数・最後まで鳴ったか・キー・BPM・端末', () => {
    const { c, rows, log, start } = setup();
    log.arm(start({ key: 3, bpm: 160 }));
    log.started();
    c.go(42.5);
    log.stopped('end', 3);
    expect(rows).toEqual([
      { id: 'e1', phraseId: 'a', startedAt: '2026-12-10T01:00:00.000Z', seconds: 42.5, kind: 'play', key: 3, bpm: 160, plays: 3, completed: true, device: 'PC' },
    ]);
    // 形の約束（Q0の PracticeEvent）を守る
    expect(PracticeEvent.safeParse(rows[0]).success).toBe(true);
  });

  it('止めたら completed は false', () => {
    const { c, rows, log, start } = setup();
    log.arm(start());
    log.started();
    c.go(10);
    log.stopped('stop', 1);
    expect(rows[0]).toMatchObject({ completed: false, plays: 1, seconds: 10 });
  });

  it(`${MIN_SECONDS}秒より短い再生は記録しない（押し間違い）。ちょうど${MIN_SECONDS}秒は記録する`, () => {
    const { c, rows, log, start } = setup();
    log.arm(start());
    log.started();
    c.go(4.9);
    log.stopped('stop', 0);
    expect(rows).toEqual([]);
    log.arm(start());
    log.started();
    c.go(5);
    log.stopped('stop', 1);
    expect(rows).toHaveLength(1);
  });

  it('準備（arm）していない再生（編集タブ）は記録しない。準備は1回の再生で使い切る', () => {
    const { c, rows, log, start } = setup();
    log.started();
    c.go(30);
    log.stopped('end', 1);
    log.arm(start());
    log.started();
    c.go(30);
    log.stopped('end', 1);
    log.started(); // 次は編集タブ（準備なし）
    c.go(30);
    log.stopped('end', 1);
    expect(rows).toHaveLength(1);
  });

  it('arm(null) で準備を取り消す（編集タブで鳴らすとき）', () => {
    const { c, rows, log, start } = setup();
    log.arm(start());
    log.arm(null);
    log.started();
    c.go(30);
    log.stopped('end', 1);
    expect(rows).toEqual([]);
  });

  it('書き込みに失敗しても投げない（再生の邪魔をしない）', async () => {
    const { c, log, start } = setup();
    const warn = console.warn;
    console.warn = () => {};
    try {
      log.arm(start({ write: () => Promise.reject(new Error('壊れた')) }));
      log.started();
      c.go(10);
      expect(() => log.stopped('end', 1)).not.toThrow();
      await new Promise((r) => setTimeout(r, 0));
    } finally {
      console.warn = warn;
    }
  });
});

describe('練習の記録の作り方（12キー練習）', () => {
  it('キーが変わるたびに1行。同じキーの反復はまとめて回数に、最後まで鳴ったキーは completed', () => {
    const { c, rows, log, start } = setup();
    log.arm(start({ kind: 'twelve', key: 0 }));
    log.started();
    c.go(0.3);
    log.segment(seg(0, 0));
    c.go(10);
    log.segment(seg(0, 1));
    c.go(10);
    log.segment(seg(5, 0)); // F へ
    c.go(10);
    log.segment(seg(5, 1));
    c.go(10);
    log.stopped('end', 4);
    expect(rows.map((r) => [r.kind, r.key, r.plays, r.completed, r.seconds, r.startedAt])).toEqual([
      // 最初の行は鳴らし始めた時刻から（最初のセグメントが耳に届くまでの準備の時間も入れる）
      ['twelve', 0, 2, true, 20.3, '2026-12-10T01:00:00.000Z'],
      ['twelve', 5, 2, true, 20, '2026-12-10T01:00:20.300Z'],
    ]);
  });

  it('途中で止めたキーは completed=false、回数はそこまで鳴らし始めた反復の数', () => {
    const { c, rows, log, start } = setup();
    log.arm(start({ kind: 'twelve' }));
    log.started();
    log.segment(seg(0, 0, 3));
    c.go(10);
    log.segment(seg(0, 1, 3));
    c.go(10);
    log.stopped('stop', 1);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ key: 0, plays: 2, completed: false, seconds: 20 });
  });

  it('次のキーに入ってすぐ止めたら、その短い行だけ捨てる', () => {
    const { c, rows, log, start } = setup();
    log.arm(start({ kind: 'twelve' }));
    log.started();
    log.segment(seg(0, 0, 1));
    c.go(8);
    log.segment(seg(5, 0, 1));
    c.go(2);
    log.stopped('stop', 1);
    expect(rows.map((r) => r.key)).toEqual([0]);
  });

  it('「最初から繰り返す」の2巡目は、同じキーでも別の行', () => {
    const { c, rows, log, start } = setup();
    log.arm(start({ kind: 'twelve' }));
    log.started();
    log.segment(seg(7, 0, 1, 0));
    c.go(6);
    log.segment(seg(7, 0, 1, 1)); // ランダムで2巡目の頭が同じキーになった
    c.go(6);
    log.stopped('stop', 2);
    expect(rows.map((r) => [r.key, r.plays])).toEqual([
      [7, 1],
      [7, 1],
    ]);
  });

  it('止まったとき（null）のセグメントは無視する。12キーでない再生のセグメントも無視する', () => {
    const { c, rows, log, start } = setup();
    log.arm(start({ kind: 'play', key: 2 }));
    log.started();
    log.segment(seg(9, 0));
    c.go(6);
    log.segment(null);
    log.stopped('end', 2);
    expect(rows.map((r) => [r.kind, r.key])).toEqual([['play', 2]]);
  });
});

/** onSession・onSegment だけを持つ偽の Player */
function fakePlayer() {
  const sessions = new Set<(e: PlaySession) => void>();
  const segments = new Set<(i: number | null) => void>();
  const player = {
    onSession: (l: (e: PlaySession) => void) => (sessions.add(l), () => sessions.delete(l)),
    onSegment: (l: (i: number | null) => void) => (segments.add(l), () => segments.delete(l)),
  } as unknown as Player;
  return {
    player,
    session: (e: PlaySession) => sessions.forEach((l) => l(e)),
    segment: (i: number | null) => segments.forEach((l) => l(i)),
    count: () => sessions.size + segments.size,
  };
}

describe('Player へのつなぎ（bindPracticeLog）', () => {
  it('再生の始まり・セグメント・終わりを記録に渡す。同じ Player に2回つないでも1回分', () => {
    const { c, rows, log, start } = setup();
    const f = fakePlayer();
    const segOf = (i: number) => [seg(0, 0, 1), seg(5, 0, 1)][i];
    bindPracticeLog(f.player, log, segOf);
    bindPracticeLog(f.player, log, segOf);
    expect(f.count()).toBe(2);
    log.arm(start({ kind: 'twelve' }));
    f.session({ kind: 'start', options: { bpm: 120 } });
    f.segment(0);
    c.go(6);
    f.segment(1);
    c.go(6);
    f.segment(null);
    f.session({ kind: 'stop', why: 'end', passes: 2 });
    expect(rows.map((r) => r.key)).toEqual([0, 5]);
  });
});

describe('見せ方（習熟度の下の1行）', () => {
  const ev = (key: number, startedAt: string): PracticeEvent => ({
    id: startedAt + key,
    phraseId: 'a',
    startedAt,
    seconds: 10,
    kind: 'play',
    key,
    bpm: 120,
    plays: 1,
    completed: true,
    device: 'PC',
  });
  const events = [ev(3, '2026-12-08T10:00:00.000Z'), ev(3, '2026-12-10T15:30:00.000Z'), ev(0, '2026-12-11T00:00:00.000Z')];

  it('キーごとの回数と最後の日時', () => {
    expect(keySummary(events, 3)).toEqual({ count: 2, last: '2026-12-10T15:30:00.000Z' });
    expect(keySummary(events, 5)).toEqual({ count: 0, last: null });
  });

  it('日付は日本時間（UTC 15:30 は翌日の 0:30）。今年は月日だけ、前の年は年も', () => {
    const today = new Date('2026-12-11T03:00:00.000Z');
    expect(lastPracticedText('E♭', keySummary(events, 3), today)).toBe('E♭：最後に練習 12月11日・計2回');
    expect(lastPracticedText('C', { count: 1, last: '2025-12-31T14:00:00.000Z' }, today)).toBe('C：最後に練習 2025年12月31日・計1回');
    expect(lastPracticedText('F', { count: 0, last: null }, today)).toBe('F：まだ練習の記録がありません');
  });
});

describe('端末の保存に足す（PhraseStore.addPracticeEvent・practiceEvents）', () => {
  const stores: { close(): void }[] = [];
  afterEach(() => stores.splice(0).forEach((s) => s.close()));
  let n = 0;

  it('足した行をフレーズごとに古い順で読める。同じidは足せない（直さない）。形を破る行は断る', async () => {
    const store = createLocalStore(`m2-${++n}`, { legacy: null });
    stores.push(store);
    await store.save(phrase('a', '2026-12-10T01:00:00.000Z'));
    const row: PracticeEvent = { id: 'e1', phraseId: 'a', startedAt: '2026-12-10T02:00:00.000Z', seconds: 10, kind: 'play', key: 0, bpm: 120, plays: 1, completed: true, device: 'PC' };
    await store.addPracticeEvent!({ ...row, id: 'e2', startedAt: '2026-12-10T03:00:00.000Z' });
    await store.addPracticeEvent!(row);
    await store.addPracticeEvent!({ ...row, id: 'e3', phraseId: 'b' });
    expect((await store.practiceEvents!('a')).map((r) => r.id)).toEqual(['e1', 'e2']);
    expect((await store.practiceEvents!()).map((r) => r.id)).toEqual(['e1', 'e3', 'e2']);
    await expect(store.addPracticeEvent!({ ...row, seconds: 99 })).rejects.toThrow();
    expect((await store.practiceEvents!('a'))[0]?.seconds).toBe(10);
    await expect(store.addPracticeEvent!({ ...row, id: 'e9', key: 12 })).rejects.toThrow();
  });
});
