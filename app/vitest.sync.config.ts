// 同期の乱数試験（test/sync）だけを回す設定。手元のPostgreSQLが要るので、ふだんの npm test とは分ける（G1）
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/sync/**/*.test.ts'],
    environment: 'node',
    fileParallelism: false,
  },
});
