// Phase 3 H0：境目の約束（接続先の切り替え・練習タブのURL・約束の型の既定値・バックアップのファイル名・score.transpose の担当）
import { describe, expect, it } from 'vitest';
import { SUPABASE_TARGETS } from '../../src/auth/config';
import { resolveDbTarget } from '../../src/auth/db-target';
import { BACKUP_FORMAT, backupFileName } from '../../src/backup/format';
import { apply } from '../../src/core/edit/apply';
import { OWNER } from '../../src/core/edit/commands';
import { hrefOf, parseRoute } from '../../src/library/route';
import { DEFAULT_PRACTICE, PRACTICE_KEY, PRACTICE_MAX, loadPractice } from '../../src/practice/settings';
import { emptyScore } from './core/fixtures';

describe('接続先の切り替え（設計§6.2）', () => {
  it('本番は JPL_DB=prod と書いたときだけ。指定なしは試し用', () => {
    expect(resolveDbTarget('prod')).toBe('prod');
    expect(resolveDbTarget(undefined)).toBe('test');
    expect(resolveDbTarget('')).toBe('test');
    expect(resolveDbTarget('test')).toBe('test');
  });
  it('書き間違いは組み立てを止める（黙って本番・試し用のどちらかにしない）', () => {
    expect(() => resolveDbTarget('production')).toThrow(/JPL_DB/);
    expect(() => resolveDbTarget('Prod')).toThrow(/JPL_DB/);
  });
  it('本番と試し用は別のプロジェクト。どちらも公開してよい鍵だけ', () => {
    expect(SUPABASE_TARGETS.prod.url).toBe('https://zzfbnzvrrbmnmujxytji.supabase.co');
    expect(SUPABASE_TARGETS.test.url).not.toBe(SUPABASE_TARGETS.prod.url);
    for (const t of Object.values(SUPABASE_TARGETS)) {
      expect(t.publishableKey).not.toMatch(/sb_secret_/);
      expect(t.url).toMatch(/^https:\/\//);
    }
  });
});

describe('練習タブのURL（設計§2）', () => {
  it('#/phrase/<id>/practice で練習タブ、戻すと同じURL', () => {
    expect(parseRoute('#/phrase/p1/practice')).toEqual({ name: 'practice', id: 'p1' });
    expect(hrefOf({ name: 'practice', id: 'a b' })).toBe('#/phrase/a%20b/practice');
    expect(parseRoute(hrefOf({ name: 'practice', id: 'a b' }))).toEqual({ name: 'practice', id: 'a b' });
  });
  it('今までのURLは変わらない', () => {
    expect(parseRoute('#/phrase/p1')).toEqual({ name: 'phrase', id: 'p1' });
    expect(parseRoute('#/phrase/p1/conflict')).toEqual({ name: 'conflict', id: 'p1' });
    expect(parseRoute('#/phrase/p1/nope')).toEqual({ name: 'library' });
  });
});

describe('再生の設定の約束（設計§3.2・§3.3）', () => {
  it('既定値：BPM120・Even・メトロノームあり・カウントイン1小節・ループなし・移調なし', () => {
    expect(DEFAULT_PRACTICE).toEqual({
      bpm: 120,
      swing: null,
      metronome: true,
      countIn: 1,
      loop: { kind: 'off' },
      transpose: { key: null, semitones: 0, octave: 0 },
    });
    expect(PRACTICE_KEY).toBe('jpl.practice.v1');
    expect(PRACTICE_MAX).toBe(500);
  });
  it('まだ練習していないフレーズは既定値（中身はP2。H0では読むだけ）', () => {
    const s = loadPractice('never-opened');
    expect(s).toEqual(DEFAULT_PRACTICE);
    expect(s).not.toBe(DEFAULT_PRACTICE);
  });
});

describe('バックアップのファイルの約束（設計§5.2）', () => {
  it('ファイルの形の版は2（Phase 5 B2で1から上げた）、名前は英数字の jpl-backup-YYYYMMDD-HHMM.json（日本時間）', () => {
    expect(BACKUP_FORMAT).toBe(2);
    expect(backupFileName(new Date('2026-12-07T16:05:00Z'))).toBe('jpl-backup-20261208-0105.json');
    expect(backupFileName(new Date('2026-01-02T03:04:59Z'))).toBe('jpl-backup-20260102-1204.json');
  });
});

describe('上書きの移調コマンド score.transpose（設計§4.3）', () => {
  it('担当はT2（T2で中身ができた。移調の中身は test/unit/practice/t2.test.ts）', () => {
    expect(OWNER.T2).toEqual(['score.transpose']);
    const s = emptyScore();
    const r = apply(s, { type: 'score.transpose', interval: { steps: 3, semitones: 5 }, octave: 0 });
    expect(r).toMatchObject({ ok: true });
    if (r.ok) expect(r.score.keys).toEqual([{ measure: 0, fifths: -1 }]);
  });
  it('音程の形が違えば断る', () => {
    const r = apply(emptyScore(), { type: 'score.transpose', interval: { steps: 9, semitones: 5 }, octave: 0 });
    expect(r).toMatchObject({ ok: false, code: 'bad-command' });
  });
});
