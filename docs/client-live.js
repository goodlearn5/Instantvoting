const CITY_META = [
  { id: 'taipei', name: '台北市', districtId: '63000', ltnId: 2, udnCode: 'tpc' },
  { id: 'new-taipei', name: '新北市', districtId: '65000', ltnId: 3, udnCode: 'ntpc' },
  { id: 'taoyuan', name: '桃園市', districtId: '68000', ltnId: 4, udnCode: 'tyh' },
  { id: 'taichung', name: '台中市', districtId: '66000', ltnId: 5, udnCode: 'tcc' },
  { id: 'tainan', name: '台南市', districtId: '67000', ltnId: 6, udnCode: 'tnh' },
  { id: 'kaohsiung', name: '高雄市', districtId: '64000', ltnId: 7, udnCode: 'khc' },
  { id: 'keelung', name: '基隆市', districtId: '10017', ltnId: 21, udnCode: 'klc' },
  { id: 'hsinchu-city', name: '新竹市', districtId: '10018', ltnId: 22, udnCode: 'hct' },
  { id: 'hsinchu-county', name: '新竹縣', districtId: '10004', ltnId: 10, udnCode: 'hch' },
  { id: 'miaoli', name: '苗栗縣', districtId: '10005', ltnId: 11, udnCode: 'mlh' },
  { id: 'yilan', name: '宜蘭縣', districtId: '10002', ltnId: 17, udnCode: 'ilh' },
  { id: 'changhua', name: '彰化縣', districtId: '10007', ltnId: 12, udnCode: 'chh' },
  { id: 'nantou', name: '南投縣', districtId: '10008', ltnId: 13, udnCode: 'ntc' },
  { id: 'yunlin', name: '雲林縣', districtId: '10009', ltnId: 14, udnCode: 'ylh' },
  { id: 'chiayi-city', name: '嘉義市', districtId: '10020', ltnId: 23, udnCode: 'cic' },
  { id: 'chiayi-county', name: '嘉義縣', districtId: '10010', ltnId: 15, udnCode: 'cih' },
  { id: 'pingtung', name: '屏東縣', districtId: '10013', ltnId: 16, udnCode: 'pth' },
  { id: 'hualien', name: '花蓮縣', districtId: '10015', ltnId: 18, udnCode: 'hlh' },
  { id: 'taitung', name: '台東縣', districtId: '10014', ltnId: 19, udnCode: 'tth' },
  { id: 'penghu', name: '澎湖縣', districtId: '10016', ltnId: 20, udnCode: 'phc' },
  { id: 'kinmen', name: '金門縣', districtId: '09020', ltnId: 24, udnCode: 'kmc' },
  { id: 'lienchiang', name: '連江縣', districtId: '09007', ltnId: 25, udnCode: 'lcc' },
];

const YAHOO_CHART_IDS = [
  'unnwd',
  '4S1Xm',
  'thVRm',
  'Y7V9m',
  'lSWWG',
  'zPHdH',
  'jsgT5',
  'bOcyI',
  '0EaYx',
  'BLLJ8',
  'QVGAS',
  'RAkcH',
  'R4sFB',
  'ZKMWL',
  'kXTql',
  '9vTga',
  'EmqZ8',
  'hcIje',
  'ryVCK',
  'Vr4QP',
  'FLtpv',
  'Gm1nO',
];

const CITY_BY_NAME = new Map(CITY_META.map((c) => [c.name, c]));
const CITY_BY_DISTRICT_ID = new Map(CITY_META.map((c) => [c.districtId, c]));

let cachedDistrictToponyms = null;

function normCity(name) {
  return String(name ?? '')
    .trim()
    .replace(/臺/g, '台')
    .replace(/\s+/g, '');
}

function normCand(name) {
  return String(name ?? '')
    .trim()
    .replace(/^\d+[.\s、]+/, '')
    .replace(/臺/g, '台')
    .replace(/溫/g, '温')
    .replace(/啟/g, '啓')
    .replace(/[\s\u3000]+/g, '');
}

