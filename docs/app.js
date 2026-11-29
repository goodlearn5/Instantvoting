import {
  detectMode,
  loadStaticBaselines,
  mergeStaticBaseline,
  pollDirectCouncilors,
  pollDirectMayors,
} from './client-live.js';
import {
  renderLegislativeHtml,
  renderPartyListHtml,
  renderPresidentialHtml,
  simulateNationalProgress,
} from './national-ui.js';

const GROUPS = ['全部', '六都', '北部', '中部', '南部', '東部', '離島'];

const CUSTOM_STORAGE_KEY = 'election2026_custom_board_v1';

const DEFAULT_CUSTOM_BOARD = {
  scale: 100,
  locked: false,
  items: [
    { uid: 'm:taipei', type: 'mayor', cityId: 'taipei', span: 6, maxRows: 4, fontScale: 100, maxHeight: 0 },
    { uid: 'm:new-taipei', type: 'mayor', cityId: 'new-taipei', span: 6, maxRows: 4, fontScale: 100, maxHeight: 0 },
    { uid: 'm:taichung', type: 'mayor', cityId: 'taichung', span: 6, maxRows: 4, fontScale: 100, maxHeight: 0 },
    { uid: 'm:kaohsiung', type: 'mayor', cityId: 'kaohsiung', span: 6, maxRows: 4, fontScale: 100, maxHeight: 0 },
    { uid: 'c:taipei:1', type: 'councilor', cityId: 'taipei', districtNo: 1, span: 6, maxRows: 8, fontScale: 100, maxHeight: 360 },
    { uid: 'c:new-taipei:1', type: 'councilor', cityId: 'new-taipei', districtNo: 1, span: 6, maxRows: 8, fontScale: 100, maxHeight: 360 },
  ],
};

function loadInitialCustomBoard() {
  try {
    if (window.location.hash.startsWith('#board=')) {
      const encoded = window.location.hash.slice('#board='.length);
      const json = decodeURIComponent(escape(atob(encoded)));
      const parsed = JSON.parse(json);
      if (parsed && Array.isArray(parsed.items)) {
        return {
          scale: Number(parsed.scale) || 100,
          locked: Boolean(parsed.locked),
          items: parsed.items,
          fromHash: true,
        };
      }
    }
  } catch {
    // Ignore malformed hash
  }
  try {
    const raw = localStorage.getItem(CUSTOM_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.items)) {
        return {
          scale: Number(parsed.scale) || 100,
          locked: Boolean(parsed.locked),
          items: parsed.items,
        };
      }
    }
  } catch {
    // Ignore storage errors
  }
  return structuredClone(DEFAULT_CUSTOM_BOARD);
}

const initialBoard = loadInitialCustomBoard();

const state = {
  mode: 'detecting', // 'server' | 'static'
  apiBase: '',
  activeProfile: 'national-next', // 'national-next' | 'local-2026'
  activeView: initialBoard.fromHash ? 'custom' : 'presidential', // 'presidential' | 'legislative' | 'partylist' | 'mayors' | 'councilors' | 'custom'
  publicConfig: null,
  nationalSnapshot: null,
  nationalBaseSnapshot: null,
  snapshot: null,
  councilorSnapshot: null,
  paused: false,
  selectedGroup: '全部',
  searchQuery: '',
  sortMetric: 'median',
  majorOnly: false,
  hiddenStations: new Set(),
  openDrawers: new Set(),
  expandedPresCities: new Set(),
  selectedLegCity: 'taipei',
  legSearch: '',
  legSortMetric: 'median',
  cityDetails: new Map(),
  prevVotes: new Map(),
  selectedCouncilorCity: null,
  councilorSearch: '',
  councilorSortMetric: 'median',
  activeDistrictsOnly: false,
  hiddenCouncilorStations: new Set(),
  sseStatus: 'connecting',
  directPollCount: 0,
  clientSimPct: 0,
  clientSimTimer: null,
  customBoard: {
    scale: initialBoard.scale,
    locked: initialBoard.locked,
    items: initialBoard.items,
  },
  isDragging: false,
  dragSourceUid: null,
  pickersInitialized: false,
  proxyUrl: localStorage.getItem('election2026_proxy_url') || '',
};

const els = {
  bannerBar: document.getElementById('bannerBar'),
  countdownBadge: document.getElementById('countdownBadge'),
  profNationalBtn: document.getElementById('profNationalBtn'),
  profLocal2026Btn: document.getElementById('profLocal2026Btn'),
  simBar: document.getElementById('simBar'),
  simStatusText: document.getElementById('simStatusText'),
  simPlayBtn: document.getElementById('simPlayBtn'),
  simStepBtn: document.getElementById('simStepBtn'),
  simFinishBtn: document.getElementById('simFinishBtn'),
  simResetBtn: document.getElementById('simResetBtn'),
  modeBadge: document.getElementById('modeBadge'),
  sseStatus: document.getElementById('sseStatus'),
  sseText: document.getElementById('sseText'),
  lastUpdateText: document.getElementById('lastUpdateText'),
  connSettingsBtn: document.getElementById('connSettingsBtn'),
  togglePauseBtn: document.getElementById('togglePauseBtn'),
  refreshNowBtn: document.getElementById('refreshNowBtn'),
  healthBar: document.getElementById('healthBar'),
  tabPresidential: document.getElementById('tabPresidential'),
  tabLegislative: document.getElementById('tabLegislative'),
  tabPartyList: document.getElementById('tabPartyList'),
  tabMayors: document.getElementById('tabMayors'),
  tabCouncilors: document.getElementById('tabCouncilors'),
  tabCustom: document.getElementById('tabCustom'),
  councilorCountBadge: document.getElementById('councilorCountBadge'),
  customCountBadge: document.getElementById('customCountBadge'),
  kpiStrip: document.getElementById('kpiStrip'),
  presidentialView: document.getElementById('presidentialView'),
  legislativeView: document.getElementById('legislativeView'),
  partyListView: document.getElementById('partyListView'),
  legislativeCityTabs: document.getElementById('legislativeCityTabs'),
  legislativeSearchInput: document.getElementById('legislativeSearchInput'),
  legislativeSortMetric: document.getElementById('legislativeSortMetric'),
  legislativeGrid: document.getElementById('legislativeGrid'),
  mayorsView: document.getElementById('mayorsView'),
  councilorsView: document.getElementById('councilorsView'),
  customView: document.getElementById('customView'),
  regionTabs: document.getElementById('regionTabs'),
  searchInput: document.getElementById('searchInput'),
  sortMetric: document.getElementById('sortMetric'),
  majorOnlyToggle: document.getElementById('majorOnlyToggle'),
  stationToggles: document.getElementById('stationToggles'),
  citiesGrid: document.getElementById('citiesGrid'),
  councilorCityTabs: document.getElementById('councilorCityTabs'),
  partySeatsBar: document.getElementById('partySeatsBar'),
  councilorSearchInput: document.getElementById('councilorSearchInput'),
  councilorSortMetric: document.getElementById('councilorSortMetric'),
  activeDistrictsOnlyToggle: document.getElementById('activeDistrictsOnlyToggle'),
  councilorStationToggles: document.getElementById('councilorStationToggles'),
  districtsGrid: document.getElementById('districtsGrid'),
  addNationalSelect: document.getElementById('addNationalSelect'),
  addNationalBtn: document.getElementById('addNationalBtn'),
  addMayorSelect: document.getElementById('addMayorSelect'),
  addMayorBtn: document.getElementById('addMayorBtn'),
  addCouncilorCitySelect: document.getElementById('addCouncilorCitySelect'),
  addCouncilorDistSelect: document.getElementById('addCouncilorDistSelect'),
  addCouncilorBtn: document.getElementById('addCouncilorBtn'),
  presetSix: document.getElementById('presetSix'),
  presetMixed: document.getElementById('presetMixed'),
  presetElected: document.getElementById('presetElected'),
  clearBoardBtn: document.getElementById('clearBoardBtn'),
  boardScaleRange: document.getElementById('boardScaleRange'),
  boardScaleValue: document.getElementById('boardScaleValue'),
  lockBoardBtn: document.getElementById('lockBoardBtn'),
  shareBoardBtn: document.getElementById('shareBoardBtn'),
  customGrid: document.getElementById('customGrid'),
};

function saveCustomBoard() {
  try {
    localStorage.setItem(CUSTOM_STORAGE_KEY, JSON.stringify(state.customBoard));
  } catch {
    // Ignore storage quota error
  }
  els.customCountBadge.textContent = `${state.customBoard.items.length} 張`;
}

function makeItemUid(type, cityId, districtNo) {
  if (type === 'pres') return 'p:national';
  if (type === 'party') return 'pr:national';
  if (type === 'leg') return `l:${cityId}`;
  return type === 'mayor' ? `m:${cityId}` : `c:${cityId}:${districtNo}`;
}

function isPinned(type, cityId, districtNo) {
  const uid = makeItemUid(type, cityId, districtNo);
  return state.customBoard.items.some((it) => it.uid === uid);
}

function togglePinItem(type, cityId, districtNo = null) {
  const uid = makeItemUid(type, cityId, districtNo);
  const idx = state.customBoard.items.findIndex((it) => it.uid === uid);
  if (idx > -1) {
    state.customBoard.items.splice(idx, 1);
  } else {
    if (type === 'pres') {
      state.customBoard.items.push({ uid, type: 'pres', span: 12, maxRows: 0, fontScale: 100, maxHeight: 0 });
    } else if (type === 'party') {
      state.customBoard.items.push({ uid, type: 'party', span: 12, maxRows: 9, fontScale: 100, maxHeight: 0 });
    } else if (type === 'leg') {
      state.customBoard.items.push({ uid, type: 'leg', districtId: cityId, span: 6, maxRows: 5, fontScale: 100, maxHeight: 0 });
    } else {
      state.customBoard.items.push(
        type === 'mayor'
          ? { uid, type: 'mayor', cityId, span: 6, maxRows: 4, fontScale: 100, maxHeight: 0 }
          : {
              uid,
              type: 'councilor',
              cityId,
              districtNo: Number(districtNo),
              span: 6,
              maxRows: 8,
              fontScale: 100,
              maxHeight: 360,
            }
      );
    }
  }
  saveCustomBoard();
}

function fmtNum(val) {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return val.toLocaleString('zh-TW');
}

