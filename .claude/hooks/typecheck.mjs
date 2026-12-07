// Claude Code の Hook（PostToolUse）：AIが app/ の .ts・.tsx を編集したら、
// その場で型の検査（npm run typecheck）を走らせ、誤りがあればAIに差し戻す。
// - 誤りなし、または対象外のファイル → 何も言わずに終わる（exit 0）
// - 誤りあり → 誤りの内容を標準エラーに出して exit 2（Claude Code がAIに見せて直させる）
// Claude Code 専用。ChatGPTなど他のAIには効かないので、AGENTS.md の文章のルールも残す。
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const MAX_LINES = 60; // AIに返す誤りの行数の上限（長すぎると読みにくい）

let input;
try {
  input = JSON.parse(readFileSync(0, 'utf8'));
} catch {
  process.exit(0); // 入力が読めないときは邪魔をしない
}

const filePath = input?.tool_input?.file_path;
if (typeof filePath !== 'string') process.exit(0);

const projectDir = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
const rel = path.relative(projectDir, path.resolve(projectDir, filePath)).split(path.sep).join('/');

// 対象は app/ の中の .ts・.tsx だけ（poc-*/ や docs/ は対象外）
if (!rel.startsWith('app/') || rel.includes('/node_modules/') || !/\.(ts|tsx)$/.test(rel)) {
  process.exit(0);
}

const appDir = path.join(projectDir, 'app');
if (!existsSync(path.join(appDir, 'node_modules'))) {
  // 依存パッケージが入っていない環境では検査できないので、止めずに知らせるだけにする
  process.stderr.write('型の検査を飛ばしました：app/node_modules がありません（npm ci が必要）。\n');
  process.exit(0);
}

const result = spawnSync('npm', ['run', 'typecheck', '--silent'], {
  cwd: appDir,
  encoding: 'utf8',
  shell: process.platform === 'win32', // Windows では npm.cmd を探すためにシェル経由で呼ぶ
});

if (result.status === 0) process.exit(0);

const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim().split('\n');
const shown = output.slice(0, MAX_LINES).join('\n');
const more = output.length > MAX_LINES ? `\n…ほか${output.length - MAX_LINES}行` : '';
process.stderr.write(
  `型の検査（app/ で npm run typecheck）で誤りが見つかりました（${rel} の編集後）。直してから先へ進んでください。\n${shown}${more}\n`,
);
process.exit(2);
