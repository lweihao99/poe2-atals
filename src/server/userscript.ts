/**
 * Generates the hosted Tampermonkey Userscript served at /atlas-helper.user.js.
 * Security guarantees:
 * - Zero innerHTML / outerHTML / insertAdjacentHTML usage (strict DOM creation + textContent).
 * - Endpoint URL validated to http:/https: before network requests or links.
 */
export function buildUserscript(defaultOrigin: string): string {
  const safeOrigin = defaultOrigin.replace(/\/+$/, '');
  return `// ==UserScript==
// @name         PoE2 Market Atlas Helper
// @namespace    https://poe2-market-atlas.local/
// @version      1.2.0
// @description  PoE2 Trade2 行情比价徽章、去极值挂单同步（支持普通搜索页与 Bulk Exchange 通货页）与一键价格监控助手
// @author       PoE2 Market Atlas
// @match        https://www.pathofexile.com/trade2*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addStyle
// @connect      *
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const DEFAULT_ENDPOINT = ${JSON.stringify(safeOrigin)};
  const STORE_ENDPOINT = 'atlas_endpoint_url';
  const STORE_TOKEN = 'atlas_ingest_token';
  const STORE_AUTOTAG = 'atlas_auto_tag';
  const STORE_COLLAPSED = 'atlas_hud_collapsed';

  function getSafeEndpoint() {
    const raw = (GM_getValue(STORE_ENDPOINT, DEFAULT_ENDPOINT) || DEFAULT_ENDPOINT).trim().replace(/\\/+$/, '');
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch (_) {
      // fallback below
    }
    return DEFAULT_ENDPOINT;
  }

  function getToken() {
    return (GM_getValue(STORE_TOKEN, '') || '').trim();
  }

  function isAutoTagEnabled() {
    return Boolean(GM_getValue(STORE_AUTOTAG, true));
  }

  function detectLeagueFromPage() {
    const match = window.location.pathname.match(/\\/trade2\\/(?:search|exchange)\\/poe2\\/([^/]+)/i);
    if (match && match[1]) {
      return decodeURIComponent(match[1]);
    }
    const select = document.querySelector('.search-bar select, .league-select');
    if (select && select.value) {
      return String(select.value).trim();
    }
    return 'Dawn of the Hunt';
  }

  function normalizeUnitText(raw) {
    const text = String(raw || '').trim().toLowerCase();
    if (text.includes('divine') || text === 'div' || text === 'd') return 'divine';
    if (text.includes('chaos') || text === 'c') return 'chaos';
    return 'exalted';
  }

  function unitShort(unit) {
    if (unit === 'divine') return 'div';
    if (unit === 'chaos') return 'c';
    return 'ex';
  }

  function formatNum(val, unit) {
    if (!Number.isFinite(val)) return '--';
    return val.toFixed(unit === 'divine' ? 2 : 1) + ' ' + unitShort(unit);
  }

  function gmRequest(method, path, body) {
    const endpoint = getSafeEndpoint();
    const token = getToken();
    const headers = { 'Content-Type': 'application/json' };
    if (token) {
      headers['X-Atlas-Token'] = token;
    }

    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method,
        url: endpoint + path,
        headers,
        data: body ? JSON.stringify(body) : undefined,
        timeout: 15000,
        onload: (res) => {
          try {
            const parsed = res.responseText ? JSON.parse(res.responseText) : {};
            if (res.status >= 200 && res.status < 300) {
              resolve(parsed);
            } else {
              reject(new Error(parsed.error || ('HTTP ' + res.status)));
            }
          } catch (err) {
            reject(new Error('响应解析失败 (HTTP ' + res.status + ')'));
          }
        },
        onerror: () => reject(new Error('无法连接到 Market Atlas 服务端')),
        ontimeout: () => reject(new Error('请求超时')),
      });
    });
  }

  function extractStandardRow(row) {
    const nameEl =
      row.querySelector('.itemHeader .itemName .lc') ||
      row.querySelector('.itemHeader .itemName') ||
      row.querySelector('.itemHeader .typeLine .lc') ||
      row.querySelector('.itemHeader .typeLine');
    const typeEl = row.querySelector('.itemHeader .typeLine .lc') || row.querySelector('.itemHeader .typeLine');

    let name = nameEl ? nameEl.textContent.trim() : '';
    const typeLine = typeEl ? typeEl.textContent.trim() : '';
    if (!name && typeLine) name = typeLine;
    if (!name) return null;

    const priceAmountEl = row.querySelector('.price span[data-field="price"] span:nth-of-type(2), .price .currency-text, .price .price-block span');
    let amount = NaN;
    const priceText = row.querySelector('.price') ? row.querySelector('.price').textContent : '';
    const numMatch = priceText.match(/([0-9]+(?:\\.[0-9]+)?)/);
    if (numMatch) amount = parseFloat(numMatch[1]);
    else if (priceAmountEl) amount = parseFloat(priceAmountEl.textContent.replace(/[^0-9.]/g, ''));

    const currencyEl = row.querySelector('.price .currency-image, .price [title]');
    const currencyHint = currencyEl
      ? (currencyEl.getAttribute('title') || currencyEl.getAttribute('alt') || priceText)
      : priceText;
    const unit = normalizeUnitText(currencyHint);

    if (!Number.isFinite(amount) || amount <= 0) return null;

    return {
      row,
      name,
      price: amount,
      unit,
      mode: 'trade2_search',
    };
  }

  function extractExchangeRow(row) {
    const leftText = row.querySelector('.price-left, .stock, .details .price')
      ? row.querySelector('.price-left, .stock, .details .price').textContent
      : row.textContent;
    const receiveEl = row.querySelector('.currency-have .currency-text, [data-field="have"] .currency-text, .price-left [title]');
    const payEl = row.querySelector('.currency-want .currency-text, [data-field="want"] .currency-text, .price-right [title]');

    const haveName = receiveEl
      ? (receiveEl.getAttribute('title') || receiveEl.textContent || '').trim()
      : '';
    const wantName = payEl
      ? (payEl.getAttribute('title') || payEl.textContent || '').trim()
      : '';

    const ratioNums = (leftText || '').match(/([0-9]+(?:\\.[0-9]+)?)/g);
    if (!haveName || !ratioNums || ratioNums.length < 2) return null;

    const haveQty = parseFloat(ratioNums[0]);
    const wantQty = parseFloat(ratioNums[1]);
    if (!Number.isFinite(haveQty) || !Number.isFinite(wantQty) || haveQty <= 0 || wantQty <= 0) {
      return null;
    }

    const unitPrice = Number((wantQty / haveQty).toFixed(4));
    const unit = normalizeUnitText(wantName || leftText);

    return {
      row,
      name: haveName,
      price: unitPrice,
      unit,
      side: 'ask',
      mode: 'trade2_exchange',
    };
  }

  function collectPageListings() {
    const isExchange = window.location.pathname.includes('/exchange/');
    const rows = Array.from(document.querySelectorAll('.resultset .row[data-id], .exchange .row[data-id], .resultset .row'));
    const parsed = [];
    for (const row of rows) {
      const item = isExchange ? (extractExchangeRow(row) || extractStandardRow(row)) : extractStandardRow(row);
      if (item) parsed.push(item);
    }
    return {
      mode: isExchange ? 'trade2_exchange' : 'trade2_search',
      listings: parsed,
    };
  }

  function clearOldPopover(container) {
    const existing = container.querySelector('.atlas-alert-popover');
    if (existing) existing.remove();
  }

  function openAlertPopover(container, itemName, defaultPrice, defaultUnit, league) {
    clearOldPopover(container);

    const pop = document.createElement('div');
    pop.className = 'atlas-alert-popover';

    const title = document.createElement('div');
    title.className = 'atlas-pop-title';
    title.textContent = '创建价格监控 · ' + itemName;
    pop.appendChild(title);

    const row = document.createElement('div');
    row.className = 'atlas-pop-row';

    const condSelect = document.createElement('select');
    condSelect.className = 'atlas-input';
    const optBelow = document.createElement('option');
    optBelow.value = 'below';
    optBelow.textContent = '低于抄底';
    const optAbove = document.createElement('option');
    optAbove.value = 'above';
    optAbove.textContent = '高于出货';
    condSelect.appendChild(optBelow);
    condSelect.appendChild(optAbove);

    const priceInput = document.createElement('input');
    priceInput.type = 'number';
    priceInput.step = '0.1';
    priceInput.min = '0.01';
    priceInput.className = 'atlas-input atlas-input-num';
    priceInput.value = String(Number((defaultPrice * 0.9).toFixed(2)));

    const unitSelect = document.createElement('select');
    unitSelect.className = 'atlas-input';
    ['exalted', 'divine', 'chaos'].forEach((u) => {
      const o = document.createElement('option');
      o.value = u;
      o.textContent = unitShort(u);
      if (u === defaultUnit) o.selected = true;
      unitSelect.appendChild(o);
    });

    row.appendChild(condSelect);
    row.appendChild(priceInput);
    row.appendChild(unitSelect);
    pop.appendChild(row);

    const actions = document.createElement('div');
    actions.className = 'atlas-pop-actions';

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'atlas-btn atlas-btn-primary';
    saveBtn.textContent = '保存预警';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'atlas-btn';
    cancelBtn.textContent = '取消';

    const feedback = document.createElement('span');
    feedback.className = 'atlas-pop-msg';

    cancelBtn.addEventListener('click', () => pop.remove());
    saveBtn.addEventListener('click', async () => {
      const targetVal = parseFloat(priceInput.value);
      if (!Number.isFinite(targetVal) || targetVal <= 0) {
        feedback.textContent = '请输入有效目标价';
        return;
      }
      saveBtn.disabled = true;
      feedback.textContent = '写入中...';
      try {
        await gmRequest('POST', '/api/helper/alerts', {
          item_name: itemName,
          league,
          condition: condSelect.value,
          target_price: targetVal,
          unit: unitSelect.value,
          notes: '由 Trade2 油猴插件一键创建',
        });
        feedback.textContent = '监控已保存';
        setTimeout(() => pop.remove(), 900);
      } catch (err) {
        feedback.textContent = err.message || '写入失败';
        saveBtn.disabled = false;
      }
    });

    actions.appendChild(saveBtn);
    actions.appendChild(cancelBtn);
    actions.appendChild(feedback);
    pop.appendChild(actions);

    container.appendChild(pop);
  }

  function renderRowBadge(listing, lookupData, league) {
    const mountTarget = listing.row.querySelector('.right .details, .right, .middle') || listing.row;
    const oldBar = mountTarget.querySelector('.atlas-badge-bar');
    if (oldBar) oldBar.remove();

    const bar = document.createElement('div');
    bar.className = 'atlas-badge-bar';

    const info = document.createElement('span');
    info.className = 'atlas-tag atlas-tag-neutral';

    if (lookupData && lookupData.found && Number.isFinite(lookupData.avg_price)) {
      const avg = lookupData.avg_price;
      const avgUnit = lookupData.unit || 'exalted';
      const change24h = typeof lookupData.change_24h === 'number' ? lookupData.change_24h : null;

      let ratioDiffPct = null;
      if (listing.unit === avgUnit && avg > 0) {
        ratioDiffPct = ((listing.price - avg) / avg) * 100;
      }

      const isUnderpriced = ratioDiffPct !== null && ratioDiffPct <= -12;
      const isSpiking = change24h !== null && change24h >= 15;

      if (isUnderpriced) {
        info.className = 'atlas-tag atlas-tag-deal';
        info.textContent =
          '低价 ' + ratioDiffPct.toFixed(1) + '% · 均价 ' + formatNum(avg, avgUnit);
      } else if (isSpiking) {
        info.className = 'atlas-tag atlas-tag-spike';
        info.textContent =
          '异动 +' + change24h.toFixed(1) + '% (24h) · 均价 ' + formatNum(avg, avgUnit);
      } else {
        const changeTxt = change24h !== null ? ' · 24h ' + (change24h >= 0 ? '+' : '') + change24h.toFixed(1) + '%' : '';
        info.textContent = 'Atlas 均价 ' + formatNum(avg, avgUnit) + changeTxt;
      }
    } else {
      info.textContent = 'Atlas 暂无样本（可点击同步喂数）';
    }

    bar.appendChild(info);

    const alertBtn = document.createElement('button');
    alertBtn.type = 'button';
    alertBtn.className = 'atlas-mini-btn';
    alertBtn.textContent = '监控';
    alertBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openAlertPopover(bar, listing.name, listing.price, listing.unit, league);
    });
    bar.appendChild(alertBtn);

    const analyzeLink = document.createElement('a');
    analyzeLink.className = 'atlas-mini-btn';
    analyzeLink.textContent = '主站分析';
    analyzeLink.target = '_blank';
    analyzeLink.rel = 'noopener noreferrer';
    const endpoint = getSafeEndpoint();
    analyzeLink.href =
      endpoint +
      '/?tab=spikes&item=' +
      encodeURIComponent(listing.name) +
      '&league=' +
      encodeURIComponent(league);
    bar.appendChild(analyzeLink);

    mountTarget.appendChild(bar);
  }

  let lookupTimer = null;
  async function runAutoLookup(statusCallback) {
    if (!isAutoTagEnabled()) return;
    const { listings } = collectPageListings();
    if (listings.length === 0) return;

    const league = detectLeagueFromPage();
    const uniqueNames = Array.from(new Set(listings.map((l) => l.name))).slice(0, 80);

    try {
      const resp = await gmRequest('POST', '/api/helper/lookup', {
        league,
        items: uniqueNames,
      });
      const lookupMap = new Map();
      if (resp && Array.isArray(resp.results)) {
        for (const r of resp.results) {
          lookupMap.set(String(r.query || '').toLowerCase(), r);
        }
      }
      for (const listing of listings) {
        const match = lookupMap.get(listing.name.toLowerCase()) || null;
        renderRowBadge(listing, match, league);
      }
      if (statusCallback) {
        statusCallback('已标价 ' + listings.length + ' 条挂单');
      }
    } catch (err) {
      if (statusCallback) {
        statusCallback('查询失败: ' + (err.message || '未知错误'));
      }
    }
  }

  function scheduleLookup(statusCallback) {
    if (lookupTimer) clearTimeout(lookupTimer);
    lookupTimer = setTimeout(() => runAutoLookup(statusCallback), 700);
  }

  function mountHud() {
    if (document.getElementById('atlas-helper-hud')) return;

    GM_addStyle(\`
      #atlas-helper-hud {
        position: fixed;
        right: 18px;
        bottom: 18px;
        z-index: 99999;
        width: 292px;
        background: #13161C;
        color: #E6EAF2;
        border: 1px solid #2A3040;
        border-radius: 8px;
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        font-size: 12px;
      }
      .atlas-hud-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 12px;
        border-bottom: 1px solid #252A36;
        cursor: pointer;
        user-select: none;
      }
      .atlas-hud-title {
        font-weight: 600;
        color: #E4C07A;
        letter-spacing: 0.02em;
      }
      .atlas-hud-body {
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .atlas-hud-body.hidden {
        display: none;
      }
      .atlas-field {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .atlas-field label {
        color: #94A0B8;
        font-size: 11px;
      }
      .atlas-input {
        background: #0C0E12;
        border: 1px solid #2A3040;
        color: #E6EAF2;
        border-radius: 5px;
        padding: 6px 8px;
        font-size: 12px;
        outline: none;
      }
      .atlas-input:focus {
        border-color: #C89B53;
      }
      .atlas-input-num {
        width: 78px;
      }
      .atlas-toggle-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        color: #CBD3E1;
      }
      .atlas-btn-row {
        display: flex;
        gap: 8px;
      }
      .atlas-btn {
        background: #1E2330;
        color: #E6EAF2;
        border: 1px solid #30384A;
        border-radius: 5px;
        padding: 6px 10px;
        font-size: 12px;
        cursor: pointer;
      }
      .atlas-btn:hover {
        background: #282F40;
      }
      .atlas-btn-primary {
        background: #C89B53;
        color: #0C0E12;
        border-color: #C89B53;
        font-weight: 600;
        flex: 1;
      }
      .atlas-btn-primary:hover {
        background: #D9AF6B;
      }
      .atlas-hud-status {
        color: #94A0B8;
        font-size: 11px;
        line-height: 1.4;
        min-height: 16px;
      }
      .atlas-badge-bar {
        margin-top: 6px;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        position: relative;
      }
      .atlas-tag {
        padding: 2px 7px;
        border-radius: 4px;
        font-size: 11px;
        font-family: ui-monospace, SFMono-Regular, monospace;
        border: 1px solid transparent;
      }
      .atlas-tag-neutral {
        background: #181C24;
        border-color: #2D3546;
        color: #CBD3E1;
      }
      .atlas-tag-deal {
        background: rgba(34, 197, 94, 0.16);
        border-color: rgba(34, 197, 94, 0.5);
        color: #4ADE80;
        font-weight: 600;
      }
      .atlas-tag-spike {
        background: rgba(234, 179, 8, 0.16);
        border-color: rgba(234, 179, 8, 0.5);
        color: #FACC15;
        font-weight: 600;
      }
      .atlas-mini-btn {
        background: #1C202B;
        border: 1px solid #30384A;
        color: #E6EAF2;
        border-radius: 4px;
        padding: 2px 7px;
        font-size: 11px;
        text-decoration: none;
        cursor: pointer;
      }
      .atlas-mini-btn:hover {
        border-color: #C89B53;
        color: #E4C07A;
      }
      .atlas-alert-popover {
        width: 100%;
        margin-top: 6px;
        padding: 8px;
        background: #11141B;
        border: 1px solid #323A4C;
        border-radius: 6px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .atlas-pop-title {
        color: #E4C07A;
        font-size: 11px;
        font-weight: 600;
      }
      .atlas-pop-row, .atlas-pop-actions {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .atlas-pop-msg {
        font-size: 11px;
        color: #94A0B8;
      }
    \`);

    const hud = document.createElement('div');
    hud.id = 'atlas-helper-hud';

    const header = document.createElement('div');
    header.className = 'atlas-hud-header';

    const title = document.createElement('span');
    title.className = 'atlas-hud-title';
    title.textContent = 'PoE2 Market Atlas';

    const toggleIcon = document.createElement('span');
    let collapsed = Boolean(GM_getValue(STORE_COLLAPSED, false));
    toggleIcon.textContent = collapsed ? '展开' : '收起';

    header.appendChild(title);
    header.appendChild(toggleIcon);
    hud.appendChild(header);

    const body = document.createElement('div');
    body.className = collapsed ? 'atlas-hud-body hidden' : 'atlas-hud-body';

    header.addEventListener('click', () => {
      collapsed = !collapsed;
      GM_setValue(STORE_COLLAPSED, collapsed);
      body.className = collapsed ? 'atlas-hud-body hidden' : 'atlas-hud-body';
      toggleIcon.textContent = collapsed ? '展开' : '收起';
    });

    // Endpoint input
    const epField = document.createElement('div');
    epField.className = 'atlas-field';
    const epLabel = document.createElement('label');
    epLabel.textContent = '主站端点 URL';
    const epInput = document.createElement('input');
    epInput.type = 'url';
    epInput.className = 'atlas-input';
    epInput.value = getSafeEndpoint();
    epInput.addEventListener('change', () => {
      GM_setValue(STORE_ENDPOINT, epInput.value.trim());
      setStatus('已保存主站地址');
    });
    epField.appendChild(epLabel);
    epField.appendChild(epInput);
    body.appendChild(epField);

    // Token input
    const tokField = document.createElement('div');
    tokField.className = 'atlas-field';
    const tokLabel = document.createElement('label');
    tokLabel.textContent = 'ATLAS_INGEST_TOKEN（可选）';
    const tokInput = document.createElement('input');
    tokInput.type = 'password';
    tokInput.className = 'atlas-input';
    tokInput.placeholder = '留空则使用本地调试模式';
    tokInput.value = getToken();
    tokInput.addEventListener('change', () => {
      GM_setValue(STORE_TOKEN, tokInput.value.trim());
      setStatus('已更新 Token');
    });
    tokField.appendChild(tokLabel);
    tokField.appendChild(tokInput);
    body.appendChild(tokField);

    // Auto-tag switch
    const autoRow = document.createElement('label');
    autoRow.className = 'atlas-toggle-row';
    const autoText = document.createElement('span');
    autoText.textContent = '自动标价（低价标绿 / 异动标黄）';
    const autoCheck = document.createElement('input');
    autoCheck.type = 'checkbox';
    autoCheck.checked = isAutoTagEnabled();
    autoCheck.addEventListener('change', () => {
      GM_setValue(STORE_AUTOTAG, autoCheck.checked);
      if (autoCheck.checked) {
        scheduleLookup(setStatus);
      }
    });
    autoRow.appendChild(autoText);
    autoRow.appendChild(autoCheck);
    body.appendChild(autoRow);

    // Action buttons
    const btnRow = document.createElement('div');
    btnRow.className = 'atlas-btn-row';

    const syncBtn = document.createElement('button');
    syncBtn.type = 'button';
    syncBtn.className = 'atlas-btn atlas-btn-primary';
    syncBtn.textContent = '同步本页挂单';

    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'atlas-btn';
    refreshBtn.textContent = '刷新标价';

    btnRow.appendChild(syncBtn);
    btnRow.appendChild(refreshBtn);
    body.appendChild(btnRow);

    const statusEl = document.createElement('div');
    statusEl.className = 'atlas-hud-status';
    statusEl.textContent = '就绪 · 联赛: ' + detectLeagueFromPage();
    body.appendChild(statusEl);

    function setStatus(msg) {
      statusEl.textContent = msg;
    }

    syncBtn.addEventListener('click', async () => {
      const { mode, listings } = collectPageListings();
      if (listings.length === 0) {
        setStatus('当前页面未检测到可同步挂单');
        return;
      }
      const league = detectLeagueFromPage();
      syncBtn.disabled = true;
      setStatus('正在去极值同步 ' + listings.length + ' 条挂单...');
      try {
        const res = await gmRequest('POST', '/api/helper/ingest', {
          league,
          source: mode,
          listings: listings.map((l) => ({
            name: l.name,
            price: l.price,
            unit: l.unit,
            side: l.side,
          })),
        });
        setStatus(
          '同步成功: 更新 ' +
            res.items_updated +
            ' 项（剔除低价钓鱼 ' +
            res.total_dropped_low +
            ' 条 / 异常高价 ' +
            res.total_dropped_high +
            ' 条）'
        );
        if (isAutoTagEnabled()) {
          scheduleLookup(setStatus);
        }
      } catch (err) {
        setStatus('同步失败: ' + (err.message || '未知错误'));
      } finally {
        syncBtn.disabled = false;
      }
    });

    refreshBtn.addEventListener('click', () => {
      setStatus('正在查询主站行情...');
      runAutoLookup(setStatus);
    });

    hud.appendChild(body);
    document.body.appendChild(hud);

    const observer = new MutationObserver(() => {
      if (isAutoTagEnabled()) {
        scheduleLookup(setStatus);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    if (isAutoTagEnabled()) {
      scheduleLookup(setStatus);
    }
  }

  mountHud();
})();
`;
}