function fmtTime(ts) {
  if (!ts) return '--:--:--';
  return new Date(ts).toLocaleTimeString('zh-TW', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getMetricValue(cand, metric) {
  if (metric === 'median') return cand.stats.median || 0;
  return cand.votes[metric] ?? -1;
}

function formatStationProgress(
  prog,
  castedVotes,
  totalMedianVotes,
  mode,
  snapshotTs,
  stationProgressLive = false
) {
  const votesCount = castedVotes > 0 ? castedVotes : totalMedianVotes;
  const votesTag = votesCount > 0 ? `已開 ${fmtNum(votesCount)} 票` : '等待開票';

  if (prog?.total > 0 && (prog.active > 0 || totalMedianVotes === 0)) {
    const active = Math.min(prog.total, prog.active || 0);
    const pct = Math.min(100, Math.round((active / prog.total) * 100));
    const showSnapTag = mode === 'static' && !stationProgressLive && snapshotTs;
    const snapTag = showSnapTag
      ? `<span class="snapshot-note" title="投開票所數來源無CORS，請在「連線設定」填後端或代理網址即可即時更新">所數快照 ${fmtTime(snapshotTs).slice(0, 5)}</span>`
      : '';
    const liveVotesNote =
      showSnapTag && votesCount > 0
        ? `<span class="snapshot-note">${votesTag}</span>`
        : '';
    return `
      <span class="st-prog-wrap">
        <span class="mono">投開票所 ${fmtNum(active)} / ${fmtNum(prog.total)} (${pct}%)</span>
        <span class="st-prog-bar"><span class="st-prog-fill" style="width:${pct}%"></span></span>
        ${snapTag}${liveVotesNote}
      </span>
    `;
  }

  return `<span class="mono">媒體即時開票・${votesTag}</span>`;
}

function renderHeaderStatus() {
  if (state.publicConfig?.bannerText) {
    els.bannerBar.hidden = false;
    els.bannerBar.textContent = state.publicConfig.bannerText;
  } else {
    els.bannerBar.hidden = true;
  }

  els.profNationalBtn.classList.toggle('active', state.activeProfile === 'national-next');
  els.profLocal2026Btn.classList.toggle('active', state.activeProfile === 'local-2026');

  if (state.publicConfig?.targetDate && state.activeProfile === 'national-next') {
    const diffMs = Date.parse(state.publicConfig.targetDate) - Date.now();
    const days = Math.max(0, Math.floor(diffMs / 86400000));
    els.countdownBadge.textContent =
      diffMs > 0 ? `距離下次總統/立委開票倒數 ${days} 天` : '總統＋立委開票進行中';
  } else {
    els.countdownBadge.textContent = '2026 九合一選舉已全數開票完成（封存檢視）';
  }

  const isNationalView = ['presidential', 'legislative', 'partylist'].includes(state.activeView);
  els.simBar.hidden = !isNationalView;
  if (isNationalView && state.nationalSnapshot) {
    const pPct = state.nationalSnapshot.progressPct || 0;
    const simRunning = state.nationalSnapshot.simulator?.running || Boolean(state.clientSimTimer);
    els.simStatusText.textContent = simRunning
      ? `模擬開票推播中 (${pPct}%)`
      : pPct > 0
        ? `模擬進度 ${pPct}%`
        : '待機中 (0% — 點右側按鈕試跑總統＋113席國會開票)';
    els.simPlayBtn.textContent = simRunning ? '⏸ 暫停模擬' : '▶ 開始模擬演練';
  }

  if (state.mode === 'server') {
    els.modeBadge.textContent = '本地 SSE 即時模式';
    els.modeBadge.className = 'mode-pill';
  } else if (state.mode === 'static') {
    els.modeBadge.textContent = 'GitHub Pages 直連即時模式';
    els.modeBadge.className = 'mode-pill static';
  }

  els.sseStatus.className = `sse-pill ${state.paused ? 'paused' : state.sseStatus}`;
  if (state.paused) {
    els.sseText.textContent = '已暫停更新';
  } else if (state.mode === 'static') {
    els.sseText.textContent =
      state.sseStatus === 'live' ? '瀏覽器直連輪詢中 (10s)' : '直連載入中…';
  } else if (state.sseStatus === 'live') {
    els.sseText.textContent = '即時串流中';
  } else if (state.sseStatus === 'error') {
    els.sseText.textContent = '重連中…';
  } else {
    els.sseText.textContent = '連線中…';
  }

  const activeTs =
    state.activeView === 'councilors'
      ? state.councilorSnapshot?.updatedAt
      : isNationalView
        ? state.nationalSnapshot?.updatedAt
        : state.snapshot?.updatedAt;
  els.lastUpdateText.textContent = fmtTime(activeTs);
}

function renderHealthBar() {
  let health = [];
  if (state.activeView === 'councilors') {
    health = state.councilorSnapshot?.health || [];
  } else if (state.activeView === 'custom') {
    health = [
      ...(state.snapshot?.health || []),
      ...(state.councilorSnapshot?.health || []),
    ];
  } else {
    health = state.snapshot?.health || [];
  }
  els.healthBar.innerHTML = health
    .map((h) => {
      const timeStr = h.lastSuccessAt ? fmtTime(h.lastSuccessAt) : '尚未完成';
      const latStr = h.latencyMs !== null ? `${h.latencyMs}ms` : '';
      const title = h.error ? `錯誤: ${h.error}` : `${h.name} 正常`;
      return `
        <div class="health-pill ${escapeHtml(h.status)}" title="${escapeHtml(title)}">
          <span class="health-dot"></span>
          <span>${escapeHtml(h.name)}</span>
          <span class="mono">${timeStr}</span>
          ${latStr ? `<span class="mono muted">${latStr}</span>` : ''}
        </div>
      `;
    })
    .join('');
}

function renderKpiStrip() {
  if (['presidential', 'legislative', 'partylist'].includes(state.activeView)) {
    const nSnap = state.nationalSnapshot;
    if (!nSnap) return;
    const pLead = nSnap.presidential?.candidates?.[0];
    const prog = nSnap.stationProgress || { active: 0, total: 17795 };
    const parlTop = nSnap.parliament?.byParty?.[0];
    const qualifiedCount = (nSnap.partyList?.parties || []).filter((p) => p.qualified).length;
    els.kpiStrip.innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">總統副總統領先組</div>
        <div class="kpi-value">${pLead && pLead.stats.median > 0 ? `${escapeHtml(pLead.name)}${pLead.elected ? '【當選】' : ''}` : '待機準備中'}</div>
        <div class="kpi-sub mono">${pLead && pLead.stats.median > 0 ? fmtNum(pLead.stats.median) + ' 票' : '可啟動上方模擬演練測試'}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">全國投開票所進度</div>
        <div class="kpi-value mono">${fmtNum(prog.active)} / ${fmtNum(prog.total)}</div>
        <div class="kpi-sub">完成度 ${nSnap.progressPct || 0}%</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">立法院 113 席領先政黨</div>
        <div class="kpi-value">${parlTop ? `${escapeHtml(parlTop.label)} ${parlTop.total} 席` : '待推估'}</div>
        <div class="kpi-sub">過半門檻 57 席・區域73+原民6+不分區34</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">政黨票跨過 5% 門檻</div>
        <div class="kpi-value mono">${qualifiedCount} 政黨</div>
        <div class="kpi-sub">依 Hare 最大餘數法試算 34 席不分區</div>
      </div>
    `;
    return;
  }

  if (state.activeView === 'custom') {
    const items = state.customBoard.items;
    const mayorCards = items.filter((x) => x.type === 'mayor').length;
    const councilorCards = items.filter((x) => x.type === 'councilor').length;
    const snap = state.snapshot;
    const electedCount = (snap?.cities || []).filter((c) =>
      c.candidates.some((x) => x.elected)
    ).length;

    els.kpiStrip.innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">自訂戰情牆卡片數</div>
        <div class="kpi-value mono">${items.length} 張 <span class="muted" style="font-size:12px;">(${mayorCards} 市長 ＋ ${councilorCards} 議員區)</span></div>
        <div class="kpi-sub">支援任意寬度、高度、字體縮放與拖曳排序</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">目前版面設定</div>
        <div class="kpi-value mono">縮放 ${state.customBoard.scale}% ・ ${state.customBoard.locked ? '純監看鎖定' : '可編輯'}</div>
        <div class="kpi-sub">設定自動儲存於本機瀏覽器</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">全台市長已當選進度</div>
        <div class="kpi-value mono">${electedCount} / ${snap?.cities?.length || 22} 縣市</div>
        <div class="kpi-sub">也可在「縣市長 / 議員」分頁一鍵 📌 釘選到此牆</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">即時更新狀態</div>
        <div class="kpi-value">${state.mode === 'server' ? 'SSE 秒級推播' : '瀏覽器直連 10s'}</div>
        <div class="kpi-sub">最新數據時間：${fmtTime(snap?.updatedAt)}</div>
      </div>
    `;
    return;
  }

  if (state.activeView === 'councilors') {
    const cSnap = state.councilorSnapshot;
    if (!cSnap) return;
    const totalDistricts = cSnap.cities.reduce((a, c) => a + c.districtCount, 0);
    const activeDistricts = cSnap.cities.reduce((a, c) => a + c.activeDistricts, 0);
    const totalQuota = cSnap.cities.reduce((a, c) => a + c.totalQuota, 0);
    let electedCount = 0;
    for (const c of cSnap.cities) {
      for (const d of c.districts) {
        for (const cand of d.candidates) {
          if (cand.elected) electedCount++;
        }
      }
    }
    const curCity = cSnap.cities.find((c) => c.id === state.selectedCouncilorCity);
    els.councilorCountBadge.textContent = `${totalDistricts} 選區`;

    els.kpiStrip.innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">議員選區覆蓋</div>
        <div class="kpi-value mono">${totalDistricts} 選區 <span class="muted" style="font-size:12px;">(${cSnap.cities.length} 縣市)</span></div>
        <div class="kpi-sub">整合 中選會/聯合報・TVBS・三立</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">已開出票數選區</div>
        <div class="kpi-value mono">${activeDistricts} / ${totalDistricts}</div>
        <div class="kpi-sub">含應選席次安全門檻線與婦保標記</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">已宣布當選 / 總應選</div>
        <div class="kpi-value mono">${electedCount} / ${totalQuota || '—'} 席</div>
        <div class="kpi-sub">${electedCount > 0 ? '已標註「當選」於候選人姓名旁' : '持續統計各選區當選公告中'}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">目前檢視縣市</div>
        <div class="kpi-value">${curCity ? escapeHtml(curCity.name) : '—'}</div>
        <div class="kpi-sub">${curCity ? `共 ${curCity.districtCount} 選區・${curCity.activeDistricts} 選區有票` : ''}</div>
      </div>
    `;
    return;
  }

  const snap = state.snapshot;
  if (!snap) return;
  const okCount = snap.health.filter((h) => h.status === 'ok').length;
  const totalCount = snap.health.length;
  const reportingCities = snap.cities.filter((c) => c.totalMedianVotes > 0).length;

  const electedList = [];
  for (const city of snap.cities) {
    const winner = city.candidates.find((c) => c.elected);
    if (winner) electedList.push(`${city.name.slice(0, 2)}:${winner.name}`);
  }

  const sixCities = snap.cities.filter((c) => c.group === '六都');
  const sixSummary = sixCities
    .map((c) => {
      const winner = c.candidates.find((x) => x.elected);
      const lead = winner || c.leader;
      return `${c.name.slice(0, 2)}:${lead?.name || '-'}${winner ? '【當選】' : ''}`;
    })
    .join(' / ');

  els.kpiStrip.innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">即時新聞台與官方來源</div>
      <div class="kpi-value mono">${okCount} / ${totalCount} <span class="muted" style="font-size:12px;">組正常連線</span></div>
      <div class="kpi-sub">涵蓋 ${snap.stations.length} 個獨立計票欄位</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">已開出票數縣市</div>
      <div class="kpi-value mono">${reportingCities} / ${snap.cities.length}</div>
      <div class="kpi-sub">支援即時推播與雙模式備援</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">已自行／正式宣布當選</div>
      <div class="kpi-value mono">${electedList.length} / ${snap.cities.length} 縣市</div>
      <div class="kpi-sub">${electedList.length ? escapeHtml(electedList.join('・')) : '開票進行中，尚未有縣市宣布當選'}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">六都最新戰況</div>
      <div class="kpi-value" style="font-size:13px;line-height:1.5;">${escapeHtml(sixSummary)}</div>
      <div class="kpi-sub">依目前選擇指標排序</div>
    </div>
  `;
}

function renderRegionTabs() {
  const cities = state.snapshot?.cities || [];
  els.regionTabs.innerHTML = GROUPS.map((group) => {
    const count =
      group === '全部' ? cities.length : cities.filter((c) => c.group === group).length;
    const active = state.selectedGroup === group ? 'active' : '';
    return `<button class="region-tab ${active}" data-group="${group}" type="button">${group} (${count})</button>`;
  }).join('');
}

function renderStationToggles() {
  const stations = state.snapshot?.stations || [];
  els.stationToggles.innerHTML = stations
    .map((st) => {
      const off = state.hiddenStations.has(st.id) ? 'off' : '';
      return `
        <button class="station-pill-toggle ${off}" data-station="${st.id}" type="button">
          <span class="station-swatch" style="background:${st.color}"></span>
          <span>${escapeHtml(st.name)}</span>
        </button>
      `;
    })
    .join('');
}

function buildTrendSvg(history) {
  if (!history || history.length < 2) {
    return `<div class="muted" style="font-size:12px;padding:36px 0;text-align:center;">累積 2 次以上即時更新後顯示各候選人票數走勢曲線</div>`;
  }

  const width = 420;
  const height = 145;
  const padL = 48;
  const padR = 12;
  const padT = 12;
  const padB = 22;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const seriesMap = new Map();
  for (let idx = 0; idx < history.length; idx++) {
    const pt = history[idx];
    for (const c of pt.candidates) {
      if (!seriesMap.has(c.name)) {
        seriesMap.set(c.name, { name: c.name, color: c.color || '#38bdf8', points: [] });
      }
      seriesMap.get(c.name).points.push({ idx, val: c.median || 0 });
    }
  }

  let maxVal = 1;
  for (const s of seriesMap.values()) {
    for (const p of s.points) {
      if (p.val > maxVal) maxVal = p.val;
    }
  }

  const xScale = (i) => padL + (i / Math.max(1, history.length - 1)) * plotW;
  const yScale = (v) => padT + plotH - (v / maxVal) * plotH;

  const linesSvg = [...seriesMap.values()]
    .slice(0, 3)
    .map((s) => {
      const pts = s.points
        .map((p) => `${xScale(p.idx).toFixed(1)},${yScale(p.val).toFixed(1)}`)
        .join(' ');
      const last = s.points[s.points.length - 1];
      return `
        <polyline fill="none" stroke="${s.color}" stroke-width="2" points="${pts}" />
        <circle cx="${xScale(last.idx).toFixed(1)}" cy="${yScale(last.val).toFixed(1)}" r="3.2" fill="${s.color}" />
      `;
    })
    .join('');

  const legend = [...seriesMap.values()]
    .slice(0, 3)
    .map((s) => `<span style="color:${s.color};margin-right:10px;">● ${escapeHtml(s.name)}</span>`)
    .join('');

  return `
    <div style="font-size:11px;margin-bottom:4px;">${legend}</div>
    <svg class="chart-svg" viewBox="0 0 ${width} ${height}">
      <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="rgba(148,163,184,0.25)" />
      <line x1="${padL}" y1="${padT + plotH}" x2="${width - padR}" y2="${padT + plotH}" stroke="rgba(148,163,184,0.25)" />
      <text x="4" y="${padT + 9}" fill="#64748b" font-size="10">${fmtNum(maxVal)}</text>
      <text x="4" y="${padT + plotH}" fill="#64748b" font-size="10">0</text>
      <text x="${padL}" y="${height - 4}" fill="#64748b" font-size="10">${fmtTime(history[0].t)}</text>
      <text x="${width - padR - 46}" y="${height - 4}" fill="#64748b" font-size="10">${fmtTime(history[history.length - 1].t)}</text>
      ${linesSvg}
    </svg>
  `;
}

function buildStationDiffHtml(city, stations) {
  const top2 = city.candidates.slice(0, 2);
  if (top2.length === 0) return '';
  let maxVote = 1;
  for (const c of top2) {
    for (const st of stations) {
      const v = c.votes[st.id] ?? 0;
      if (v > maxVote) maxVote = v;
    }
  }

  return `
    <div style="font-size:11px;margin-bottom:6px;display:flex;gap:12px;">
      ${top2.map((c) => `<span style="color:${c.party.color}">■ ${escapeHtml(c.name)}</span>`).join('')}
    </div>
    <div class="diff-bars">
      ${stations
        .map((st) => {
          const v1 = top2[0]?.votes[st.id];
          const v2 = top2[1]?.votes[st.id];
          const w1 = typeof v1 === 'number' ? (v1 / maxVote) * 100 : 0;
          const w2 = typeof v2 === 'number' ? (v2 / maxVote) * 100 : 0;
          return `
            <div class="diff-row">
              <span style="color:${st.color};font-weight:600;">${escapeHtml(st.name)}</span>
              <div class="diff-track">
                <div class="diff-bar" style="width:${w1.toFixed(1)}%;background:${top2[0]?.party.color || '#38bdf8'}"></div>
                ${top2[1] ? `<div class="diff-bar" style="width:${w2.toFixed(1)}%;background:${top2[1].party.color}"></div>` : ''}
              </div>
              <span class="mono muted" style="text-align:right;font-size:10px;">
                ${typeof v1 === 'number' ? fmtNum(v1) : '—'}
              </span>
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

function renderVoteCells(cand, visibleStations, scopePrefix, nextPrevVotes) {
  return visibleStations
    .map((st) => {
      const v = cand.votes[st.id];
      const cellKey = `${scopePrefix}:${cand.normName}:${st.id}`;
      const prevV = state.prevVotes.get(cellKey);
      let jump = 0;
      if (typeof v === 'number') {
        if (typeof prevV === 'number' && v > prevV) {
          jump = v - prevV;
        }
        nextPrevVotes.set(cellKey, v);
      }

      const isMax =
        typeof v === 'number' && v > 0 && cand.stats.reportingCount > 1 && v === cand.stats.max;
      const isMin =
        typeof v === 'number' &&
        v > 0 &&
        cand.stats.reportingCount > 1 &&
        v === cand.stats.min &&
        cand.stats.spread > 0;

      const cls =
        v === null || v === undefined ? 'empty' : isMax ? 'is-max' : isMin ? 'is-min' : '';
      const metaSub =
        st.id === 'ettoday' && cand.stationMeta?.ettoday
          ? `<span class="vote-sub">引:${escapeHtml(cand.stationMeta.ettoday)}</span>`
          : '';
      const jumpSub = jump > 0 ? `<span class="delta-up mono">+${fmtNum(jump)}</span>` : '';

      return `
        <td class="${jump > 0 ? 'flash-cell' : ''}">
          <span class="vote-val mono ${cls}">${fmtNum(v)}</span>
          ${jumpSub || metaSub}
        </td>
      `;
    })
    .join('');
}

function renderMayors() {
  const snap = state.snapshot;
  if (!snap) {
    els.citiesGrid.innerHTML = `<div class="empty-state">正在載入各新聞台即時開票數據…</div>`;
    return;
  }

  const visibleStations = snap.stations.filter((s) => !state.hiddenStations.has(s.id));
  const query = state.searchQuery.trim().toLowerCase();

  const filteredCities = snap.cities.filter((city) => {
    if (state.selectedGroup !== '全部' && city.group !== state.selectedGroup) {
      return false;
    }
    if (!query) return true;
    if (city.name.toLowerCase().includes(query)) return true;
    return city.candidates.some((c) => c.name.toLowerCase().includes(query));
  });

  if (filteredCities.length === 0) {
    els.citiesGrid.innerHTML = `<div class="empty-state">找不到符合「${escapeHtml(state.searchQuery)}」的縣市或候選人</div>`;
    return;
  }

  const nextPrevVotes = new Map(state.prevVotes);

  els.citiesGrid.innerHTML = filteredCities
    .map((city) => {
      const sortedCandidates = [...city.candidates].sort((a, b) => {
        const vb = getMetricValue(b, state.sortMetric);
        const va = getMetricValue(a, state.sortMetric);
        if (vb !== va) return vb - va;
        if (b.stats.median !== a.stats.median) return b.stats.median - a.stats.median;
        return (a.number ?? 99) - (b.number ?? 99);
      });

      const displayCandidates = state.majorOnly
        ? sortedCandidates.filter((c, idx) => idx < 3 || c.stats.max > 0)
        : sortedCandidates;

      const topCands = sortedCandidates.slice(0, 3);
      const topSum = topCands.reduce(
        (acc, c) => acc + Math.max(0, getMetricValue(c, state.sortMetric)),
        0
      );
      const leader = sortedCandidates[0];
      const electedWinner = sortedCandidates.find((c) => c.elected);
      const progHtml = formatStationProgress(
        city.stationProgress,
        city.castedVotes,
        city.totalMedianVotes,
        state.mode,
        snap.stationProgressUpdatedAt || snap.snapshotUpdatedAt,
        Boolean(snap.stationProgressLive)
      );

      const drawerOpen = state.openDrawers.has(city.id);
      const detail = state.cityDetails.get(city.id);

      const rowsHtml = displayCandidates
        .map((cand) => {
          const cellsHtml = renderVoteCells(cand, visibleStations, `m:${city.id}`, nextPrevVotes);
          const wideSpread = cand.stats.spread > 15000 ? 'wide' : '';
          return `
            <tr class="${cand.elected ? 'is-elected' : ''}">
              <td>
                <div class="cand-cell">
                  <span class="cand-no">${cand.number ?? '-'}</span>
                  <span class="party-bar" style="background:${cand.party.color}"></span>
                  <div class="cand-name-wrap">
                    <span class="cand-name">
                      ${escapeHtml(cand.name)}
                      ${cand.elected ? '<span class="elected-tag">當選</span>' : ''}
                    </span>
                    <span class="cand-party">${escapeHtml(cand.party.label)}</span>
                  </div>
                </div>
              </td>
              ${cellsHtml}
              <td class="summary-cell">
                <span class="vote-val mono">${fmtNum(cand.stats.median)}</span>
                <span class="spread-badge mono ${wideSpread}">
                  差 ${fmtNum(cand.stats.spread)}
                </span>
              </td>
            </tr>
          `;
        })
        .join('');

      return `
        <article class="city-card" data-city="${city.id}">
          <div class="city-card-head">
            <div class="city-title-group">
              <h2 class="city-name">${escapeHtml(city.name)}</h2>
              <span class="group-badge">${escapeHtml(city.group)}</span>
              ${
                electedWinner
                  ? `<span class="elected-header-badge">當選：${escapeHtml(electedWinner.name)}</span>`
                  : leader && getMetricValue(leader, state.sortMetric) > 0
                    ? `<span class="leader-badge">領先：${escapeHtml(leader.name)}</span>`
                    : ''
              }
            </div>
            <div class="city-meta">
              ${progHtml}
              <button class="pin-btn ${isPinned('mayor', city.id) ? 'pinned' : ''}" data-pin-mayor="${city.id}" type="button">
                ${isPinned('mayor', city.id) ? '✓ 已釘選' : '📌 戰情牆'}
              </button>
              <button class="drawer-btn" data-toggle-drawer="${city.id}" type="button">
                ${drawerOpen ? '收合分析 ▲' : '走勢與台差 ▼'}
              </button>
            </div>
          </div>

          <div class="lead-bar-wrap">
            <div class="lead-bar">
              ${
                topSum > 0
                  ? topCands
                      .map((c) => {
                        const val = Math.max(0, getMetricValue(c, state.sortMetric));
                        const pct = (val / topSum) * 100;
                        return `<div class="lead-segment" style="width:${pct.toFixed(2)}%;background:${c.party.color}"></div>`;
                      })
                      .join('')
                  : '<div class="lead-segment" style="width:100%;background:rgba(148,163,184,0.15)"></div>'
              }
            </div>
            <div class="lead-legend">
              <span>${
                topCands
                  .filter((c) => getMetricValue(c, state.sortMetric) > 0)
                  .map(
                    (c) =>
                      `${escapeHtml(c.name)}${c.elected ? '【當選】' : ''} ${fmtNum(getMetricValue(c, state.sortMetric))}`
                  )
                  .join(' ｜ ') || '尚無票數'
              }</span>
              <span class="mono">共 ${city.candidates.length} 名候選人</span>
            </div>
          </div>

          <div class="table-scroll">
            <table class="vote-table">
              <thead>
                <tr>
                  <th>候選人</th>
                  ${visibleStations
                    .map(
                      (st) => `
                        <th>
                          <span class="st-header">
                            <span class="st-dot" style="background:${st.color}"></span>
                            ${escapeHtml(st.name)}
                          </span>
                        </th>
                      `
                    )
                    .join('')}
                  <th>中位數 / 台差</th>
                </tr>
              </thead>
              <tbody>
                ${rowsHtml}
              </tbody>
            </table>
          </div>

          ${
            drawerOpen
              ? `
                <div class="city-drawer">
                  <div class="drawer-box">
                    <div class="drawer-title">
                      <span>即時得票走勢（各台中位數）</span>
                      <span class="mono">${detail?.history?.length || 0} 點</span>
                    </div>
                    ${buildTrendSvg(detail?.history)}
                  </div>
                  <div class="drawer-box">
                    <div class="drawer-title">
                      <span>各新聞台報票落差比較（前兩名）</span>
                      <span>即時並列</span>
                    </div>
                    ${buildStationDiffHtml(city, visibleStations)}
                  </div>
                </div>
              `
              : ''
          }
        </article>
      `;
    })
    .join('');

  state.prevVotes = nextPrevVotes;
}

function renderCouncilors() {
  const cSnap = state.councilorSnapshot;
  if (!cSnap) {
    els.districtsGrid.innerHTML = `<div class="empty-state">正在載入全台 221 選區議員即時開票數據…</div>`;
    return;
  }

  if (!state.selectedCouncilorCity) {
    const firstActive = cSnap.cities.find((c) => c.activeDistricts > 0) || cSnap.cities[0];
    state.selectedCouncilorCity = firstActive?.id || 'taipei';
  }

  els.councilorCityTabs.innerHTML = cSnap.cities
    .map((city) => {
      const active = city.id === state.selectedCouncilorCity ? 'active' : '';
      return `
        <button class="city-pill-btn ${active}" data-councilor-city="${city.id}" type="button">
          <span>${escapeHtml(city.name)}</span>
          ${
            city.activeDistricts > 0
              ? `<span class="city-live-badge mono">${city.activeDistricts}/${city.districtCount}</span>`
              : `<span class="muted mono" style="font-size:10px;">${city.districtCount}</span>`
          }
        </button>
      `;
    })
    .join('');

  els.councilorStationToggles.innerHTML = cSnap.stations
    .map((st) => {
      const off = state.hiddenCouncilorStations.has(st.id) ? 'off' : '';
      return `
        <button class="station-pill-toggle ${off}" data-c-station="${st.id}" type="button">
          <span class="station-swatch" style="background:${st.color}"></span>
          <span>${escapeHtml(st.name)}</span>
        </button>
      `;
    })
    .join('');

  const curCity = cSnap.cities.find((c) => c.id === state.selectedCouncilorCity);
  if (!curCity) return;

  if (curCity.partySeats && curCity.partySeats.length > 0) {
    els.partySeatsBar.innerHTML = `
      <span class="muted">目前暫列當選席次推估（總應選 ${curCity.totalQuota} 席）：</span>
      ${curCity.partySeats
        .map(
          (p) => `
            <span class="seat-chip">
              <span class="seat-dot" style="background:${p.color}"></span>
              <span>${escapeHtml(p.label)}</span>
              <strong class="mono">${p.seats}</strong>
            </span>
          `
        )
        .join('')}
    `;
  } else {
    els.partySeatsBar.innerHTML = `<span class="muted">${escapeHtml(curCity.name)} 議員開票席次推估：等待各選區票數進入統計（應選共 ${curCity.totalQuota || '—'} 席）</span>`;
  }

  const visibleStations = cSnap.stations.filter((s) => !state.hiddenCouncilorStations.has(s.id));
  const query = state.councilorSearch.trim().toLowerCase();

  const districts = curCity.districts.filter((d) => {
    if (state.activeDistrictsOnly && d.totalMedianVotes <= 0) return false;
    if (!query) return true;
    if (d.districtName.toLowerCase().includes(query)) return true;
    if (d.toponyms.toLowerCase().includes(query)) return true;
    return d.candidates.some((c) => c.name.toLowerCase().includes(query));
  });

  if (districts.length === 0) {
    els.districtsGrid.innerHTML = `<div class="empty-state">找不到符合條件的議員選區</div>`;
    return;
  }

  const nextPrevVotes = new Map(state.prevVotes);
  const colSpan = visibleStations.length + 2;

  els.districtsGrid.innerHTML = districts
    .map((dist) => {
      const sorted = [...dist.candidates].sort((a, b) => {
        const vb = getMetricValue(b, state.councilorSortMetric);
        const va = getMetricValue(a, state.councilorSortMetric);
        if (vb !== va) return vb - va;
        if (b.stats.median !== a.stats.median) return b.stats.median - a.stats.median;
        return (a.number ?? 99) - (b.number ?? 99);
      });

      const quota = dist.electedQuota || 0;
      const progHtml = formatStationProgress(
        dist.stationProgress,
        dist.castedVotes,
        dist.totalMedianVotes,
        state.mode,
        cSnap.stationProgressUpdatedAt || cSnap.snapshotUpdatedAt,
        Boolean(cSnap.stationProgressLive)
      );

      const rowsHtml = sorted
        .map((cand, idx) => {
          const rank = idx + 1;
          const hasVotes = getMetricValue(cand, state.councilorSortMetric) > 0;
          const inSafety = quota > 0 && rank <= quota && hasVotes;
          const cellsHtml = renderVoteCells(
            cand,
            visibleStations,
            `c:${dist.cityId}:${dist.districtNo}`,
            nextPrevVotes
          );

          const rowClasses = [
            cand.elected ? 'is-elected' : '',
            inSafety ? 'in-safety-zone' : '',
          ]
            .filter(Boolean)
            .join(' ');

          const rowHtml = `
            <tr class="${rowClasses}">
              <td>
                <div class="cand-cell">
                  <span class="cand-rank mono">${rank}</span>
                  <span class="cand-no">${cand.number ?? '-'}</span>
                  <span class="party-bar" style="background:${cand.party.color}"></span>
                  <div class="cand-name-wrap">
                    <span class="cand-name">
                      ${escapeHtml(cand.name)}
                      ${cand.elected ? '<span class="elected-tag">當選</span>' : ''}
                      ${cand.womenQuota ? '<span class="women-tag">婦保</span>' : ''}
                    </span>
                    <span class="cand-party">${escapeHtml(cand.party.label)}</span>
                  </div>
                </div>
              </td>
              ${cellsHtml}
              <td class="summary-cell">
                <span class="vote-val mono">${fmtNum(cand.stats.median)}</span>
                <span class="spread-badge mono ${cand.stats.spread > 3000 ? 'wide' : ''}">
                  差 ${fmtNum(cand.stats.spread)}
                </span>
              </td>
            </tr>
          `;

          if (quota > 0 && rank === quota && rank < sorted.length) {
            return (
              rowHtml +
              `<tr class="cutoff-row"><td colspan="${colSpan}">── 應選 ${quota} 席安全門檻線 ──</td></tr>`
            );
          }
          return rowHtml;
        })
        .join('');

      return `
        <article class="city-card">
          <div class="city-card-head">
            <div class="city-title-group">
              <h2 class="city-name">${escapeHtml(dist.districtName)}</h2>
              ${quota > 0 ? `<span class="quota-badge">應選 ${quota} 席</span>` : ''}
              <span class="group-badge mono">共 ${dist.candidates.length} 人參選</span>
            </div>
            <div class="city-meta">
              ${progHtml}
              <button class="pin-btn ${isPinned('councilor', dist.cityId, dist.districtNo) ? 'pinned' : ''}" data-pin-councilor="${dist.cityId}:${dist.districtNo}" type="button">
                ${isPinned('councilor', dist.cityId, dist.districtNo) ? '✓ 已釘選' : '📌 戰情牆'}
              </button>
            </div>
          </div>
          ${
            dist.toponyms
              ? `<div class="toponyms-bar">涵蓋行政區：${escapeHtml(dist.toponyms)}</div>`
              : ''
          }
          <div class="table-scroll">
            <table class="vote-table">
              <thead>
                <tr>
                  <th>排名 / 候選人</th>
                  ${visibleStations
                    .map(
                      (st) => `
                        <th>
                          <span class="st-header">
                            <span class="st-dot" style="background:${st.color}"></span>
                            ${escapeHtml(st.name)}
                          </span>
                        </th>
                      `
                    )
                    .join('')}
                  <th>中位數 / 台差</th>
                </tr>
              </thead>
              <tbody>
                ${rowsHtml}
              </tbody>
            </table>
          </div>
        </article>
      `;
    })
    .join('');

  state.prevVotes = nextPrevVotes;
}

function populateCouncilorDistOptions(cityId) {
  const cSnap = state.councilorSnapshot;
  if (!cSnap) return;
  const city = cSnap.cities.find((c) => c.id === cityId) || cSnap.cities[0];
  if (!city) return;
  const prevVal = els.addCouncilorDistSelect.value;
  els.addCouncilorDistSelect.innerHTML = city.districts
    .map(
      (d) =>
        `<option value="${d.districtNo}">${escapeHtml(d.districtName)}${d.toponyms ? ` (${escapeHtml(d.toponyms)})` : ''}</option>`
    )
    .join('');
  if (prevVal && city.districts.some((d) => String(d.districtNo) === prevVal)) {
    els.addCouncilorDistSelect.value = prevVal;
  }
}

function populateCustomPickers() {
  if (state.nationalSnapshot && els.addNationalSelect.options.length === 0) {
    const opts = [
      `<option value="pres">總統・副總統 全國總票數</option>`,
      `<option value="party">不分區政黨票（34席 / 5%門檻）</option>`,
      ...(state.nationalSnapshot.legislative?.districts || []).map(
        (d) => `<option value="leg:${d.id}">立委・${escapeHtml(d.districtName)}</option>`
      ),
    ];
    els.addNationalSelect.innerHTML = opts.join('');
  }
  if (state.snapshot && els.addMayorSelect.options.length === 0) {
    els.addMayorSelect.innerHTML = state.snapshot.cities
      .map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`)
      .join('');
  }
  if (state.councilorSnapshot && els.addCouncilorCitySelect.options.length === 0) {
    els.addCouncilorCitySelect.innerHTML = state.councilorSnapshot.cities
      .map((c) => `<option value="${c.id}">${escapeHtml(c.name)} (${c.districtCount}區)</option>`)
      .join('');
    populateCouncilorDistOptions(els.addCouncilorCitySelect.value);
  }
}

function renderCustomBoard() {
  if (state.isDragging) return;
  populateCustomPickers();
  els.customCountBadge.textContent = `${state.customBoard.items.length} 張`;
  els.boardScaleRange.value = String(state.customBoard.scale);
  els.boardScaleValue.textContent = `${state.customBoard.scale}%`;
  els.lockBoardBtn.textContent = state.customBoard.locked ? '解除鎖定編輯' : '純監看模式';
  els.customView.classList.toggle('locked', state.customBoard.locked);

  const items = state.customBoard.items;
  if (items.length === 0) {
    els.customGrid.innerHTML = `<div class="empty-state">目前自訂戰情牆是空的，請從上方挑選「市長」或「議員選區」加入，或直接點快速範本！</div>`;
    return;
  }

  const snap = state.snapshot;
  const cSnap = state.councilorSnapshot;
  const mayorStations = (snap?.stations || []).filter((s) => !state.hiddenStations.has(s.id));
  const councilorStations = (cSnap?.stations || []).filter(
    (s) => !state.hiddenCouncilorStations.has(s.id)
  );
  const nextPrevVotes = new Map(state.prevVotes);

  els.customGrid.innerHTML = items
    .map((item, idx) => {
      const span = [3, 4, 6, 8, 12].includes(item.span) ? item.span : 6;
      const fontScale = Number(item.fontScale) || 100;
      const combinedScale = ((state.customBoard.scale || 100) * fontScale) / 10000;
      const maxH = Number(item.maxHeight) || 0;
      const styleAttr = `--card-scale:${combinedScale.toFixed(3)};${maxH > 0 ? `--card-max-h:${maxH}px;` : ''}`;

      const toolbarHtml = `
        <div class="widget-toolbar">
          <div class="widget-toolbar-left">
            <span class="drag-handle" title="拖曳調整順序">⋮⋮</span>
            ${[
              [3, '1/4'],
              [4, '1/3'],
              [6, '1/2'],
              [8, '2/3'],
              [12, '整排'],
            ]
              .map(
                ([s, label]) =>
                  `<button class="tool-btn ${span === s ? 'active' : ''}" data-span="${item.uid}:${s}" type="button">${label}</button>`
              )
              .join('')}
            <select class="tool-select" data-rows="${item.uid}" title="顯示候選人數">
              ${[
                [2, '前2名'],
                [4, '前4名'],
                [6, '前6名'],
                [10, '前10名'],
                [0, '全部'],
              ]
                .map(
                  ([r, label]) =>
                    `<option value="${r}" ${(item.maxRows ?? 0) === r ? 'selected' : ''}>${label}</option>`
                )
                .join('')}
            </select>
            <select class="tool-select" data-height="${item.uid}" title="卡片高度">
              ${[
                [0, '自動高'],
                [260, '矮 (260px)'],
                [360, '中 (360px)'],
                [520, '高 (520px)'],
              ]
                .map(
                  ([h, label]) =>
                    `<option value="${h}" ${maxH === h ? 'selected' : ''}>${label}</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="widget-toolbar-right">
            <button class="tool-btn" data-zoom="${item.uid}:-10" type="button" title="縮小字體">A-</button>
            <button class="tool-btn" data-zoom="${item.uid}:10" type="button" title="放大字體">A+</button>
            <button class="tool-btn" data-move="${item.uid}:-1" type="button" ${idx === 0 ? 'disabled' : ''} title="往前移">◀</button>
            <button class="tool-btn" data-move="${item.uid}:1" type="button" ${idx === items.length - 1 ? 'disabled' : ''} title="往後移">▶</button>
            <button class="tool-btn danger" data-remove="${item.uid}" type="button" title="移除卡片">✕</button>
          </div>
        </div>
      `;

      if (item.type === 'pres' || item.type === 'party' || item.type === 'leg') {
        const nSnap = state.nationalSnapshot;
        const nStations = (nSnap?.stations || []).filter((s) => !state.hiddenStations.has(s.id));
        if (!nSnap) {
          return `<article class="city-card custom-card span-${span}" style="${styleAttr}" draggable="true" data-uid="${item.uid}">${toolbarHtml}<div class="empty-state">載入大選資料中…</div></article>`;
        }
        if (item.type === 'pres') {
          const cands = [...(nSnap.presidential?.candidates || [])];
          const vis = item.maxRows > 0 ? cands.slice(0, item.maxRows) : cands;
          const rows = vis
            .map(
              (c) => `
              <tr class="${c.elected ? 'is-elected' : ''}">
                <td><div class="cand-cell"><span class="cand-no">${c.number}</span><span class="party-bar" style="background:${c.party.color}"></span><div class="cand-name-wrap"><span class="cand-name">${escapeHtml(c.name)}${c.elected ? '<span class="elected-tag">當選</span>' : ''}</span><span class="cand-party">${escapeHtml(c.party.label)}</span></div></div></td>
                ${renderVoteCells(c, nStations, `x:${item.uid}`, nextPrevVotes)}
                <td class="summary-cell"><span class="vote-val mono">${fmtNum(c.stats.median)}</span></td>
              </tr>`
            )
            .join('');
          return `
            <article class="city-card custom-card span-${span}" style="${styleAttr}" draggable="${!state.customBoard.locked}" data-uid="${item.uid}">
              ${toolbarHtml}
              <div class="city-card-head">
                <div class="city-title-group"><h2 class="city-name">總統副總統</h2><span class="group-badge">全國</span></div>
                <div class="city-meta"><span class="mono">進度 ${nSnap.progressPct || 0}%</span></div>
              </div>
              <div class="table-scroll ${maxH > 0 ? 'custom-scroll-box' : ''}">
                <table class="vote-table">
                  <thead><tr><th>候選人</th>${nStations.map((s) => `<th><span class="st-header"><span class="st-dot" style="background:${s.color}"></span>${escapeHtml(s.name)}</span></th>`).join('')}<th>中位數</th></tr></thead>
                  <tbody>${rows}</tbody>
                </table>
              </div>
            </article>
          `;
        }
        if (item.type === 'party') {
          const parties = [...(nSnap.partyList?.parties || [])];
          const vis = item.maxRows > 0 ? parties.slice(0, item.maxRows) : parties;
          const rows = vis
            .map(
              (p) => `
              <tr class="${p.qualified && p.seats > 0 ? 'in-safety-zone' : ''}">
                <td><div class="cand-cell"><span class="cand-no">${p.number}</span><span class="party-bar" style="background:${p.color}"></span><div class="cand-name-wrap"><span class="cand-name">${escapeHtml(p.shortName || p.name)}</span><span class="cand-party">${(p.voteShare * 100).toFixed(2)}%</span></div></div></td>
                <td class="summary-cell"><span class="vote-val mono">${fmtNum(p.votes)}</span></td>
                <td class="summary-cell"><span class="vote-val mono" style="color:${p.seats > 0 ? '#fbbf24' : 'var(--text-dim)'}">${p.seats} 席</span></td>
              </tr>`
            )
            .join('');
          return `
            <article class="city-card custom-card span-${span}" style="${styleAttr}" draggable="${!state.customBoard.locked}" data-uid="${item.uid}">
              ${toolbarHtml}
              <div class="city-card-head">
                <div class="city-title-group"><h2 class="city-name">不分區政黨票</h2><span class="quota-badge">34 席</span></div>
                <div class="city-meta"><span class="mono">5% 門檻試算</span></div>
              </div>
              <div class="table-scroll ${maxH > 0 ? 'custom-scroll-box' : ''}">
                <table class="vote-table"><thead><tr><th>政黨</th><th>中位數票數</th><th>推估席次</th></tr></thead><tbody>${rows}</tbody></table>
              </div>
            </article>
          `;
        }
        const dist = nSnap.legislative?.districts?.find((d) => d.id === item.districtId);
        if (!dist) {
          return `<article class="city-card custom-card span-${span}" style="${styleAttr}" draggable="true" data-uid="${item.uid}">${toolbarHtml}<div class="empty-state">找不到立委選區</div></article>`;
        }
        const vis = item.maxRows > 0 ? dist.candidates.slice(0, item.maxRows) : dist.candidates;
        const rows = vis
          .map(
            (c) => `
            <tr class="${c.elected ? 'is-elected' : ''}">
              <td><div class="cand-cell"><span class="cand-no">${c.number}</span><span class="party-bar" style="background:${c.party.color}"></span><div class="cand-name-wrap"><span class="cand-name">${escapeHtml(c.name)}${c.elected ? '<span class="elected-tag">當選</span>' : ''}</span><span class="cand-party">${escapeHtml(c.party.label)}</span></div></div></td>
              ${renderVoteCells(c, nStations, `x:${item.uid}`, nextPrevVotes)}
              <td class="summary-cell"><span class="vote-val mono">${fmtNum(c.stats.median)}</span></td>
            </tr>`
          )
          .join('');
        return `
          <article class="city-card custom-card span-${span}" style="${styleAttr}" draggable="${!state.customBoard.locked}" data-uid="${item.uid}">
            ${toolbarHtml}
            <div class="city-card-head">
              <div class="city-title-group"><h2 class="city-name">${escapeHtml(dist.districtName)}</h2><span class="quota-badge">應選 ${dist.quota} 席</span></div>
              <div class="city-meta"><span class="mono">進度 ${nSnap.progressPct || 0}%</span></div>
            </div>
            <div class="table-scroll ${maxH > 0 ? 'custom-scroll-box' : ''}">
              <table class="vote-table">
                <thead><tr><th>候選人</th>${nStations.map((s) => `<th><span class="st-header"><span class="st-dot" style="background:${s.color}"></span>${escapeHtml(s.name)}</span></th>`).join('')}<th>中位數</th></tr></thead>
                <tbody>${rows}</tbody>
              </table>
            </div>
          </article>
        `;
      }

      if (item.type === 'mayor') {
        const city = snap?.cities?.find((c) => c.id === item.cityId);
        if (!city) {
          return `<article class="city-card custom-card span-${span}" style="${styleAttr}" draggable="true" data-uid="${item.uid}">${toolbarHtml}<div class="empty-state">載入 ${escapeHtml(item.cityId)} 中…</div></article>`;
        }
        const sorted = [...city.candidates].sort((a, b) => {
          const vb = getMetricValue(b, state.sortMetric);
          const va = getMetricValue(a, state.sortMetric);
          if (vb !== va) return vb - va;
          return b.stats.median - a.stats.median;
        });
        const visibleCands = item.maxRows > 0 ? sorted.slice(0, item.maxRows) : sorted;
        const leader = sorted[0];
        const electedWinner = sorted.find((c) => c.elected);
        const progHtml = formatStationProgress(
          city.stationProgress,
          city.castedVotes,
          city.totalMedianVotes,
          state.mode,
          snap.stationProgressUpdatedAt || snap.snapshotUpdatedAt,
          Boolean(snap.stationProgressLive)
        );

        const rowsHtml = visibleCands
          .map((cand) => {
            const cellsHtml = renderVoteCells(cand, mayorStations, `x:${item.uid}`, nextPrevVotes);
            return `
              <tr class="${cand.elected ? 'is-elected' : ''}">
                <td>
                  <div class="cand-cell">
                    <span class="cand-no">${cand.number ?? '-'}</span>
                    <span class="party-bar" style="background:${cand.party.color}"></span>
                    <div class="cand-name-wrap">
                      <span class="cand-name">
                        ${escapeHtml(cand.name)}
                        ${cand.elected ? '<span class="elected-tag">當選</span>' : ''}
                      </span>
                      <span class="cand-party">${escapeHtml(cand.party.label)}</span>
                    </div>
                  </div>
                </td>
                ${cellsHtml}
                <td class="summary-cell">
                  <span class="vote-val mono">${fmtNum(cand.stats.median)}</span>
                  <span class="spread-badge mono ${cand.stats.spread > 15000 ? 'wide' : ''}">差 ${fmtNum(cand.stats.spread)}</span>
                </td>
              </tr>
            `;
          })
          .join('');

        return `
          <article class="city-card custom-card span-${span}" style="${styleAttr}" draggable="${!state.customBoard.locked}" data-uid="${item.uid}">
            ${toolbarHtml}
            <div class="city-card-head">
              <div class="city-title-group">
                <h2 class="city-name">${escapeHtml(city.name)}長</h2>
                <span class="group-badge">市長</span>
                ${
                  electedWinner
                    ? `<span class="elected-header-badge">當選：${escapeHtml(electedWinner.name)}</span>`
                    : leader && getMetricValue(leader, state.sortMetric) > 0
                      ? `<span class="leader-badge">領先：${escapeHtml(leader.name)}</span>`
                      : ''
                }
              </div>
              <div class="city-meta">${progHtml}</div>
            </div>
            <div class="table-scroll ${maxH > 0 ? 'custom-scroll-box' : ''}">
              <table class="vote-table">
                <thead>
                  <tr>
                    <th>候選人</th>
                    ${mayorStations
                      .map(
                        (st) => `<th><span class="st-header"><span class="st-dot" style="background:${st.color}"></span>${escapeHtml(st.name)}</span></th>`
                      )
                      .join('')}
                    <th>中位數 / 台差</th>
                  </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
              </table>
            </div>
          </article>
        `;
      }

      // Councilor district widget
      const cCity = cSnap?.cities?.find((c) => c.id === item.cityId);
      const dist = cCity?.districts?.find((d) => d.districtNo === Number(item.districtNo));
      if (!dist) {
        return `<article class="city-card custom-card span-${span}" style="${styleAttr}" draggable="true" data-uid="${item.uid}">${toolbarHtml}<div class="empty-state">載入議員選區中…</div></article>`;
      }

      const sorted = [...dist.candidates].sort((a, b) => {
        const vb = getMetricValue(b, state.councilorSortMetric);
        const va = getMetricValue(a, state.councilorSortMetric);
        if (vb !== va) return vb - va;
        return b.stats.median - a.stats.median;
      });
      const visibleCands = item.maxRows > 0 ? sorted.slice(0, item.maxRows) : sorted;
      const quota = dist.electedQuota || 0;
      const colSpan = councilorStations.length + 2;
      const progHtml = formatStationProgress(
        dist.stationProgress,
        dist.castedVotes,
        dist.totalMedianVotes,
        state.mode,
        cSnap.stationProgressUpdatedAt || cSnap.snapshotUpdatedAt,
        Boolean(cSnap.stationProgressLive)
      );

      const rowsHtml = visibleCands
        .map((cand, cIdx) => {
          const rank = cIdx + 1;
          const hasVotes = getMetricValue(cand, state.councilorSortMetric) > 0;
          const inSafety = quota > 0 && rank <= quota && hasVotes;
          const cellsHtml = renderVoteCells(cand, councilorStations, `x:${item.uid}`, nextPrevVotes);
          const rowClasses = [
            cand.elected ? 'is-elected' : '',
            inSafety ? 'in-safety-zone' : '',
          ]
            .filter(Boolean)
            .join(' ');
          const rowHtml = `
            <tr class="${rowClasses}">
              <td>
                <div class="cand-cell">
                  <span class="cand-rank mono">${rank}</span>
                  <span class="cand-no">${cand.number ?? '-'}</span>
                  <span class="party-bar" style="background:${cand.party.color}"></span>
                  <div class="cand-name-wrap">
                    <span class="cand-name">
                      ${escapeHtml(cand.name)}
                      ${cand.elected ? '<span class="elected-tag">當選</span>' : ''}
                      ${cand.womenQuota ? '<span class="women-tag">婦保</span>' : ''}
                    </span>
                    <span class="cand-party">${escapeHtml(cand.party.label)}</span>
                  </div>
                </div>
              </td>
              ${cellsHtml}
              <td class="summary-cell">
                <span class="vote-val mono">${fmtNum(cand.stats.median)}</span>
                <span class="spread-badge mono ${cand.stats.spread > 3000 ? 'wide' : ''}">差 ${fmtNum(cand.stats.spread)}</span>
              </td>
            </tr>
          `;
          if (quota > 0 && rank === quota && rank < visibleCands.length) {
            return (
              rowHtml +
              `<tr class="cutoff-row"><td colspan="${colSpan}">── 應選 ${quota} 席安全門檻線 ──</td></tr>`
            );
          }
          return rowHtml;
        })
        .join('');

      return `
        <article class="city-card custom-card span-${span}" style="${styleAttr}" draggable="${!state.customBoard.locked}" data-uid="${item.uid}">
          ${toolbarHtml}
          <div class="city-card-head">
            <div class="city-title-group">
              <h2 class="city-name">${escapeHtml(dist.districtName)}</h2>
              <span class="group-badge">議員</span>
              ${quota > 0 ? `<span class="quota-badge">應選 ${quota} 席</span>` : ''}
            </div>
            <div class="city-meta">${progHtml}</div>
          </div>
          ${dist.toponyms ? `<div class="toponyms-bar">${escapeHtml(dist.toponyms)}</div>` : ''}
          <div class="table-scroll ${maxH > 0 ? 'custom-scroll-box' : ''}">
            <table class="vote-table">
              <thead>
                <tr>
                  <th>排名 / 候選人</th>
                  ${councilorStations
                    .map(
                      (st) => `<th><span class="st-header"><span class="st-dot" style="background:${st.color}"></span>${escapeHtml(st.name)}</span></th>`
                    )
                    .join('')}
                  <th>中位數 / 台差</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        </article>
      `;
    })
    .join('');

  state.prevVotes = nextPrevVotes;
}

function switchProfile(profile) {
  state.activeProfile = profile;
  if (profile === 'national-next' && ['mayors', 'councilors'].includes(state.activeView)) {
    switchView('presidential');
    return;
  }
  if (profile === 'local-2026' && ['presidential', 'legislative', 'partylist'].includes(state.activeView)) {
    switchView('mayors');
    return;
  }
  renderAll();
}

function switchView(view) {
  state.activeView = view;
  if (['presidential', 'legislative', 'partylist'].includes(view)) {
    state.activeProfile = 'national-next';
  } else if (['mayors', 'councilors'].includes(view)) {
    state.activeProfile = 'local-2026';
  }
  els.tabPresidential.classList.toggle('active', view === 'presidential');
  els.tabLegislative.classList.toggle('active', view === 'legislative');
  els.tabPartyList.classList.toggle('active', view === 'partylist');
  els.tabMayors.classList.toggle('active', view === 'mayors');
  els.tabCouncilors.classList.toggle('active', view === 'councilors');
  els.tabCustom.classList.toggle('active', view === 'custom');
  renderAll();
}

function renderNationalViews() {
  const nextPrevVotes = new Map(state.prevVotes);
  if (state.activeView === 'presidential') {
    els.presidentialView.innerHTML = renderPresidentialHtml(state.nationalSnapshot, {
      hiddenStations: state.hiddenStations,
      sortMetric: state.sortMetric,
      isPinned,
      expandedCities: state.expandedPresCities,
      renderVoteCells,
      nextPrevVotes,
    });
  } else if (state.activeView === 'legislative') {
    const out = renderLegislativeHtml(state.nationalSnapshot, {
      selectedCityId: state.selectedLegCity,
      searchQuery: state.legSearch,
      hiddenStations: state.hiddenStations,
      sortMetric: state.legSortMetric,
      isPinned,
      renderVoteCells,
      nextPrevVotes,
    });
    if (typeof out === 'string') {
      els.legislativeGrid.innerHTML = out;
    } else {
      els.legislativeCityTabs.innerHTML = out.cityTabsHtml;
      els.legislativeGrid.innerHTML = out.cardsHtml;
    }
  } else if (state.activeView === 'partylist') {
    els.partyListView.innerHTML = renderPartyListHtml(state.nationalSnapshot, {
      hiddenStations: state.hiddenStations,
      isPinned,
      renderVoteCells,
      nextPrevVotes,
    });
  }
  state.prevVotes = nextPrevVotes;
}

function renderAll() {
  renderHeaderStatus();
  renderHealthBar();
  renderKpiStrip();
  els.customCountBadge.textContent = `${state.customBoard.items.length} 張`;

  const isNat = state.activeProfile === 'national-next';
  els.tabPresidential.hidden = !isNat;
  els.tabLegislative.hidden = !isNat;
  els.tabPartyList.hidden = !isNat;
  els.tabMayors.hidden = isNat;
  els.tabCouncilors.hidden = isNat;

  els.tabPresidential.classList.toggle('active', state.activeView === 'presidential');
  els.tabLegislative.classList.toggle('active', state.activeView === 'legislative');
  els.tabPartyList.classList.toggle('active', state.activeView === 'partylist');
  els.tabMayors.classList.toggle('active', state.activeView === 'mayors');
  els.tabCouncilors.classList.toggle('active', state.activeView === 'councilors');
  els.tabCustom.classList.toggle('active', state.activeView === 'custom');

  els.presidentialView.hidden = state.activeView !== 'presidential';
  els.legislativeView.hidden = state.activeView !== 'legislative';
  els.partyListView.hidden = state.activeView !== 'partylist';
  els.mayorsView.hidden = state.activeView !== 'mayors';
  els.councilorsView.hidden = state.activeView !== 'councilors';
  els.customView.hidden = state.activeView !== 'custom';

  if (['presidential', 'legislative', 'partylist'].includes(state.activeView)) {
    renderNationalViews();
  } else if (state.activeView === 'mayors') {
    renderRegionTabs();
    renderStationToggles();
    renderMayors();
  } else if (state.activeView === 'councilors') {
    renderCouncilors();
  } else {
    renderCustomBoard();
  }
}

async function fetchCityDetail(cityId) {
  if (state.mode !== 'server') return;
  try {
    const res = await fetch(`${state.apiBase}/api/votes/${encodeURIComponent(cityId)}`);
    if (!res.ok) return;
    const data = await res.json();
    state.cityDetails.set(cityId, data);
    if (state.activeView === 'mayors') renderMayors();
  } catch {
    // Ignore
  }
}

function applyMayorSnapshot(snapshot) {
  state.snapshot = snapshot;
  renderAll();
  for (const cityId of state.openDrawers) {
    fetchCityDetail(cityId);
  }
}

function applyCouncilorSnapshot(cSnapshot) {
  state.councilorSnapshot = cSnapshot;
  if (cSnapshot?.cities) {
    const totalDistricts = cSnapshot.cities.reduce((a, c) => a + c.districtCount, 0);
    els.councilorCountBadge.textContent = `${totalDistricts} 選區`;
  }
  renderAll();
}

function applyPublicConfig(cfg) {
  if (!cfg) return;
  const prevProfile = state.publicConfig?.activeProfile;
  state.publicConfig = cfg;
  if (cfg.activeProfile && cfg.activeProfile !== prevProfile && state.activeView !== 'custom') {
    state.activeProfile = cfg.activeProfile;
    state.activeView = cfg.activeProfile === 'national-next' ? 'presidential' : 'mayors';
  }
  renderAll();
}

function applyNationalSnapshot(nSnap) {
  if (!nSnap) return;
  state.nationalSnapshot = nSnap;
  if (!state.nationalBaseSnapshot) {
    state.nationalBaseSnapshot = structuredClone(nSnap);
  }
  renderAll();
}

let eventSource = null;
let directTimer = null;

function connectSSE() {
  if (eventSource) eventSource.close();
  state.sseStatus = 'connecting';
  renderHeaderStatus();

  eventSource = new EventSource(`${state.apiBase}/api/stream`);

  eventSource.addEventListener('open', () => {
    state.sseStatus = 'live';
    renderHeaderStatus();
  });

  eventSource.addEventListener('config', (ev) => {
    try {
      applyPublicConfig(JSON.parse(ev.data));
    } catch {
      // Ignore
    }
  });

  eventSource.addEventListener('national', (ev) => {
    if (state.paused) return;
    try {
      applyNationalSnapshot(JSON.parse(ev.data));
    } catch {
      // Ignore
    }
  });

  eventSource.addEventListener('update', (ev) => {
    if (state.paused) return;
    try {
      applyMayorSnapshot(JSON.parse(ev.data));
    } catch {
      // Ignore
    }
  });

  eventSource.addEventListener('councilors', (ev) => {
    if (state.paused) return;
    try {
      applyCouncilorSnapshot(JSON.parse(ev.data));
    } catch {
      // Ignore
    }
  });

  eventSource.addEventListener('error', () => {
    state.sseStatus = 'error';
    renderHeaderStatus();
  });
}

async function runDirectPoll(forceYahoo = false) {
  if (state.paused) return;
  state.directPollCount++;
  if (state.directPollCount % 6 === 0) {
    try {
      const fresh = await loadStaticBaselines();
      if (fresh.mayors) {
        state.snapshot = mergeStaticBaseline(state.snapshot, fresh.mayors, 'mayors');
      }
      if (fresh.councilors) {
        state.councilorSnapshot = mergeStaticBaseline(
          state.councilorSnapshot,
          fresh.councilors,
          'councilors'
        );
      }
    } catch {
      // Ignore transient baseline reload failure
    }
  }
  const includeYahoo = forceYahoo || state.directPollCount % 2 === 1;
  const focusCities = new Set(
    state.customBoard.items.filter((x) => x.type === 'councilor').map((x) => x.cityId)
  );
  if (state.selectedCouncilorCity) focusCities.add(state.selectedCouncilorCity);
  const [m, c] = await Promise.all([
    pollDirectMayors(state.snapshot, includeYahoo, state.proxyUrl),
    pollDirectCouncilors(state.councilorSnapshot, state.proxyUrl, Array.from(focusCities)),
  ]);
  state.sseStatus = 'live';
  if (m) state.snapshot = m;
  if (c) state.councilorSnapshot = c;
  renderAll();
}

// Event Listeners
els.profNationalBtn.addEventListener('click', () => switchProfile('national-next'));
els.profLocal2026Btn.addEventListener('click', () => switchProfile('local-2026'));

els.tabPresidential.addEventListener('click', () => switchView('presidential'));
els.tabLegislative.addEventListener('click', () => switchView('legislative'));
els.tabPartyList.addEventListener('click', () => switchView('partylist'));
els.tabMayors.addEventListener('click', () => switchView('mayors'));
els.tabCouncilors.addEventListener('click', () => switchView('councilors'));
els.tabCustom.addEventListener('click', () => switchView('custom'));

els.presidentialView.addEventListener('click', (e) => {
  const cityBtn = e.target.closest('[data-pres-city]');
  if (cityBtn) {
    const cid = cityBtn.dataset.presCity;
    if (state.expandedPresCities.has(cid)) state.expandedPresCities.delete(cid);
    else state.expandedPresCities.add(cid);
    renderNationalViews();
    return;
  }
  const pinBtn = e.target.closest('[data-pin-national]');
  if (pinBtn) {
    togglePinItem('pres', 'national');
    renderNationalViews();
  }
});

els.legislativeCityTabs.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-leg-city]');
  if (!btn) return;
  state.selectedLegCity = btn.dataset.legCity;
  renderNationalViews();
});

els.legislativeSearchInput.addEventListener('input', (e) => {
  state.legSearch = e.target.value;
  renderNationalViews();
});

els.legislativeSortMetric.addEventListener('change', (e) => {
  state.legSortMetric = e.target.value;
  renderNationalViews();
});

els.legislativeGrid.addEventListener('click', (e) => {
  const pinBtn = e.target.closest('[data-pin-national]');
  if (!pinBtn) return;
  const val = pinBtn.dataset.pinNational;
  if (val.startsWith('leg:')) {
    togglePinItem('leg', val.slice(4));
    renderNationalViews();
  }
});

els.partyListView.addEventListener('click', (e) => {
  const pinBtn = e.target.closest('[data-pin-national]');
  if (!pinBtn) return;
  togglePinItem('party', 'national');
  renderNationalViews();
});

els.addNationalBtn.addEventListener('click', () => {
  const val = els.addNationalSelect.value;
  if (!val) return;
  if (val === 'pres') {
    if (!isPinned('pres', 'national')) togglePinItem('pres', 'national');
  } else if (val === 'party') {
    if (!isPinned('party', 'national')) togglePinItem('party', 'national');
  } else if (val.startsWith('leg:')) {
    const distId = val.slice(4);
    if (!isPinned('leg', distId)) togglePinItem('leg', distId);
  }
  renderAll();
});

function stopClientSim() {
  if (state.clientSimTimer) {
    clearInterval(state.clientSimTimer);
    state.clientSimTimer = null;
  }
}

function runClientSimStep(pct) {
  if (!state.nationalBaseSnapshot) return;
  state.clientSimPct = Math.max(0, Math.min(100, pct));
  state.nationalSnapshot = simulateNationalProgress(state.nationalBaseSnapshot, state.clientSimPct);
  renderAll();
}

els.simPlayBtn.addEventListener('click', async () => {
  if (state.mode === 'server') {
    const isRunning = state.nationalSnapshot?.simulator?.running;
    await fetch(`${state.apiBase}/api/admin/simulator`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: isRunning ? 'pause' : 'start' }),
    }).catch(() => {});
    // Note: if not logged into admin on server, toggle local client sim preview cleanly
  }
  if (state.clientSimTimer) {
    stopClientSim();
    renderHeaderStatus();
    return;
  }
  if (state.clientSimPct >= 100) state.clientSimPct = 0;
  runClientSimStep(state.clientSimPct || 6);
  state.clientSimTimer = setInterval(() => {
    const next = state.clientSimPct + 5;
    if (next >= 100) {
      runClientSimStep(100);
      stopClientSim();
    } else {
      runClientSimStep(next);
    }
  }, 1200);
});

