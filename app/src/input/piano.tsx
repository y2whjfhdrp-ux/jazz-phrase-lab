// 画面鍵盤（C2）。設計文書§2：オクターブ±、黒鍵の♯／♭綴りの切り替え。FR-ED-03。
// 鍵を押したら、編集コマンドを1つ出すだけ（中身は core/edit）。
//   カーソルのとき：その高さの音を入れる（note.enter）
//   音を選んでいるとき：その音の高さを変える（note.setPitch）
// 折りたたみ・置き場所はC3（screens）。
import { Icon } from '../ui/Icon';
import { useState } from 'react';
import type { Command } from '../core/edit/commands';
import type { Pitch } from '../core/model/score';
import { targetIds } from './keyboard';
import { fifthsAt } from './pitch';
import type { InputAction, InputContext } from './types';
import './piano.css';

export type Spelling = 'sharp' | 'flat';

/** 何オクターブ分の鍵盤を出すか */
export const PIANO_OCTAVES = 2;
const WHITES = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
/** 黒鍵：すぐ左の白鍵の番号と、♯・♭それぞれの綴り */
const BLACKS = [
  { after: 0, sharp: 'C', flat: 'D' },
  { after: 1, sharp: 'D', flat: 'E' },
  { after: 3, sharp: 'F', flat: 'G' },
  { after: 4, sharp: 'G', flat: 'A' },
  { after: 5, sharp: 'A', flat: 'B' },
] as const;

const ACC = { '-1': '♭', '0': '', '1': '♯' } as const;
export const pitchName = (p: Pitch) => `${p.step}${ACC[String(p.alter) as '0'] ?? ''}${p.octave}`;

/** 鍵1つの音高。黒鍵は綴りの切り替えに従う */
export function blackKeyPitch(index: number, octave: number, spelling: Spelling): Pitch {
  const b = BLACKS[index]!;
  return spelling === 'sharp' ? { step: b.sharp, alter: 1, octave } : { step: b.flat, alter: -1, octave };
}

/** 鍵を押したときのコマンド（画面に頼らないのでテストしやすい） */
export function pianoCommand(ctx: InputContext, pitch: Pitch): Command | undefined {
  const sel = ctx.selection();
  if (sel.kind === 'cursor') return { type: 'note.enter', at: sel.at, len: ctx.duration(), pitch, mode: ctx.mode() };
  const [id] = targetIds(ctx.score(), sel, true);
  return id ? { type: 'note.setPitch', id, pitch } : undefined;
}

/** 最初の綴り：調号が♭系なら♭、それ以外は♯ */
export function defaultSpelling(ctx: InputContext): Spelling {
  const sel = ctx.selection();
  return fifthsAt(ctx.score(), sel.kind === 'cursor' ? sel.at : 0) < 0 ? 'flat' : 'sharp';
}

export function Piano({ ctx, emit }: { ctx: InputContext; emit: (action: InputAction) => void }) {
  // いちばん左のC。ト音記号はC4から、ヘ音記号はC3から
  const [octave, setOctave] = useState(() => (ctx.score().clef === 'bass' ? 3 : 4));
  const [spelling, setSpelling] = useState<Spelling>(() => defaultSpelling(ctx));

  const press = (pitch: Pitch) => {
    const command = pianoCommand(ctx, pitch);
    if (command) emit({ kind: 'command', command });
  };
  const octaves = Array.from({ length: PIANO_OCTAVES }, (_, i) => octave + i);
  const whiteCount = PIANO_OCTAVES * 7;

  return (
    <div className="piano" data-testid="piano">
      <div className="piano-controls">
        <button
          type="button"
          data-testid="piano-octave-down"
          aria-label="1オクターブ下"
          disabled={octave <= 0}
          onClick={() => setOctave((o) => Math.max(0, o - 1))}
        >
          <Icon name="minus" />
          オクターブ
        </button>
        <span className="piano-range" data-testid="piano-range">
          C{octave}〜B{octave + PIANO_OCTAVES - 1}
        </span>
        <button
          type="button"
          data-testid="piano-octave-up"
          aria-label="1オクターブ上"
          disabled={octave + PIANO_OCTAVES - 1 >= 8}
          onClick={() => setOctave((o) => Math.min(8 - PIANO_OCTAVES + 1, o + 1))}
        >
          <Icon name="plus" />
          オクターブ
        </button>
        <div className="group segmented" role="radiogroup" aria-label="黒鍵の綴り">
          {(['sharp', 'flat'] as const).map((sp) => (
            <button
              key={sp}
              type="button"
              role="radio"
              data-testid={`piano-spell-${sp}`}
              aria-checked={spelling === sp}
              onClick={() => setSpelling(sp)}
            >
              {sp === 'sharp' ? '♯で綴る' : '♭で綴る'}
            </button>
          ))}
        </div>
      </div>
      <div className="piano-keys" style={{ ['--whites' as string]: whiteCount }}>
        {octaves.flatMap((oct, oi) =>
          WHITES.map((step, wi) => {
            const p: Pitch = { step, alter: 0, octave: oct };
            const name = pitchName(p);
            return (
              <button
                key={name}
                type="button"
                className="key white"
                data-testid={`piano-${name}`}
                aria-label={name}
                style={{ left: `calc(${oi * 7 + wi} * 100% / var(--whites))` }}
                onClick={() => press(p)}
              >
                {step === 'C' && <span className="key-label">{name}</span>}
              </button>
            );
          }),
        )}
        {octaves.flatMap((oct, oi) =>
          BLACKS.map((b, bi) => {
            const p = blackKeyPitch(bi, oct, spelling);
            const name = pitchName(p);
            return (
              <button
                key={`${oct}-${bi}`}
                type="button"
                className="key black"
                data-testid={`piano-${name}`}
                aria-label={name}
                style={{ left: `calc(${oi * 7 + b.after + 1} * 100% / var(--whites))` }}
                onClick={() => press(p)}
              />
            );
          }),
        )}
      </div>
    </div>
  );
}
