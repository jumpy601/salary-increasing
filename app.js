(() => {
  'use strict';

  const STATUS = ['未開始', '已註冊', '篩選中', '已接案', '已提領'];
  const STORE_KEY = 'rs.state.v1';
  const PREP_KEY = 'rs.prep.v1';
  const AX_MAX = 200; // 時薪範圍圖的共同刻度（美元／小時）
  const CAT_ICON = { '易用性測試': '🖥️', '快速任務': '⚡', '軟體／App 測試': '🐞', '學術／AI 研究': '🎓', '深度訪談': '🎙️' };
  const DIFF_LABEL = ['', '很容易', '容易', '中等', '偏難', '很難'];
  const PASS_LABEL = ['', '很低', '偏低', '中等', '偏高', '很高'];

  const STORIES = [
    { id: 'all', icon: '✨', label: '全部', test: () => true },
    { id: 'easy', icon: '🌱', label: '新手友善', test: p => p.difficulty <= 2 },
    { id: 'high', icon: '💰', label: '高報酬', test: p => mid(p.est_hourly_min, p.est_hourly_max) >= 60 },
    { id: 'gated', icon: '🚧', label: '有特殊門檻', test: p => p.thresholds.some(t => ['hard', 'warn'].includes(lvl(t)) && t !== 'speak_en' && t !== 'screener') },
    { id: 'zh', icon: '🇹🇼', label: '中文可用', test: p => p.thresholds.includes('zh_ok') }
  ];

  const SORTS = {
    difficulty: { cmp: (a, b) => a.difficulty - b.difficulty || ev(b) - ev(a), hint: '從最容易入門的開始' },
    reward: { cmp: (a, b) => hourly(b) - hourly(a), hint: '通過篩選後的時薪，未計落選' },
    ev: { cmp: (a, b) => ev(b) - ev(a), hint: '時薪 × 通過率（估）' }
  };

  let data = null;
  let filter = 'all';
  let sort = 'difficulty';
  let cmpView = 'chart';
  let selected = null;
  let tableSort = { key: 'ev', dir: -1 };
  const openIds = new Set();
  let state = load(STORE_KEY, {});
  let prep = load(PREP_KEY, {});

  /* ---------- 工具 ---------- */
  function load(k, fallback) { try { return JSON.parse(localStorage.getItem(k)) || fallback; } catch { return fallback; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 無痕模式等情況略過 */ } }
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  function mid(a, b) { return a == null || b == null ? 0 : (a + b) / 2; }
  function hourly(p) { return mid(p.est_hourly_min, p.est_hourly_max); }
  function ev(p) { return hourly(p) * (p.pass_chance / 5); }
  const tt = t => data.threshold_types[t] || {};
  const lvl = t => tt(t).level || 'info';
  const initials = p => p.initials || p.name.slice(0, 2);
  const get = id => state[id] || { fav: false, s: 0 };
  function setState(id, patch) { state[id] = { ...get(id), ...patch }; save(STORE_KEY, state); }
  const primaryUrl = p => p.tasks_url || p.signup_url || p.url;
  const isPublic = p => !!p.tasks_url;
  const rangeText = p => p.est_hourly_min == null ? '依案計價' : p.est_hourly_min === p.est_hourly_max ? `$${p.est_hourly_min}` : `$${p.est_hourly_min}–${p.est_hourly_max}`;

  function pips(n, label) {
    return `<div class="pips" role="img" aria-label="${esc(label)} ${n}／5">${[1, 2, 3, 4, 5].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</div>`;
  }
  function rangeBar(p) {
    if (p.est_hourly_min == null) return '<div class="rbar na" role="img" aria-label="時薪依案而定"><span>依案計價</span></div>';
    const l = p.est_hourly_min / AX_MAX * 100;
    const w = Math.max(2, (p.est_hourly_max - p.est_hourly_min) / AX_MAX * 100);
    return `<div class="rbar" role="img" aria-label="預估時薪 ${esc(rangeText(p))} 美元"><b style="left:${l}%;width:${w}%"></b></div>`;
  }

  function checksLine(p) {
    const links = p.checks && p.checks.links;
    if (!links) return '連結尚未自動檢查';
    const vals = Object.values(links);
    const day = (p.checks.checked_at || '').slice(0, 10);
    const dead = vals.filter(l => l.reachable === false).length;
    const blocked = vals.filter(l => l.reachable === 'blocked').length;
    const tail = day ? '（' + day + '）' : '';
    if (dead) return `⚠ ${dead} 個連結目前打不開${tail}`;
    if (blocked) return `連結被網站擋住自動檢查，不代表失效${tail}`;
    return `連結檢查正常${tail}`;
  }

  /* ---------- 首頁：限動圈 ---------- */
  function renderStories() {
    $('#stories').innerHTML = STORIES.map(s =>
      `<button class="story" role="tab" data-filter="${s.id}" aria-selected="${s.id === filter}">
         <span class="story-ring"><span class="story-in" aria-hidden="true">${s.icon}</span></span>
         <span class="story-label">${s.label}</span>
       </button>`).join('');
  }
  function visible() {
    const f = STORIES.find(s => s.id === filter);
    return data.platforms.filter(f.test).sort(SORTS[sort].cmp);
  }
  const visibleIds = () => new Set(data.platforms.filter(STORIES.find(s => s.id === filter).test).map(p => p.id));

  /* ---------- 首頁：機會地圖 ---------- */
  const MW = 360, MH = 252, ML = 42, MR = 10, MT = 14, PH = 176, VMAX = 140;
  const PW = MW - ML - MR;
  const colX = d => ML + (d - 0.5) * PW / 5;
  const valY = v => MT + PH * (1 - Math.min(v, VMAX) / VMAX);
  const BAND_Y = MT + PH + 44;
  const radius = p => 8 + 1.8 * p.pass_chance;

  // 同難度、同時薪的圓會疊在一起，往左右錯開直到不重疊
  function layoutBubbles() {
    const items = data.platforms.map(p => ({ p, r: radius(p), x: colX(p.difficulty), y: p.est_hourly_min == null ? BAND_Y : valY(hourly(p)) }));
    items.sort((a, b) => a.y - b.y || a.p.difficulty - b.p.difficulty);
    const placed = [];
    for (const it of items) {
      const base = it.x;
      for (const s of [0, -1, 1, -2, 2, -3, 3, -4, 4]) {
        const x = Math.min(ML + PW - it.r, Math.max(ML + it.r, base + s * 14));
        if (placed.every(o => Math.hypot(o.x - x, o.y - it.y) >= o.r + it.r + 2)) { it.x = x; break; }
      }
      placed.push(it);
    }
    return items;
  }

  function buildMap() {
    const items = layoutBubbles();
    const grid = [0, 50, 100].map(v => `<line class="map-grid" x1="${ML}" x2="${ML + PW}" y1="${valY(v)}" y2="${valY(v)}"/><text class="map-axis" x="${ML - 6}" y="${valY(v) + 3}" text-anchor="end">$${v}</text>`).join('');
    const xl = [1, 2, 3, 4, 5].map(d => `<text class="map-axis" x="${colX(d)}" y="${MT + PH + 16}" text-anchor="middle">${DIFF_LABEL[d]}</text>`).join('');
    const bubbles = items.map((it, i) => {
      const p = it.p, na = p.est_hourly_min == null;
      const label = `${p.name}，難度${DIFF_LABEL[p.difficulty]}，預估時薪${rangeText(p)}，通過率${PASS_LABEL[p.pass_chance]}（估）`;
      return `<g transform="translate(${it.x.toFixed(1)},${it.y.toFixed(1)})"><g class="bubble${na ? ' na' : ''}" data-id="${p.id}" tabindex="0" role="button" aria-label="${esc(label)}" style="animation-delay:${i * 45}ms">
        <circle class="hit" r="${it.r + 8}" fill="transparent"/>
        <circle class="b" r="${it.r}"/><circle class="sel-ring" r="${it.r + 4}"/>
        <text text-anchor="middle" dy=".35em">${esc(initials(p))}</text></g></g>`;
    }).join('');
    $('#map').innerHTML = `<svg viewBox="0 0 ${MW} ${MH}" role="group" aria-label="機會地圖：橫軸難度，縱軸預估時薪，圓的大小代表通過率（估）">
      <text class="map-axis" x="2" y="${MT - 3}">美元／時</text>${grid}
      <line class="map-grid" x1="${ML}" x2="${ML + PW}" y1="${MT + PH + 26}" y2="${MT + PH + 26}"/>
      <text class="map-axis" x="2" y="${MT + PH + 16}">難度</text>${xl}
      <text class="map-axis" x="${ML + 2}" y="${BAND_Y + 3}">依案計價（無時薪估計）</text>${bubbles}</svg>`;
    updateMap();
  }

  function updateMap() {
    const vis = visibleIds();
    $$('.bubble').forEach(b => {
      const id = b.dataset.id;
      b.classList.toggle('dim', !vis.has(id));
      b.classList.toggle('sel', id === selected);
      b.classList.toggle('fade', !!selected && id !== selected);
    });
    const p = selected && data.platforms.find(x => x.id === selected);
    $('#mapInfo').innerHTML = p
      ? `<b>${esc(p.name)}</b><span class="mi-val">${esc(rangeText(p))}／時</span>${pips(p.difficulty, '難度')}<button class="map-go" data-go="${p.id}">看卡片 ↓</button>`
      : '👆 點圓圈查看平台';
  }

  function selectBubble(id) { selected = selected === id ? null : id; updateMap(); }

  function goCard(id) {
    if (filter !== 'all') { filter = 'all'; renderStories(); renderFeed(); updateMap(); }
    const el = document.getElementById('card-' + id);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 1400);
  }

  /* ---------- 首頁：貼文卡 ---------- */
  function chipsHTML(p) {
    const chips = p.thresholds.map(t => `<span class="chip" data-l="${lvl(t)}" title="${esc(tt(t).label)}"><span class="ci" aria-hidden="true">${tt(t).icon || '•'}</span>${esc(tt(t).short || tt(t).label)}</span>`).join('');
    return chips || '<span class="chip" data-l="good"><span class="ci" aria-hidden="true">✅</span>無特殊門檻</span>';
  }

  function detailsHTML(p) {
    const rows = [
      ['📋', p.tasks], ['💰', p.reward_text], ['🌐', p.language],
      p.caveat && ['⚠️', p.caveat, 'hard'],
      ['💡', p.tip],
      p.unverified && p.unverified.length && ['🔎', '待查證：' + p.unverified.join('、'), 'faint'],
      ['📚', p.source, 'faint'], ['🔗', checksLine(p), 'faint']
    ].filter(Boolean);
    return `<details class="more" data-id="${p.id}"${openIds.has(p.id) ? ' open' : ''}><summary>詳細資訊</summary><dl>${rows.map(([i, t, c]) => `<dt aria-hidden="true">${i}</dt><dd class="${c || ''}">${esc(t)}</dd>`).join('')}</dl></details>`;
  }

  function postHTML(p, still) {
    const st = get(p.id);
    const url = primaryUrl(p);
    const pub = isPublic(p);
    const links = `${p.tasks_url && p.signup_url && p.signup_url !== p.tasks_url ? `<a href="${esc(p.signup_url)}" target="_blank" rel="noopener noreferrer">註冊頁</a>` : ''}${p.login_url ? `<a href="${esc(p.login_url)}" target="_blank" rel="noopener noreferrer">已有帳號？登入</a>` : ''}`;
    return `
    <article class="post${still ? ' still' : ''}" id="card-${p.id}" data-id="${p.id}">
      <div class="post-head">
        <div class="avatar-ring"><div class="avatar" aria-hidden="true">${esc(initials(p))}</div></div>
        <div class="grow"><div class="post-name">${esc(p.name)}</div><div class="post-sub">${esc(p.category)}</div></div>
        <span class="lock${pub ? ' pub' : ''}">${pub ? '🔓 免登入' : '🔒 需登入'}</span>
      </div>
      <a class="hero" data-cat="${esc(p.category)}" href="${esc(url)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(p.name)}：${pub ? '查看公開任務' : '前往註冊'}（另開視窗）">
        <span class="hero-ico" aria-hidden="true">${CAT_ICON[p.category] || '✨'}</span>
        <span class="hero-tag">難度 ${DIFF_LABEL[p.difficulty]}</span>
        <span class="hero-pay">${esc(p.payout.join(' / '))}</span>
        <div class="hero-big">${esc(p.hero_big)}</div>
        <div class="hero-small">${esc(p.hero_small)}</div>
        <span class="hero-go" aria-hidden="true">點此前往 ↗</span>
      </a>
      <div class="actions">
        <button class="act" data-act="fav" aria-pressed="${st.fav}" aria-label="想申請：${esc(p.name)}"><span class="ico" aria-hidden="true">${st.fav ? '♥' : '♡'}</span><span>想申請</span></button>
        <button class="act status" data-act="status" data-s="${st.s}" aria-label="${esc(p.name)} 目前狀態：${STATUS[st.s]}，點擊切換">${st.s ? '✓ ' : ''}${STATUS[st.s]}</button>
      </div>
      <div class="stats">
        <div><div class="stat-l"><span aria-hidden="true">⛰️</span>難度</div>${pips(p.difficulty, '難度')}<div class="stat-v">${DIFF_LABEL[p.difficulty]}</div></div>
        <div><div class="stat-l"><span aria-hidden="true">🎯</span>通過率(估)</div>${pips(p.pass_chance, '通過率')}<div class="stat-v">${PASS_LABEL[p.pass_chance]}</div></div>
        <div><div class="stat-l"><span aria-hidden="true">💵</span>時薪(估)</div>${rangeBar(p)}<div class="stat-v">${esc(rangeText(p))}</div></div>
      </div>
      <div class="chips">${chipsHTML(p)}</div>
      <div class="go">
        <a class="go-btn" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${pub ? '查看公開任務' : '前往註冊'} ↗</a>
        <div class="go-links">${links}</div>
      </div>
      ${detailsHTML(p)}
    </article>`;
  }

  function renderFeed() {
    const list = visible();
    $('#feed').innerHTML = list.length ? list.map(p => postHTML(p)).join('') : '<div class="empty">沒有符合的平台，換個篩選看看。</div>';
    renderSortState();
  }
  function renderSortState() {
    $('#sortHint').textContent = SORTS[sort].hint;
    $$('.seg[data-sort]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.sort === sort)));
    $$('.seg[data-cmpview]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.cmpview === cmpView)));
  }
  function updateCard(id, focusAct) {
    const p = data.platforms.find(x => x.id === id);
    const el = document.getElementById('card-' + id);
    if (!p || !el) return;
    el.outerHTML = postHTML(p, true);
    if (focusAct) document.querySelector(`#card-${id} [data-act="${focusAct}"]`)?.focus();
  }

  /* ---------- 比較 ---------- */
  function renderCompare() {
    $('#compareChart').hidden = cmpView !== 'chart';
    $('#compareTableWrap').hidden = cmpView !== 'table';
    if (cmpView === 'chart') renderRangeChart(); else renderCompareTable();
  }

  function renderRangeChart() {
    const rows = [...data.platforms].sort(SORTS[sort].cmp);
    const axis = [0, 50, 100, 150, 200].map((v, i) => `<span style="left:${i * 25}%">$${v}</span>`).join('');
    $('#compareChart').innerHTML = `<div class="rchart"><div class="r-axis" aria-hidden="true">${axis}</div>` + rows.map((p, i) => {
      const na = p.est_hourly_min == null;
      const bar = na
        ? '<div class="rr-track na" role="img" aria-label="時薪依案而定"><span>依案計價，無時薪估計</span></div>'
        : `<div class="rr-track" role="img" aria-label="預估時薪 ${esc(rangeText(p))} 美元"><b style="left:${p.est_hourly_min / AX_MAX * 100}%;width:${Math.max(2, (p.est_hourly_max - p.est_hourly_min) / AX_MAX * 100)}%;animation-delay:${i * 60}ms"></b></div>`;
      return `<div class="rrow" style="animation-delay:${i * 40}ms">
        <div class="rr-head"><span class="mini-av" aria-hidden="true"><span>${esc(initials(p))}</span></span><span class="rr-name">${esc(p.name)}</span><span class="rr-val">${esc(rangeText(p))}</span></div>
        ${bar}
        <div class="rr-meta"><span class="m"><span aria-hidden="true">⛰️</span>${pips(p.difficulty, '難度')}</span><span class="m"><span aria-hidden="true">🎯</span>${pips(p.pass_chance, '通過率')}</span></div>
      </div>`;
    }).join('') + '</div>';
  }

  const COLS = [
    { key: 'name', label: '平台', val: p => p.name.toLowerCase(), cell: p => esc(p.name), cls: 'name' },
    { key: 'category', label: '類型', val: p => p.category, cell: p => esc(p.category), cls: 'nw' },
    { key: 'reward', label: '報酬', val: p => hourly(p), cell: p => esc(p.reward_text), cls: 'wide' },
    { key: 'difficulty', label: '難度', val: p => p.difficulty, cell: p => `${p.difficulty}／5`, cls: 'nw' },
    { key: 'pass', label: '通過率（估）', val: p => p.pass_chance, cell: p => `${p.pass_chance}／5`, cls: 'nw' },
    { key: 'ev', label: '期望值', val: p => ev(p), cell: p => p.est_hourly_min == null ? '—' : '$' + Math.round(ev(p) * 10) / 10 + '／時', cls: 'nw' },
    { key: 'gate', label: '門檻', val: p => p.thresholds.length, cell: p => p.thresholds.map(t => `<span class="chip" data-l="${lvl(t)}"><span class="ci" aria-hidden="true">${tt(t).icon || ''}</span>${esc(tt(t).short || tt(t).label)}</span>`).join(' ') || '—', cls: 'gate' }
  ];
  function renderCompareTable() {
    const col = COLS.find(c => c.key === tableSort.key) || COLS[0];
    const rows = [...data.platforms].sort((a, b) => { const x = col.val(a), y = col.val(b); return (x > y ? 1 : x < y ? -1 : 0) * tableSort.dir; });
    $('#compareTable').innerHTML =
      '<thead><tr>' + COLS.map(c => {
        const on = c.key === tableSort.key;
        return `<th scope="col"${on ? ` aria-sort="${tableSort.dir > 0 ? 'ascending' : 'descending'}"` : ''}><button data-sortcol="${c.key}" data-arrow="${on ? (tableSort.dir > 0 ? '▲' : '▼') : ''}">${c.label}</button></th>`;
      }).join('') + '</tr></thead><tbody>' +
      rows.map(p => '<tr>' + COLS.map(c => `<td class="${c.cls || ''}">${c.cell(p)}</td>`).join('') + '</tr>').join('') + '</tbody>';
  }

  /* ---------- 準備清單 ---------- */
  function renderPrep() {
    const items = data.prep_checklist;
    $('#prepList').innerHTML = items.map(i =>
      `<label class="prep-item"><input type="checkbox" data-prep="${i.id}"${prep[i.id] ? ' checked' : ''}><span class="prep-ico" aria-hidden="true">${i.icon || ''}</span><span class="prep-txt">${esc(i.text)}</span></label>`).join('');
    const done = items.filter(i => prep[i.id]).length;
    const C = 2 * Math.PI * 50;
    $('#prepRing').innerHTML = `<svg viewBox="0 0 120 120" role="img" aria-label="準備進度 ${done} / ${items.length}">
      <defs><linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#feda75"/><stop offset=".5" stop-color="#d62976"/><stop offset="1" stop-color="#4f5bd5"/></linearGradient></defs>
      <circle class="ring-track" cx="60" cy="60" r="50" fill="none" stroke-width="12"/>
      <circle class="ring-fill" cx="60" cy="60" r="50" fill="none" stroke-width="12" stroke-linecap="round" transform="rotate(-90 60 60)" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C * (1 - done / items.length)).toFixed(1)}"/>
      <text class="ring-num" x="60" y="62" text-anchor="middle">${done}/${items.length}</text>
      <text class="ring-sub" x="60" y="80" text-anchor="middle">已準備</text></svg>`;
  }

  /* ---------- 我的進度 ---------- */
  function renderMine() {
    const counts = STATUS.map((_, s) => data.platforms.filter(p => get(p.id).s === s).length);
    $('#pipeline').innerHTML = STATUS.map((label, s) =>
      `<div class="step${counts[s] && s > 0 ? ' has' : ''}"><div class="step-dot" aria-hidden="true"><span>${counts[s]}</span></div><div class="step-l">${label}</div></div>`).join('');
    const groups = [];
    for (let s = STATUS.length - 1; s >= 1; s--) {
      const ps = data.platforms.filter(p => get(p.id).s === s);
      if (ps.length) groups.push([STATUS[s], ps]);
    }
    const wish = data.platforms.filter(p => get(p.id).fav && get(p.id).s === 0);
    if (wish.length) groups.push(['♥ 想申請', wish]);
    $('#mineList').innerHTML = groups.length
      ? groups.map(([h, ps]) => `<div class="mine-group"><h3 class="mine-h">${h}（${ps.length}）</h3>` +
        ps.map(p => `<div class="mine-row"><div class="avatar-ring" style="width:36px;height:36px"><div class="avatar" style="font-size:12px" aria-hidden="true">${esc(initials(p))}</div></div><div class="grow"><div class="n">${esc(p.name)}</div><div class="s">${esc(p.hero_big)} · ${esc(p.category)}</div></div><a class="visit" href="${esc(primaryUrl(p))}" target="_blank" rel="noopener noreferrer" aria-label="開啟 ${esc(p.name)}（另開視窗）">開啟</a></div>`).join('') + '</div>').join('')
      : '<div class="empty">還沒有紀錄<br>到首頁按 ♡ 或更新狀態</div>';
    $('#mineBadge').hidden = !data.platforms.some(p => get(p.id).s > 0 || get(p.id).fav);
  }

  function renderTopMeta() {
    const checked = data.platforms.filter(p => p.checks).length;
    const d = data.updated_at ? data.updated_at.slice(5, 10).replace('-', '/') : null;
    $('#topbarMeta').textContent = d ? `${d} 已檢查 ${checked}/${data.platforms.length}` : `${data.platforms.length} 個平台`;
  }

  /* ---------- 路由 ---------- */
  function show(view) {
    $$('.view').forEach(v => { v.hidden = v.id !== 'view-' + view; });
    $$('.tab').forEach(t => { if (t.dataset.view === view) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current'); });
    if (view === 'compare') renderCompare();
    if (view === 'prep') renderPrep();
    if (view === 'mine') renderMine();
    window.scrollTo(0, 0);
  }

  /* ---------- 事件 ---------- */
  document.addEventListener('click', e => {
    const bubble = e.target.closest('.bubble');
    if (bubble) return selectBubble(bubble.dataset.id);
    const t = e.target.closest('button, a');
    if (!t) return;
    if (t.dataset.view) return show(t.dataset.view);
    if (t.dataset.go) return goCard(t.dataset.go);
    if (t.dataset.filter) { filter = t.dataset.filter; renderStories(); renderFeed(); updateMap(); return; }
    if (t.dataset.sort) { sort = t.dataset.sort; renderFeed(); if (!$('#view-compare').hidden) renderCompare(); return; }
    if (t.dataset.cmpview) { cmpView = t.dataset.cmpview; renderSortState(); renderCompare(); return; }
    if (t.dataset.sortcol) {
      tableSort = tableSort.key === t.dataset.sortcol ? { key: tableSort.key, dir: -tableSort.dir } : { key: t.dataset.sortcol, dir: -1 };
      return renderCompare();
    }
    const post = t.closest('.post');
    if (post && t.dataset.act) {
      const id = post.dataset.id, st = get(id);
      if (t.dataset.act === 'fav') setState(id, { fav: !st.fav });
      if (t.dataset.act === 'status') setState(id, { s: (st.s + 1) % STATUS.length });
      updateCard(id, t.dataset.act);
      renderMine();
    }
  });
  document.addEventListener('keydown', e => {
    const b = e.target.closest && e.target.closest('.bubble');
    if (b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); selectBubble(b.dataset.id); }
  });
  document.addEventListener('change', e => {
    const id = e.target.dataset && e.target.dataset.prep;
    if (!id) return;
    prep[id] = e.target.checked;
    save(PREP_KEY, prep);
    renderPrep();
    $(`[data-prep="${id}"]`)?.focus();
  });
  // <details> 的 toggle 不會冒泡，用 capture 記住展開狀態，重繪時才不會被收起
  document.addEventListener('toggle', e => {
    const d = e.target;
    if (d.classList && d.classList.contains('more')) { if (d.open) openIds.add(d.dataset.id); else openIds.delete(d.dataset.id); }
  }, true);

  /* ---------- 啟動 ---------- */
  async function init() {
    try {
      const res = await fetch('data.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error(res.status);
      data = await res.json();
    } catch (err) {
      $('#feed').innerHTML = '<div class="empty">資料載入失敗，請檢查網路後重新整理。</div>';
      return;
    }
    renderTopMeta();
    renderStories();
    buildMap();
    renderFeed();
    renderMine();
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }
  init();
})();