function resolveCity(val) {
  const s = String(val ?? '').trim();
  if (CITY_BY_DISTRICT_ID.has(s)) return CITY_BY_DISTRICT_ID.get(s);
  const n = normCity(s);
  if (CITY_BY_NAME.has(n)) return CITY_BY_NAME.get(n);
  for (const c of CITY_META) {
    if (n.includes(c.name) || c.name.includes(n)) return c;
  }
  return null;
}

const ZH_DIGITS = {
  零: 0,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

function parseDistrictNo(str) {
  const raw = String(str ?? '').trim();
  const num = raw.match(/第\s*0*(\d+)\s*選/);
  if (num) return Number(num[1]);
  const zh = raw.match(/第\s*([一二三四五六七八九十]+)\s*選/);
  if (zh) {
    const t = zh[1];
    if (t === '十') return 10;
    if (t.startsWith('十') && t.length === 2) return 10 + (ZH_DIGITS[t[1]] ?? 0);
    if (t.length === 1 && ZH_DIGITS[t] !== undefined) return ZH_DIGITS[t];
  }
  const dash = raw.match(/-0*(\d+)$/);
  return dash ? Number(dash[1]) : null;
}

function parseVoteInt(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) && val >= 0 ? Math.round(val) : null;
  const cleaned = String(val).replace(/[^\d.-]/g, '');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

function parseCsvRFC4180(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

async function mapLimit(items, limit, worker) {
  const res = new Array(items.length);
  let idx = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (idx < items.length) {
        const cur = idx++;
        res[cur] = await worker(items[cur], cur);
      }
    })
  );
  return res;
}

function recomputeStats(votes, stations) {
  const entries = stations
    .map((st) => ({ id: st.id, name: st.name, votes: votes[st.id] }))
    .filter((e) => typeof e.votes === 'number' && e.votes > 0);
  if (entries.length === 0) {
    return {
      median: 0,
      mean: 0,
      min: 0,
      max: 0,
      spread: 0,
      maxStation: null,
      minStation: null,
      reportingCount: 0,
    };
  }
  const sorted = [...entries].sort((a, b) => a.votes - b.votes);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1
      ? sorted[mid].votes
      : Math.round((sorted[mid - 1].votes + sorted[mid].votes) / 2);
  const mean = Math.round(sorted.reduce((a, e) => a + e.votes, 0) / sorted.length);
  return {
    median,
    mean,
    min: sorted[0].votes,
    max: sorted[sorted.length - 1].votes,
    spread: sorted[sorted.length - 1].votes - sorted[0].votes,
    minStation: sorted[0].name,
    maxStation: sorted[sorted.length - 1].name,
    reportingCount: entries.length,
  };
}

export async function detectMode(apiBase = '') {
  const cleanBase = String(apiBase || '').replace(/\/$/, '');
  const healthUrl = cleanBase ? `${cleanBase}/api/health` : './api/health';
  try {
    const res = await fetch(healthUrl, {
      cache: 'no-store',
      signal: AbortSignal.timeout(2500),
    });
    if (res.ok) {
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        return { mode: 'server', apiBase: cleanBase };
      }
    }
  } catch {
    // Fall back to static + browser-direct mode
  }
  return { mode: 'static', apiBase: '' };
}

