// Writes fixtures/cases.json: the A01–A08 scores and expected values, for the page's self-check (iPad, spec §7 M2).
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CASES } from './cases.mjs';
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'cases.json'), JSON.stringify(CASES.map(c => ({ id: c.id, title: c.title, score: c.score, notes: c.notes, chords: c.chords, keyLabels: c.keyLabels || [] }))) + '\n');
console.log(`fixtures/cases.json: ${CASES.length} cases`);
