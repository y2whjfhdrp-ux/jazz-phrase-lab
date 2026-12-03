// POC-14: the three PDF variants of POC-12 (fixtures.js), without POC-12's own test phrases.
(function (root) {
  root.PocFixtures = { fixtures: {}, VARIANTS: {
    score: { label: '楽譜のみ', analysis: false, rows: [] },
    'analysis-all': { label: '分析付き（全行）', analysis: true, rows: ['chord', 'key', 'roman'] },
    'analysis-key': { label: '分析付き（キー基準度数のみ）', analysis: true, rows: ['key'] },
  } };
})(window);