export async function loadStaticBaselines() {
  const ts = Date.now();
  const [mayorsRes, councilorsRes, nationalRes, configRes] = await Promise.all([
    fetch(`./data/snapshot.json?_=${ts}`, { cache: 'no-store' }),
    fetch(`./data/councilors.json?_=${ts}`, { cache: 'no-store' }),
    fetch(`./data/national.json?_=${ts}`, { cache: 'no-store' }).catch(() => null),
    fetch(`./data/public-config.json?_=${ts}`, { cache: 'no-store' }).catch(() => null),
  ]);
  const mayors = mayorsRes.ok ? await mayorsRes.json() : null;
  const councilors = councilorsRes.ok ? await councilorsRes.json() : null;
  const national = nationalRes && nationalRes.ok ? await nationalRes.json() : null;
  const publicConfig = configRes && configRes.ok ? await configRes.json() : null;
  if (mayors) {
    mayors.snapshotUpdatedAt = mayors.snapshotUpdatedAt || mayors.updatedAt;
    mayors.stationProgressUpdatedAt = mayors.stationProgressUpdatedAt || mayors.updatedAt;
  }
  if (councilors) {
    councilors.snapshotUpdatedAt = councilors.snapshotUpdatedAt || councilors.updatedAt;
    councilors.stationProgressUpdatedAt =
      councilors.stationProgressUpdatedAt || councilors.updatedAt;
  }
  return { mayors, councilors, national, publicConfig };
}

function mergeVoteValue(currVal, freshVal) {
  if (typeof freshVal !== 'number') return currVal;
  if (typeof currVal !== 'number') return freshVal;
  return Math.max(currVal, freshVal);
}

export function mergeStaticBaseline(current, freshStatic, type = 'mayors') {
  if (!freshStatic) return current;
  if (!current) return freshStatic;

  const clone = structuredClone(current);
  clone.snapshotUpdatedAt = freshStatic.snapshotUpdatedAt || freshStatic.updatedAt;
  clone.stationProgressUpdatedAt =
    freshStatic.stationProgressUpdatedAt || freshStatic.updatedAt;

  if (type === 'mayors') {
    const freshCityMap = new Map((freshStatic.cities || []).map((c) => [c.id, c]));
    for (const city of clone.cities || []) {
      const fCity = freshCityMap.get(city.id);
      if (!fCity) continue;
      if (fCity.stationProgress?.total > 0) {
        city.stationProgress = {
          active: Math.max(city.stationProgress?.active || 0, fCity.stationProgress.active || 0),
          total: Math.max(city.stationProgress?.total || 0, fCity.stationProgress.total || 0),
        };
      }
      if (typeof fCity.castedVotes === 'number') {
        city.castedVotes = Math.max(city.castedVotes || 0, fCity.castedVotes);
      }
      const fCandMap = new Map((fCity.candidates || []).map((c) => [c.normName, c]));
      for (const cand of city.candidates || []) {
        const fCand = fCandMap.get(cand.normName);
        if (!fCand) continue;
        if (fCand.elected) cand.elected = true;
        for (const [stId, val] of Object.entries(fCand.votes || {})) {
          cand.votes[stId] = mergeVoteValue(cand.votes[stId], val);
        }
        if (fCand.stationMeta?.ettoday && !cand.stationMeta?.ettoday) {
          cand.stationMeta = { ...cand.stationMeta, ettoday: fCand.stationMeta.ettoday };
        }
      }
    }
    return clone;
  }

  const freshCityMap = new Map((freshStatic.cities || []).map((c) => [c.id, c]));
  for (const city of clone.cities || []) {
    const fCity = freshCityMap.get(city.id);
    if (!fCity) continue;
    const fDistMap = new Map((fCity.districts || []).map((d) => [d.districtNo, d]));
    for (const dist of city.districts || []) {
      const fDist = fDistMap.get(dist.districtNo);
      if (!fDist) continue;
      if (!dist.toponyms && fDist.toponyms) dist.toponyms = fDist.toponyms;
      if (!dist.electedQuota && fDist.electedQuota) dist.electedQuota = fDist.electedQuota;
      if (fDist.stationProgress?.total > 0) {
        dist.stationProgress = {
          active: Math.max(dist.stationProgress?.active || 0, fDist.stationProgress.active || 0),
          total: Math.max(dist.stationProgress?.total || 0, fDist.stationProgress.total || 0),
        };
      }
      if (typeof fDist.castedVotes === 'number') {
        dist.castedVotes = Math.max(dist.castedVotes || 0, fDist.castedVotes);
      }
      const fCandMap = new Map((fDist.candidates || []).map((c) => [c.normName, c]));
      for (const cand of dist.candidates || []) {
        const fCand = fCandMap.get(cand.normName);
        if (!fCand) continue;
        if (fCand.elected) cand.elected = true;
        if (fCand.womenQuota) cand.womenQuota = true;
        for (const [stId, val] of Object.entries(fCand.votes || {})) {
          cand.votes[stId] = mergeVoteValue(cand.votes[stId], val);
        }
      }
    }
  }
  return clone;
}

