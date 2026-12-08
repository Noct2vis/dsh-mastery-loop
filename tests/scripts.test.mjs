import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = join(HERE, '..', 'skills', '_shared', 'scripts');
const load = (f) => import(pathToFileURL(join(SCRIPTS, f)).href);
const { check } = await load('graph.mjs');
const { cmdNext } = await load('ledger.mjs');
const { plan, mark } = await load('review.mjs');

function kb(files) {
  const root = mkdtempSync(join(HERE, '.tmp-'));
  mkdirSync(join(root, 'kb', 'knowledge'), { recursive: true });
  mkdirSync(join(root, 'sys'), { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, 'kb', 'knowledge', name + '.md'), text, 'utf8');
  return root;
}
const note = (pre, post = '_（暂无）_') =>
  `# X\n\n## 前置知识\n\n${pre}\n\n## 后置知识\n\n${post}\n`;
const graph = (edges, groups = []) =>
  JSON.stringify({ '用途': 't', '规则': 't', version: 2, coverage: { X: { done: ['A'], todo: [] } }, edges, groups });
const capture = (fn) => {
  const lines = [];
  const orig = console.log;
  console.log = (...a) => lines.push(a.join(' '));
  try {
    const code = fn();
    return { code, text: lines.join('\n') };
  } finally {
    console.log = orig;
  }
};

test('离线先修图对齐笔记路径、账本和任选边，两个插件快照均可独立生成', (t) => {
  const root = kb({ '笔记 & A': note(''), B: note(''), C: note('') });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'sys', 'layers.json'), JSON.stringify({ depth: { '笔记 & A': 0, B: 0, C: 1 }, layers: [['笔记 & A', 'B'], ['C']] }));
  writeFileSync(join(root, 'sys', 'graph.json'), graph([], [{ to: 'C', of: ['笔记 & A', 'B'], reason: '</script> & 原因' }]));
  const snapshots = [SCRIPTS, join(HERE, '../plugins/malo/skills/_shared/scripts')];
  const render = (dir) => {
    const out = join(root, 'graph.html');
    execFileSync(process.execPath, [join(dir, 'render-graph.mjs'), '--vault', '复习 & 笔记', root, '--out', out]);
    const html = readFileSync(out, 'utf8');
    const json = html.match(/window\.__GRAPH_DATA__ = (.*);<\/script>/)[1];
    assert.ok(!json.includes('<'));
    assert.ok(!html.includes('<!-- GRAPH_'));
    return JSON.parse(json);
  };
  assert.ok(render(SCRIPTS).nodes.every(n => n.mastery === null));
  writeFileSync(join(root, 'sys', 'ledger.jsonl'), [
    { kind: 'header' }, { 知识点: '[[kb/knowledge/笔记 & A.md|A]]', 做对: 1, 总共出过: 1 },
    { 知识点: 'B', 做对: 0, 总共出过: 0 },
  ].map(r => JSON.stringify(r)).join('\n'));
  for (const dir of snapshots) {
    const data = render(dir);
    const byId = new Map(data.nodes.map(n => [n.id, n]));
    assert.equal(data.vault, '复习 & 笔记');
    assert.equal(byId.get('笔记 & A').file, 'kb/knowledge/笔记 & A.md');
    assert.deepEqual(byId.get('笔记 & A').mastery, { right: 1, total: 1, score: .75 });
    assert.deepEqual(byId.get('B').mastery, { right: 0, total: 0, score: null });
    assert.equal(byId.get('C').mastery, null);
    assert.equal(data.groups[0].reason, '</script> & 原因');
  }
});

