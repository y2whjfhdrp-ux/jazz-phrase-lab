// 読み替え（storage/migrate.ts）：どの古い版の見本を読んでも今の版になり、楽譜の検査に通る（Phase 2設計§3.2の3）。
import { describe, expect, it } from 'vitest';
import { migrate, schemaOf } from '../../../src/storage/migrate';
import { SCHEMA } from '../../../src/storage/types';
import { STORED_VERSIONS, loadStored } from './helpers';

describe('保存データの読み替え', () => {
  it.each(STORED_VERSIONS)('版%iの見本を読むと版2になり、楽譜の検査に通る', (v) => {
    const r = migrate(loadStored(v));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.phrase.schema).toBe(SCHEMA);
    expect(r.from).toBe(v);
  });

  it('いちばん新しい見本は今の版と同じ（形を変えたら見本を足すのを忘れない）', () => {
    expect(STORED_VERSIONS.at(-1)).toBe(SCHEMA);
    expect(schemaOf(loadStored(SCHEMA))).toBe(SCHEMA);
  });

  it('版1→版2：メタデータは空でコード進行だけ楽譜から、ゴミ箱の印なし、送信待ち', () => {
    const r = migrate(loadStored(1));
    if (!r.ok) throw new Error('読めない');
    expect(r.phrase.meta).toMatchObject({ performer: '', tags: [], references: [] });
    expect(r.phrase.meta.progression).toBe('C△7 D-7 G7(♭9) F♯m7♭5 B♭7(♯11) E♭/G C6 Csus4 Cdim7');
    expect(r.phrase.deleted).toBe(false);
    expect(r.phrase.sync).toEqual({ rev: 0, dirty: true, pendingOp: null, conflict: false });
    // 元の項目はそのまま
    const v1 = loadStored(1);
    expect(r.phrase).toMatchObject({ id: v1.id, title: v1.title, createdAt: v1.createdAt, updatedAt: v1.updatedAt, score: v1.score });
  });

  it('版2の見本はそのまま（読み替えで中身が変わらない）', () => {
    const v2 = loadStored(2);
    const r = migrate(v2);
    expect(r.ok && r.phrase).toEqual(v2);
  });

  it('自分より新しい版は読み替えず「新しい版」と返す（壊れているとは言わない）', () => {
    const r = migrate({ ...loadStored(2), schema: 3, meta: 'まったく別の形' });
    expect(r).toEqual({ ok: false, kind: 'newer', schema: 3 });
  });

  it('知らない項目は落とさない（外側もメタデータも）', () => {
    const v2 = loadStored(2);
    // 例の名前は、まだどの版も使っていない項目にする（Phase 5 Q0で mastery は本当の項目になったので、analysis に替えた）
    const r = migrate({ ...v2, practice: { count: 3 }, meta: { ...(v2.meta as object), analysis: 2 } });
    if (!r.ok) throw new Error('読めない');
    expect(r.phrase['practice']).toEqual({ count: 3 });
    expect(r.phrase.meta['analysis']).toBe(2);
  });

  it('本当に壊れたデータは理由つきで「壊れている」', () => {
    expect(migrate({ ...loadStored(2), score: {} })).toMatchObject({ ok: false, kind: 'broken' });
    expect(migrate({ ...loadStored(1), title: 3 })).toMatchObject({ ok: false, kind: 'broken' });
    expect(migrate({ ...loadStored(2), schema: 'x' })).toMatchObject({ ok: false, kind: 'broken' });
    expect(migrate(null)).toMatchObject({ ok: false, kind: 'broken' });
    // 形は正しいが楽譜の約束を破る（音符が小節を埋めていない）
    const v2 = loadStored(2);
    expect(migrate({ ...v2, score: { ...(v2.score as object), events: [] } })).toMatchObject({ ok: false, kind: 'broken' });
  });
});