els.simStepBtn.addEventListener('click', () => {
  stopClientSim();
  runClientSimStep((state.nationalSnapshot?.progressPct || state.clientSimPct || 0) + 10);
});

els.simFinishBtn.addEventListener('click', () => {
  stopClientSim();
  runClientSimStep(100);
});

els.simResetBtn.addEventListener('click', () => {
  stopClientSim();
  runClientSimStep(0);
});

els.regionTabs.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-group]');
  if (!btn) return;
  state.selectedGroup = btn.dataset.group;
  renderRegionTabs();
  renderMayors();
});

els.stationToggles.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-station]');
  if (!btn) return;
  const id = btn.dataset.station;
  if (state.hiddenStations.has(id)) state.hiddenStations.delete(id);
  else state.hiddenStations.add(id);
  renderStationToggles();
  renderMayors();
});

els.citiesGrid.addEventListener('click', (e) => {
  const pinBtn = e.target.closest('[data-pin-mayor]');
  if (pinBtn) {
    togglePinItem('mayor', pinBtn.dataset.pinMayor);
    renderMayors();
    return;
  }
  const btn = e.target.closest('[data-toggle-drawer]');
  if (!btn) return;
  const cityId = btn.dataset.toggleDrawer;
  if (state.openDrawers.has(cityId)) {
    state.openDrawers.delete(cityId);
    renderMayors();
  } else {
    state.openDrawers.add(cityId);
    renderMayors();
    fetchCityDetail(cityId);
  }
});

