#!/usr/bin/env node
// 同一个开发副本生成 DSH 与 OpenAI 的发布快照。
//
// 为什么是「同步」而不是直接发布 .dsh/skills：
//   · `.dsh/skills/` 是**开发副本** —— DSH 会扫它，所以本地改完立刻能加载验证
//   · DSH 从 skills/ 读调用权限；OpenAI 从 plugins/malo/skills/ 的 agents/openai.yaml 读。
// 单一事实来源 = `.dsh/skills/`；跑本脚本即为「出包」。
//
// 用法：npm run sync

import { cpSync, rmSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(here, '..');
const repoRoot = resolve(pkgRoot, '..', '..');

const SRC = join(repoRoot, '.dsh', 'skills');
const DST = join(pkgRoot, 'skills');
const portable = join(pkgRoot, 'plugins', 'malo', 'skills');

const SKILLS = ['malo-kbcheck', 'malo-intake', 'malo-study', 'malo-quiz', 'malo-setup'];
// 旧名重定向壳：只响应手动输入，不进 catalog。
const ALIASES = ['mastery-loop', 'mastery-loop-setup'];
// 共享契约与脚本：不是 skill，但必须随包发布，供各 skill 用 ../_shared/ 引用。
const ASSETS = ['_shared'];

if (!existsSync(SRC)) {
  console.error('❌ 找不到开发副本：' + SRC);
  process.exit(1);
}

// 整目录重建，避免删掉的东西留在包里
rmSync(DST, { recursive: true, force: true });

let copied = 0;
for (const name of [...ASSETS, ...SKILLS, ...ALIASES]) {
  const from = join(SRC, name);
  if (!existsSync(from)) {
    console.error(`❌ 开发副本里没有 ${name} —— 先把它建出来`);
    process.exit(1);
  }
  cpSync(from, join(DST, name), { recursive: true });
  copied++;
}

rmSync(portable, { recursive: true, force: true });
cpSync(DST, portable, { recursive: true });
for (const name of ['malo-setup', ...ALIASES]) {
  const entry = join(portable, name, 'SKILL.md');
  const markdown = readFileSync(entry, 'utf8');
  // OpenAI 的显式调用策略已随 agents/openai.yaml 一起复制。
  const portableMarkdown = markdown.replace(/^---\r?\n[\s\S]*?\r?\n---(?=\r?\n)/, header =>
    header.replace(/^(?:disable-model-invocation|user-invocable): true\r?\n/gm, '')
  );
  writeFileSync(entry, portableMarkdown);
}

console.log(`✅ 同步完成：${SKILLS.length} 个 skill + ${ALIASES.length} 个重定向 + ${ASSETS.length} 个共享目录 → ${DST}、${portable}`);
for (const name of [...ASSETS, ...SKILLS, ...ALIASES]) {
  const files = [];
  const walk = (dir, prefix = '') => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) walk(join(dir, e.name), rel);
      else files.push(rel);
    }
  };
  walk(join(DST, name));
  console.log(`   ${name}/  (${files.length} 文件)`);
  for (const f of files) console.log(`      ${f}`);
}

console.log('\n下一步：npm pack --dry-run 看清单，再 npm publish');
