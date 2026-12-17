// C2：まとめて見る（設計§5.2）。コード進行の形・演奏者・出典曲でまとめる。見るだけで保存しない。
import { describe, expect, it } from 'vitest';
import { groupItems, loadGroupPlace, saveGroupPlace } from '../../../src/library/groups';
import type { LibraryItem } from '../../../src/library/phrases';
import { emptyMeta, type Meta, type PhraseHead } from '../../../src/storage/types';

let n = 0;
function item(title: string, meta: Partial<Meta> = {}, roman?: PhraseHead['roman']): LibraryItem {
  n++;
  const t = new Date(Date.UTC(2026, 11, 1) + n * 60_000).toISOString();
  return { id: `p${n}`, schema: 2, title, meta: { ...emptyMeta(), ...meta }, createdAt: t, updatedAt: t, deleted: false, sync: 'synced', readOnly: false, roman };
}
const R = (text: string, from: 'reference' | 'signature' = 'reference') => ({ text, from });
const labels = (gs: { label: string; items: LibraryItem[] }[]) => gs.map((g) => `${g.label}:${g.items.length}`);

describe('まとめて見る', () => {
  it('コード進行の形：同じ列が同じ所に。件数の多い順、同じ件数は名前の順、「コードなし」は最後', () => {
    const xs = [
      item('a', {}, R('II-7 V7 I△7')),
      item('b', {}, R('I△7 VI-7 II-7 V7')),
      item('c', {}, R('II-7 V7 I△7', 'signature')),
      item('d', {}, R('')),
      item('e', {}, R('I△7 VI-7 II-7 V7')),
      item('f', {}, R('II-7 V7 I△7')),
      item('g', {}, R('IIø7 V7 I-7')),
    ];
    const gs = groupItems(xs, 'progression');
    expect(labels(gs)).toEqual(['II-7 V7 I△7:3', 'I△7 VI-7 II-7 V7:2', 'IIø7 V7 I-7:1', 'コードなし:1']);
    // 調号から数えたものの件数（基準キー未設定）
    expect(gs[0]!.fromSignature).toBe(1);
    // 中は一覧と同じ順（渡された順）
    expect(gs[0]!.items.map((x) => x.title)).toEqual(['a', 'c', 'f']);
  });

  it('要約に列がまだない（古い版のアプリが書いた）ものは「数え直し待ち」、コード進行も空なら「コードなし」', () => {
    const gs = groupItems([item('a', { progression: 'D-7 G7' }), item('b')], 'progression');
    expect(labels(gs)).toEqual(['数え直し待ち:1', 'コードなし:1']);
  });

  it('演奏者・出典曲：書き方の違い（全角半角・大文字小文字・前後の空白）は1つ、空は「演奏者なし」「出典なし」で最後', () => {
    const xs = [item('a', { performer: 'J.J. Johnson', song: 'Lament' }), item('b', { performer: 'j.j. johnson ' }), item('c', { performer: 'Ｊ.Ｊ. Johnson', song: 'Lament' }), item('d', { performer: 'Curtis Fuller' }), item('e')];
    expect(labels(groupItems(xs, 'performer'))).toEqual(['J.J. Johnson:3', 'Curtis Fuller:1', '演奏者なし:1']);
    expect(labels(groupItems(xs, 'song'))).toEqual(['Lament:2', '出典なし:3']);
  });

  it('グループの key は見せ方ごとに変わらない（開いていたグループに戻るため）', () => {
    const xs = [item('a', { performer: 'X' }), item('b', { performer: 'x' })];
    expect(groupItems(xs, 'performer')[0]!.key).toBe(groupItems([...xs].reverse(), 'performer')[0]!.key);
  });

  it('5,000件で0.5秒以内（NFR-P03と同じ基準）', () => {
    const forms = ['II-7 V7 I△7', 'I△7 VI-7 II-7 V7', 'IIø7 V7 I-7', '', 'I7 IV7 I7 V7 IV7 I7'];
    const many = Array.from({ length: 5000 }, (_, i) => item(`f${i}`, { performer: `P${i % 7}`, song: i % 3 ? `S${i % 11}` : '' }, R(forms[i % forms.length]!)));
    for (const by of ['progression', 'performer', 'song'] as const) {
      const t0 = performance.now();
      const gs = groupItems(many, by);
      expect(performance.now() - t0).toBeLessThan(500);
      expect(gs.reduce((a, g) => a + g.items.length, 0)).toBe(5000);
    }
  });

  it('見せ方（まとめ方・開いていたグループ）はこのタブの中で覚える', () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) } as Storage;
    expect(loadGroupPlace(storage)).toEqual({ by: 'progression', open: null });
    saveGroupPlace({ by: 'song', open: 's:lament' }, storage);
    expect(loadGroupPlace(storage)).toEqual({ by: 'song', open: 's:lament' });
    mem.set('jpl.library.groups.v1', '{"by":"bad"}');
    expect(loadGroupPlace(storage)).toEqual({ by: 'progression', open: null });
  });
});
