# malo

**先学，后考。** malo 把你的讲义、知识点笔记和练习记录串起来，适用于 DeepSeek Harness、Codex 和 ChatGPT。

通用应试复习：**先按关系图把材料学一遍，再进入考试循环**。它解决的是「还没学完就做题，错因全变成『我不会』」。

## 安装

### DeepSeek Harness

```bash
dsh plugin --profile web add dsh-mastery-loop
```

### Codex 与 ChatGPT 桌面版

在装有 Codex CLI 的电脑上运行：

```bash
codex plugin marketplace add Noct2vis/dsh-mastery-loop --ref v0.5.3
codex plugin add malo@noct2vis-study
```

在新对话中选择 malo。第一次用可以说「用 malo-setup 为这个课程目录建库」，已有库可以说「用 malo-kbcheck 给这个课程库做只读体检」。需要显式选择时，在 Codex 的技能菜单选对应技能，在 ChatGPT 桌面版的插件菜单选 `@malo`。

### ChatGPT 网页版与团队工作区

工作区管理员可按[从 GitHub 导入插件](https://learn.chatgpt.com/docs/enterprise/plugin-management)的流程导入本仓库并启用 malo。获得访问权限后，在新对话中选 `@malo` 并上传课程材料或包含 `kb/` 与 `sys/` 的工作区压缩包。有 Node 和可写文件时，插件可以处理并交回更新的副本。只有对话和讲义时，可直接讲解、出题和批改，在聊天里交付本轮记录。

插件包可从 [GitHub Releases](https://github.com/Noct2vis/dsh-mastery-loop/releases) 下载。运行本地文件工具所需的 Node 版本见 `package.json`。

## 五个命令

| 命令 | 什么时候用 | 写盘吗 |
| --- | --- | --- |
| `/malo-setup` | 第一次建库 / 迁移 | 写（手动） |
| `/malo-kbcheck` | 「体检」「有没有新文件」 | **只读** |
| `/malo-intake` | 新讲义入库 | 写（要确认） |
| `/malo-study` | 「开始学习」「先把材料过一遍」 | 写账本 |
| `/malo-quiz` | 「开始做题」「批改」「考前 list」 | 写账本与错因 |

`/mastery-loop` 与 `/mastery-loop-setup` 仍可用，但只是重定向壳。

## 生命周期

```
/malo-setup（一次）
   → /malo-kbcheck ←→ /malo-intake
   → /malo-study
   → /malo-quiz
```

- **kbcheck**：跑结构 / 图 / 扫库，列出新增·修改·删除文件；版本落后就停。
- **intake**：读新文件 → 新点 / 改点 → 定前置边 → 补账本行 → 重聚合 MOC。
- **study**：按图分层，**一份讲义只解析一次**；每点 1 题（含思维链），错则回读 `讲义出处` 再 1 题；两题全错进「不熟清单」。不判达标。
- **quiz**：出题 → 批改（先判思维链）→ **批改+写回一个动作** → 判达标 → 考前 list。

另有两个只读/派生工具：`sys/layers.json`（分层，`graph.mjs check --layers --write`）给 study 定顺序；`sys/graph.html`（`render-graph.mjs`）把先修图渲染成可缩放的分层图。图重审用 `review.mjs plan`，契约见 `templates.md` §十三。

打开 `sys/graph.html` 即可离线看图。左侧课程目录可同时勾选多门课，「全部课程」可一次全选或清空。跨课程的知识点只出现一次。每次改变筛选，剩余节点会在各层内靠拢，空层收起，视口随之调整。每个筛选范围分别记住拖动过的位置。

可按名称或别名搜索。密集的大图会从直接后置最多的基础概念开始，点「全览」可看当前范围的整张图。选中知识点后，页边笔记会显示答题统计、摘要和 Obsidian 链接，点击前置或后置名称可沿图继续阅读。

在「筛选与外观」里选择「掌握度」，可按生成时的复习账本着色。勾选「按直接后置数调整大小」可找出被多处依赖的点。「关系与布局」可指定追踪的方向和跳数。

底部的「拓扑播放」从无前置的知识点开始，按层逐点展开并定位到当前笔记。每条箭头都从上方的前置指向下方的后置，虚线表示任选前置。筛选课程、讲次或标签后，只播放范围内的点，保持它们在全图中的相对顺序。同层节点可以左右拖动，浏览器会记住横向位置。「还原拖动过的节点」恢复初始布局。SVG 和 PNG 导出当前可见范围，保留箭头与高亮。

生成命令为 `node <shared>/scripts/render-graph.mjs <工作区根>`。账本可省略。可用 `--out <文件>` 改变 HTML 输出位置，用 `--vault <Obsidian 库名>` 指定跳转所用的库名（默认取工作区目录名）。

## 熟练度：不是简单正确率

```
熟练度 = (做对 + 0.5) / (总共出过 + 1)      # Jeffreys
```

- 4/4 = 90.0%，3/4 = 70.0%，1/1 = 75.0%；
- 达标 = 熟练度 ≥ 目标（默认 0.9）；
- **没有「总共出过 ≥ 5」的硬阈值**，样本惩罚长在公式里。

## 错误原因：结构化，才能跨轮复用

每条错因是一个 JSON 记录，键是 `(谓词, 涉及集合, 方面)`，原文只用于展示：

```json
{"kind":"error","知识点":"梯度","谓词":"confuse","涉及":["学习率"],"方面":"方向",
 "错误原因":"Confuse the gradient with the step size.","中文":"把梯度当成步长。",
 "日期":["2026-11-08"]}
```

谓词 8 个 + `other`：`confuse / overgeneralize / misorder / omit / invert / misapply / miscompute / notation`。

- 跨点混淆**只写一条**，`涉及` 指向另一篇；两个点都能看到，统计只算一次；
- 新增前先列候选（`errors.mjs query`），没选中再走结构键，仍没有才新增；
- 写法借用 **ASD-STE100** 的原则（一句一个偏移、≤20 词、动词开头），**不声称合规**。

## 闸门

六个动作可在 `sys/config.json` 里配 `每次 / 仅首轮 / 从不`：入库、study 开局、study 单点、出题、批改写回、达标后继续。另有一个 `覆盖率阈值`（默认 0.3）：quiz 前若范围内未学率超过它，**警告并放行**。

## 从 0.2.0 升级

1. 安装 0.3.0；
2. 跑 `/malo-kbcheck`，它会说「库版本 0.2.0 < 技能版本 0.3.0」；
3. 按 `CHANGELOG.md` 的 `### 迁移（0.2.0 → 0.3.0）` 执行：config 补闸门/阈值，`errors.jsonl` 补谓词/涉及/方面（agent 判断），`scan --update-state`；
4. 再跑一次 `/malo-kbcheck`，结构 / 图应全过。

`kb/` 布局与 451 篇笔记不需要动。

## License

MIT