els.districtsGrid.addEventListener('click', (e) => {
  const pinBtn = e.target.closest('[data-pin-councilor]');
  if (!pinBtn) return;
  const [cityId, distNo] = pinBtn.dataset.pinCouncilor.split(':');
  togglePinItem('councilor', cityId, Number(distNo));
  renderCouncilors();
});

// Custom Dashboard Pickers & Presets
els.addCouncilorCitySelect.addEventListener('change', (e) => {
  populateCouncilorDistOptions(e.target.value);
});

els.addMayorBtn.addEventListener('click', () => {
  const cityId = els.addMayorSelect.value;
  if (!cityId) return;
  const uid = makeItemUid('mayor', cityId);
  if (!state.customBoard.items.some((x) => x.uid === uid)) {
    state.customBoard.items.push({
      uid,
      type: 'mayor',
      cityId,
      span: 6,
      maxRows: 4,
      fontScale: 100,
      maxHeight: 0,
    });
    saveCustomBoard();
    renderAll();
  }
});

els.addCouncilorBtn.addEventListener('click', () => {
  const cityId = els.addCouncilorCitySelect.value;
  const districtNo = Number(els.addCouncilorDistSelect.value);
  if (!cityId || !districtNo) return;
  const uid = makeItemUid('councilor', cityId, districtNo);
  if (!state.customBoard.items.some((x) => x.uid === uid)) {
    state.customBoard.items.push({
      uid,
      type: 'councilor',
      cityId,
      districtNo,
      span: 6,
      maxRows: 8,
      fontScale: 100,
      maxHeight: 360,
    });
    saveCustomBoard();
    renderAll();
  }
});

