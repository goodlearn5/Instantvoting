const TOKEN_KEY = 'election2026_admin_token';
const API_KEY = 'election2026_api_url';

const state = {
  apiBase: '',
  token: sessionStorage.getItem(TOKEN_KEY) || '',
  adminState: null,
  metrics: null,
  national: null,
  mayors: null,
};

const els = {
  loginView: document.getElementById('loginView'),
  consoleView: document.getElementById('consoleView'),
  logoutBtn: document.getElementById('logoutBtn'),
  loginForm: document.getElementById('loginForm'),
  apiBaseInput: document.getElementById('apiBaseInput'),
  passwordInput: document.getElementById('passwordInput'),
  loginError: document.getElementById('loginError'),
  toastMsg: document.getElementById('toastMsg'),
  metricsGrid: document.getElementById('metricsGrid'),
  cfgActiveProfile: document.getElementById('cfgActiveProfile'),
  cfgElectionStatus: document.getElementById('cfgElectionStatus'),
  cfgTargetDate: document.getElementById('cfgTargetDate'),
  cfgBannerText: document.getElementById('cfgBannerText'),
  cfgFastMs: document.getElementById('cfgFastMs'),
  cfgSlowMs: document.getElementById('cfgSlowMs'),
  cfgCouncilorMs: document.getElementById('cfgCouncilorMs'),
  cfgPollingPaused: document.getElementById('cfgPollingPaused'),
  saveSettingsBtn: document.getElementById('saveSettingsBtn'),
  publishStaticBtn: document.getElementById('publishStaticBtn'),
  adminSimSpeed: document.getElementById('adminSimSpeed'),
  adminSimStartBtn: document.getElementById('adminSimStartBtn'),
  adminSimPauseBtn: document.getElementById('adminSimPauseBtn'),
  adminSimStepBtn: document.getElementById('adminSimStepBtn'),
  adminSimFinishBtn: document.getElementById('adminSimFinishBtn'),
  adminSimResetBtn: document.getElementById('adminSimResetBtn'),
  adminSimPreview: document.getElementById('adminSimPreview'),
  sourcesTbody: document.getElementById('sourcesTbody'),
  addSourceBtn: document.getElementById('addSourceBtn'),
  saveSourcesBtn: document.getElementById('saveSourcesBtn'),
  testSourceUrl: document.getElementById('testSourceUrl'),
  runSourceTestBtn: document.getElementById('runSourceTestBtn'),
  sourceTestOutput: document.getElementById('sourceTestOutput'),
  ovScopeSelect: document.getElementById('ovScopeSelect'),
  ovCandSelect: document.getElementById('ovCandSelect'),
  ovElectedSelect: document.getElementById('ovElectedSelect'),
  ovStationInputs: document.getElementById('ovStationInputs'),
  applyOverrideBtn: document.getElementById('applyOverrideBtn'),
  clearAllOverridesBtn: document.getElementById('clearAllOverridesBtn'),
  activeOverridesList: document.getElementById('activeOverridesList'),
  presRosterList: document.getElementById('presRosterList'),
  addPresTicketBtn: document.getElementById('addPresTicketBtn'),
  savePresRosterBtn: document.getElementById('savePresRosterBtn'),
  partyRosterList: document.getElementById('partyRosterList'),
  addPartyRosterBtn: document.getElementById('addPartyRosterBtn'),
  savePartyRosterBtn: document.getElementById('savePartyRosterBtn'),
  legRosterDistSelect: document.getElementById('legRosterDistSelect'),
  legRosterQuotaInput: document.getElementById('legRosterQuotaInput'),
  legRosterCandList: document.getElementById('legRosterCandList'),
  addLegCandBtn: document.getElementById('addLegCandBtn'),
  saveLegRosterBtn: document.getElementById('saveLegRosterBtn'),
  curPwInput: document.getElementById('curPwInput'),
  newPwInput: document.getElementById('newPwInput'),
  changePwBtn: document.getElementById('changePwBtn'),
  auditTbody: document.getElementById('auditTbody'),
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function toast(msg, isErr = false) {
  els.toastMsg.hidden = false;
  els.toastMsg.className = `toast ${isErr ? 'err' : ''}`;
  els.toastMsg.textContent = msg;
  setTimeout(() => {
    els.toastMsg.hidden = true;
  }, 3500);
}

async function apiFetch(path, opts = {}) {
  const base = state.apiBase ? state.apiBase.replace(/\/$/, '') : '';
  const headers = { ...(opts.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  if (opts.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${base}${path}`, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/api/admin/login') {
    sessionStorage.removeItem(TOKEN_KEY);
    state.token = '';
    els.loginView.hidden = false;
    els.consoleView.hidden = true;
    els.logoutBtn.hidden = true;
    throw new Error('登入逾時，請重新登入');
  }
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function loadAdminState() {
  const [stRes, natRes, mayRes] = await Promise.all([
    apiFetch('/api/admin/state'),
    apiFetch('/api/national'),
    apiFetch('/api/votes').catch(() => null),
  ]);
  state.adminState = stRes.state;
  state.metrics = stRes.metrics;
  state.national = natRes;
  state.mayors = mayRes;
  renderAll();
}

function renderMetricsAndSettings() {
  const s = state.adminState;
  const m = state.metrics;
  if (!s || !m) return;

  const okCount = (m.health || []).filter((h) => h.status === 'ok').length;
  els.metricsGrid.innerHTML = `
    <div class="metric-card">
      <div class="muted" style="font-size:11px;">在線 SSE 觀眾數</div>
      <div class="metric-val mono">${m.sseClients} 人</div>
    </div>
    <div class="metric-card">
      <div class="muted" style="font-size:11px;">上游健康狀態 (2026來源)</div>
      <div class="metric-val mono">${okCount} / ${(m.health || []).length} 組正常</div>
    </div>
    <div class="metric-card">
      <div class="muted" style="font-size:11px;">伺服器運行 / 記憶體</div>
      <div class="metric-val mono">${m.uptimeSec}s ・ ${m.memoryMb}MB</div>
    </div>
    <div class="metric-card">
      <div class="muted" style="font-size:11px;">目前模擬開票進度</div>
      <div class="metric-val mono">${m.simulator?.progressPct || 0}%</div>
    </div>
  `;

  els.cfgActiveProfile.value = s.activeProfile;
  els.cfgElectionStatus.value = s.electionStatus;
  els.cfgTargetDate.value = s.targetDate || '';
  els.cfgBannerText.value = s.bannerText || '';
  els.cfgFastMs.value = s.pollingConfig?.fastMs || 5000;
  els.cfgSlowMs.value = s.pollingConfig?.slowMs || 20000;
  els.cfgCouncilorMs.value = s.pollingConfig?.councilorMs || 10000;
  els.cfgPollingPaused.checked = Boolean(s.pollingConfig?.paused);
}

function renderSimPreview() {
  const n = state.national;
  if (!n) return;
  const lead = n.presidential?.candidates?.[0];
  const parl = (n.parliament?.byParty || [])
    .map((p) => `${p.label} ${p.total}席`)
    .join(' ｜ ');
  els.adminSimPreview.innerHTML = `
    <div><strong>開票進度：</strong><span class="mono">${n.progressPct}%</span>（投開票所 ${n.stationProgress?.active || 0} / ${n.stationProgress?.total || 17795}）</div>
    <div style="margin-top:6px;"><strong>總統領先：</strong>${lead ? `${escapeHtml(lead.name)} (${lead.stats.median.toLocaleString()} 票)${lead.elected ? '【當選】' : ''}` : '—'}</div>
    <div style="margin-top:6px;"><strong>立院 113 席試算：</strong>${parl || '尚無開票數據'}</div>
  `;
}

function renderSources() {
  const sources = state.adminState?.customSources || [];
  els.sourcesTbody.innerHTML = sources
    .map(
      (src, idx) => `
        <tr data-src-idx="${idx}">
          <td><input type="checkbox" class="src-en" ${src.enabled !== false ? 'checked' : ''} /></td>
          <td><input type="text" class="src-id mono" value="${escapeHtml(src.id)}" style="width:82px;" /></td>
          <td><input type="text" class="src-name" value="${escapeHtml(src.name)}" style="width:105px;" /></td>
          <td><input type="color" class="src-color" value="${escapeHtml(src.color || '#38bdf8')}" /></td>
          <td>
            <select class="src-scope">
              <option value="both" ${src.scope === 'both' ? 'selected' : ''}>全部</option>
              <option value="national" ${src.scope === 'national' ? 'selected' : ''}>總統/立委</option>
              <option value="local-2026" ${src.scope === 'local-2026' ? 'selected' : ''}>2026地方</option>
            </select>
          </td>
          <td><input type="url" class="src-url" value="${escapeHtml(src.url || '')}" style="width:280px;" /></td>
          <td>
            <button class="btn" data-test-url="${escapeHtml(src.url || '')}" type="button">測試</button>
            <button class="btn btn-danger" data-rm-src="${idx}" type="button">刪</button>
          </td>
        </tr>
      `
    )
    .join('');
}

function populateOverrideSelectors() {
  const roster = state.adminState?.nationalRoster;
  if (!roster) return;
  const scopes = [
    { val: 'pres:national', label: '總統副總統・全國總票' },
    { val: 'party', label: '不分區政黨票・全國' },
    ...(roster.districts || []).map((d) => ({
      val: `leg:${d.id}`,
      label: `立委・${d.districtName}`,
    })),
    ...(state.mayors?.cities || []).map((c) => ({
      val: `mayor:${c.id}`,
      label: `2026市長・${c.name}`,
    })),
  ];

  const prevScope = els.ovScopeSelect.value;
  els.ovScopeSelect.innerHTML = scopes
    .map((s) => `<option value="${s.val}">${escapeHtml(s.label)}</option>`)
    .join('');
  if (prevScope && scopes.some((s) => s.val === prevScope)) {
    els.ovScopeSelect.value = prevScope;
  }
  populateOverrideCandidates();
}

function populateOverrideCandidates() {
  const scope = els.ovScopeSelect.value;
  const roster = state.adminState?.nationalRoster;
  if (!scope || !roster) return;

  let cands = [];
  if (scope === 'pres:national') {
    cands = (roster.presidential || []).map((c) => ({ key: `pres:national:${c.normName || c.name}`, label: `${c.number}. ${c.name}` }));
  } else if (scope === 'party') {
    cands = (roster.partyList || []).map((p) => ({ key: `party:${p.code}`, label: `${p.number}. ${p.shortName || p.name}` }));
  } else if (scope.startsWith('leg:')) {
    const distId = scope.slice(4);
    const dist = roster.districts.find((d) => d.id === distId);
    cands = (dist?.candidates || []).map((c) => ({ key: `leg:${distId}:${c.normName || c.name}`, label: `${c.number}. ${c.name} (${c.party})` }));
  } else if (scope.startsWith('mayor:')) {
    const cityId = scope.slice(6);
    const city = state.mayors?.cities?.find((c) => c.id === cityId);
    cands = (city?.candidates || []).map((c) => ({ key: `mayor:${cityId}:${c.normName}`, label: `${c.number || '-'}. ${c.name} (${c.party?.label || ''})` }));
  }

  els.ovCandSelect.innerHTML = cands
    .map((c) => `<option value="${escapeHtml(c.key)}">${escapeHtml(c.label)}</option>`)
    .join('');

  const stations = (state.adminState?.customSources || []).filter((s) => s.enabled);
  const key = els.ovCandSelect.value;
  const existingVotes = state.adminState?.manualOverrides?.votes?.[key] || {};
  const existingElected = state.adminState?.manualOverrides?.elected?.[key];
  els.ovElectedSelect.value =
    existingElected === true ? 'true' : existingElected === false ? 'false' : '';

  els.ovStationInputs.innerHTML = stations
    .map(
      (st) => `
        <label class="field">
          <span>${escapeHtml(st.name)} (${st.id})</span>
          <input type="number" min="0" data-ov-st="${st.id}" value="${existingVotes[st.id] ?? ''}" placeholder="留空不覆寫" />
        </label>
      `
    )
    .join('');
}

function renderOverridesList() {
  const ov = state.adminState?.manualOverrides || { votes: {}, elected: {} };
  const keys = Array.from(new Set([...Object.keys(ov.votes || {}), ...Object.keys(ov.elected || {})]));
  if (keys.length === 0) {
    els.activeOverridesList.innerHTML = `<span class="muted" style="font-size:12px;">目前沒有手動覆寫項目</span>`;
    return;
  }
  els.activeOverridesList.innerHTML = keys
    .map((k) => {
      const v = ov.votes?.[k];
      const e = ov.elected?.[k];
      return `
        <div class="override-item">
          <div>
            <strong class="mono">${escapeHtml(k)}</strong>
            <span class="muted mono" style="margin-left:8px;">
              ${v ? JSON.stringify(v) : ''} ${typeof e === 'boolean' ? `當選=${e}` : ''}
            </span>
          </div>
          <button class="btn btn-danger" data-del-ov="${escapeHtml(k)}" type="button">移除</button>
        </div>
      `;
    })
    .join('');
}

function renderRosterEditor() {
  const roster = state.adminState?.nationalRoster;
  if (!roster) return;

  els.presRosterList.innerHTML = (roster.presidential || [])
    .map(
      (p, idx) => `
        <div class="roster-row" data-pres-idx="${idx}">
          <input type="number" class="pr-no" value="${p.number}" />
          <input type="text" class="pr-name" value="${escapeHtml(p.name)}" placeholder="總統姓名" />
          <input type="text" class="pr-vice" value="${escapeHtml(p.viceName || '')}" placeholder="副總統姓名" />
          <input type="text" class="pr-party" value="${escapeHtml(p.party)}" placeholder="政黨" />
          <input type="number" step="0.01" class="pr-weight" value="${p.weight}" title="模擬得票權重" />
          <button class="btn btn-danger" data-rm-pres="${idx}" type="button">刪</button>
        </div>
      `
    )
    .join('');

  els.partyRosterList.innerHTML = (roster.partyList || [])
    .map(
      (p, idx) => `
        <div class="roster-row" data-party-idx="${idx}">
          <input type="number" class="pt-no" value="${p.number}" />
          <input type="text" class="pt-name" value="${escapeHtml(p.name)}" placeholder="政黨全名" />
          <input type="text" class="pt-short" value="${escapeHtml(p.shortName)}" placeholder="簡稱" />
          <input type="text" class="pt-code" value="${escapeHtml(p.code)}" placeholder="代碼" />
          <input type="number" step="0.005" class="pt-weight" value="${p.weight}" title="模擬權重" />
          <input type="color" class="pt-color" value="${escapeHtml(p.color || '#94a3b8')}" />
        </div>
      `
    )
    .join('');

  if (els.legRosterDistSelect.options.length === 0) {
    els.legRosterDistSelect.innerHTML = (roster.districts || [])
      .map((d) => `<option value="${d.id}">${escapeHtml(d.districtName)} (應選${d.quota})</option>`)
      .join('');
  }
  renderLegDistrictCandidates();
}

function renderLegDistrictCandidates() {
  const distId = els.legRosterDistSelect.value;
  const dist = state.adminState?.nationalRoster?.districts?.find((d) => d.id === distId);
  if (!dist) return;
  els.legRosterQuotaInput.value = dist.quota;
  els.legRosterCandList.innerHTML = (dist.candidates || [])
    .map(
      (c, idx) => `
        <div class="roster-row" data-leg-idx="${idx}">
          <input type="number" class="lc-no" value="${c.number}" />
          <input type="text" class="lc-name" value="${escapeHtml(c.name)}" placeholder="候選人姓名" />
          <input type="text" class="lc-party" value="${escapeHtml(c.party)}" placeholder="政黨" />
          <input type="number" step="0.01" class="lc-weight" value="${c.weight}" />
          <span></span>
          <button class="btn btn-danger" data-rm-lc="${idx}" type="button">刪</button>
        </div>
      `
    )
    .join('');
}

function renderAuditLog() {
  const logs = state.adminState?.auditLog || [];
  els.auditTbody.innerHTML = logs
    .map(
      (l) => `
        <tr>
          <td class="mono">${new Date(l.t).toLocaleString('zh-TW', { hour12: false })}</td>
          <td><span class="mono">${escapeHtml(l.action)}</span></td>
          <td>${escapeHtml(l.detail)}</td>
        </tr>
      `
    )
    .join('');
}

function renderAll() {
  renderMetricsAndSettings();
  renderSimPreview();
  renderSources();
  populateOverrideSelectors();
  renderOverridesList();
  renderRosterEditor();
  renderAuditLog();
}

// Tabs
document.querySelector('.admin-tabs').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-tab]');
  if (!btn) return;
  const tab = btn.dataset.tab;
  document.querySelectorAll('.admin-tab').forEach((b) => b.classList.toggle('active', b === btn));
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.hidden = p.dataset.panel !== tab;
  });
});

// Login / Logout
els.loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  els.loginError.hidden = true;
  state.apiBase = els.apiBaseInput.value.trim();
  if (state.apiBase) localStorage.setItem(API_KEY, state.apiBase);
  try {
    const data = await apiFetch('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password: els.passwordInput.value }),
    });
    state.token = data.token;
    sessionStorage.setItem(TOKEN_KEY, state.token);
    els.loginView.hidden = true;
    els.consoleView.hidden = false;
    els.logoutBtn.hidden = false;
    await loadAdminState();
  } catch (err) {
    els.loginError.hidden = false;
    els.loginError.textContent = err.message || '登入失敗';
  }
});

els.logoutBtn.addEventListener('click', () => {
  sessionStorage.removeItem(TOKEN_KEY);
  state.token = '';
  els.loginView.hidden = false;
  els.consoleView.hidden = true;
  els.logoutBtn.hidden = true;
});

// Tab 1 actions
els.saveSettingsBtn.addEventListener('click', async () => {
  try {
    await apiFetch('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify({
        activeProfile: els.cfgActiveProfile.value,
        electionStatus: els.cfgElectionStatus.value,
        targetDate: els.cfgTargetDate.value,
        bannerText: els.cfgBannerText.value,
        pollingConfig: {
          fastMs: Number(els.cfgFastMs.value),
          slowMs: Number(els.cfgSlowMs.value),
          councilorMs: Number(els.cfgCouncilorMs.value),
          paused: els.cfgPollingPaused.checked,
        },
      }),
    });
    toast('系統設定已儲存並透過 SSE 推播至全站');
    await loadAdminState();
  } catch (err) {
    toast(err.message, true);
  }
});

els.publishStaticBtn.addEventListener('click', async () => {
  try {
    const res = await apiFetch('/api/admin/publish-static', { method: 'POST' });
    toast(`已匯出快照至 docs/data/（${res.mayorCities}縣市 / ${res.councilorDistricts}議員區 / ${res.nationalDistricts}立委區）`);
    await loadAdminState();
  } catch (err) {
    toast(err.message, true);
  }
});

// Tab 2 simulator
async function sendSim(action) {
  try {
    const res = await apiFetch('/api/admin/simulator', {
      method: 'POST',
      body: JSON.stringify({ action, speed: Number(els.adminSimSpeed.value) || 1 }),
    });
    state.national = res.national;
    state.metrics.simulator = res.simulator;
    renderMetricsAndSettings();
    renderSimPreview();
    toast(`模擬器已執行：${action}（${res.simulator.progressPct}%）`);
  } catch (err) {
    toast(err.message, true);
  }
}

els.adminSimStartBtn.addEventListener('click', () => sendSim('start'));
els.adminSimPauseBtn.addEventListener('click', () => sendSim('pause'));
els.adminSimStepBtn.addEventListener('click', () => sendSim('step'));
els.adminSimFinishBtn.addEventListener('click', () => sendSim('finish'));
els.adminSimResetBtn.addEventListener('click', () => sendSim('reset'));

// Tab 3 sources
els.sourcesTbody.addEventListener('click', async (e) => {
  const testBtn = e.target.closest('[data-test-url]');
  if (testBtn) {
    els.testSourceUrl.value = testBtn.dataset.testUrl;
    els.runSourceTestBtn.click();
    return;
  }
  const rmBtn = e.target.closest('[data-rm-src]');
  if (rmBtn) {
    const idx = Number(rmBtn.dataset.rmSrc);
    state.adminState.customSources.splice(idx, 1);
    renderSources();
  }
});

els.addSourceBtn.addEventListener('click', () => {
  state.adminState.customSources.push({
    id: `custom${state.adminState.customSources.length + 1}`,
    name: '自訂媒體',
    color: '#38bdf8',
    enabled: true,
    scope: 'both',
    url: '',
    parserType: 'json',
  });
  renderSources();
});

els.saveSourcesBtn.addEventListener('click', async () => {
  try {
    const rows = Array.from(els.sourcesTbody.querySelectorAll('tr'));
    const sources = rows.map((tr) => ({
      enabled: tr.querySelector('.src-en').checked,
      id: tr.querySelector('.src-id').value.trim(),
      name: tr.querySelector('.src-name').value.trim(),
      color: tr.querySelector('.src-color').value,
      scope: tr.querySelector('.src-scope').value,
      url: tr.querySelector('.src-url').value.trim(),
    }));
    await apiFetch('/api/admin/sources', { method: 'PUT', body: JSON.stringify({ sources }) });
    toast('新聞台資料源設定已更新');
    await loadAdminState();
  } catch (err) {
    toast(err.message, true);
  }
});

els.runSourceTestBtn.addEventListener('click', async () => {
  els.sourceTestOutput.hidden = false;
  els.sourceTestOutput.textContent = '正在測試抓取中…';
  try {
    const res = await apiFetch('/api/admin/sources/test', {
      method: 'POST',
      body: JSON.stringify({ url: els.testSourceUrl.value }),
    });
    els.sourceTestOutput.textContent = JSON.stringify(res, null, 2);
  } catch (err) {
    els.sourceTestOutput.textContent = `測試失敗：${err.message}`;
  }
});

// Tab 4 overrides
els.ovScopeSelect.addEventListener('change', populateOverrideCandidates);
els.ovCandSelect.addEventListener('change', () => {
  const key = els.ovCandSelect.value;
  const existingVotes = state.adminState?.manualOverrides?.votes?.[key] || {};
  const existingElected = state.adminState?.manualOverrides?.elected?.[key];
  els.ovElectedSelect.value =
    existingElected === true ? 'true' : existingElected === false ? 'false' : '';
  els.ovStationInputs.querySelectorAll('[data-ov-st]').forEach((inp) => {
    inp.value = existingVotes[inp.dataset.ovSt] ?? '';
  });
});

els.applyOverrideBtn.addEventListener('click', async () => {
  const key = els.ovCandSelect.value;
  if (!key) return;
  const votes = {};
  els.ovStationInputs.querySelectorAll('[data-ov-st]').forEach((inp) => {
    if (inp.value !== '') votes[inp.dataset.ovSt] = Number(inp.value);
  });
  const eVal = els.ovElectedSelect.value;
  const elected = eVal === 'true' ? true : eVal === 'false' ? false : null;
  try {
    await apiFetch('/api/admin/overrides', {
      method: 'PUT',
      body: JSON.stringify({ action: 'set', key, votes, elected }),
    });
    toast(`已套用覆寫 ${key} 並即時推播`);
    await loadAdminState();
  } catch (err) {
    toast(err.message, true);
  }
});

els.clearAllOverridesBtn.addEventListener('click', async () => {
  try {
    await apiFetch('/api/admin/overrides', {
      method: 'PUT',
      body: JSON.stringify({ action: 'clearAll' }),
    });
    toast('已清空全部手動校票覆寫');
    await loadAdminState();
  } catch (err) {
    toast(err.message, true);
  }
});

els.activeOverridesList.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-del-ov]');
  if (!btn) return;
  try {
    await apiFetch('/api/admin/overrides', {
      method: 'PUT',
      body: JSON.stringify({ action: 'delete', key: btn.dataset.delOv }),
    });
    toast('已移除該筆覆寫');
    await loadAdminState();
  } catch (err) {
    toast(err.message, true);
  }
});

// Tab 5 roster
els.addPresTicketBtn.addEventListener('click', () => {
  const list = state.adminState.nationalRoster.presidential;
  list.push({ number: list.length + 1, name: '新總統候選人', viceName: '副總統候選人', party: '無黨籍', weight: 0.1 });
  renderRosterEditor();
});

els.presRosterList.addEventListener('click', (e) => {
  const rm = e.target.closest('[data-rm-pres]');
  if (!rm) return;
  state.adminState.nationalRoster.presidential.splice(Number(rm.dataset.rmPres), 1);
  renderRosterEditor();
});

els.savePresRosterBtn.addEventListener('click', async () => {
  const rows = Array.from(els.presRosterList.querySelectorAll('.roster-row'));
  const presidential = rows.map((r) => ({
    number: Number(r.querySelector('.pr-no').value),
    name: r.querySelector('.pr-name').value.trim(),
    viceName: r.querySelector('.pr-vice').value.trim(),
    party: r.querySelector('.pr-party').value.trim(),
    weight: Number(r.querySelector('.pr-weight').value),
  }));
  try {
    await apiFetch('/api/admin/roster', { method: 'PUT', body: JSON.stringify({ presidential }) });
    toast('總統候選人名單已儲存');
    await loadAdminState();
  } catch (err) {
    toast(err.message, true);
  }
});

els.addPartyRosterBtn.addEventListener('click', () => {
  const list = state.adminState.nationalRoster.partyList;
  list.push({ number: list.length + 1, name: '新政黨', shortName: '新政黨', code: `P${list.length + 1}`, color: '#94a3b8', weight: 0.02 });
  renderRosterEditor();
});

els.savePartyRosterBtn.addEventListener('click', async () => {
  const rows = Array.from(els.partyRosterList.querySelectorAll('.roster-row'));
  const partyList = rows.map((r) => ({
    number: Number(r.querySelector('.pt-no').value),
    name: r.querySelector('.pt-name').value.trim(),
    shortName: r.querySelector('.pt-short').value.trim(),
    code: r.querySelector('.pt-code').value.trim(),
    weight: Number(r.querySelector('.pt-weight').value),
    color: r.querySelector('.pt-color').value,
  }));
  try {
    await apiFetch('/api/admin/roster', { method: 'PUT', body: JSON.stringify({ partyList }) });
    toast('政黨票名單已儲存');
    await loadAdminState();
  } catch (err) {
    toast(err.message, true);
  }
});

els.legRosterDistSelect.addEventListener('change', renderLegDistrictCandidates);

els.addLegCandBtn.addEventListener('click', () => {
  const dist = state.adminState.nationalRoster.districts.find((d) => d.id === els.legRosterDistSelect.value);
  if (!dist) return;
  dist.candidates.push({ number: dist.candidates.length + 1, name: '新立委候選人', party: '無黨籍', weight: 0.2 });
  renderLegDistrictCandidates();
});

els.legRosterCandList.addEventListener('click', (e) => {
  const rm = e.target.closest('[data-rm-lc]');
  if (!rm) return;
  const dist = state.adminState.nationalRoster.districts.find((d) => d.id === els.legRosterDistSelect.value);
  if (!dist) return;
  dist.candidates.splice(Number(rm.dataset.rmLc), 1);
  renderLegDistrictCandidates();
});

els.saveLegRosterBtn.addEventListener('click', async () => {
  const distId = els.legRosterDistSelect.value;
  const rows = Array.from(els.legRosterCandList.querySelectorAll('.roster-row'));
  const candidates = rows.map((r) => ({
    number: Number(r.querySelector('.lc-no').value),
    name: r.querySelector('.lc-name').value.trim(),
    party: r.querySelector('.lc-party').value.trim(),
    weight: Number(r.querySelector('.lc-weight').value),
  }));
  try {
    await apiFetch('/api/admin/roster', {
      method: 'PUT',
      body: JSON.stringify({
        district: {
          id: distId,
          quota: Number(els.legRosterQuotaInput.value) || 1,
          candidates,
        },
      }),
    });
    toast(`已儲存選區 ${distId} 候選人名單`);
    await loadAdminState();
  } catch (err) {
    toast(err.message, true);
  }
});

// Tab 6 password
els.changePwBtn.addEventListener('click', async () => {
  try {
    await apiFetch('/api/admin/password', {
      method: 'PUT',
      body: JSON.stringify({
        currentPassword: els.curPwInput.value,
        newPassword: els.newPwInput.value,
      }),
    });
    els.curPwInput.value = '';
    els.newPwInput.value = '';
    toast('管理員密碼已變更');
    await loadAdminState();
  } catch (err) {
    toast(err.message, true);
  }
});

// Boot
async function boot() {
  const params = new URLSearchParams(window.location.search);
  state.apiBase = params.get('api') || localStorage.getItem(API_KEY) || '';
  els.apiBaseInput.value = state.apiBase;

  if (state.token) {
    try {
      els.loginView.hidden = true;
      els.consoleView.hidden = false;
      els.logoutBtn.hidden = false;
      await loadAdminState();
    } catch {
      // Token invalid -> login shown
    }
  }
}

boot();
