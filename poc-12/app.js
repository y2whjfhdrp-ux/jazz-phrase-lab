// POC-12 test page: make PDFs by method A (print) or B (jsPDF + svg2pdf.js), check them, record manual checks.
import { checkPdf, detectCode, canon } from './check.mjs';
const { fixtures, VARIANTS } = window.PocFixtures, R = window.PocRender, PM = window.PocMethods;
const $ = id => document.getElementById(id);
const results = { version: 'POC-12 v0.1', env: {}, auto: [], uploads: [], manual: {}, note: '' };
window.Poc12 = { results };

function env() {
  return { ua: navigator.userAgent, platform: navigator.platform, touch: navigator.maxTouchPoints, screen: `${screen.width}x${screen.height}`, inner: `${innerWidth}x${innerHeight}`, dpr: devicePixelRatio, at: new Date().toISOString() };
}
async function fontsReady() {
  await Promise.all([document.fonts.load('16px NotoSansJP', 'あA♭△'), document.fonts.load('16px NotoMusic', '𝄪')]);
}
function buildCase(fx, variant) { return R.build(fixtures[fx], variant); }
function preview(built) {
  $('preview').replaceChildren(...built.pages.map(svg => { const d = document.createElement('div'); d.className = 'sheet'; d.appendChild(svg.cloneNode(true)); return d; }));
}
function addRow(method, built, res, extra = '') {
  const tr = document.createElement('tr');
  const cell = (t, cls) => { const td = document.createElement('td'); td.textContent = t; if (cls) td.className = cls; td.title = ''; return td; };
  tr.append(cell(method), cell(built.fixture), cell(built.variantLabel));
  for (const k of ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7']) { const c = res.checks[k]; const td = cell(c.ok === null ? '—' : c.ok ? '合' : '否', c.ok === null ? 'na' : c.ok ? 'ok' : 'ng'); td.title = c.detail; tr.append(td); }
  tr.append(cell(extra)); $('results').tBodies[0].append(tr);
}
const kb = n => (n / 1024).toFixed(0) + ' KB';

async function runB(fx, variant, opts = {}) {
  const built = buildCase(fx, variant);
  const t0 = performance.now();
  const out = await PM.makePdfB(built, opts);
  const total = performance.now() - t0;
  const res = await checkPdf(out.bytes, built);
  const rec = { method: 'B', fixture: fx, variant, ok: res.ok, checks: res.checks, pages: res.pages, bytes: out.bytes.length, ms: { total: +total.toFixed(1), fonts: +out.ms.fonts.toFixed(1), pdf: +out.ms.pdf.toFixed(1) }, copyText: res.copyText, badBands: res.badBands, extras: res.extras, ink: res.ink.map(i => ({ page: i.page, refInk: i.refInk, missingInk: i.missingInk, badTileCount: i.badTileCount, outside: i.outside.n })) };
  return { built, out, res, rec };
}
async function runAuto() {
  results.auto = []; $('results').tBodies[0].replaceChildren();
  for (const fx of Object.keys(fixtures)) for (const v of Object.keys(VARIANTS)) {
    $('status').textContent = `方式B ${fx} ${VARIANTS[v].label} を作成・検査中…`;
    const { built, rec } = await runB(fx, v);
    results.auto.push(rec); addRow('B', built, { checks: rec.checks }, `${rec.ms.pdf.toFixed(0)} ms / ${kb(rec.bytes)}`);
  }
  const ok = results.auto.filter(r => r.ok).length;
  $('status').textContent = `方式B 自動チェック：${ok}/${results.auto.length}件 合格`;
  return results.auto;
}
function download(bytes, name, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function manualForm() {
  const items = [['M1', 'PDFとして保存できた（iPadは「ファイル」に保存して開けた）'], ['M2', '保存までのタップ・クリックの回数（数字）'], ['M3', '頼んでいない文字（URL・日時など）が入っていない'], ['M4', '文字化けがない（P05）'], ['M5', '拡大しても線・音符がぼやけない'], ['M6', '印刷プレビューで改ページ・余白が割り付けどおり'], ['M7', '（任意）実際に印刷できた']];
  const t = document.createElement('table'); t.innerHTML = '<tr><th>確認</th><th>方式A</th><th>方式B</th></tr>';
  for (const [id, label] of items) {
    const tr = document.createElement('tr'); tr.innerHTML = `<td>${id} ${label}</td>`;
    for (const m of ['A', 'B']) {
      const td = document.createElement('td');
      const inp = id === 'M2' ? Object.assign(document.createElement('input'), { type: 'number', min: 0, style: 'width:5em' }) : document.createElement('select');
      if (id !== 'M2') for (const [v, l] of [['', '未'], ['ok', '合'], ['ng', '否'], ['na', '実施せず']]) inp.append(new Option(l, v));
      inp.onchange = () => { results.manual[`${id}${m}`] = inp.value; };
      td.append(inp); tr.append(td);
    }
    t.append(tr);
  }
  $('manualForm').replaceChildren(t);
}

async function init() {
  for (const k of Object.keys(fixtures)) $('fixture').append(new Option(`${k} ${fixtures[k].title}`, k));
  for (const [k, v] of Object.entries(VARIANTS)) $('variant').append(new Option(v.label, k));
  manualForm();
  results.env = env(); $('env').textContent = `${results.env.inner} / DPR ${results.env.dpr}`;
  await fontsReady();
  const show = () => preview(buildCase($('fixture').value, $('variant').value));
  $('fixture').onchange = $('variant').onchange = show; show();
  $('btnA').onclick = () => { const b = buildCase($('fixture').value, $('variant').value); PM.preparePrint(b); results.uploads.push({ event: 'print-A', fixture: b.fixture, variant: b.variant, at: new Date().toISOString() }); window.print(); };
  $('btnB').onclick = async () => {
    $('status').textContent = '方式BでPDFを作成中…';
    const { built, out, rec } = await runB($('fixture').value, $('variant').value);
    results.auto.push(rec); addRow('B', built, { checks: rec.checks }, `${rec.ms.total.toFixed(0)} ms / ${kb(rec.bytes)}`);
    download(out.bytes, `${built.fixture}_${built.variant}_B.pdf`, 'application/pdf');
    $('status').textContent = `方式B：${built.fixture} ${built.variantLabel} を保存（作成 ${rec.ms.total.toFixed(0)} ms、${kb(rec.bytes)}）`;
  };
  $('btnShare').onclick = async () => {
    const built = buildCase($('fixture').value, $('variant').value);
    const out = await PM.makePdfB(built);
    const file = new File([out.bytes], `${built.fixture}_${built.variant}_B.pdf`, { type: 'application/pdf' });
    if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); $('status').textContent = '共有シートを開きました'; } catch (e) { $('status').textContent = '共有：' + e.message; } }
    else $('status').textContent = 'このブラウザーはファイルの共有に対応していません';
  };
  $('btnAuto').onclick = () => runAuto().catch(e => { $('status').textContent = 'エラー：' + e.message; });
  $('pdfIn').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    const bytes = new Uint8Array(await f.arrayBuffer());
    const code = await detectCode(bytes);
    const fx = code?.fixture || $('fixture').value;
    const variant = code ? Object.keys(VARIANTS).find(k => canon(VARIANTS[k].label) === code.label) : $('variant').value;
    $('status').textContent = `${f.name} を検査中…（${fx} ${VARIANTS[variant].label}）`;
    const built = buildCase(fx, variant), res = await checkPdf(bytes, built), method = $('pdfMethod').value;
    results.uploads.push({ event: 'check-file', method, file: f.name, bytes: bytes.length, fixture: fx, variant, detected: !!code, ok: res.ok, checks: res.checks, pages: res.pages, title: res.title, copyText: res.copyText, badBands: res.badBands, extras: res.extras });
    addRow(method + '（保存）', built, res, kb(bytes.length));
    $('status').textContent = `${f.name}：${res.ok ? '全項目合格' : '不合格あり（セルにカーソル・長押しで詳細）'}`;
    e.target.value = '';
  };
  $('manualNote').oninput = e => { results.note = e.target.value; };
  $('btnSave').onclick = () => { results.env = env(); download(JSON.stringify(results, null, 2), `poc12-results-${Date.now()}.json`, 'application/json'); };
  $('status').textContent = '準備できました';
  Object.assign(window.Poc12, { buildCase, runB, runAuto, checkPdf, ready: true });
}
init().catch(e => { $('status').textContent = 'エラー：' + e.message; console.error(e); });
