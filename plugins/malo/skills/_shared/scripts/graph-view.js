// 由 render-graph.mjs 内联。所有状态只属于本页或当前浏览器。
(() => {
  const D = window.__GRAPH_DATA__;
  const $ = id => document.getElementById(id);
  const NS = 'http://www.w3.org/2000/svg';
  function element(tag, attrs = {}) {
    const node = document.createElementNS(NS, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
  }
  const stage = $('stage'), scene = $('scene'), mini = $('mini');
  const nodes = new Map(D.nodes.map(n => [n.id, n]));
  const paths = [], cards = new Map(), dots = new Map();
  const defs = element('defs');
  const arrow = element('marker', { id: 'prerequisiteArrow', viewBox: '0 0 10 8', refX: 10, refY: 4,
    markerWidth: 9, markerHeight: 8, markerUnits: 'userSpaceOnUse', orient: 'auto' });
  arrow.append(element('path', { d: 'M0 0 L10 4 L0 8 Z', fill: 'context-stroke' }));
  defs.append(arrow);
  const edges = element('g'), points = element('g');
  scene.append(defs, edges, points);
  const previous = new Map(), next = new Map();
  const moved = new Map();
  for (const n of D.nodes) {
    previous.set(n.id, new Set());
    next.set(n.id, new Set());
  }
  const fullLayoutKey = 'malo:graph:layout:1:' + D.layoutKey;
  let storageKey;
  function loadLayout(key) {
    if (storageKey === key) return;
    storageKey = key;
    moved.clear();
    try {
      for (const [id, saved] of JSON.parse(localStorage.getItem(key) || '[]')) {
        // 旧版全图保存 [x, y]。只沿用横向偏好。
        const x = Array.isArray(saved) ? saved[0] : saved;
        if (nodes.has(id) && Number.isFinite(x)) moved.set(id, x);
      }
    } catch { /* 本地存储不可用时，仍可在本页调整。 */ }
  }
  function persist() {
    try {
      if (moved.size) localStorage.setItem(storageKey, JSON.stringify([...moved]));
      else localStorage.removeItem(storageKey);
    } catch { $('status').textContent = '浏览器无法保存布局，本次调整在当前页有效。'; }
  }

  function link(s, t, title, isOr) {
    if (!nodes.has(s) || !nodes.has(t)) return;
    previous.get(t).add(s);
    next.get(s).add(t);
    const path = element('path', { class: isOr ? 'edge or' : 'edge', 'marker-end': 'url(#prerequisiteArrow)' });
    path.append(element('title'));
    path.firstChild.textContent = title;
    edges.append(path);
    paths.push({ s, t, path });
  }
  for (const e of D.edges) link(e.s, e.t, e.s + ' → ' + e.t + '\n' + e.reason, false);
  for (const g of D.groups) {
    for (const s of g.of) link(s, g.t, '任一前置：' + g.of.join(' 或 ') + ' → ' + g.t + '\n' + g.reason, true);
  }

  const unclassified = '未分类';
  const categories = n => n.cls.length ? n.cls.map(p => [p[0] || unclassified, p[1] || unclassified]) : [[unclassified, unclassified]];
  const pairs = new Map(D.nodes.map(n => [n.id, categories(n)]));
  const sort = new Intl.Collator('zh-CN', { numeric: true }).compare;
  const levels = D.levels;
  const courses = [...new Set([...pairs.values()].flat().map(p => p[0]))];
  const rank = new Map(D.courseOrder.map((v, i) => [v, i]));
  courses.sort((a, b) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity) || sort(a, b));
  const lectures = [...new Set([...pairs.values()].flat().map(p => p[1]))].sort(sort);
  let steps = [];
  const tags = [...new Set(D.nodes.flatMap(n => n.tags))].sort(sort);
  const courseFilter = new Set(courses), lectureFilter = new Set(lectures);
  const courseChecks = new Map();
  const visible = new Set();
  let selected = null, timer = null;
  const timeline = $('timeline');
  $('hops').max = Math.max(1, nodes.size - 1);
  function buildLectureList() {
    const heading = document.createElement('strong');
    heading.textContent = levels[1] || '讲次';
    $('checks').append(heading);
    for (const value of lectures) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = true;
      input.value = value;
      input.onchange = () => {
        if (input.checked) lectureFilter.add(value); else lectureFilter.delete(value);
        updateScope();
      };
      label.append(input, ' ' + value);
      $('checks').append(label);
    }
  }
  buildLectureList();
  for (const course of [null, ...courses]) {
    const label = document.createElement('label'), check = document.createElement('input');
    label.className = 'course';
    check.type = 'checkbox';
    check.disabled = !courses.length;
    const name = document.createElement('span'), count = document.createElement('span');
    name.textContent = course ?? '全部课程';
    count.textContent = course === null ? nodes.size : D.nodes.filter(n => pairs.get(n.id).some(p => p[0] === course)).length;
    count.setAttribute('aria-hidden', 'true');
    label.append(check, name, count);
    courseChecks.set(course, check);
    $('courseIndex').append(label);
    check.onchange = () => {
      for (const c of course === null ? courses : [course]) {
        if (check.checked) courseFilter.add(c); else courseFilter.delete(c);
      }
      updateScope();
    };
  }
  for (const tag of tags) {
    $('tagFilter').add(new Option(tag, tag));
    $('tagAxis').add(new Option(tag, tag));
  }

  const grades = new Map([['无账本记录', '#ffffff'], ['尚未做题', '#f5f5f5'], ['低于 50%', '#000000'],
    ['50% 至不足 90%', '#757575'], ['90% 及以上', '#e0e0e0']]);
  function grade(n) {
    if (!n.mastery) return '无账本记录';
    const p = n.mastery.score;
    if (p === null) return '尚未做题';
    if (p < .5) return '低于 50%';
    return p < .9 ? '50% 至不足 90%' : '90% 及以上';
  }
  function stats(n) {
    const m = n.mastery;
    if (!m) return '无账本记录';
    return '做对 ' + m.right + ' / ' + m.total + (m.score === null ? ' · 尚未做题' : ' · 熟练程度 ' + +(100 * m.score).toFixed(1) + '%');
  }
  const colorSets = {
    cat0: new Map(courses.map((v, i) => [v, D.palette[i % D.palette.length]])),
    cat1: new Map(lectures.map((v, i) => [v, D.palette[i % D.palette.length]])),
    mastery: grades,
  };
  function paint() {
    const mode = $('colorMode').value, tag = $('tagAxis').value;
    $('tagAxis').hidden = mode !== 'tag';
    const colors = colorSets[mode] || new Map([['含所选标签', '#000000'], ['其他', '#e0e0e0']]);
    for (const n of D.nodes) {
      let key;
      if (mode === 'mastery') key = grade(n);
      else if (mode === 'tag') key = n.tags.includes(tag) ? '含所选标签' : '其他';
      else key = pairs.get(n.id)[0][mode === 'cat0' ? 0 : 1];
      const fill = colors.get(key), { rect, band, text, caption } = cards.get(n.id);
      const solid = mode === 'mastery' || mode === 'tag';
      rect.setAttribute('fill', solid ? fill : '#ffffff');
      band.setAttribute('fill', fill);
      const ink = solid && (fill === '#000000' || fill === '#757575') ? '#ffffff' : '#000000';
      text.setAttribute('fill', ink);
      caption.setAttribute('fill', ink);
      const context = mode === 'mastery' ? grade(n) : mode === 'tag' ? key : pairs.get(n.id)[0][mode === 'cat1' ? 1 : 0];
      caption.textContent = shorten(context, '10px Arial, "Microsoft YaHei", sans-serif', D.w - 25);
      dots.get(n.id).setAttribute('fill', fill);
    }
    $('legendBody').replaceChildren();
    for (const [label, color] of colors) {
      const row = document.createElement('div'), dot = document.createElement('span');
      row.className = 'item';
      dot.className = 'dot';
      dot.style.backgroundColor = color;
      row.append(dot, label);
      $('legendBody').append(row);
    }
  }
  const measure = document.createElement('canvas').getContext('2d');
  function shorten(value, font, width) {
    measure.font = font;
    const chars = Array.from(value);
    if (measure.measureText(value).width <= width) return value;
    while (chars.length && measure.measureText(chars.join('') + '…').width > width) chars.pop();
    return chars.join('') + '…';
  }
  for (const n of D.nodes) {
    const group = element('g', { class: 'node', tabindex: 0, role: 'button', 'aria-label': n.id });
    const rect = element('rect', { class: 'paper' }), band = element('rect', { class: 'band', width: 4 });
    const text = element('text', { class: 'pointName', y: 11 }), caption = element('text', { class: 'pointClass', y: -6 });
    text.textContent = shorten(n.id, '15px Georgia, "Times New Roman", SimSun, serif', D.w - 25);
    const title = element('title');
    title.textContent = [n.id, n.alias, ...n.cls.map(p => p.join(' / ')), n.one, stats(n)].filter(Boolean).join('\n');
    group.append(rect, band, caption, text, title);
    points.append(group);
    cards.set(n.id, { group, rect, band, caption, text });
    group.onkeydown = event => {
      if (!['Enter', ' '].includes(event.key)) return;
      event.preventDefault();
      select(selected === n.id ? null : n.id);
    };
    const dot = element('circle', { cx: n.x, cy: n.y });
    mini.append(dot);
    dots.set(n.id, dot);
  }
  const viewport = element('rect', { fill: '#000000', 'fill-opacity': .06, stroke: '#000000', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke' });
  mini.append(viewport);
  function place(n) {
    cards.get(n.id).group.setAttribute('transform', 'translate(' + n.x + ' ' + n.y + ')');
    dots.get(n.id).setAttribute('cx', n.x);
    dots.get(n.id).setAttribute('cy', n.y);
  }
  function position(n) {
    const { rect, band, caption, text } = cards.get(n.id);
    const factor = $('weight').checked ? Math.min(1.65, 1 + Math.log2(1 + next.get(n.id).size) * .13) : 1;
    // 同层相邻节点仍留出间隔，权重主要通过高度区分。
    n.height = D.h * factor;
    n.width = Math.min(D.col - 12, D.w * factor);
    rect.setAttribute('x', -n.width / 2); rect.setAttribute('y', -n.height / 2);
    rect.setAttribute('width', n.width); rect.setAttribute('height', n.height);
    band.setAttribute('x', -n.width / 2); band.setAttribute('y', -n.height / 2); band.setAttribute('height', n.height);
    caption.setAttribute('x', -n.width / 2 + 12); text.setAttribute('x', -n.width / 2 + 12);
    place(n);
  }
  function drawEdge(e) {
    const a = nodes.get(e.s), b = nodes.get(e.t);
    const y1 = a.y + a.height / 2, y2 = b.y - b.height / 2 - 1;
    const mid = (y1 + y2) / 2;
    e.path.setAttribute('d', 'M ' + a.x + ' ' + y1 + ' C ' + a.x + ' ' + mid + ' ' + b.x + ' ' + mid + ' ' + b.x + ' ' + y2);
  }
  function bounds(ids) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const id of ids) {
      const n = nodes.get(id);
      x0 = Math.min(x0, n.x - n.width/2); x1 = Math.max(x1, n.x + n.width/2);
      y0 = Math.min(y0, n.y - n.height/2); y1 = Math.max(y1, n.y + n.height/2);
    }
    if (!Number.isFinite(x0)) return { x: -100, y: -50, w: 200, h: 100 };
    return { x: x0 - 24, y: y0 - 24, w: x1 - x0 + 48, h: y1 - y0 + 48 };
  }
  function miniBounds() {
    const b = bounds(steps.map(n => n.id));
    mini.setAttribute('viewBox', [b.x,b.y,b.w,b.h].join(' '));
    for (const dot of dots.values()) dot.setAttribute('r', Math.max(6, b.w / 250, b.h / 160));
  }
  function geometry() {
    for (const n of D.nodes) position(n);
    paths.forEach(drawEdge);
    miniBounds();
  }
  let tx = 0, ty = 0, zoom = 1;
  let finishTransition = null;
  function settleLayout() {
    if (finishTransition) finishTransition();
  }
  function camera() {
    $('zoomLevel').textContent = Math.round(zoom * 100) + '%';
    scene.setAttribute('transform', 'translate(' + tx + ' ' + ty + ') scale(' + zoom + ')');
    viewport.setAttribute('x', -tx / zoom);
    viewport.setAttribute('y', -ty / zoom);
    viewport.setAttribute('width', stage.clientWidth / zoom);
    viewport.setAttribute('height', stage.clientHeight / zoom);
  }
  function center(x, y) {
    tx = stage.clientWidth / 2 - x * zoom;
    ty = stage.clientHeight / 2 - y * zoom;
    camera();
  }
  function fit() {
    const b = bounds(visible);
    zoom = Math.min(1.4, .94 * stage.clientWidth / b.w, .94 * stage.clientHeight / b.h) || 1;
    center(b.x + b.w / 2, b.y + b.h / 2);
  }
  function reflow(oldVisible, animate) {
    const rows = new Map();
    for (const n of steps) {
      if (!rows.has(n.depth)) rows.set(n.depth, []);
      rows.get(n.depth).push(n);
    }
    const startView = { tx, ty, zoom };
    const moving = [];
    // 收起时可在两套有序层之间平滑过渡。展开时先落到正确层，避免新出现的边短暂倒指。
    const shrinking = steps.every(n => oldVisible.has(n.id));
    let rowIndex = 0;
    for (const row of rows.values()) {
      row.forEach((n, i) => {
        const x = moved.get(n.id) ?? (i - (row.length - 1) / 2) * D.col;
        const y = rowIndex * D.row;
        const fromX = oldVisible.has(n.id) ? n.x : x;
        const fromY = shrinking ? n.y : y;
        if (fromX !== x || fromY !== y) moving.push({ n, fromX, fromY, x, y });
        n.x = x;
        n.y = y;
        place(n);
      });
      rowIndex++;
    }
    const scopeIds = new Set(steps.map(n => n.id));
    const connections = paths.filter(e => scopeIds.has(e.s) && scopeIds.has(e.t));
    connections.forEach(drawEdge);
    miniBounds();
    fit();
    if (!animate || !steps.length || matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const endView = { tx, ty, zoom };
    function draw(t) {
      for (const { n, fromX, fromY, x, y } of moving) {
        n.x = fromX + (x - fromX) * t;
        n.y = fromY + (y - fromY) * t;
        place(n);
      }
      if (moving.length) connections.forEach(drawEdge);
      tx = startView.tx + (endView.tx - startView.tx) * t;
      ty = startView.ty + (endView.ty - startView.ty) * t;
      zoom = startView.zoom + (endView.zoom - startView.zoom) * t;
      camera();
    }
    let frame;
    const start = performance.now();
    function tick(now) {
      const t = Math.min(1, (now - start) / 240);
      draw(1 - (1 - t) ** 3);
      if (t < 1) frame = requestAnimationFrame(tick);
      else finishTransition = null;
    }
    finishTransition = () => {
      cancelAnimationFrame(frame);
      draw(1);
      finishTransition = null;
    };
    draw(0);
    frame = requestAnimationFrame(tick);
  }
  document.addEventListener('pointerdown', settleLayout, true);
  document.addEventListener('keydown', settleLayout, true);
  function zoomAtCenter(factor) {
    const x = (stage.clientWidth / 2 - tx) / zoom, y = (stage.clientHeight / 2 - ty) / zoom;
    zoom = Math.min(5, Math.max(.002, zoom * factor));
    center(x, y);
  }
  $('zoomIn').onclick = () => zoomAtCenter(1.4);
  $('zoomOut').onclick = () => zoomAtCenter(1 / 1.4);
  mini.onclick = e => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(mini.getScreenCTM().inverse());
    center(p.x, p.y);
  };
  stage.addEventListener('wheel', e => {
    e.preventDefault();
    settleLayout();
    const r = stage.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const k = Math.max(.002, Math.min(5, zoom * Math.exp(-e.deltaY * .0015)));
    tx = x - (x-tx) * k / zoom; ty = y - (y-ty) * k / zoom;
    zoom = k;
    camera();
  }, { passive: false });
  function focus() {
    const keep = new Set(selected ? [selected] : []), lit = new Set();
    const hops = Math.min(nodes.size, Math.max(1, Math.floor(Number($('hops').value) || 1)));
    function walk(adj, reverse) {
      const seen = new Set([selected]);
      let frontier = [selected];
      for (let i = 0; i < hops && frontier.length; i++) {
        const following = [];
        for (const id of frontier) {
          for (const other of adj.get(id)) {
            if (!visible.has(other)) continue;
            lit.add(JSON.stringify(reverse ? [other, id] : [id, other]));
            keep.add(other);
            if (!seen.has(other)) { seen.add(other); following.push(other); }
          }
        }
        frontier = following;
      }
    }
    if (selected && $('direction').value !== 'down') walk(previous, true);
    if (selected && $('direction').value !== 'up') walk(next, false);
    for (const [id, card] of cards) {
      card.group.classList.toggle('dim', !!selected && !keep.has(id));
      card.group.classList.toggle('sel', id === selected);
      card.group.setAttribute('aria-pressed', String(id === selected));
    }
    for (const { s, t, path } of paths) {
      const highlight = lit.has(JSON.stringify([s, t]));
      path.classList.toggle('hl', highlight);
      path.classList.toggle('dim', !!selected && !highlight);
    }
  }
  function relatedNotes(id) {
    $('related').replaceChildren();
    for (const [label, adj] of [['直接前置', previous], ['直接后置', next]]) {
      const ids = [...adj.get(id)].filter(other => visible.has(other)).sort(sort);
      if (!ids.length) continue;
      const section = document.createElement('details'), title = document.createElement('summary');
      section.open = true;
      title.textContent = label + ' · ' + ids.length;
      section.append(title);
      for (const other of ids) {
        const button = document.createElement('button');
        button.textContent = other;
        button.onclick = () => locate(nodes.get(other));
        section.append(button);
      }
      $('related').append(section);
    }
  }
  function locate(n) {
    select(n.id);
    zoom = Math.max(zoom, 1);
    center(n.x, n.y);
  }
  function select(id) {
    selected = id;
    $('detail').hidden = !id;
    if (id) {
      const n = nodes.get(id);
      $('nodeName').textContent = id;
      $('nodeClass').textContent = n.cls.map(p => p.join(' / ')).join(' · ');
      $('nodeSummary').replaceChildren();
      const inline = n.one.replace(/\\\((.*?)\\\)/g, '$1');
      for (const [i, part] of inline.split(/\*\*(.+?)\*\*/g).entries()) {
        if (i % 2) {
          const strong = document.createElement('strong');
          strong.textContent = part;
          $('nodeSummary').append(strong);
        } else $('nodeSummary').append(part);
      }
      $('nodeStats').textContent = stats(n) + ' · 直接后置 ' + next.get(id).size + ' 个';
      const a = $('openNote');
      a.hidden = !n.file;
      if (n.file) a.href = 'obsidian://open?vault=' + encodeURIComponent(D.vault) + '&file=' + encodeURIComponent(n.file);
      else a.removeAttribute('href');
      relatedNotes(id);
      $('detail').scrollTop = 0;
    }
    focus();
  }
  function updateScope(animate = true) {
    settleLayout();
    stop();
    const oldVisible = new Set(visible);
    const tag = $('tagFilter').value;
    // 生成器按拓扑层输出节点。筛选只取该序列的子序列，不重新排列节点。
    steps = D.nodes.filter(n => (!tag || n.tags.includes(tag)) &&
      pairs.get(n.id).some(([course, lecture]) => courseFilter.has(course) && lectureFilter.has(lecture)));
    timeline.max = steps.length;
    timeline.value = steps.length;
    timeline.disabled = $('play').disabled = !steps.length;
    const scopeKey = steps.length === nodes.size ? fullLayoutKey : fullLayoutKey + ':scope:' + JSON.stringify([
      courses.filter(c => courseFilter.has(c)), lectureFilter.size === lectures.length ? null : lectures.filter(l => lectureFilter.has(l)), tag,
    ]);
    loadLayout(scopeKey);
    for (const [course, check] of courseChecks) {
      check.checked = course === null ? courses.length > 0 && courseFilter.size === courses.length : courseFilter.has(course);
      check.indeterminate = course === null && courseFilter.size > 0 && courseFilter.size < courses.length;
    }
    if (selected !== null) select(null);
    refresh();
    reflow(oldVisible, animate);
  }
  function refresh() {
    visible.clear();
    const step = Number(timeline.value);
    for (let i = 0; i < step; i++) visible.add(steps[i].id);
    for (const n of D.nodes) {
      const show = visible.has(n.id);
      cards.get(n.id).group.classList.toggle('hidden', !show);
      dots.get(n.id).classList.toggle('hidden', !show);
    }
    for (const e of paths) e.path.classList.toggle('hidden', !visible.has(e.s) || !visible.has(e.t));
    if (selected && !visible.has(selected)) select(null);
    else {
      focus();
      if (selected) relatedNotes(selected);
    }
    $('count').textContent = visible.size + ' / ' + nodes.size + ' 个知识点';
    const scope = courseFilter.size === courses.length ? '全库' : courseFilter.size === 1 ? [...courseFilter][0] : '已选 ' + courseFilter.size + ' 门课';
    $('scope').textContent = scope + ' · 上方为前置，虚线为任选';
    const current = steps[step - 1];
    $('timelineLabel').textContent = current ? step + ' / ' + steps.length + ' · 第 ' + (current.depth + 1) + ' 层 · ' + current.id : '0 / ' + steps.length + ' · 起点';
    timeline.setAttribute('aria-valuetext', $('timelineLabel').textContent);
    $('empty').hidden = visible.size > 0;
    $('empty').textContent = !nodes.size ? '图中还没有知识点' : (steps.length ? '拓扑起点 · 向右拖动以显示知识点' : '当前筛选没有匹配的知识点');
    $('svgExport').disabled = $('pngExport').disabled = !visible.size;
  }
  function filterAll(on) {
    courseFilter.clear(); lectureFilter.clear();
    if (on) {
      courses.forEach(v => courseFilter.add(v));
      lectures.forEach(v => lectureFilter.add(v));
    }
    for (const cb of $('checks').querySelectorAll('input')) cb.checked = on;
    $('tagFilter').value = '';
    updateScope();
  }
  function stop() {
    clearInterval(timer);
    timer = null;
    $('play').textContent = '播放';
  }
  function showStep(step) {
    settleLayout();
    timeline.value = step;
    refresh();
    const n = steps[step - 1];
    if (n) locate(n);
  }
  $('play').onclick = () => {
    if (timer !== null) { stop(); return; }
    const current = Number(timeline.value);
    showStep(current >= steps.length ? 1 : current + 1);
    if (Number(timeline.value) === steps.length) return;
    $('play').textContent = '暂停';
    timer = setInterval(() => {
      showStep(Number(timeline.value) + 1);
      if (Number(timeline.value) >= steps.length) stop();
    }, 900);
  };
  timeline.oninput = () => { stop(); showStep(Number(timeline.value)); };
  $('all').onclick = () => filterAll(true);
  $('none').onclick = () => filterAll(false);
  $('tagFilter').onchange = () => updateScope();
  $('closeDetail').onclick = () => select(null);
  $('direction').onchange = focus;
  $('hops').oninput = focus;
  $('hops').onchange = () => {
    $('hops').value = Math.min(Number($('hops').max), Math.max(1, Math.floor(Number($('hops').value) || 1)));
    focus();
  };
  $('colorMode').onchange = paint;
  $('tagAxis').onchange = paint;
  $('weight').onchange = geometry;
  $('fit').onclick = () => { select(null); fit(); };
  $('resetLayout').onclick = () => {
    settleLayout();
    moved.clear();
    persist();
    reflow(visible, false);
  };
  function search(jump) {
    const q = $('search').value.trim().toLowerCase();
    let first = null;
    for (const n of D.nodes) {
      const hit = !!q && [n.id, n.alias].some(value => String(value || '').toLowerCase().includes(q));
      cards.get(n.id).group.classList.toggle('hit', hit);
      if (hit && visible.has(n.id) && !first) first = n;
    }
    if (!jump || !q) return;
    if (first) {
      if (narrow.matches) panel(false);
      locate(first);
      $('status').textContent = '';
    } else $('status').textContent = '当前视图没有匹配的知识点。';
  }
  $('search').oninput = () => { $('status').textContent = ''; search(false); };
  $('search').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) search(true); };

  let drag = null;
  stage.onpointerdown = e => {
    if (drag || e.button !== 0) return;
    const card = e.target.closest('.node');
    const n = card && nodes.get(card.getAttribute('aria-label'));
    drag = { pointer: e.pointerId, n, x: e.clientX, y: e.clientY, ox: n ? n.x : tx, oy: n ? n.y : ty, active: false };
    stage.setPointerCapture(e.pointerId);
  };
  stage.onpointermove = e => {
    if (!drag || drag.pointer !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.active && Math.hypot(dx, dy) < 4) return;
    drag.active = true;
    stage.classList.add('dragging');
    const n = drag.n;
    if (n) {
      n.x = drag.ox + dx / zoom;
      position(n);
      for (const path of paths) if (path.s === n.id || path.t === n.id) drawEdge(path);
    } else {
      tx = drag.ox + dx; ty = drag.oy + dy;
      camera();
    }
  };
  function finishDrag(e) {
    if (!drag || drag.pointer !== e.pointerId) return;
    const { n, active } = drag;
    if (active && n) {
      moved.set(n.id, n.x);
      persist();
      miniBounds();
    } else if (!active && e.type === 'pointerup') select(n && n.id !== selected ? n.id : null);
    drag = null;
    stage.classList.remove('dragging');
  }
  stage.onpointerup = stage.onpointercancel = stage.onlostpointercapture = finishDrag;
  document.addEventListener('keydown', e => { if (e.key === 'Escape') select(null); });

  function staticGraph(format) {
    settleLayout();
    const b = bounds(visible);
    const scale = format === 'png' ? Math.min(2, 8192 / Math.max(b.w, b.h), Math.sqrt(16000000 / (b.w * b.h))) : 1;
    const width = Math.max(1, Math.round(b.w * scale)), height = Math.max(1, Math.round(b.h * scale));
    const root = element('svg', { viewBox: [b.x,b.y,b.w,b.h].join(' '), width, height });
    const title = element('title'), style = element('style');
    title.textContent = '知识先修图 · ' + visible.size + ' 个知识点';
    style.textContent = $('graphStyle').textContent;
    root.append(title, style, element('rect', { x: b.x, y: b.y, width: b.w, height: b.h, fill: '#ffffff' }));
    const drawing = scene.cloneNode(true);
    drawing.removeAttribute('transform');
    drawing.removeAttribute('id');
    drawing.querySelectorAll('.hidden').forEach(e => e.remove());
    root.append(drawing);
    return { width, height, blob: new Blob([new XMLSerializer().serializeToString(root)], { type: 'image/svg+xml;charset=utf-8' }) };
  }
  function download(blob, suffix) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '知识先修图.' + suffix;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  async function exportImage(format) {
    if (!visible.size) return;
    try {
      const { width, height, blob } = staticGraph(format);
      if (format === 'svg') { download(blob, format); return; }
      const url = URL.createObjectURL(blob);
      try {
        const image = new Image();
        image.src = url;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!png) throw new Error('浏览器无法生成图片');
        download(png, format);
      } finally { URL.revokeObjectURL(url); }
    } catch (err) { $('status').textContent = '导出失败：' + err.message; }
  }
  $('svgExport').onclick = () => exportImage('svg');
  $('pngExport').onclick = () => exportImage('png');

  const narrow = matchMedia('(max-width:700px)');
  function panel(open) {
    $('main').classList.toggle('closed', !open);
    $('panelToggle').setAttribute('aria-expanded', String(open));
  }
  $('panelToggle').onclick = () => panel($('main').classList.contains('closed'));
  narrow.addEventListener('change', () => panel(!narrow.matches));
  panel(!narrow.matches);
  $('meta').textContent = '生成于 ' + D.generatedAt + ' UTC · ' + D.edges.length + ' 条先修边 · ' + D.groups.length + ' 个任选组';
  geometry();
  paint();
  updateScope(false);
  if (zoom < .3 && D.nodes.length) {
    // 密集图从一处基础概念开始读。全览按钮始终可回到整图。
    const roots = D.nodes.filter(n => !previous.get(n.id).size);
    const first = roots.sort((a, b) => next.get(b.id).size - next.get(a.id).size || sort(a.id, b.id))[0];
    if (first) {
      if (!narrow.matches) select(first.id);
      zoom = narrow.matches ? .8 : .9;
      tx = stage.clientWidth / 2 - first.x * zoom;
      ty = stage.clientHeight * .23 - first.y * zoom;
      camera();
    }
  }
  new ResizeObserver(camera).observe(stage);
})();
