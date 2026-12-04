// @vitest-environment jsdom
// C2：画面鍵盤 → 編集コマンド。オクターブ±、黒鍵の♯／♭綴り（設計文書§2、FR-ED-03）
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Selection } from '../../../src/core/edit/types';
import { newScore } from '../../../src/core/model/new-score';
import type { Score } from '../../../src/core/model/score';
import { Piano } from '../../../src/input/piano';
import type { InputAction, InputContext } from '../../../src/input/types';
import { P } from '../core/fixtures';

afterEach(cleanup);

function setup(score: Score = newScore(), selection: Selection = { kind: 'cursor', at: 0 }) {
  const ctx: InputContext = { score: () => score, selection: () => selection, duration: () => 480, mode: () => 'overwrite', hits: () => undefined };
  const out: InputAction[] = [];
  render(<Piano ctx={ctx} emit={(a) => out.push(a)} />);
  const click = (id: string) => fireEvent.click(screen.getByTestId(id));
  return { out, click };
}

describe('画面鍵盤', () => {
  it('ト音記号はC4〜B5の2オクターブ（白鍵14・黒鍵10）', () => {
    setup();
    expect(screen.getByTestId('piano-range').textContent).toBe('C4〜B5');
    expect(screen.getAllByRole('button', { name: /^[A-G]\d$/ })).toHaveLength(14);
    expect(screen.getAllByRole('button', { name: /^[A-G]♯\d$/ })).toHaveLength(10);
  });
  it('鍵を押すと、カーソル位置にその高さの音を入れる（オクターブは鍵どおり）', () => {
    const { out, click } = setup();
    click('piano-B5');
    expect(out).toEqual([{ kind: 'command', command: { type: 'note.enter', at: 0, len: 480, pitch: P('B5'), mode: 'overwrite' } }]);
  });
  it('白鍵は調号に関係なく♮（ヘ長調でもBの鍵はB♮）', () => {
    const { out, click } = setup(newScore('4/4', 4, -1));
    click('piano-B4');
    expect(out[0]).toMatchObject({ command: { pitch: P('B4') } });
  });
  it('黒鍵の綴り：最初はハ長調・♯系なら♯、♭系なら♭。ボタンで切り替え', () => {
    const a = setup();
    expect(screen.getByTestId('piano-spell-sharp').getAttribute('aria-checked')).toBe('true');
    a.click('piano-F♯4');
    a.click('piano-spell-flat');
    a.click('piano-G♭4');
    expect(a.out.map((x) => (x as { command: { pitch: unknown } }).command.pitch)).toEqual([P('F#4'), P('Gb4')]);
    cleanup();
    setup(newScore('4/4', 4, -3));
    expect(screen.getByTestId('piano-spell-flat').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('piano-E♭4')).toBeTruthy();
  });
  it('オクターブ±で鍵盤の範囲が動く。0〜8の外へは行かない', () => {
    const { out, click } = setup();
    click('piano-octave-down');
    expect(screen.getByTestId('piano-range').textContent).toBe('C3〜B4');
    click('piano-C3');
    expect(out[0]).toMatchObject({ command: { pitch: P('C3') } });
    for (let i = 0; i < 10; i++) click('piano-octave-down');
    expect(screen.getByTestId('piano-range').textContent).toBe('C0〜B1');
    expect((screen.getByTestId('piano-octave-down') as HTMLButtonElement).disabled).toBe(true);
    for (let i = 0; i < 20; i++) click('piano-octave-up');
    expect(screen.getByTestId('piano-range').textContent).toBe('C7〜B8');
  });
  it('ヘ音記号はC3から', () => {
    setup({ ...newScore(), clef: 'bass' });
    expect(screen.getByTestId('piano-range').textContent).toBe('C3〜B4');
  });
  it('音を選んでいるときは、その音の高さを変える（note.setPitch）', () => {
    const s = newScore();
    const id = s.events[0]!.id;
    const { out, click } = setup(s, { kind: 'items', ids: [id] });
    click('piano-D5');
    expect(out).toEqual([{ kind: 'command', command: { type: 'note.setPitch', id, pitch: P('D5') } }]);
  });
});