test('图谱按所有有向边分层，深层任选前置先于目标，有环时保留原 HTML', (t) => {
  const root = kb({ A: '', B: '', C: '', D: '', E: '', Isolated: '' });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const layers = { depth: { A: 0, B: 0, C: 1, D: 2, E: 1, Isolated: 0 }, layers: [['A', 'B', 'Isolated'], ['C', 'E'], ['D']] };
  writeFileSync(join(root, 'sys', 'layers.json'), JSON.stringify(layers));
  const edges = [{ from: 'B', to: 'C' }, { from: 'C', to: 'D' }];
  const groups = [{ to: 'E', of: ['A', 'D'] }];
  const graphFile = join(root, 'sys', 'graph.json');
  const output = join(root, 'sys', 'graph.html');
  const render = () => execFileSync(process.execPath, [join(SCRIPTS, 'render-graph.mjs'), root], { stdio: 'pipe' });
  writeFileSync(graphFile, graph(edges, groups));
  render();
  const original = readFileSync(output, 'utf8');
  const { nodes } = JSON.parse(original.match(/window\.__GRAPH_DATA__ = (.*);<\/script>/)[1]);
  assert.equal(nodes.length, 6);
  assert.deepEqual(nodes.map(n => n.depth), [0, 0, 0, 1, 2, 3]);
  for (const { from, to } of [...edges, ...groups[0].of.map(from => ({ from, to: 'E' }))]) {
    const source = nodes.findIndex(n => n.id === from);
    const target = nodes.findIndex(n => n.id === to);
    assert.ok(source < target && nodes[source].y < nodes[target].y, from + ' → ' + to);
  }
  writeFileSync(graphFile, graph([...edges, { from: 'E', to: 'B' }], groups));
  assert.throws(render, err => err.status === 1 && err.stdout.toString().includes('有向环'));
  assert.equal(readFileSync(output, 'utf8'), original);
});

// MALO_TEST_BROWSER 可指向 Chromium 或 Edge。直接在离线 HTML 中操作目录。
test('课程复选框取并集，筛选后压紧行列，恢复全选时还原全库', { skip: !process.env.MALO_TEST_BROWSER }, t => {
  const entries = { A1: ['甲'], Common: ['甲', '乙'], B1: ['乙'], C1: ['丙'], Bridge: ['乙'], A2: ['甲'] };
  const root = kb(Object.fromEntries(Object.entries(entries).map(([name, courses]) => [
    name, '---\n分类: ' + JSON.stringify(courses.map(c => c + '/L1')) + '\n---\n',
  ])));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 4 }));
  const dependencies = [{ from: 'A1', to: 'Bridge' }, { from: 'Bridge', to: 'A2' }, { from: 'Common', to: 'A2' }];
  writeFileSync(join(root, 'sys', 'graph.json'), graph(dependencies));
  writeFileSync(join(root, 'sys', 'layers.json'), JSON.stringify({
    depth: { A1: 0, Common: 0, B1: 0, C1: 0, Bridge: 1, A2: 2 },
    layers: [['A1', 'Common', 'B1', 'C1'], ['Bridge'], ['A2']],
  }));
  execFileSync(process.execPath, [join(SCRIPTS, 'render-graph.mjs'), root]);
  function exercise() {
    const labels = Array.from(document.querySelectorAll('#courseIndex label'));
    const input = course => labels.find(label => label.querySelector('span').textContent === course).querySelector('input');
    const all = input('全部课程');
    const visible = () => Array.from(document.querySelectorAll('.node:not(.hidden)'), n => n.getAttribute('aria-label')).sort().join(',');
    const pos = id => document.querySelector('.node[aria-label="' + id + '"]').transform.baseVal.getItem(0).matrix;
    const before = pos('A2').f;
    all.click();
    if (visible() || !document.getElementById('play').disabled) return 'empty';
    input('甲').click();
    if (!all.indeterminate || visible() !== 'A1,A2,Common') return 'single';
    if (pos('A2').f !== before / 2 || Math.abs(pos('A1').e - pos('Common').e) !== window.__GRAPH_DATA__.col) return 'gaps';
    input('乙').click();
    if (visible() !== 'A1,A2,B1,Bridge,Common') return 'union';
    if (!(pos('A1').f < pos('Bridge').f && pos('Bridge').f < pos('A2').f)) return 'direction';
    all.click();
    if (!all.checked || all.indeterminate || visible().split(',').length !== 6 || pos('A2').f !== before) return 'restore';
    return 'pass';
  }
  const file = join(root, 'sys', 'graph.html');
  const probe = '<script>document.body.dataset.scopeTest = (' + exercise.toString() + ')();</script>';
  writeFileSync(file, readFileSync(file, 'utf8').replace('</body>', () => probe + '</body>'));
  const dom = execFileSync(process.env.MALO_TEST_BROWSER, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--disable-background-networking', '--force-prefers-reduced-motion',
    '--user-data-dir=' + join(root, 'browser-profile'), '--dump-dom', pathToFileURL(file).href,
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000 });
  assert.equal(dom.match(/<body[^>]*data-scope-test="([^"]+)"/)?.[1], 'pass');
});

