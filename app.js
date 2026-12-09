(() => {
  'use strict';

  const STATUS = ['未開始', '已註冊', '篩選中', '已接案', '已提領'];
  const STORE_KEY = 'rs.state.v1';
  const PREP_KEY = 'rs.prep.v1';

  const STORIES = [
    { id: 'all', icon: '✨', label: '全部', test: () => true },
    { id: 'easy', icon: '🌱', label: '新手友善', test: p => p.difficulty <= 2 },
    { id: 'high', icon: '💰', label: '高報酬', test: p => mid(p.est_hourly_min, p.est_hourly_max) >= 60 },
    { id: 'gated', icon: '🚧', label: '有特殊門檻', test: p => p.thresholds.some(t => ['hard', 'warn'].includes(lvl(t)) && t !== 'speak_en' && t !== 'screener') },
    { id: 'zh', icon: '🇹🇼', label: '中文可用', test: p => p.thresholds.includes('zh_ok') }
  ];

  const SORTS = {
    difficulty: {
      cmp: (a, b) => a.difficulty - b.difficulty || ev(b) - ev(a),
      hint: '從最容易入門的平台開始排。同難度時，期望值高的在前。'
    },
    reward: {
      cmp: (a, b) => hourly(b) - hourly(a),
      hint: '依預估時薪中位數排序。這是「通過篩選後」的報酬，沒考慮被刷掉的機率。'
    },
    ev: {
      cmp: (a, b) => ev(b) - ev(a),
      hint: '期望值 = 預估時薪中位數 × 我估計的通過機率。通過率為主觀估計，不是官方數據。'
    }
  };

  let data = null;
  let filter = 'all';
  let sort = 'difficulty';
  let tableSort = { key: 'ev', dir: -1 };
  let state = load(STORE_KEY, {});
  let prep = load(PREP_KEY, {});

  /* ---------- 工具 ---------- */
  function load(k, fallback) {
    try { return JSON.parse(localStorage.getItem(k)) || fallback; } catch { return fallback; }
  }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 無痕模式等情況略過 */ } }
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  function mid(a, b) { return a == null || b == null ? 0 : (a + b) / 2; }
  function hourly(p) { return mid(p.est_hourly_min, p.est_hourly_max); }
  function ev(p) { return hourly(p) * (p.pass_chance / 5); }
  function lvl(t) { return (data.threshold_types[t] || {}).level || 'info'; }
  function tlabel(t) { return (data.threshold_types[t] || {}).label || t; }
  function fmtMoney(n) { return n == null ? '—' : '$' + Math.round(n * 10) / 10; }
  function dots(n, max = 5) {
    return '<div class="dots" aria-hidden="true">' + Array.from({ length: max }, (_, i) => `<span class="dot${i < n ? ' on' : ''}"></span>`).join('') + '</div>';
  }
  const DIFF_LABEL = ['', '很容易', '容易', '中等', '偏難', '很難'];
  const PASS_LABEL = ['', '很低', '偏低', '中等', '偏高', '很高'];
  const initials = p => p.initials || p.name.slice(0, 2);
  const get = id => state[id] || { fav: false, s: 0 };
  function setState(id, patch) { state[id] = { ...get(id), ...patch }; save(STORE_KEY, state); }

  /* ---------- 首頁 ---------- */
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

  const primaryUrl = p => p.tasks_url || p.signup_url || p.url;
  const isPublic = p => !!p.tasks_url;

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

  function postHTML(p) {
    const st = get(p.id);
    const badges = p.thresholds.map(t => `<span class="badge" data-l="${lvl(t)}">${lvl(t) === 'hard' ? '⚠ ' : ''}${esc(tlabel(t))}</span>`).join('');
    const pay = p.payout.join(' / ');
    return `
    <article class="post" data-id="${p.id}">
      <div class="post-head">
        <div class="avatar-ring"><div class="avatar" aria-hidden="true">${esc(initials(p))}</div></div>
        <div class="grow"><div class="post-name">${esc(p.name)}</div><div class="post-sub">${esc(p.category)} · ${esc(p.language)}</div></div>
      </div>
      <a class="hero" data-cat="${esc(p.category)}" href="${esc(primaryUrl(p))}" target="_blank" rel="noopener noreferrer" aria-label="${esc(p.name)}：${isPublic(p) ? '查看公開任務' : '前往註冊'}（另開視窗）">
        <span class="hero-tag">難度 ${DIFF_LABEL[p.difficulty]}</span>
        <span class="hero-pay">${esc(pay)}</span>
        <div class="hero-big">${esc(p.hero_big)}</div>
        <div class="hero-small">${esc(p.hero_small)}</div>
        <span class="hero-go" aria-hidden="true">點此前往 ↗</span>
      </a>
      <div class="go">
        <a class="go-btn" href="${esc(primaryUrl(p))}" target="_blank" rel="noopener noreferrer">${isPublic(p) ? '查看公開任務' : '前往註冊'} ↗</a>
        <div class="go-sub">${isPublic(p) ? '公開案源頁，不用登入就能瀏覽' : '案源要登入後才看得到，會先帶你到註冊頁'}</div>
        <div class="go-links">${p.tasks_url && p.signup_url && p.signup_url !== p.tasks_url ? `<a href="${esc(p.signup_url)}" target="_blank" rel="noopener noreferrer">註冊頁</a>` : ''}${p.login_url ? `<a href="${esc(p.login_url)}" target="_blank" rel="noopener noreferrer">已有帳號？登入</a>` : ''}</div>
      </div>
      <div class="actions">
        <button class="act" data-act="fav" aria-pressed="${st.fav}" aria-label="想申請：${esc(p.name)}"><span class="ico" aria-hidden="true">${st.fav ? '♥' : '♡'}</span><span>想申請</span></button>
        <button class="act status" data-act="status" data-s="${st.s}" aria-label="${esc(p.name)} 目前狀態：${STATUS[st.s]}，點擊切換">${st.s ? '✓ ' : ''}${STATUS[st.s]}</button>
      </div>
      <div class="meters">
        <div><div class="meter-label">難度</div>${dots(p.difficulty)}<div class="meter-val">${DIFF_LABEL[p.difficulty]}</div></div>
        <div><div class="meter-label">通過率（估）</div>${dots(p.pass_chance)}<div class="meter-val">${PASS_LABEL[p.pass_chance]}</div></div>
        <div><div class="meter-label">預估時薪</div>${dots(Math.min(5, Math.ceil(hourly(p) / 25)))}<div class="meter-val">${p.est_hourly_min == null ? '依案而定' : fmtMoney(p.est_hourly_min) + '–' + fmtMoney(p.est_hourly_max)}</div></div>
      </div>
      <div class="caption"><b>${esc(p.name)}</b> ${esc(p.tasks)}。${esc(p.reward_text)}。</div>
      <div class="badges">${badges || '<span class="badge" data-l="good">無特殊門檻</span>'}</div>
      ${p.caveat ? `<div class="caveat" role="note">⚠ ${esc(p.caveat)}</div>` : ''}
      <div class="tip">💡 ${esc(p.tip)}</div>
      <div class="meta">來源：${esc(p.source)}<br>${p.unverified && p.unverified.length ? '待查證：' + esc(p.unverified.join('、')) + '<br>' : ''}${esc(checksLine(p))}</div>
    </article>`;
  }

  function renderFeed() {
    const list = visible();
    $('#feed').innerHTML = list.length ? list.map(postHTML).join('') : '<div class="empty">沒有符合的平台，換個篩選看看。</div>';
    $('#sortHint').textContent = SORTS[sort].hint;
    $$('.seg').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.sort === sort)));
  }

  /* ---------- 比較 ---------- */
  const COLS = [
    { key: 'name', label: '平台', val: p => p.name.toLowerCase(), cell: p => esc(p.name), cls: 'name' },
    { key: 'category', label: '類型', val: p => p.category, cell: p => esc(p.category), cls: 'nw' },
    { key: 'reward', label: '報酬', val: p => hourly(p), cell: p => esc(p.reward_text), cls: 'wide' },
    { key: 'difficulty', label: '難度', val: p => p.difficulty, cell: p => `${p.difficulty}／5`, cls: 'nw' },
    { key: 'pass', label: '通過率（估）', val: p => p.pass_chance, cell: p => `${p.pass_chance}／5`, cls: 'nw' },
    { key: 'ev', label: '期望值', val: p => ev(p), cell: p => p.est_hourly_min == null ? '—' : fmtMoney(ev(p)) + '／時', cls: 'nw' },
    { key: 'gate', label: '門檻', val: p => p.thresholds.length, cell: p => p.thresholds.map(t => `<span class="badge" data-l="${lvl(t)}">${esc(tlabel(t))}</span>`).join(' ') || '—', cls: 'gate' }
  ];
  function renderCompare() {
    const col = COLS.find(c => c.key === tableSort.key) || COLS[0];
    const rows = [...data.platforms].sort((a, b) => {
      const x = col.val(a), y = col.val(b);
      return (x > y ? 1 : x < y ? -1 : 0) * tableSort.dir;
    });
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
      `<label class="prep-item"><input type="checkbox" data-prep="${i.id}"${prep[i.id] ? ' checked' : ''}><span>${esc(i.text)}</span></label>`).join('');
    const done = items.filter(i => prep[i.id]).length;
    $('#prepBar').style.width = Math.round(done / items.length * 100) + '%';
    $('#prepText').textContent = `已完成 ${done} / ${items.length}`;
  }

  /* ---------- 我的進度 ---------- */
  function renderMine() {
    const byId = Object.fromEntries(data.platforms.map(p => [p.id, p]));
    const groups = [];
    for (let s = STATUS.length - 1; s >= 1; s--) {
      const ps = data.platforms.filter(p => get(p.id).s === s);
      if (ps.length) groups.push([STATUS[s], ps]);
    }
    const wish = data.platforms.filter(p => get(p.id).fav && get(p.id).s === 0);
    if (wish.length) groups.push(['想申請', wish]);
    $('#mineList').innerHTML = groups.length
      ? groups.map(([h, ps]) => `<div class="mine-group"><h3 class="mine-h">${h}（${ps.length}）</h3>` +
        ps.map(p => `<div class="mine-row"><div class="avatar-ring" style="width:36px;height:36px"><div class="avatar" style="font-size:13px" aria-hidden="true">${esc(initials(p))}</div></div><div class="grow"><div class="n">${esc(byId[p.id].name)}</div><div class="s">${esc(p.hero_big)} · ${esc(p.category)}</div></div><a class="visit" href="${esc(primaryUrl(p))}" target="_blank" rel="noopener noreferrer" aria-label="開啟 ${esc(p.name)}（另開視窗）">開啟</a></div>`).join('') + '</div>').join('')
      : '<div class="empty">還沒有紀錄。到首頁按「想申請」或更新狀態，這裡就會出現。</div>';
    const n = data.platforms.filter(p => get(p.id).s > 0 || get(p.id).fav).length;
    const dot = $('#mineBadge');
    dot.hidden = n === 0;
  }

  /* ---------- 頂欄 ---------- */
  function renderTopMeta() {
    const checked = data.platforms.filter(p => p.checks).length;
    const d = data.updated_at ? data.updated_at.slice(0, 10) : null;
    $('#topbarMeta').textContent = d
      ? `${checked}/${data.platforms.length} 已自動檢查 · ${d}`
      : `${data.platforms.length} 個平台 · 資料尚未驗證`;
  }

  /* ---------- 路由 ---------- */
  function show(view) {
    $$('.view').forEach(v => { v.hidden = v.id !== 'view-' + view; });
    $$('.tab').forEach(t => {
      if (t.dataset.view === view) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
    });
    if (view === 'compare') renderCompare();
    if (view === 'prep') renderPrep();
    if (view === 'mine') renderMine();
    window.scrollTo(0, 0);
  }

  /* ---------- 事件 ---------- */
  document.addEventListener('click', e => {
    const t = e.target.closest('button, a');
    if (!t) return;
    if (t.dataset.view) return show(t.dataset.view);
    if (t.dataset.filter) { filter = t.dataset.filter; renderStories(); renderFeed(); return; }
    if (t.dataset.sort) { sort = t.dataset.sort; renderFeed(); return; }
    if (t.dataset.sortcol) {
      tableSort = tableSort.key === t.dataset.sortcol ? { key: tableSort.key, dir: -tableSort.dir } : { key: t.dataset.sortcol, dir: -1 };
      return renderCompare();
    }
    const post = t.closest('.post');
    if (post && t.dataset.act) {
      const id = post.dataset.id, st = get(id);
      if (t.dataset.act === 'fav') setState(id, { fav: !st.fav });
      if (t.dataset.act === 'status') setState(id, { s: (st.s + 1) % STATUS.length });
      const idx = [...$$('.post')].indexOf(post);
      renderFeed();
      renderMine();
      const again = $$('.post')[idx];
      if (again) $(`[data-act="${t.dataset.act}"]`, again)?.focus();
    }
  });
  document.addEventListener('change', e => {
    const id = e.target.dataset && e.target.dataset.prep;
    if (!id) return;
    prep[id] = e.target.checked;
    save(PREP_KEY, prep);
    renderPrep();
    $(`[data-prep="${id}"]`)?.focus();
  });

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
    renderFeed();
    renderMine();
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }
  init();
})();
