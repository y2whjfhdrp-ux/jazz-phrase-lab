// MuseScore 3で開けるかの試験（test/musescore）だけを回す設定。MuseScore 3（mscore3）が要るので、ふだんの npm test とは分ける（X2）
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/musescore/**/*.test.ts'],
    environment: 'jsdom',
    fileParallelism: false,
    testTimeout: 120_000,
  },
});