test('graph: OR 组合法时通过', () => {
  const root = kb({
    A: note('_（暂无）_', '- [[kb/knowledge/B.md|B]]\n- [[kb/knowledge/C.md|C]]'),
    B: note('- [[kb/knowledge/A.md|A]] —— A', '- [[kb/knowledge/D.md|D]]'),
    C: note('- [[kb/knowledge/A.md|A]] —— A', '- [[kb/knowledge/D.md|D]]'),
    D: note('- [[kb/knowledge/B.md|B]] 或 [[kb/knowledge/C.md|C]]（任一） —— 任选'),
  });
  writeFileSync(join(root, 'sys', 'graph.json'), graph(
    [{ from: 'A', to: 'B', reason: 'A' }, { from: 'A', to: 'C', reason: 'A' }],
    [{ id: 'g1', to: 'D', mode: 'any', of: ['B', 'C'], reason: '任选' }]
  ));
  const { code, text } = capture(() => check(root));
  assert.equal(code, 0, text);
  rmSync(root, { recursive: true, force: true });
});

test('graph: 环被第 7 项抓到', () => {
  const root = kb({
    A: note('- [[kb/knowledge/C.md|C]] —— C', '- [[kb/knowledge/B.md|B]]'),
    B: note('- [[kb/knowledge/A.md|A]] —— A', '- [[kb/knowledge/C.md|C]]'),
    C: note('- [[kb/knowledge/B.md|B]] —— B', '- [[kb/knowledge/A.md|A]]'),
  });
  writeFileSync(join(root, 'sys', 'graph.json'), graph([
    { from: 'A', to: 'B', reason: 'A' },
    { from: 'B', to: 'C', reason: 'B' },
    { from: 'C', to: 'A', reason: 'C' },
  ]));
  const { code, text } = capture(() => check(root));
  assert.equal(code, 1);
  assert.match(text, /无环/);
  rmSync(root, { recursive: true, force: true });
});

test('ledger next: 按层序跳过已学', () => {
  const root = kb({
    One: note('_（暂无）_'),
    Two: note('- [[kb/knowledge/One.md|One]] —— One'),
  });
  writeFileSync(join(root, 'sys', 'layers.json'), JSON.stringify({ '用途': 't', depth: { One: 0, Two: 1 }, layers: [['One'], ['Two']], groups: [] }));
  writeFileSync(join(root, 'sys', 'ledger.jsonl'), [
    JSON.stringify({ kind: 'header', '用途': 't' }),
    JSON.stringify({ '知识点': 'One', '是否学习过': true, '做对': 1, '总共出过': 1, '熟练程度': 0.75, '最后复习日期': '2026-11-01' }),
    JSON.stringify({ '知识点': 'Two', '是否学习过': false, '做对': 0, '总共出过': 0, '熟练程度': null, '最后复习日期': null }),
  ].join('\n') + '\n');
  const { code, text } = capture(() => cmdNext(root, null, 5));
  assert.equal(code, 0, text);
  assert.match(text, /Two/);
  assert.doesNotMatch(text, /· One/);
  rmSync(root, { recursive: true, force: true });
});

test('独立知识点进入第零层并可以开始学习', (t) => {
  const root = kb({ 导数: note('_（暂无）_') });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'sys', 'graph.json'), graph([]));
  writeFileSync(join(root, 'sys', 'ledger.jsonl'), '{"kind":"header"}\n{"知识点":"导数","是否学习过":false}\n');
  const checked = capture(() => check(root, { writeLayers: true }));
  assert.equal(checked.code, 0, checked.text);
  const result = capture(() => cmdNext(root, null, 1));
  assert.equal(result.code, 0, result.text);
  assert.match(result.text, /层 0 · 导数/);
});

test('review: mark 后同一批边不再进候选', () => {
  const root = kb({
    A: note('_（暂无）_', '- [[kb/knowledge/B.md|B]]'),
    B: note('- [[kb/knowledge/A.md|A]] —— A'),
  });
  writeFileSync(join(root, 'sys', 'graph.json'), graph([{ from: 'A', to: 'B', reason: 'A' }]));
  const first = capture(() => plan(root, ['plan', root, '--dry']));
  assert.match(first.text, /A → B/);
  const list = join(root, 'ok.txt');
  writeFileSync(list, 'A → B\n');
  assert.equal(capture(() => mark(root, ['mark', root, '--file', list])).code, 0);
  const g = JSON.parse(readFileSync(join(root, 'sys', 'graph.json'), 'utf8'));
  assert.ok(g.edges[0].reviewedAt && g.edges[0].fp);
  const again = capture(() => plan(root, ['plan', root, '--dry']));
  assert.doesNotMatch(again.text, /A → B/);
  rmSync(root, { recursive: true, force: true });
});