function buildProxyUrl(proxyBase, targetUrl) {
  const base = String(proxyBase || '').trim().replace(/\/$/, '');
  if (!base) return null;
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}url=${encodeURIComponent(targetUrl)}`;
}

export async function pollDirectMayors(
  baselineSnapshot,
  includeYahoo = false,
  proxyUrl = ''
) {
  if (!baselineSnapshot) return null;
  const clone = structuredClone(baselineSnapshot);
  const candCityMap = new Map();
  const cityById = new Map(clone.cities.map((c) => [c.id, c]));

  for (const city of clone.cities) {
    for (const cand of city.candidates) {
      candCityMap.set(cand.normName, city.id);
    }
  }

  const findCand = (cityId, name) => {
    const city = cityById.get(cityId);
    if (!city) return null;
    const nn = normCand(name);
    return city.candidates.find((c) => c.normName === nn) || null;
  };

  const healthMap = new Map((clone.health || []).map((h) => [h.id, h]));

  const jobs = [];

  // 1. TVBS direct (ACAO=*)
  jobs.push(
    (async () => {
      const t0 = performance.now();
      try {
        const res = await fetch(
          `https://news.tvbs.com.tw/events/2026election/json/2026/mayor.json?_=${Date.now()}`,
          { signal: AbortSignal.timeout(6000) }
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const list = json?.voteCountingList?.[0]?.data?.byDistrict || [];
        for (const dist of list) {
          const city = resolveCity(dist.districtId) || resolveCity(dist.districtName);
          if (!city) continue;
          const targetCity = cityById.get(city.id);
          const casted = parseVoteInt(dist.castedVotes);
          if (targetCity && casted !== null) targetCity.castedVotes = casted;
          for (const c of dist.candidates || []) {
            const target = findCand(city.id, c.profileName);
            const v = parseVoteInt(c.votes);
            if (target && v !== null) {
              target.votes.tvbs = v;
              if (c.elected) target.elected = true;
            }
          }
        }
        healthMap.set('tvbs', {
          id: 'tvbs',
          name: 'TVBS (瀏覽器直連)',
          status: 'ok',
          latencyMs: Math.round(performance.now() - t0),
          lastSuccessAt: Date.now(),
          error: null,
        });
      } catch (e) {
        healthMap.set('tvbs', {
          ...(healthMap.get('tvbs') || { id: 'tvbs', name: 'TVBS' }),
          status: 'stale',
          error: e.message,
        });
      }
    })()
  );

  // 2. LTN direct 22 cities + realtime_elected (ACAO=*) -> CEC, SETN, TVBS backfill
  jobs.push(
    (async () => {
      const t0 = performance.now();
      let ok = 0;
      const electedPromise = fetch(
        `https://vote2-dot-ltn-election.de.r.appspot.com/outer/realtime_elected.txt?_=${Date.now()}`,
        { signal: AbortSignal.timeout(5000) }
      )
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);

      await mapLimit(CITY_META, 6, async (city) => {
        try {
          const res = await fetch(
            `https://vote2-dot-ltn-election.de.r.appspot.com/outer/mayorVote_1_${city.ltnId}.txt?_=${Date.now()}`,
            { signal: AbortSignal.timeout(6000) }
          );
          if (!res.ok) return;
          const json = await res.json();
          if (json?.code !== '200' || !Array.isArray(json?.data?.candidates)) return;
          ok++;
          for (const c of json.data.candidates) {
            const target = findCand(city.id, c.Name);
            if (!target) continue;
            if (Number(c.Elected) === 1) target.elected = true;
            const cec = parseVoteInt(c.votes?.CEC);
            const set = parseVoteInt(c.votes?.SET);
            const tvbs = parseVoteInt(c.votes?.TVBS);
            if (cec !== null) target.votes.cec = Math.max(target.votes.cec ?? 0, cec);
            if (set !== null && set > 0) target.votes.setn = set;
            if (tvbs !== null && (target.votes.tvbs === null || target.votes.tvbs === 0)) {
              target.votes.tvbs = tvbs;
            }
          }
        } catch {
          // Ignore single city error
        }
      });

      const electedJson = await electedPromise;
      if (electedJson?.code === '200' && Array.isArray(electedJson?.data?.winners)) {
        for (const w of electedJson.data.winners) {
          const city = CITY_META.find((c) => c.ltnId === Number(w.RNo)) || resolveCity(w.RName);
          if (!city || !w.Name) continue;
          const target = findCand(city.id, w.Name);
          if (target) target.elected = true;
        }
      }

      if (ok > 0) {
        healthMap.set('ltn', {
          id: 'ltn',
          name: '自由時報/三立/中選會 (直連)',
          status: 'ok',
          latencyMs: Math.round(performance.now() - t0),
          lastSuccessAt: Date.now(),
          error: null,
        });
      }
    })()
  );

  // 3. Yahoo Datawrapper (ACAO=*)
  if (includeYahoo) {
    jobs.push(
      (async () => {
        const t0 = performance.now();
        let ok = 0;
        await mapLimit(YAHOO_CHART_IDS, 6, async (id) => {
          try {
            const res = await fetch(`https://datawrapper.dwcdn.net/${id}/`, {
              signal: AbortSignal.timeout(6000),
            });
            if (!res.ok) return;
            const html = await res.text();
            const m =
              html.match(/window\.location\.href\s*=\s*"(https:\/\/datawrapper\.dwcdn\.net\/[^"]+)"/i) ||
              html.match(/url=(https:\/\/datawrapper\.dwcdn\.net\/[^"'>\s]+)/i);
            if (!m) return;
            let base = m[1];
            if (!base.endsWith('/')) base += '/';
            const csvRes = await fetch(`${base}dataset.csv`, {
              signal: AbortSignal.timeout(6000),
            });
            if (!csvRes.ok) return;
            const rows = parseCsvRFC4180(await csvRes.text());
            if (rows.length < 2) return;
            const hdr = rows[0].map((h) => h.trim());
            const nIdx = hdr.findIndex((h) => h.includes('候選人'));
            const vIdx = hdr.findIndex((h) => h.includes('得票'));
            if (nIdx === -1 || vIdx === -1) return;
            ok++;

            let inferredCityId = null;
            const parsed = [];
            for (let i = 1; i < rows.length; i++) {
              const rawName = (rows[i][nIdx] || '').trim();
              if (!rawName) continue;
              const nn = normCand(rawName);
              if (!inferredCityId && candCityMap.has(nn)) {
                inferredCityId = candCityMap.get(nn);
              }
              parsed.push({ name: rawName, votes: parseVoteInt(rows[i][vIdx]) });
            }
            if (!inferredCityId) return;
            for (const p of parsed) {
              const target = findCand(inferredCityId, p.name);
              if (target && p.votes !== null) target.votes.yahoo = p.votes;
            }
          } catch {
            // Ignore single chart error
          }
        });
        if (ok > 0) {
          healthMap.set('yahoo', {
            id: 'yahoo',
            name: 'Yahoo奇摩 (瀏覽器直連)',
            status: 'ok',
            latencyMs: Math.round(performance.now() - t0),
            lastSuccessAt: Date.now(),
            error: null,
          });
        }
      })()
    );
  }

  // 4. Optional CORS Proxy -> UDN votecounting_first (live stationProgress + EBC/CTS/CEC)
  if (proxyUrl) {
    jobs.push(
      (async () => {
        const t0 = performance.now();
        try {
          const proxied = buildProxyUrl(
            proxyUrl,
            `https://udn.com/vote2026/api/votecounting_first?_=${Date.now()}`
          );
          const res = await fetch(proxied, { signal: AbortSignal.timeout(6000) });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const text = await res.text();
          if (!text.trim()) return;
          const json = JSON.parse(text);
          const sourceMap = { 東森: 'ebc', 華視: 'cts', 中選會: 'cec' };
          for (const entry of Object.values(json || {})) {
            if (!entry || typeof entry !== 'object') continue;
            const cityMeta = resolveCity(entry.city);
            if (!cityMeta) continue;
            const targetCity = cityById.get(cityMeta.id);
            if (!targetCity) continue;
            if (entry.station && typeof entry.station === 'object') {
              const total = Math.max(targetCity.stationProgress?.total || 0, Number(entry.station.total) || 0);
              const activeRaw = Number(entry.station.active) || 0;
              const active = total > 0 ? Math.min(total, Math.max(targetCity.stationProgress?.active || 0, activeRaw)) : activeRaw;
              targetCity.stationProgress = { active, total };
            }
            for (const cand of entry.candidate || []) {
              const target = findCand(cityMeta.id, cand.name);
              if (!target) continue;
              if (cand.stamp_elected || cand.stamp_own) target.elected = true;
              for (const item of cand.list || []) {
                const stKey = sourceMap[String(item.source || '').trim()];
                const v = parseVoteInt(item.votes);
                if (stKey && v !== null) target.votes[stKey] = v;
              }
            }
          }
          clone.stationProgressLive = true;
          clone.stationProgressUpdatedAt = Date.now();
          healthMap.set('udn', {
            id: 'udn',
            name: '聯合報 (代理直連)',
            status: 'ok',
            latencyMs: Math.round(performance.now() - t0),
            lastSuccessAt: Date.now(),
            error: null,
          });
        } catch (e) {
          healthMap.set('udn', {
            ...(healthMap.get('udn') || { id: 'udn', name: '聯合報' }),
            status: 'stale',
            error: e.message,
          });
        }
      })()
    );
  }

  await Promise.all(jobs);

  for (const city of clone.cities) {
    for (const cand of city.candidates) {
      const s = recomputeStats(cand.votes, clone.stations);
      cand.stats = { ...cand.stats, ...s };
    }
    city.candidates.sort((a, b) => {
      if (b.stats.median !== a.stats.median) return b.stats.median - a.stats.median;
      if (b.stats.max !== a.stats.max) return b.stats.max - a.stats.max;
      return (a.number ?? 99) - (b.number ?? 99);
    });
    city.totalMedianVotes = city.candidates.reduce((acc, c) => acc + c.stats.median, 0);
    if (!city.castedVotes) city.castedVotes = city.totalMedianVotes;
    city.leader = city.candidates[0] || null;
  }

  clone.snapshotUpdatedAt = clone.snapshotUpdatedAt || baselineSnapshot.updatedAt;
  clone.stationProgressUpdatedAt =
    clone.stationProgressUpdatedAt || baselineSnapshot.stationProgressUpdatedAt || baselineSnapshot.updatedAt;
  clone.updatedAt = Date.now();
  clone.health = Array.from(healthMap.values());
  return clone;
}

export async function pollDirectCouncilors(
  baselineCouncilors,
  proxyUrl = '',
  focusCityIds = []
) {
  if (!baselineCouncilors) return null;
  const clone = structuredClone(baselineCouncilors);
  const cityById = new Map(clone.cities.map((c) => [c.id, c]));
  const healthMap = new Map((clone.health || []).map((h) => [h.id, h]));
  const t0 = performance.now();

  try {
    const reqs = [
      fetch(
        `https://news.tvbs.com.tw/events/2026election/json/2026/councilor.json?_=${Date.now()}`,
        { signal: AbortSignal.timeout(9000) }
      ),
    ];
    if (!cachedDistrictToponyms) {
      reqs.push(
        fetch('https://news.tvbs.com.tw/events/2026election/json/electoral-districts_plus.json', {
          signal: AbortSignal.timeout(7000),
        })
      );
    }

    const [cRes, topoRes] = await Promise.all(reqs);
    if (topoRes && topoRes.ok) {
      const tJson = await topoRes.json();
      const map = new Map();
      for (const c of tJson?.cities || []) {
        for (const d of c?.districts || []) {
          if (d.sub_district_Id && d.electoral_district_toponyms) {
            map.set(d.sub_district_Id, d.electoral_district_toponyms);
          }
        }
      }
      if (map.size > 0) cachedDistrictToponyms = map;
    }

    if (!cRes.ok) throw new Error(`HTTP ${cRes.status}`);
    const json = await cRes.json();
    const list = json?.voteCountingList?.[0]?.data?.byDistrict || [];

    for (const dist of list) {
      const cityMeta = resolveCity(dist.districtId) || resolveCity(dist.districtName);
      if (!cityMeta) continue;
      const city = cityById.get(cityMeta.id);
      if (!city) continue;
      const distNo = parseDistrictNo(dist.subDistrictName) || parseDistrictNo(dist.subDistrictId);
      if (!distNo) continue;
      const targetDist = city.districts.find((d) => d.districtNo === distNo);
      if (!targetDist) continue;

      if (!targetDist.toponyms && cachedDistrictToponyms?.has(dist.subDistrictId)) {
        targetDist.toponyms = cachedDistrictToponyms.get(dist.subDistrictId);
      }
      const casted = parseVoteInt(dist.castedVotes);
      if (casted !== null) targetDist.castedVotes = casted;

      for (const c of dist.candidates || []) {
        const nn = normCand(c.profileName);
        const cand = targetDist.candidates.find((x) => x.normName === nn);
        const v = parseVoteInt(c.votes);
        if (cand && v !== null) {
          cand.votes.tvbs = v;
          cand.votes.udn_cec = Math.max(cand.votes.udn_cec ?? 0, v);
          if (c.elected) cand.elected = true;
        }
      }
    }

    let udnProxyOk = 0;
    if (proxyUrl) {
      const targets = (focusCityIds.length ? focusCityIds : ['taipei', 'new-taipei', 'taoyuan', 'taichung', 'tainan', 'kaohsiung'])
        .map((id) => CITY_META.find((m) => m.id === id))
        .filter(Boolean);
      await mapLimit(targets, 4, async (meta) => {
        try {
          const proxied = buildProxyUrl(
            proxyUrl,
            `https://udn.com/vote2026/api/votecounting_member?city=${meta.udnCode}&_=${Date.now()}`
          );
          const r = await fetch(proxied, { signal: AbortSignal.timeout(7000) });
          if (!r.ok) return;
          const text = await r.text();
          if (!text.trim()) return;
          const uJson = JSON.parse(text);
          if (!Array.isArray(uJson?.area_list)) return;
          udnProxyOk++;
          const city = cityById.get(meta.id);
          if (!city) return;
          for (const area of uJson.area_list) {
            const dNo = parseDistrictNo(area.name) || parseDistrictNo(area.code);
            const targetDist = city.districts.find((d) => d.districtNo === dNo);
            if (!targetDist) continue;
            if (area.station) {
              const total = Math.max(targetDist.stationProgress?.total || 0, Number(area.station.total) || 0);
              const active = total > 0 ? Math.min(total, Math.max(targetDist.stationProgress?.active || 0, Number(area.station.active) || 0)) : Number(area.station.active) || 0;
              targetDist.stationProgress = { active, total };
            }
            for (const uc of area.candidates || []) {
              const cand = targetDist.candidates.find((x) => x.normName === normCand(uc.name));
              const v = parseVoteInt(uc.votes);
              if (cand && v !== null) {
                cand.votes.udn_cec = Math.max(cand.votes.udn_cec ?? 0, v);
                if (uc.stamp_elected) cand.elected = true;
                if (uc.stamp_she) cand.womenQuota = true;
              }
            }
          }
        } catch {
          // Ignore single city proxy failure
        }
      });
    }

    for (const city of clone.cities) {
      const partySeatMap = new Map();
      for (const dist of city.districts) {
        for (const cand of dist.candidates) {
          cand.stats = recomputeStats(cand.votes, clone.stations);
        }
        dist.candidates.sort((a, b) => {
          if (b.stats.median !== a.stats.median) return b.stats.median - a.stats.median;
          if (b.stats.max !== a.stats.max) return b.stats.max - a.stats.max;
          return (a.number ?? 99) - (b.number ?? 99);
        });
        dist.totalMedianVotes = dist.candidates.reduce((acc, c) => acc + c.stats.median, 0);

        if (dist.electedQuota && dist.totalMedianVotes > 0) {
          for (const w of dist.candidates.slice(0, dist.electedQuota)) {
            if (w.stats.median <= 0) continue;
            const prev = partySeatMap.get(w.party.label) || {
              label: w.party.label,
              code: w.party.code,
              color: w.party.color,
              seats: 0,
            };
            prev.seats++;
            partySeatMap.set(w.party.label, prev);
          }
        }
      }
      city.activeDistricts = city.districts.filter((d) => d.totalMedianVotes > 0).length;
      city.partySeats = Array.from(partySeatMap.values()).sort((a, b) => b.seats - a.seats);
    }

    const latencyMs = Math.round(performance.now() - t0);
    const now = Date.now();
    healthMap.set('tvbs_councilor', {
      id: 'tvbs_councilor',
      name: 'TVBS (議員・直連)',
      status: 'ok',
      latencyMs,
      lastSuccessAt: now,
      error: null,
    });
    healthMap.set('udn_councilor', {
      id: 'udn_councilor',
      name: '中選會 (官方同步・直連)',
      status: 'ok',
      latencyMs,
      lastSuccessAt: now,
      error: null,
    });
    const setnHealth = healthMap.get('setn_councilor');
    if (setnHealth) {
      healthMap.set('setn_councilor', {
        ...setnHealth,
        name: '三立新聞網 (快照基準)',
      });
    }

    clone.health = Array.from(healthMap.values());
    clone.snapshotUpdatedAt = clone.snapshotUpdatedAt || baselineCouncilors.updatedAt;
    if (udnProxyOk > 0) {
      clone.stationProgressLive = true;
      clone.stationProgressUpdatedAt = now;
      healthMap.set('udn_councilor', {
        id: 'udn_councilor',
        name: '聯合報/中選會 (代理直連)',
        status: 'ok',
        latencyMs,
        lastSuccessAt: now,
        error: null,
      });
      clone.health = Array.from(healthMap.values());
    } else {
      clone.stationProgressUpdatedAt =
        clone.stationProgressUpdatedAt ||
        baselineCouncilors.stationProgressUpdatedAt ||
        baselineCouncilors.updatedAt;
    }
    clone.updatedAt = now;
    return clone;
  } catch (e) {
    const prevTvbs = healthMap.get('tvbs_councilor');
    if (prevTvbs) {
      healthMap.set('tvbs_councilor', { ...prevTvbs, status: 'stale', error: e.message });
    }
    clone.health = Array.from(healthMap.values());
    return clone;
  }
}
