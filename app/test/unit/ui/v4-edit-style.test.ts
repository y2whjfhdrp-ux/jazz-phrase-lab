// Phase 4 V4：編集タブのCSSが、色を数字で直接書かずデザインの決まり（ui/tokens.css の名前）で呼んでいるかを数える。
// 設計文書 phase4-design.md §9「決まりの一本化」の編集タブの分。一覧（V3）・練習と楽譜（V5）は各作業が自分の分を確かめる。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const FILES = [
  'src/input/touch.css',
  'src/input/piano.css',
  'src/screens/phrase/export-button.css',
  'src/screens/phrase/info-panel.css',
  'src/screens/phrase/phrase-tabs.css',
  'src/screens/phrase/sync-status.css',
  'src/screens/chord-tools.css',
  'src/screens/edit-tools.css',
  'src/screens/edit-tab.css',
];
const read = (f: string) => readFileSync(fileURLToPath(new URL(`../../../${f}`, import.meta.url)), 'utf8');
/** 説明の文（/* … *\/）は数えない */
const code = (f: string) => read(f).replace(/\/\*[\s\S]*?\*\//g, '');

describe('V4：編集タブのCSSは決まりの名前で色を呼ぶ', () => {
  for (const f of FILES) {
    it(`${f}：色の直書き（#…・rgb()・hsl()・white など）がない`, () => {
      const bad = [...code(f).matchAll(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(|:\s*(?:white|black)\b/gi)].map((m) => m[0]);
      expect(bad).toEqual([]);
    });
    it(`${f}：いままでの6つの名前（--bg など）を使っていない`, () => {
      const old = [...code(f).matchAll(/var\(--(bg|fg|muted|line|accent|button)\)/g)].map((m) => m[0]);
      expect(old).toEqual([]);
    });
    it(`${f}：文字の大きさは --font-… で呼ぶ（拡大鏡の音名だけは例外）`, () => {
      const px = [...code(f).matchAll(/font-size:\s*(\d+px)/g)].map((m) => m[1]);
      // 拡大鏡の音名（30px）は指の横で一瞬で読む大きさとしてPOC-03で決めた値なので残す
      expect(px.filter((v) => !(f.endsWith('touch.css') && v === '30px'))).toEqual([]);
    });
  }
});
