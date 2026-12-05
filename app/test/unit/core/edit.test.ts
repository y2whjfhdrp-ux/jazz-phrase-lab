import { describe, expect, it } from 'vitest';
import { apply, handlers, makeContext } from '../../../src/core/edit/apply';
import { Command, OWNER } from '../../../src/core/edit/commands';
import { notImplemented } from '../../../src/core/edit/types';
import { P, emptyScore } from './fixtures';

describe('編集コマンドの一覧と処理表', () => {
  const all = Object.values(OWNER).flat();
  it('全部の種類に処理が1つずつある（担当A1〜A5に重なりなし）', () => {
    expect(new Set(all).size).toBe(all.length);
    expect(Object.keys(handlers).sort()).toEqual([...all].sort());
  });
  it('中身のまだない処理は「まだ作っていません」と断り、楽譜は変えない', () => {
    // A1〜A5の中身がそろったので、S1の「空の処理」を直接呼んで確かめる
    const r = notImplemented('A9')(emptyScore(), { type: 'x' });
    expect(r).toMatchObject({ ok: false, code: 'not-implemented' });
    if (!r.ok) expect(r.message).toContain('A9');
  });
  it('形の違うコマンドは断る', () => {
    const r = apply(emptyScore(), { type: 'note.enter', at: -1, len: 960, pitch: null, mode: 'overwrite' } as Command);
    expect(r).toMatchObject({ ok: false, code: 'bad-command' });
    expect(apply(emptyScore(), { type: 'nope' } as unknown as Command)).toMatchObject({ code: 'bad-command' });
  });
  it('処理が約束を破る楽譜を返したら断る（安全装置）', () => {
    const original = handlers['measure.delete'];
    handlers['measure.delete'] = (score) => ({ ok: true, score: { ...score, events: [] }, selection: { kind: 'cursor', at: 0 } });
    try {
      expect(apply(emptyScore(), { type: 'measure.delete', index: 0 })).toMatchObject({ ok: false, code: 'broken-score' });
    } finally {
      handlers['measure.delete'] = original;
    }
  });
  it('既定値が入る（measure.add の count は1）', () => {
    expect(Command.parse({ type: 'measure.add', after: 3 })).toEqual({ type: 'measure.add', after: 3, count: 1 });
  });
});

describe('IDの作り方', () => {
  it('楽譜の中の一番大きい番号の続き', () => {
    const ctx = makeContext(emptyScore('4/4', 4));
    expect(ctx.newId('n')).toBe('n5');
    expect(ctx.newId('n')).toBe('n6');
    expect(ctx.newId('c')).toBe('c1');
  });
});
