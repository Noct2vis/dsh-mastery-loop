#!/usr/bin/env node
// 分层图渲染器
//
// 用法：node render-graph.mjs <工作区根> [--out <文件>] [--vault <Obsidian 库名>]
//
// 读：sys/graph.json · sys/layers.json（先跑 graph.mjs check --layers --write）· kb/knowledge/*.md · sys/config.json · 可选 sys/ledger.jsonl
// 写：sys/graph.html（自包含，浏览器直接打开；零依赖、无构建步骤）
//
// 只读库，不回写任何笔记或图数据。

import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join, resolve, dirname, basename } from 'node:path';
import { parseArgs } from 'node:util';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { collectNotes, readNote, readJson, readJsonl, noteName } from './_lib.mjs';
import { proficiency } from './ledger.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const VIEW_JS = join(HERE, 'graph-view.js');

const PALETTE = ['#000000', '#757575', '#e0e0e0', '#1a1a1a', '#f5f5f5'];

function fail(msg) {
  console.log('❌ ' + msg);
  return 1;
}

function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    out: { type: 'string' }, vault: { type: 'string' },
  } });
  if (positionals.length > 1) return fail('只需传一个工作区根目录');
  const root = resolve(positionals[0] || '.');
  const out = values.out ? resolve(values.out) : join(root, 'sys', 'graph.html');

  if (!existsSync(root) || !statSync(root).isDirectory()) return fail(`工作区根不存在：${root}`);

  const gp = join(root, 'sys', 'graph.json');
  if (!existsSync(gp)) return fail(`没有图文件：${gp}`);
  let graph;
  try {
    graph = JSON.parse(readFileSync(gp, 'utf8'));
  } catch (err) {
    return fail(`graph.json 不是合法 JSON：${err.message}`);
  }

  const lp = join(root, 'sys', 'layers.json');
  let decks = null;
  if (existsSync(lp)) {
    try {
      decks = JSON.parse(readFileSync(lp, 'utf8'));
    } catch {
      decks = null;
    }
  }
  if (!decks || !decks.depth || !decks.layers) {
    return fail('没有 sys/layers.json —— 先跑：node graph.mjs check <工作区根> --layers --write');
  }
  try {
    if (statSync(lp).mtimeMs + 1000 < statSync(gp).mtimeMs) console.log('⚠️  layers.json 比 graph.json 旧 —— 建议重跑 check --layers --write');
  } catch {}

  const cfg = readJson(join(root, 'sys', 'config.json'));
  const cfgData = cfg && cfg.ok ? cfg.data : {};
  const notes = collectNotes(root);
  const edges = Array.isArray(graph.edges) ? graph.edges : [];
  const groups = Array.isArray(graph.groups) ? graph.groups : [];

  const byName = new Map();
  for (const [name, path] of notes) byName.set(name, readNote(root, name, path, cfgData));
  const ledger = readJsonl(join(root, 'sys', 'ledger.jsonl'));
  const stats = new Map();
  for (const row of ledger.rows || []) {
    if (!row?.知识点) continue;
    const name = String(row.知识点);
    stats.set(notes.has(name) ? name : noteName(name), {
      right: Number(row.做对 || 0), total: Number(row.总共出过 || 0), score: proficiency(row),
    });
  }

  const index = new Set([...Object.keys(decks.depth), ...notes.keys()]);
  const names = [...index].sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }));

  const preds = new Map(names.map((n) => [n, []]));
  const succs = new Map(names.map((n) => [n, []]));
  const addLink = (a, b) => {
    if (!index.has(a) || !index.has(b)) throw new Error(`先修关系缺少知识点：${a} → ${b}，请运行 graph.mjs check 检查图数据`);
    preds.get(b).push(a);
    succs.get(a).push(b);
  };
  for (const e of edges) addLink(noteName(e && e.from), noteName(e && e.to));
  for (const g of groups) {
    const to = noteName(g && g.to);
    for (const o of Array.isArray(g && g.of) ? g.of : []) addLink(noteName(o), to);
  }

  // 学习层允许 OR 组的任一选项解锁。图上的每条箭头（含每个 OR 选项）
  // 都要向下，因此每轮只放入所有入边已处理的节点。
  const remaining = new Map(names.map(n => [n, preds.get(n).length]));
  const order = [];
  let layer = names.filter(n => remaining.get(n) === 0);
  let placed = 0;
  while (layer.length) {
    order.push(layer);
    placed += layer.length;
    const following = [];
    for (const source of layer) {
      for (const target of succs.get(source)) {
        const count = remaining.get(target) - 1;
        remaining.set(target, count);
        if (count === 0) following.push(target);
      }
    }
    layer = following;
  }
  if (placed !== names.length) return fail('先修图存在有向环，无法生成拓扑播放顺序。请先运行 graph.mjs check 检查图数据。');
  const posOf = new Map();
  order.forEach((l) => l.forEach((n, i) => posOf.set(n, i)));
  for (let round = 0; round < 4; round++) {
    const down = round % 2 === 0;
    const seq = down ? order : [...order].reverse();
    for (const layer of seq) {
      const score = (n) => {
        const list = down ? preds.get(n) : succs.get(n);
        if (!list.length) return posOf.get(n) ?? 0;
        return list.reduce((s, p) => s + (posOf.get(p) ?? 0), 0) / list.length;
      };
      layer.sort((a, b) => score(a) - score(b));
      layer.forEach((n, i) => posOf.set(n, i));
    }
  }

  const ROW = 150;
  const COL = 200;
  const W = 168;
  const H = 40;
  const nodes = [];
  order.forEach((layer, d) => {
    layer.forEach((n, i) => {
      const x = (i - (layer.length - 1) / 2) * COL;
      const y = d * ROW;
      const rec = byName.get(n);
      nodes.push({
        id: n,
        x,
        y,
        depth: d,
        file: rec?.rel || null,
        mastery: stats.get(n) || null,
        cls: rec && Array.isArray(rec.分类) ? rec.分类 : [],
        tags: rec && rec.data && Array.isArray(rec.data['标签']) ? rec.data['标签'] : [],
        alias: rec && rec.data && Array.isArray(rec.data.aliases) ? rec.data.aliases[0] : '',
        one: rec && rec.一句话 ? rec.一句话 : '',
      });
    });
  });

  const data = {
    vault: values.vault || basename(root),
    layoutKey: createHash('sha256').update(root).digest('hex').slice(0, 24),
    courseOrder: (cfgData.分类?.类值?.[cfgData.分类?.层级?.[0]] || []).map(v => v?.值 || v),
    generatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    levels: (cfgData['分类'] && cfgData['分类']['层级']) || ['课程', '讲次'],
    nodes,
    edges: edges
      .map((e) => ({ s: noteName(e && e.from), t: noteName(e && e.to), reason: e && e.reason ? String(e.reason) : '' }))
      .filter((e) => index.has(e.s) && index.has(e.t)),
    groups: groups
      .map((g) => ({ t: noteName(g && g.to), of: (Array.isArray(g && g.of) ? g.of : []).map(noteName), reason: g && g.reason ? String(g.reason) : '' }))
      .filter((g) => index.has(g.t) && g.of.every((o) => index.has(o))),
    palette: PALETTE,
    row: ROW,
    col: COL,
    w: W,
    h: H,
  };

  const view = readFileSync(VIEW_JS, 'utf8');
  const template = readFileSync(join(HERE, 'graph-view.html'), 'utf8');
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  const html = template.replace(/<!-- GRAPH_(DATA|VIEW) -->/g, (_, part) => part === 'DATA' ? json : view);

  try {
    writeFileSync(out, html, 'utf8');
  } catch (err) {
    return fail(`写不了 ${out}：${err.message}`);
  }
  console.log(`✅ 已生成 ${out}`);
  console.log(`   节点 ${nodes.length} · 边 ${data.edges.length} · OR 组 ${data.groups.length} · 拓扑层 ${order.length}`);
  return 0;
}

try {
  process.exit(main());
} catch (err) {
  console.log('❌ render-graph.mjs 自身出错：' + (err && err.message ? err.message : String(err)));
  process.exit(1);
}
