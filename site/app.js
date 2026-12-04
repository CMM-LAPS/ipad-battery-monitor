(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const DONE_KEY = 'ipadBatt.done.v1';
  const THEME_KEY = 'ipadBatt.theme.v1';
  const REFRESH_MS = 5 * 60 * 1000;
  const STALE_DATA_MIN = 70;
  const APP_VERSION = '1.4.5';
  const FLAG = {
    critical: { t: '電量危險', c: 'var(--crit)' },
    low: { t: '電量偏低', c: 'var(--low)' },
    night: { t: '半夜沒充飽', c: 'var(--night)' },
    persist: { t: '連續低電量', c: 'var(--crit)' },
    stale: { t: '很久沒回報', c: 'var(--stale)' },
  };
  const PROBLEM = ['critical', 'low', 'night', 'persist'];
  const MARK = { critical: '危', low: '低', night: '夜', persist: '續', stale: '久' };

  let data = null;
  let done = load(DONE_KEY, {});
  let activeCart = new URLSearchParams(location.search).get('cart') || null;

  function load(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
  const esc = (s) => {
  const el = document.createElement('div');
  el.textContent = String(s ?? '');
  return el.innerHTML.replaceAll('"', '&' + 'quot;').replaceAll("'", '&' + '#39;');
  };
  // ── 深淺色模式 ──────────────────────────────────────────
  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    const preferDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(saved || (preferDark ? 'dark' : 'light'));
  }
  function applyTheme(mode) {
    document.documentElement.dataset.theme = mode;
    const btn = $('#themeToggle');
    if (btn) btn.textContent = mode === 'dark' ? '☀️' : '🌙';
    try { localStorage.setItem(THEME_KEY, mode); } catch {}
  }
  $('#themeToggle').addEventListener('click', () => {
    applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  });
  initTheme();

  // ── 路由切換（第一層總覽 <-> 第二層單車）────────────────
  function navigateCart(cartLabel) {
    activeCart = cartLabel || null;
    const url = new URL(location.href);
    if (activeCart) url.searchParams.set('cart', activeCart);
    else url.searchParams.delete('cart');
    history.pushState({ cart: activeCart }, '', url);
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  window.addEventListener('popstate', () => {
    activeCart = new URLSearchParams(location.search).get('cart') || null;
    render();
  });
  $('#homeLink').addEventListener('click', (e) => {
    e.preventDefault();
    if (activeCart) navigateCart(null);
  });

  // ── 狀態與格式工具 ──────────────────────────────────────
  const isProblem = (d) => !d.flags.includes('stale') && d.flags.some((f) => PROBLEM.includes(f));
  const isStale = (d) => d.flags.includes('stale');
  const staleDays = () => Math.round(data.thresholds.staleHours / 24);
  const doneKey = (d) => `${d.id}@${d.reportedAt}`;
  const isDone = (d) => !!done[doneKey(d)];

  function color(d) {
    if (isStale(d) || d.battery == null) return 'var(--stale)';
    if (d.battery < data.thresholds.critical) return 'var(--crit)';
    if (d.battery < data.thresholds.low) return 'var(--low)';
    if (d.flags.includes('night')) return 'var(--night)';
    return 'var(--ok)';
  }
  function slotBg(d) {
    if (isStale(d) || d.battery == null) return 'var(--slot-stale-bg)';
    if (d.battery < data.thresholds.critical) return 'var(--slot-crit-bg)';
    if (d.battery < data.thresholds.low) return 'var(--slot-low-bg)';
    if (d.flags.includes('night')) return 'var(--slot-night-bg)';
    return 'var(--slot-ok-bg)';
  }
  function ago(iso) {
    if (!iso) return '從未回報';
    const m = Math.max(0, (Date.now() - Date.parse(iso)) / 60000);
    if (m < 1) return '剛剛';
    if (m < 60) return `${Math.round(m)} 分鐘前`;
    if (m < 1440) return `${Math.round(m / 60)} 小時前`;
    const d = Math.round(m / 1440);
    return d < 60 ? `${d} 天前` : `${Math.round(d / 30)} 個月前`;
  }
  function when(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  }
  const slotNo = (d) => d.slot != null ? String(d.slot).padStart(2, '0') : '—';
  const where = (d) => d.kind === 'other' ? d.name : `${d.cartLabel}${d.slot != null ? ` ${slotNo(d)} 號` : ''}`;
  const todoColor = (d) => (color(d) === 'var(--ok)' && d.flags.includes('night') ? 'var(--night)' : color(d));
  const batt = (d, c = color(d)) => `<span class="batt" style="--c:${c};--p:${d.battery ?? 0}"><span>${d.battery ?? '?'}%</span></span>`;
  const tags = (d) => d.flags.filter((f) => FLAG[f]).map((f) => `<span class="tag" style="--t:${FLAG[f].c}">${FLAG[f].t}</span>`).join('');
  const cartIndex = (label) => { const i = (data.carts || []).indexOf(label); return i < 0 ? 999 : i; };

  function cartGroups() {
    const groups = new Map();
    for (const d of data.devices) {
      if (!groups.has(d.cartLabel)) groups.set(d.cartLabel, []);
      groups.get(d.cartLabel).push(d);
    }
    return [...groups.keys()]
      .sort((a, b) => cartIndex(a) - cartIndex(b))
      .map((k) => [k, groups.get(k).sort((a, b) => (a.slot ?? 999) - (b.slot ?? 999) || a.name.localeCompare(b.name))]);
  }

  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), 2200);
  }

  // ── SVG 圓環圖產生器 ────────────────────────────────────
  function donutSVG(ok, bad, stale, size = 120, stroke = 12) {
    const total = ok + bad + stale || 1;
    const r = (size - stroke) / 2;
    const C = 2 * Math.PI * r;
    const segs = [
      { v: ok, c: 'var(--ok)' },
      { v: bad, c: 'var(--crit)' },
      { v: stale, c: 'var(--stale)' },
    ];
    let offset = 0;
    const circles = segs.map((s) => {
      if (!s.v) return '';
      const len = (s.v / total) * C;
      const html = `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${s.c}" stroke-width="${stroke}" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-offset}"/>`;
      offset += len;
      return html;
    }).join('');
    return `<svg viewBox="0 0 ${size} ${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--border)" stroke-width="${stroke}"/>${circles}</svg>`;
  }

  // ── 讀取資料 ────────────────────────────────────────────
  async function fetchData() {
    try {
      const res = await fetch(`data.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(res.status);
      data = await res.json();
      const valid = new Set(data.devices.map(doneKey));
      done = Object.fromEntries(Object.entries(done).filter(([k]) => valid.has(k)));
      save(DONE_KEY, done);
      render();
    } catch {
      $('#statusText').textContent = '讀取資料失敗，稍後會自動再試';
    }
  }

  function applyConfig() {
    const sc = data.school || {};
    document.querySelectorAll('[data-school]').forEach((el) => { if (sc[el.dataset.school]) el.textContent = sc[el.dataset.school]; });
    if (sc.shortName) document.title = `${activeCart ? `${activeCart}｜` : ''}iPad 電量監控站｜${sc.shortName}${sc.team || ''}`;
  }

  function renderStatus() {
    const age = (Date.now() - Date.parse(data.generatedAt)) / 60000;
    $('#statusText').textContent = `資料時間 ${when(data.generatedAt)}（${ago(data.generatedAt)}）${age >= STALE_DATA_MIN ? '・自動更新可能延遲' : ''}`;
  }

  // ── 第一層：全校總覽 ────────────────────────────────────
  function renderOverview() {
    const groups = cartGroups();
    const total = data.devices.length;
    const bad = data.devices.filter(isProblem).length;
    const stale = data.devices.filter(isStale).length;
    const ok = total - bad - stale;

    const badCarts = groups.filter(([, l]) => l.some(isProblem)).map(([k]) => k);
    const staleCarts = groups.filter(([, l]) => l.some(isStale)).map(([k]) => k);

    const cards = groups.map(([label, list]) => {
      const cBad = list.filter(isProblem).length;
      const cStale = list.filter(isStale).length;
      const cOk = list.length - cBad - cStale;
      const shortLbl = label.replace(/車$/, '').slice(0, 3);
      let stText = '正常', stCls = 'ok';
      if (cBad) { stText = `${cBad} 台要處理`; stCls = 'bad'; }
      else if (cStale === list.length) { stText = '全部沒回報'; stCls = 'stale'; }
      else if (cStale > list.length / 2) { stText = '大多沒回報'; stCls = 'stale'; }
      const subText = cStale && cStale !== list.length ? `${cStale} 台沒回報` : `${list.length} 台`;

      return `<button class="cart-card ${cBad ? 'has-bad' : ''}" data-cart="${esc(label)}" type="button">
        <div class="mini-donut">${donutSVG(cOk, cBad, cStale, 72, 8)}<span>${esc(shortLbl)}</span></div>
        <div class="cart-status ${stCls}">${stText}</div>
        <div class="cart-sub">${subText}</div>
      </button>`;
    }).join('');

    $('#appView').innerHTML = `
      <section class="card">
        <div style="font-weight:700;margin-bottom:14px;color:var(--muted)">全校電量</div>
        <div class="donut-row">
          <div class="donut-wrap">
            ${donutSVG(ok, bad, stale, 120, 12)}
            <div class="donut-center"><strong>${total}</strong><span>台</span></div>
          </div>
          <div class="stat-list">
            <div class="stat-item"><span class="stat-label"><i class="dot-s" style="background:var(--crit)"></i>要處理</span><span class="stat-num">${bad}</span></div>
            <div class="stat-item"><span class="stat-label"><i class="dot-s" style="background:var(--stale)"></i>沒回報</span><span class="stat-num">${stale}</span></div>
            <div class="stat-item"><span class="stat-label"><i class="dot-s" style="background:var(--ok)"></i>正常</span><span class="stat-num">${ok}</span></div>
          </div>
        </div>
        <div class="summary-lines">
          ${badCarts.length ? `<div><strong style="color:var(--crit)">要處理：</strong>${esc(badCarts.join('、'))}</div>` : '<div><strong style="color:var(--ok)">全校充電車狀態良好 👍</strong></div>'}
          ${staleCarts.length ? `<div><strong style="color:var(--muted)">有平板沒回報：</strong>${esc(staleCarts.join('、'))}</div>` : ''}
        </div>
      </section>

      <h2 class="sec-title">各充電車</h2>
      <div class="cart-grid">${cards}</div>
    `;
  }

  // ── 第二層：單一充電車頁（上層 1-16 / 下層 17-32 + QR 碼）──
  function renderCartDetail(cartLabel) {
    const list = data.devices
      .filter((d) => d.cartLabel === cartLabel)
      .sort((a, b) => (a.slot ?? 999) - (b.slot ?? 999) || a.name.localeCompare(b.name));
    if (!list.length) { navigateCart(null); return; }

    const total = list.length;
    const badList = list.filter(isProblem).sort((a, b) => (isDone(a) - isDone(b)) || (a.battery - b.battery));
    const stale = list.filter(isStale).length;
    const ok = total - badList.length - stale;
    const isStudentCart = list.some((d) => d.kind === 'student');

    const todoHtml = badList.length ? badList.map((d) => `
      <div class="todo ${isDone(d) ? 'done' : ''}" style="--c:${todoColor(d)}">
        ${batt(d, todoColor(d))}
        <button class="open" data-id="${d.id}" type="button">
          <div class="where">${esc(where(d))}</div>
          <div class="meta">${esc(d.name)}・${ago(d.reportedAt)}回報</div>
          <div class="tags">${tags(d)}</div>
        </button>
        <label class="done-box"><input type="checkbox" data-done="${d.id}" ${isDone(d) ? 'checked' : ''}>已檢查</label>
      </div>`).join('') : '<div class="card" style="text-align:center;color:var(--muted)">🎉 這台車目前沒有要處理的平板</div>';

    let slotsHtml = '';
    const renderSlotBtn = (d) => `<button class="p-slot ${isStale(d) ? 'is-stale' : ''}" style="--c:${color(d)};--slot-bg:${slotBg(d)}" data-id="${d.id}" type="button" title="${esc(d.name)}：${d.battery ?? '?'}%">
      <span class="n">${slotNo(d)}</span><span class="v">${d.battery ?? '?'}</span></button>`;

    if (isStudentCart) {
      const bySlot = new Map();
      const extras = [];
      for (const d of list) {
        if (d.slot >= 1 && d.slot <= 32 && !bySlot.has(d.slot)) bySlot.set(d.slot, d);
        else extras.push(d);
      }
      const makeRow = (start, end) => {
        let h = '';
        for (let i = start; i <= end; i++) {
          const d = bySlot.get(i);
          h += d ? renderSlotBtn(d) : `<div class="p-slot empty-slot"><span class="n">${String(i).padStart(2, '0')}</span><span class="v" style="font-size:.78rem;color:var(--muted)">空</span></div>`;
        }
        return `<div class="tier-grid">${h}</div>`;
      };
      slotsHtml = `
        <div class="tier-label">上層 1–16 號</div>${makeRow(1, 16)}
        <div class="tier-label">下層 17–32 號</div>${makeRow(17, 32)}
        ${extras.length ? `<div class="tier-label">其他編號</div><div class="tier-grid">${extras.map(renderSlotBtn).join('')}</div>` : ''}
      `;
    } else {
      slotsHtml = `<div class="tier-grid">${list.map(renderSlotBtn).join('')}</div>`;
    }

    const th = data.thresholds;
    $('#appView').innerHTML = `
      <section class="card">
        <div class="card-head-row">
          <div style="font-weight:700;color:var(--muted)">${esc(cartLabel)}電量</div>
          <button class="qr-btn" id="btnShowQR" type="button">📱 QR 碼</button>
        </div>
        <div class="donut-row">
          <div class="donut-wrap">
            ${donutSVG(ok, badList.length, stale, 120, 12)}
            <div class="donut-center"><strong>${total}</strong><span>台</span></div>
          </div>
          <div class="stat-list">
            <div class="stat-item"><span class="stat-label"><i class="dot-s" style="background:var(--crit)"></i>要處理</span><span class="stat-num">${badList.length}</span></div>
            <div class="stat-item"><span class="stat-label"><i class="dot-s" style="background:var(--stale)"></i>沒回報</span><span class="stat-num">${stale}</span></div>
            <div class="stat-item"><span class="stat-label"><i class="dot-s" style="background:var(--ok)"></i>正常</span><span class="stat-num">${ok}</span></div>
          </div>
        </div>
      </section>

      <h2 class="sec-title">要處理的平板</h2>
      <div class="todo-list">${todoHtml}</div>

      <section class="card action-list" style="margin-top:18px">
        <button class="action-btn" id="btnPrintCart" type="button">
          <span class="action-icon">🖨️</span>
          <span class="action-text"><strong>列印巡車單</strong><small>印出這台車的格子圖與要處理清單，帶到現場比對</small></span>
        </button>
        <button class="action-btn" id="btnCopyCart" type="button">
          <span class="action-icon">📋</span>
          <span class="action-text"><strong>複製要處理清單</strong><small>可以貼到 LINE；打勾已檢查的不列</small></span>
        </button>
      </section>

      <h2 class="sec-title">充電車格子（照實體排）</h2>
      <section class="card">
        ${slotsHtml}
        <div class="legend-bar">
          <span><i style="border-color:var(--ok);background:var(--slot-ok-bg)"></i>${th.low}% 以上</span>
          <span><i style="border-color:var(--low);background:var(--slot-low-bg)"></i>低於 ${th.low}%</span>
          <span><i style="border-color:var(--crit);background:var(--slot-crit-bg)"></i>低於 ${th.critical}%</span>
          <span><i style="border-color:var(--night);background:var(--slot-night-bg)"></i>半夜沒充飽</span>
          <span><i style="border-color:var(--stale);border-style:dashed;background:var(--slot-stale-bg)"></i>${staleDays()} 天以上沒回報</span>
        </div>
      </section>

      <div class="back-wrap">
        <button class="back-btn" id="btnBackAll" type="button">‹ 看其他充電車</button>
      </div>
    `;

    $('#btnShowQR').addEventListener('click', () => openQR(cartLabel));
    $('#btnBackAll').addEventListener('click', () => navigateCart(null));
    $('#btnPrintCart').addEventListener('click', () => { buildPrintSheet(cartLabel); window.print(); });
    $('#btnCopyCart').addEventListener('click', async () => {
      const items = badList.filter((d) => !isDone(d));
      const text = items.length
        ? [`${cartLabel} iPad 待檢查（${when(data.generatedAt)}）`, ...items.map((d) => `・${where(d)}：${d.battery}%（${d.flags.filter((f) => FLAG[f]).map((f) => FLAG[f].t).join('、')}）`)].join('\n')
        : `${cartLabel}目前沒有需要檢查的平板 🎉`;
      try { await navigator.clipboard.writeText(text); toast(`已複製 ${items.length} 台的清單，可以貼到 LINE`); }
      catch { toast('複製失敗，請手動選取'); }
    });
  }

  // ── 彈窗：QR 碼與第三層單台詳情 ─────────────────────────
  function openQR(cartLabel) {
    const url = location.href;
    const qrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=10&data=${encodeURIComponent(url)}`;
    $('#detailBody').innerHTML = `
      <div style="text-align:center">
        <h3 style="margin-bottom:6px">${esc(cartLabel)} 專屬 QR 碼</h3>
        <p style="font-size:.88rem;color:var(--muted);margin:0 0 16px">用手機掃描後加到書籤或主畫面，下次就能直接打開這台車。</p>
        <div style="background:#fff;padding:12px;border-radius:14px;display:inline-block;margin:0 auto 16px;border:1px solid var(--border)">
          <img src="${qrSrc}" alt="${esc(cartLabel)} QR 碼" width="220" height="220" style="display:block">
        </div>
        <div>
          <button class="back-btn" id="btnCopyUrl" type="button" style="padding:8px 18px;font-size:.88rem">🔗 複製這台車的網址</button>
        </div>
      </div>`;
    $('#btnCopyUrl').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(url); toast('已複製這台車的專屬網址'); }
      catch { toast('複製失敗，請手動複製網址列'); }
    });
    $('#detail').showModal();
  }

  function chart(hist) {
    if (!hist || hist.length < 2) return '<p class="chart-cap">電量紀錄還不夠多，監控站會從今天開始累積（保留 14 天）。</p>';
    const W = 560, H = 180, P = 28;
    const t0 = Date.parse(hist[0][0]), t1 = Date.parse(hist[hist.length - 1][0]);
    const x = (t) => P + ((Date.parse(t) - t0) / Math.max(1, t1 - t0)) * (W - P * 2);
    const y = (v) => H - P - (v / 100) * (H - P * 2);
    const pts = hist.map(([t, v]) => `${x(t).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="電量變化圖">
      <line x1="${P}" x2="${W - P}" y1="${y(data.thresholds.low)}" y2="${y(data.thresholds.low)}" stroke="#e8890c" stroke-dasharray="4 4"/>
      <text x="${P}" y="${y(data.thresholds.low) - 4}" font-size="11" fill="#e8890c">${data.thresholds.low}%</text>
      <line x1="${P}" x2="${W - P}" y1="${y(0)}" y2="${y(0)}" stroke="var(--border)"/>
      <line x1="${P}" x2="${W - P}" y1="${y(100)}" y2="${y(100)}" stroke="var(--border)"/>
      <polyline points="${pts}" fill="none" stroke="var(--ok)" stroke-width="2.5" stroke-linejoin="round"/>
      ${hist.map(([t, v]) => `<circle cx="${x(t)}" cy="${y(v)}" r="3.5" fill="var(--ok)"><title>${when(t)}：${v}%</title></circle>`).join('')}
      <text x="${P}" y="${H - 6}" font-size="11" fill="var(--muted)">${when(hist[0][0])}</text>
      <text x="${W - P}" y="${H - 6}" font-size="11" fill="var(--muted)" text-anchor="end">${when(hist[hist.length - 1][0])}</text>
    </svg><p class="chart-cap">每個點是平板回報給 Jamf 的電量（最近 14 天）。</p>`;
  }

  function advice(d) {
    if (isStale(d)) return `這台超過 ${staleDays()} 天沒回報，電量是舊資料。請找到平板，接上充電線開機並連上 Wi-Fi，回報後就會更新。`;
    if (d.flags.includes('night')) return '這台半夜在充電車上卻沒充飽，最可能是充電線沒插緊、線材損壞，或那一格插座沒電。';
    if (d.flags.includes('persist')) return `連續兩次回報都低於 ${data.thresholds.low}% 且未回升，請檢查充電線是否插好或損壞。`;
    if (d.flags.includes('critical')) return '電量非常低，下一堂課可能撐不住。請確認充電線有插好。';
    if (d.flags.includes('low')) return '電量偏低。若放回車上好幾個小時仍偏低，建議檢查充電線。';
    return '電量正常 👍';
  }

  function openDetail(id) {
    const d = data.devices.find((x) => x.id === id); if (!d) return;
    $('#detailBody').innerHTML = `
      <h3>${esc(where(d))}</h3>
      <div class="tags" style="margin-top:6px">${tags(d) || '<span class="tag" style="--t:var(--ok)">正常</span>'}</div>
      <dl>
        <dt>目前電量</dt><dd>${batt(d)}</dd>
        <dt>裝置名稱</dt><dd>${esc(d.name)}</dd>
        <dt>Jamf 使用者</dt><dd>${esc(d.user || '—')}</dd>
        <dt>機型</dt><dd>${esc(d.model)}</dd>
        <dt>電量回報時間</dt><dd>${when(d.reportedAt)}（${ago(d.reportedAt)}）</dd>
        <dt>最後連線時間</dt><dd>${when(d.contactAt)}（${ago(d.contactAt)}）</dd>
      </dl>
      <div class="advice">💡 ${advice(d)}</div>
      ${chart(d.history)}`;
    $('#detail').showModal();
  }

  // ── 列印巡車單（支援單車或全校）─────────────────────────
  const marks = (d) => (isStale(d) ? ['stale'] : d.flags.filter((f) => MARK[f])).map((f) => MARK[f]).join('');
  function buildPrintSheet(onlyCart = activeCart) {
    if (!data) return;
    const th = data.thresholds;
    const school = (data.school && data.school.shortName) || '';
    const now = new Date().toLocaleString('zh-TW', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    const targetGroups = onlyCart ? cartGroups().filter(([k]) => k === onlyCart) : cartGroups();
    const targetDevices = targetGroups.flatMap(([, l]) => l);
    const todo = targetDevices.filter(isProblem);

    const rows = todo.map((d) => `<tr>
      <td class="ps-where">${esc(d.cartLabel)}<b>${slotNo(d)} 號</b></td>
      <td class="ps-num">${d.battery ?? '?'}%</td>
      <td>${d.flags.filter((f) => FLAG[f] && f !== 'stale').map((f) => FLAG[f].t).join('、')}</td>
      <td class="ps-small">${esc(d.name)}<br>${when(d.reportedAt)} 回報</td>
      <td class="ps-checks">□ 換線後會充 □ 換一格會充<br>□ 平板充電孔 □ 其他：＿＿＿＿</td></tr>`).join('');

    const cartsHtml = targetGroups.map(([label, list]) => {
      const bad = list.filter(isProblem).length;
      const stale = list.filter(isStale).length;
      const cells = list.map((d) => {
        let cls = isStale(d) ? 'stale' : d.flags.includes('critical') ? 'crit' : (d.battery ?? 0) < th.low ? 'low' : 'ok';
        if (isProblem(d)) cls += ' flag';
        return `<div class="ps-slot ${cls}"><span class="n">${slotNo(d)}</span><span class="v">${d.battery ?? '?'}%</span><span class="m">${marks(d) || ' '}</span>${isProblem(d) ? '<span class="box">□</span>' : ''}</div>`;
      }).join('');
      return `<section class="ps-cart"><h3>${esc(label)}<small>${list.length} 台${bad ? `・要檢查 ${bad} 台` : '・正常'}${stale ? `・沒回報 ${stale} 台` : ''}</small></h3><div class="ps-grid">${cells}</div></section>`;
    }).join('');

    $('#printSheet').innerHTML = `
      <header class="ps-head"><h1>🔌 iPad 充電車巡車單${onlyCart ? `（${esc(onlyCart)}）` : ''}</h1>
        <p>${esc(school)}・資料時間 ${when(data.generatedAt)}・列印時間 ${now}・要檢查 ${todo.length} 台</p></header>
      <h2>一、要檢查的平板（${todo.length} 台）</h2>
      ${todo.length ? `<table class="ps-table"><thead><tr><th>車／號碼</th><th>電量</th><th>問題</th><th>裝置名稱／回報時間</th><th>現場檢查結果</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="ps-empty">目前沒有需要檢查的平板 🎉</p>'}
      <h2>二、充電車格子圖</h2>
      <div class="ps-carts">${cartsHtml}</div>`;
  }

  function render() {
    if (!data) return;
    applyConfig();
    renderStatus();
    if (activeCart) renderCartDetail(activeCart);
    else renderOverview();
  }

  // ── 事件綁定 ────────────────────────────────────────────
  document.addEventListener('click', (e) => {
    const cartBtn = e.target.closest('[data-cart]');
    if (cartBtn) { navigateCart(cartBtn.dataset.cart); return; }
    const devBtn = e.target.closest('[data-id]');
    if (devBtn && !e.target.closest('[data-done]')) openDetail(devBtn.dataset.id);
  });
  document.addEventListener('change', (e) => {
    const id = e.target.dataset?.done; if (!id) return;
    const d = data.devices.find((x) => x.id === id);
    if (e.target.checked) done[doneKey(d)] = Date.now(); else delete done[doneKey(d)];
    save(DONE_KEY, done); render();
  });
  $('#detail').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
  $('#reload').addEventListener('click', () => { fetchData().then(() => data && toast('已重新讀取最新資料')); });
  window.addEventListener('beforeprint', () => buildPrintSheet(activeCart));

  // ── 新版本通知與 Service Worker ─────────────────────────
  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const RELOAD_KEY = 'ipadBatt.reloadedFor';
  let swReg = null, newVersion = null, wantReload = false;
  async function checkVersion() {
    try {
      const res = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return;
      const { version } = await res.json();
      if (!version || version === APP_VERSION) { sessionStorage.removeItem(RELOAD_KEY); return; }
      if (swReg) swReg.update().catch(() => {});
      newVersion = version; $('#updateVer').textContent = `v${version}`; $('#updateBar').hidden = false;
    } catch {}
  }
  $('#updateNow').addEventListener('click', () => {
    $('#updateBar').hidden = true;
    const waiting = swReg && swReg.waiting;
    const already = sessionStorage.getItem(RELOAD_KEY) === newVersion;
    sessionStorage.setItem(RELOAD_KEY, newVersion || '');
    if (waiting && !already) { wantReload = true; waiting.postMessage({ type: 'SKIP_WAITING' }); setTimeout(() => location.reload(), 3000); }
    else if (already) location.replace(`${location.pathname}?v=${encodeURIComponent(newVersion)}`);
    else location.reload();
  });
  $('#updateLater').addEventListener('click', () => { $('#updateBar').hidden = true; });
  if ('serviceWorker' in navigator && !isLocal) {
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (wantReload) location.reload(); });
    navigator.serviceWorker.register('sw.js').then((reg) => { swReg = reg; }).catch(() => {});
  }

  fetchData();
  checkVersion();
  setInterval(fetchData, REFRESH_MS);
  setInterval(() => data && renderStatus(), 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) fetchData(); });
})();