els.presetSix.addEventListener('click', () => {
  const sixIds = ['taipei', 'new-taipei', 'taoyuan', 'taichung', 'tainan', 'kaohsiung'];
  state.customBoard.items = sixIds.map((cityId) => ({
    uid: `m:${cityId}`,
    type: 'mayor',
    cityId,
    span: 4,
    maxRows: 3,
    fontScale: 95,
    maxHeight: 0,
  }));
  saveCustomBoard();
  renderAll();
});

els.presetMixed.addEventListener('click', () => {
  state.customBoard.items = structuredClone(DEFAULT_CUSTOM_BOARD.items);
  saveCustomBoard();
  renderAll();
});

els.presetElected.addEventListener('click', () => {
  const elected = (state.snapshot?.cities || []).filter((c) =>
    c.candidates.some((x) => x.elected)
  );
  if (elected.length === 0) return;
  state.customBoard.items = elected.map((c) => ({
    uid: `m:${c.id}`,
    type: 'mayor',
    cityId: c.id,
    span: 4,
    maxRows: 3,
    fontScale: 100,
    maxHeight: 0,
  }));
  saveCustomBoard();
  renderAll();
});

els.clearBoardBtn.addEventListener('click', () => {
  state.customBoard.items = [];
  saveCustomBoard();
  renderAll();
});

