/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import pkg from './package.json' with { type: 'json' };
import { resolveDbTarget } from './src/auth/db-target';

// 画面に出す版と作った日時（iPadで「新しい版が届いたか」を見分けるため）
const buildInfo = {
  version: pkg.version,
  builtAt: new Date().toISOString(),
  commit: (process.env.COMMIT_SHA ?? 'local').slice(0, 7),
  // Phase 3 H0：つながるSupabase。JPL_DB=prod のときだけ本番（GitHubでmainから公開するとき）
  db: resolveDbTarget(process.env.JPL_DB),
};

// G1：公開中の版を build-info.json にも書き出す。開いているアプリはタブに戻ったときにこれを読み、
// 自分と違えば「新しい版があります」と出す（設計§3.3の④）
const buildInfoFile: Plugin = {
  name: 'jpl-build-info',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'build-info.json', source: JSON.stringify(buildInfo) });
  },
};

export default defineConfig({
  // どのURLの下に置いても動くように、相対パスで出力する
  base: './',
  plugins: [react(), buildInfoFile],
  define: {
    __BUILD_INFO__: JSON.stringify(buildInfo),
    __JPL_DB__: JSON.stringify(buildInfo.db),
  },
  build: {
    target: ['es2022', 'safari16'],
  },
  server: { host: true },
  preview: { host: true, port: 4173, strictPort: true },
  test: {
    include: ['test/unit/**/*.test.{ts,tsx}'],
    environment: 'node',
  },
});