els.boardScaleRange.addEventListener('input', (e) => {
  state.customBoard.scale = Number(e.target.value) || 100;
  saveCustomBoard();
  renderCustomBoard();
  renderKpiStrip();
});

els.lockBoardBtn.addEventListener('click', () => {
  state.customBoard.locked = !state.customBoard.locked;
  saveCustomBoard();
  renderCustomBoard();
  renderKpiStrip();
});

els.shareBoardBtn.addEventListener('click', async () => {
  try {
    const json = JSON.stringify({
      scale: state.customBoard.scale,
      locked: state.customBoard.locked,
      items: state.customBoard.items,
    });
    const encoded = btoa(unescape(encodeURIComponent(json)));
    const url = `${window.location.origin}${window.location.pathname}#board=${encoded}`;
    window.history.replaceState(null, '', `#board=${encoded}`);
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url);
    }
    const orig = els.shareBoardBtn.textContent;
    els.shareBoardBtn.textContent = '✓ 已複製連結';
    setTimeout(() => {
      els.shareBoardBtn.textContent = orig;
    }, 1800);
  } catch {
    // Fallback ignored
  }
});

// Custom Grid Controls & Drag-and-Drop
els.customGrid.addEventListener('click', (e) => {
  const spanBtn = e.target.closest('[data-span]');
  if (spanBtn) {
    const [uid, spanStr] = [
      spanBtn.dataset.span.slice(0, spanBtn.dataset.span.lastIndexOf(':')),
      spanBtn.dataset.span.slice(spanBtn.dataset.span.lastIndexOf(':') + 1),
    ];
    const item = state.customBoard.items.find((x) => x.uid === uid);
    if (item) {
      item.span = Number(spanStr);
      saveCustomBoard();
      renderCustomBoard();
    }
    return;
  }

  const zoomBtn = e.target.closest('[data-zoom]');
  if (zoomBtn) {
    const splitAt = zoomBtn.dataset.zoom.lastIndexOf(':');
    const uid = zoomBtn.dataset.zoom.slice(0, splitAt);
    const delta = Number(zoomBtn.dataset.zoom.slice(splitAt + 1));
    const item = state.customBoard.items.find((x) => x.uid === uid);
    if (item) {
      item.fontScale = Math.min(140, Math.max(75, (item.fontScale || 100) + delta));
      saveCustomBoard();
      renderCustomBoard();
    }
    return;
  }

  const moveBtn = e.target.closest('[data-move]');
  if (moveBtn) {
    const splitAt = moveBtn.dataset.move.lastIndexOf(':');
    const uid = moveBtn.dataset.move.slice(0, splitAt);
    const dir = Number(moveBtn.dataset.move.slice(splitAt + 1));
    const idx = state.customBoard.items.findIndex((x) => x.uid === uid);
    const targetIdx = idx + dir;
    if (idx > -1 && targetIdx >= 0 && targetIdx < state.customBoard.items.length) {
      const [moved] = state.customBoard.items.splice(idx, 1);
      state.customBoard.items.splice(targetIdx, 0, moved);
      saveCustomBoard();
      renderCustomBoard();
    }
    return;
  }

  const rmBtn = e.target.closest('[data-remove]');
  if (rmBtn) {
    const uid = rmBtn.dataset.remove;
    state.customBoard.items = state.customBoard.items.filter((x) => x.uid !== uid);
    saveCustomBoard();
    renderAll();
  }
});

els.customGrid.addEventListener('change', (e) => {
  const rowsSel = e.target.closest('[data-rows]');
  if (rowsSel) {
    const item = state.customBoard.items.find((x) => x.uid === rowsSel.dataset.rows);
    if (item) {
      item.maxRows = Number(rowsSel.value);
      saveCustomBoard();
      renderCustomBoard();
    }
    return;
  }
  const heightSel = e.target.closest('[data-height]');
  if (heightSel) {
    const item = state.customBoard.items.find((x) => x.uid === heightSel.dataset.height);
    if (item) {
      item.maxHeight = Number(heightSel.value);
      saveCustomBoard();
      renderCustomBoard();
    }
  }
});

els.customGrid.addEventListener('dragstart', (e) => {
  const card = e.target.closest('.custom-card[data-uid]');
  if (!card || state.customBoard.locked) return;
  state.isDragging = true;
  state.dragSourceUid = card.dataset.uid;
  card.classList.add('dragging');
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', card.dataset.uid);
  }
});

els.customGrid.addEventListener('dragover', (e) => {
  if (!state.isDragging) return;
  e.preventDefault();
  const card = e.target.closest('.custom-card[data-uid]');
  els.customGrid.querySelectorAll('.drag-over').forEach((el) => el.classList.remove('drag-over'));
  if (card && card.dataset.uid !== state.dragSourceUid) {
    card.classList.add('drag-over');
  }
});

els.customGrid.addEventListener('drop', (e) => {
  if (!state.isDragging) return;
  e.preventDefault();
  const targetCard = e.target.closest('.custom-card[data-uid]');
  const srcUid = state.dragSourceUid;
  const dstUid = targetCard?.dataset.uid;
  if (srcUid && dstUid && srcUid !== dstUid) {
    const fromIdx = state.customBoard.items.findIndex((x) => x.uid === srcUid);
    const toIdx = state.customBoard.items.findIndex((x) => x.uid === dstUid);
    if (fromIdx > -1 && toIdx > -1) {
      const [moved] = state.customBoard.items.splice(fromIdx, 1);
      state.customBoard.items.splice(toIdx, 0, moved);
      saveCustomBoard();
    }
  }
  state.isDragging = false;
  state.dragSourceUid = null;
  renderCustomBoard();
});

els.customGrid.addEventListener('dragend', () => {
  state.isDragging = false;
  state.dragSourceUid = null;
  els.customGrid
    .querySelectorAll('.dragging, .drag-over')
    .forEach((el) => el.classList.remove('dragging', 'drag-over'));
});

els.searchInput.addEventListener('input', (e) => {
  state.searchQuery = e.target.value;
  renderMayors();
});

els.sortMetric.addEventListener('change', (e) => {
  state.sortMetric = e.target.value;
  renderMayors();
});

els.majorOnlyToggle.addEventListener('change', (e) => {
  state.majorOnly = e.target.checked;
  renderMayors();
});

els.councilorCityTabs.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-councilor-city]');
  if (!btn) return;
  state.selectedCouncilorCity = btn.dataset.councilorCity;
  renderKpiStrip();
  renderCouncilors();
});

els.councilorStationToggles.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-c-station]');
  if (!btn) return;
  const id = btn.dataset.cStation;
  if (state.hiddenCouncilorStations.has(id)) state.hiddenCouncilorStations.delete(id);
  else state.hiddenCouncilorStations.add(id);
  renderCouncilors();
});

els.councilorSearchInput.addEventListener('input', (e) => {
  state.councilorSearch = e.target.value;
  renderCouncilors();
});

els.councilorSortMetric.addEventListener('change', (e) => {
  state.councilorSortMetric = e.target.value;
  renderCouncilors();
});

els.activeDistrictsOnlyToggle.addEventListener('change', (e) => {
  state.activeDistrictsOnly = e.target.checked;
  renderCouncilors();
});

els.connSettingsBtn.addEventListener('click', () => {
  const savedApi = localStorage.getItem('election2026_api_url') || '';
  const savedProxy = state.proxyUrl || '';
  const choice = window.prompt(
    '輸入遠端後端 API 網址（如 http://localhost:3888 或 Cloudflare Tunnel），或輸入 proxy:https://你的worker.workers.dev。\n留空並確定可重設為預設值：',
    savedProxy ? `proxy:${savedProxy}` : savedApi
  );
  if (choice === null) return;
  const trimmed = choice.trim();
  if (!trimmed) {
    localStorage.removeItem('election2026_api_url');
    localStorage.removeItem('election2026_proxy_url');
    window.location.reload();
    return;
  }
  if (trimmed.startsWith('proxy:')) {
    localStorage.removeItem('election2026_api_url');
    localStorage.setItem('election2026_proxy_url', trimmed.slice('proxy:'.length).trim());
  } else {
    localStorage.setItem('election2026_api_url', trimmed);
  }
  window.location.reload();
});

els.togglePauseBtn.addEventListener('click', () => {
  state.paused = !state.paused;
  els.togglePauseBtn.textContent = state.paused ? '恢復自動更新' : '暫停自動更新';
  renderHeaderStatus();
});

els.refreshNowBtn.addEventListener('click', async () => {
  els.refreshNowBtn.disabled = true;
  els.refreshNowBtn.textContent = '更新中…';
  try {
    if (state.mode === 'server') {
      const res = await fetch(`${state.apiBase}/api/refresh`, { method: 'POST' });
      if (res.ok) applyMayorSnapshot(await res.json());
      const cRes = await fetch(`${state.apiBase}/api/councilors`);
      if (cRes.ok) applyCouncilorSnapshot(await cRes.json());
    } else {
      await runDirectPoll(true);
    }
  } finally {
    els.refreshNowBtn.disabled = false;
    els.refreshNowBtn.textContent = '立即更新';
  }
});

// Boot dual-mode
async function boot() {
  els.tabMayors.classList.toggle('active', state.activeView === 'mayors');
  els.tabCouncilors.classList.toggle('active', state.activeView === 'councilors');
  els.tabCustom.classList.toggle('active', state.activeView === 'custom');

  const params = new URLSearchParams(window.location.search);
  const customApi = params.get('api') || localStorage.getItem('election2026_api_url') || '';
  const customProxy = params.get('proxy') || '';
  if (customProxy) {
    state.proxyUrl = customProxy;
    localStorage.setItem('election2026_proxy_url', customProxy);
  }
  const detected = await detectMode(customApi);
  state.mode = detected.mode;
  state.apiBase = detected.apiBase;

  if (state.mode === 'server') {
    const [cfgRes, nRes, mRes, cRes] = await Promise.allSettled([
      fetch(`${state.apiBase}/api/config`).then((r) => r.json()),
      fetch(`${state.apiBase}/api/national`).then((r) => r.json()),
      fetch(`${state.apiBase}/api/votes`).then((r) => r.json()),
      fetch(`${state.apiBase}/api/councilors`).then((r) => r.json()),
    ]);
    if (cfgRes.status === 'fulfilled') applyPublicConfig(cfgRes.value);
    if (nRes.status === 'fulfilled') applyNationalSnapshot(nRes.value);
    if (mRes.status === 'fulfilled') applyMayorSnapshot(mRes.value);
    if (cRes.status === 'fulfilled') applyCouncilorSnapshot(cRes.value);
    connectSSE();
  } else {
    const { mayors, councilors, national, publicConfig } = await loadStaticBaselines();
    if (publicConfig) applyPublicConfig(publicConfig);
    if (national) applyNationalSnapshot(national);
    if (mayors) state.snapshot = mayors;
    if (councilors) state.councilorSnapshot = councilors;
    renderAll();
    await runDirectPoll(true);
    directTimer = setInterval(() => runDirectPoll(false), 10000);
  }
}

boot();
