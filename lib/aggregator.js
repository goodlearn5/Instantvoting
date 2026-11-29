import {
  CITIES,
  CITY_BY_ID,
  normalizeCandidateName,
  normalizeParty,
} from './cities.js';
import {
  fetchETtoday,
  fetchLTN,
  fetchSETN,
  fetchSETNCouncilors,
  fetchTVBS,
  fetchTVBSCouncilors,
  fetchUDN,
  fetchUDNCouncilors,
  fetchYahoo,
} from './sources.js';

export const STATIONS = [
  { id: 'cec', name: '中選會', color: '#f59e0b', official: true, defaultVisible: true },
  { id: 'tvbs', name: 'TVBS', color: '#3b82f6', official: false, defaultVisible: true },
  { id: 'setn', name: '三立', color: '#10b981', official: false, defaultVisible: true },
  { id: 'ebc', name: '東森', color: '#ef4444', official: false, defaultVisible: true },
  { id: 'cts', name: '華視', color: '#8b5cf6', official: false, defaultVisible: true },
  { id: 'ettoday', name: 'ETtoday', color: '#f97316', official: false, defaultVisible: true },
  { id: 'yahoo', name: 'Yahoo奇摩', color: '#c084fc', official: false, defaultVisible: true },
  { id: 'nexttv', name: '壹電視', color: '#06b6d4', official: false, defaultVisible: true, dynamic: true },
];

export const COUNCILOR_STATIONS = [
  { id: 'udn_cec', name: '中選會/聯合報', color: '#f59e0b', official: true },
  { id: 'tvbs', name: 'TVBS', color: '#3b82f6', official: false },
  { id: 'setn', name: '三立', color: '#10b981', official: false },
];

const SOURCE_LABELS = {
  tvbs: 'TVBS',
  udn: '聯合報 (東森/華視/中選會)',
  setn: '三立新聞網',
  ettoday: 'ETtoday',
  ltn: '自由時報 (中選會/交叉校對)',
  yahoo: 'Yahoo奇摩',
};

const COUNCILOR_SOURCE_LABELS = {
  tvbs_councilor: 'TVBS (議員)',
  setn_councilor: '三立新聞網 (議員)',
  udn_councilor: '聯合報/中選會 (議員)',
};

const MAX_HISTORY_POINTS = 60;

function computeCandidateStats(votesObj, stationList) {
  const reportingEntries = stationList
    .map((st) => ({ id: st.id, name: st.name, votes: votesObj[st.id] }))
    .filter((e) => typeof e.votes === 'number' && e.votes > 0);

  if (reportingEntries.length === 0) {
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

  const sorted = [...reportingEntries].sort((a, b) => a.votes - b.votes);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1
      ? sorted[mid].votes
      : Math.round((sorted[mid - 1].votes + sorted[mid].votes) / 2);
  const sum = sorted.reduce((acc, e) => acc + e.votes, 0);
  const mean = Math.round(sum / sorted.length);
  const min = sorted[0].votes;
  const max = sorted[sorted.length - 1].votes;

  return {
    median,
    mean,
    min,
    max,
    spread: max - min,
    minStation: sorted[0].name,
    maxStation: sorted[sorted.length - 1].name,
    reportingCount: reportingEntries.length,
  };
}

export class ElectionAggregator {
  constructor(adminStore = null) {
    this.adminStore = adminStore;
    this.rawCache = {
      tvbs: null,
      udn: null,
      setn: null,
      ettoday: null,
      ltn: null,
      yahoo: null,
    };

    this.councilorRawCache = {
      tvbs_councilor: null,
      setn_councilor: null,
      udn_councilor: null,
    };

    this.health = Object.fromEntries(
      Object.keys(SOURCE_LABELS).map((id) => [
        id,
        {
          id,
          name: SOURCE_LABELS[id],
          status: 'pending',
          latencyMs: null,
          lastSuccessAt: null,
          lastAttemptAt: null,
          error: null,
        },
      ])
    );

    this.councilorHealth = Object.fromEntries(
      Object.keys(COUNCILOR_SOURCE_LABELS).map((id) => [
        id,
        {
          id,
          name: COUNCILOR_SOURCE_LABELS[id],
          status: 'pending',
          latencyMs: null,
          lastSuccessAt: null,
          lastAttemptAt: null,
          error: null,
        },
      ])
    );

    this.previousStats = new Map();
    this.lastGoodMayorStation = new Map();
    this.lastGoodUdnCouncilorByCity = new Map();
    this.historyByCity = new Map(CITIES.map((c) => [c.id, []]));
    this.snapshot = null;
    this.councilorSnapshot = null;
    this.listeners = new Set();
    this.fastTimer = null;
    this.slowTimer = null;
    this.councilorTimer = null;
    this.pollingFast = false;
    this.pollingSlow = false;
    this.pollingCouncilors = false;
    this.lastHistoryAt = 0;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(event, payload) {
    if (!payload) return;
    for (const fn of this.listeners) {
      try {
        fn(event, payload);
      } catch {
        // Ignore broken listener
      }
    }
  }

  buildCandidateCityIndex() {
    const counts = new Map();
    const sources = [this.rawCache.tvbs, this.rawCache.udn, this.rawCache.ettoday];
    for (const src of sources) {
      if (!src?.stations) continue;
      for (const records of Object.values(src.stations)) {
        for (const rec of records || []) {
          const city = CITY_BY_ID.get(rec.cityId);
          if (!city || !rec.normName) continue;
          if (!counts.has(rec.normName)) {
            counts.set(rec.normName, city);
          }
        }
      }
    }
    return counts;
  }

  async runFetcher(id, fn, cacheObj = this.rawCache, healthObj = this.health) {
    const start = Date.now();
    healthObj[id].lastAttemptAt = start;
    try {
      const result = await fn();
      cacheObj[id] = result;
      healthObj[id] = {
        ...healthObj[id],
        status: 'ok',
        latencyMs: Date.now() - start,
        lastSuccessAt: Date.now(),
        error: null,
      };
      return true;
    } catch (err) {
      healthObj[id] = {
        ...healthObj[id],
        status: cacheObj[id] ? 'stale' : 'error',
        latencyMs: Date.now() - start,
        error: err?.message || String(err),
      };
      return false;
    }
  }

  async pollFast() {
    if (this.pollingFast) return;
    this.pollingFast = true;
    try {
      await Promise.all([
        this.runFetcher('tvbs', fetchTVBS),
        this.runFetcher('udn', fetchUDN),
        this.runFetcher('setn', fetchSETN),
        this.runFetcher('ettoday', fetchETtoday),
      ]);
      this.rebuildSnapshot(true);
    } finally {
      this.pollingFast = false;
    }
  }

  async pollSlow() {
    if (this.pollingSlow) return;
    this.pollingSlow = true;
    try {
      const candIndex = this.buildCandidateCityIndex();
      await Promise.all([
        this.runFetcher('ltn', fetchLTN),
        this.runFetcher('yahoo', () => fetchYahoo(candIndex)),
      ]);
      this.rebuildSnapshot(true);
    } finally {
      this.pollingSlow = false;
    }
  }

  async pollCouncilors() {
    if (this.pollingCouncilors) return;
    this.pollingCouncilors = true;
    try {
      await Promise.all([
        this.runFetcher(
          'tvbs_councilor',
          fetchTVBSCouncilors,
          this.councilorRawCache,
          this.councilorHealth
        ),
        this.runFetcher(
          'setn_councilor',
          fetchSETNCouncilors,
          this.councilorRawCache,
          this.councilorHealth
        ),
        this.runFetcher(
          'udn_councilor',
          fetchUDNCouncilors,
          this.councilorRawCache,
          this.councilorHealth
        ),
      ]);
      this.rebuildCouncilorSnapshot();
    } finally {
      this.pollingCouncilors = false;
    }
  }

  async refreshAll() {
    await this.pollFast();
    await Promise.all([this.pollSlow(), this.pollCouncilors()]);
    return {
      mayors: this.snapshot,
      councilors: this.councilorSnapshot,
    };
  }

  start() {
    this.pollFast().then(() => {
      this.pollSlow();
      this.pollCouncilors();
    });
    this.applyPollingConfig();
  }

  applyPollingConfig() {
    this.stop();
    const cfg = this.adminStore?.state?.pollingConfig || {
      fastMs: 5000,
      slowMs: 20000,
      councilorMs: 10000,
      paused: false,
    };
    if (cfg.paused) return;
    this.fastTimer = setInterval(() => this.pollFast(), cfg.fastMs || 5000);
    this.slowTimer = setInterval(() => this.pollSlow(), cfg.slowMs || 20000);
    this.councilorTimer = setInterval(() => this.pollCouncilors(), cfg.councilorMs || 10000);
  }

  stop() {
    if (this.fastTimer) clearInterval(this.fastTimer);
    if (this.slowTimer) clearInterval(this.slowTimer);
    if (this.councilorTimer) clearInterval(this.councilorTimer);
  }

  rebuildSnapshot(recordHistory = false) {
    const cityMap = new Map(
      CITIES.map((city) => [
        city.id,
        {
          id: city.id,
          name: city.name,
          group: city.group,
          districtId: city.districtId,
          stationProgress: { active: 0, total: 0 },
          candidatesMap: new Map(),
        },
      ])
    );

    const ensureCandidate = (cityId, rec) => {
      const city = cityMap.get(cityId);
      if (!city) return null;
      const normName = rec.normName || normalizeCandidateName(rec.name);
      if (!normName) return null;

      let cand = city.candidatesMap.get(normName);
      if (!cand) {
        cand = {
          number: rec.number || null,
          name: rec.name,
          normName,
          party: normalizeParty(rec.party),
          elected: Boolean(rec.elected),
          votes: {
            cec: null,
            tvbs: null,
            setn: null,
            ebc: null,
            cts: null,
            ettoday: null,
            yahoo: null,
            nexttv: null,
          },
          stationMeta: {},
          electedBy: [],
        };
        city.candidatesMap.set(normName, cand);
      } else {
        if (!cand.number && rec.number) cand.number = rec.number;
        if (cand.party.code === 'IND' && rec.party) {
          const p = normalizeParty(rec.party);
          if (p.code !== 'IND') cand.party = p;
        }
        if (rec.elected) cand.elected = true;
      }
      return cand;
    };

    const applyStation = (records, stationId, { preferHigher = false, onlyIfEmpty = false } = {}) => {
      for (const rec of records || []) {
        const cand = ensureCandidate(rec.cityId, rec);
        if (!cand) continue;
        if (rec.elected && !cand.electedBy.includes(stationId)) {
          cand.electedBy.push(stationId);
        }
        if (rec.meta) {
          cand.stationMeta[stationId] = rec.meta;
        }
        if (rec.votes === null || rec.votes === undefined) continue;

        const curr = cand.votes[stationId];
        if (onlyIfEmpty) {
          if (curr === null || curr === undefined || curr === 0) {
            cand.votes[stationId] = rec.votes;
          }
        } else if (preferHigher) {
          cand.votes[stationId] =
            curr === null || curr === undefined ? rec.votes : Math.max(curr, rec.votes);
        } else {
          cand.votes[stationId] = rec.votes;
        }
      }
    };

    if (this.rawCache.udn) {
      for (const [cid, prog] of Object.entries(this.rawCache.udn.stationProgress || {})) {
        const total = Number(prog.total) || 0;
        const activeRaw = Number(prog.active) || 0;
        const prev = this.lastGoodMayorStation.get(cid) || { active: 0, total: 0 };
        const bestTotal = Math.max(prev.total, total);
        const bestActive =
          bestTotal > 0 ? Math.min(bestTotal, Math.max(prev.active, activeRaw)) : Math.max(prev.active, activeRaw);
        this.lastGoodMayorStation.set(cid, { active: bestActive, total: bestTotal });
      }
      applyStation(this.rawCache.udn.stations?.ebc, 'ebc');
      applyStation(this.rawCache.udn.stations?.cts, 'cts');
      applyStation(this.rawCache.udn.stations?.cec, 'cec', { preferHigher: true });
    }
    for (const [cid, prog] of this.lastGoodMayorStation.entries()) {
      const city = cityMap.get(cid);
      if (city) city.stationProgress = prog;
    }

    if (this.rawCache.tvbs) {
      applyStation(this.rawCache.tvbs.stations?.tvbs, 'tvbs');
      for (const [cid, casted] of Object.entries(this.rawCache.tvbs.cityCastedVotes || {})) {
        const city = cityMap.get(cid);
        if (city && typeof casted === 'number') city.castedVotes = casted;
      }
    }

    if (this.rawCache.setn) {
      applyStation(this.rawCache.setn.stations?.setn, 'setn');
    }

    if (this.rawCache.ettoday) {
      applyStation(this.rawCache.ettoday.stations?.ettoday, 'ettoday');
      applyStation(this.rawCache.ettoday.stations?.nexttv, 'nexttv');
      applyStation(this.rawCache.ettoday.stations?.ebc_fallback, 'ebc', {
        onlyIfEmpty: true,
      });
    }

    if (this.rawCache.ltn) {
      applyStation(this.rawCache.ltn.stations?.cec, 'cec', { preferHigher: true });
      applyStation(this.rawCache.ltn.stations?.ltn_set, 'setn', { onlyIfEmpty: true });
      applyStation(this.rawCache.ltn.stations?.ltn_tvbs, 'tvbs', { onlyIfEmpty: true });
      for (const w of this.rawCache.ltn.electedWinners || []) {
        const city = cityMap.get(w.cityId);
        const cand = city?.candidatesMap.get(w.normName);
        if (cand) {
          cand.elected = true;
          if (!cand.electedBy.includes('ltn')) cand.electedBy.push('ltn');
        }
      }
    }

    if (this.rawCache.yahoo) {
      applyStation(this.rawCache.yahoo.stations?.yahoo, 'yahoo');
    }

    const enabledSources = this.adminStore?.state?.customSources
      ? new Map(this.adminStore.state.customSources.map((s) => [s.id, s.enabled !== false]))
      : null;

    const now = Date.now();
    const hasNextTv = Array.from(cityMap.values()).some((city) =>
      Array.from(city.candidatesMap.values()).some((c) => (c.votes.nexttv ?? 0) > 0)
    );

    const activeStations = STATIONS.filter(
      (s) => (!s.dynamic || hasNextTv) && (!enabledSources || enabledSources.get(s.id) !== false)
    );
    const manualOv = this.adminStore?.state?.manualOverrides || {
      votes: {},
      elected: {},
      stationProgress: {},
    };
    const nextPrevStats = new Map();

    const citiesOut = CITIES.map((baseCity) => {
      const city = cityMap.get(baseCity.id);
      const stOv = manualOv.stationProgress?.[`mayor:${city.id}`];
      if (stOv) {
        city.stationProgress = {
          active: Number(stOv.active) || 0,
          total: Number(stOv.total) || city.stationProgress.total || 0,
        };
      }
      const candidates = Array.from(city.candidatesMap.values()).map((cand) => {
        const ovKey = `mayor:${city.id}:${cand.normName}`;
        const voteOv = manualOv.votes?.[ovKey];
        if (voteOv && typeof voteOv === 'object') {
          for (const st of activeStations) {
            if (voteOv[st.id] !== undefined && voteOv[st.id] !== null && voteOv[st.id] !== '') {
              cand.votes[st.id] = Math.max(0, Math.round(Number(voteOv[st.id]) || 0));
            }
          }
        }
        if (typeof manualOv.elected?.[ovKey] === 'boolean') {
          cand.elected = manualOv.elected[ovKey];
          if (cand.elected && !cand.electedBy.includes('admin')) {
            cand.electedBy.push('admin');
          }
        }
        const baseStats = computeCandidateStats(cand.votes, activeStations);
        const key = `${city.id}:${cand.normName}`;
        const prev = this.previousStats.get(key);
        const delta = prev ? baseStats.median - prev.median : 0;
        const stationDeltas = {};
        for (const st of activeStations) {
          const currVal = cand.votes[st.id];
          const prevVal = prev?.votes?.[st.id];
          stationDeltas[st.id] =
            typeof currVal === 'number' && typeof prevVal === 'number'
              ? currVal - prevVal
              : 0;
        }
        nextPrevStats.set(key, { median: baseStats.median, votes: { ...cand.votes } });

        return {
          number: cand.number,
          name: cand.name,
          normName: cand.normName,
          party: cand.party,
          elected: cand.elected,
          electedBy: cand.electedBy,
          votes: cand.votes,
          stationMeta: cand.stationMeta,
          stats: {
            ...baseStats,
            delta,
            stationDeltas,
          },
        };
      });

      candidates.sort((a, b) => {
        if (b.stats.median !== a.stats.median) return b.stats.median - a.stats.median;
        if (b.stats.max !== a.stats.max) return b.stats.max - a.stats.max;
        return (a.number ?? 99) - (b.number ?? 99);
      });

      const totalMedianVotes = candidates.reduce((acc, c) => acc + c.stats.median, 0);

      if (recordHistory && now - this.lastHistoryAt >= 7000 && candidates.length > 0) {
        const hist = this.historyByCity.get(city.id);
        hist.push({
          t: now,
          candidates: candidates.slice(0, 3).map((c) => ({
            name: c.name,
            color: c.party.color,
            median: c.stats.median,
            votes: c.votes,
          })),
        });
        if (hist.length > MAX_HISTORY_POINTS) {
          hist.shift();
        }
      }

      return {
        id: city.id,
        name: city.name,
        group: city.group,
        districtId: city.districtId,
        stationProgress: city.stationProgress,
        castedVotes: city.castedVotes ?? totalMedianVotes,
        totalMedianVotes,
        leader: candidates[0] || null,
        candidates,
      };
    });

    if (recordHistory && now - this.lastHistoryAt >= 7000) {
      this.lastHistoryAt = now;
    }

    this.previousStats = nextPrevStats;

    this.snapshot = {
      updatedAt: now,
      snapshotUpdatedAt: now,
      stationProgressUpdatedAt: this.health.udn.lastSuccessAt || now,
      stations: activeStations,
      health: Object.values(this.health),
      cities: citiesOut,
    };

    this.emit('update', this.snapshot);
  }

  rebuildCouncilorSnapshot() {
    const cityBuckets = new Map(
      CITIES.map((c) => [
        c.id,
        {
          id: c.id,
          name: c.name,
          group: c.group,
          districtsMap: new Map(),
        },
      ])
    );

    const mergeSource = (src, stationId) => {
      if (!src?.districts) return;
      for (const dist of src.districts) {
        const cityBucket = cityBuckets.get(dist.cityId);
        if (!cityBucket) continue;

        let d = cityBucket.districtsMap.get(dist.districtNo);
        if (!d) {
          d = {
            cityId: dist.cityId,
            cityName: dist.cityName,
            districtNo: dist.districtNo,
            districtName: dist.districtName || `${dist.cityName}第${dist.districtNo}選區`,
            toponyms: dist.toponyms || '',
            electedQuota: dist.electedQuota || null,
            stationProgress: dist.stationProgress || null,
            castedVotes: dist.castedVotes ?? null,
            candidatesMap: new Map(),
          };
          cityBucket.districtsMap.set(dist.districtNo, d);
        } else {
          if (!d.toponyms && dist.toponyms) d.toponyms = dist.toponyms;
          if (!d.electedQuota && dist.electedQuota) d.electedQuota = dist.electedQuota;
          if (!d.stationProgress && dist.stationProgress) {
            d.stationProgress = dist.stationProgress;
          }
          if (typeof dist.castedVotes === 'number') d.castedVotes = dist.castedVotes;
        }

        for (const cand of dist.candidates || []) {
          const normName = cand.normName || normalizeCandidateName(cand.name);
          if (!normName) continue;
          let existing = d.candidatesMap.get(normName);
          if (!existing) {
            existing = {
              number: cand.number || null,
              name: cand.name,
              normName,
              party: normalizeParty(cand.party),
              elected: Boolean(cand.elected),
              womenQuota: Boolean(cand.womenQuota),
              votes: {
                udn_cec: null,
                tvbs: null,
                setn: null,
              },
            };
            d.candidatesMap.set(normName, existing);
          } else {
            if (!existing.number && cand.number) existing.number = cand.number;
            if (existing.party.code === 'IND' && cand.party) {
              const p = normalizeParty(cand.party);
              if (p.code !== 'IND') existing.party = p;
            }
            if (cand.elected) existing.elected = true;
            if (cand.womenQuota) existing.womenQuota = true;
          }
          if (cand.votes !== null && cand.votes !== undefined) {
            existing.votes[stationId] = cand.votes;
          }
        }
      }
    };

    if (this.councilorRawCache.udn_councilor?.districts) {
      const byCity = new Map();
      for (const d of this.councilorRawCache.udn_councilor.districts) {
        if (!byCity.has(d.cityId)) byCity.set(d.cityId, []);
        byCity.get(d.cityId).push(d);
      }
      for (const [cid, list] of byCity.entries()) {
        const prevList = this.lastGoodUdnCouncilorByCity.get(cid) || [];
        const prevMap = new Map(prevList.map((x) => [x.districtNo, x]));
        const mergedList = list.map((d) => {
          const prevD = prevMap.get(d.districtNo);
          if (!prevD?.stationProgress || !d.stationProgress) return d;
          const bestTotal = Math.max(prevD.stationProgress.total || 0, d.stationProgress.total || 0);
          const bestActive = Math.max(prevD.stationProgress.active || 0, d.stationProgress.active || 0);
          return {
            ...d,
            stationProgress: {
              active: bestTotal > 0 ? Math.min(bestTotal, bestActive) : bestActive,
              total: bestTotal,
            },
          };
        });
        this.lastGoodUdnCouncilorByCity.set(cid, mergedList);
      }
    }

    const udnDistrictsMerged = Array.from(this.lastGoodUdnCouncilorByCity.values()).flat();
    mergeSource(this.councilorRawCache.tvbs_councilor, 'tvbs');
    mergeSource(this.councilorRawCache.setn_councilor, 'setn');
    mergeSource({ districts: udnDistrictsMerged }, 'udn_cec');

    const manualOv = this.adminStore?.state?.manualOverrides || {
      votes: {},
      elected: {},
      stationProgress: {},
    };

    const citiesOut = CITIES.map((baseCity) => {
      const bucket = cityBuckets.get(baseCity.id);
      const districts = Array.from(bucket.districtsMap.values())
        .sort((a, b) => a.districtNo - b.districtNo)
        .map((d) => {
          const stOv = manualOv.stationProgress?.[`councilor:${d.cityId}:${d.districtNo}`];
          if (stOv) {
            d.stationProgress = {
              active: Number(stOv.active) || 0,
              total: Number(stOv.total) || d.stationProgress?.total || 0,
            };
          }
          const candidates = Array.from(d.candidatesMap.values()).map((c) => {
            const ovKey = `councilor:${d.cityId}:${d.districtNo}:${c.normName}`;
            const voteOv = manualOv.votes?.[ovKey];
            if (voteOv && typeof voteOv === 'object') {
              for (const st of COUNCILOR_STATIONS) {
                if (voteOv[st.id] !== undefined && voteOv[st.id] !== null && voteOv[st.id] !== '') {
                  c.votes[st.id] = Math.max(0, Math.round(Number(voteOv[st.id]) || 0));
                }
              }
            }
            if (typeof manualOv.elected?.[ovKey] === 'boolean') {
              c.elected = manualOv.elected[ovKey];
            }
            return {
              ...c,
              stats: computeCandidateStats(c.votes, COUNCILOR_STATIONS),
            };
          });

          candidates.sort((a, b) => {
            if (b.stats.median !== a.stats.median) return b.stats.median - a.stats.median;
            if (b.stats.max !== a.stats.max) return b.stats.max - a.stats.max;
            return (a.number ?? 99) - (b.number ?? 99);
          });

          const totalMedianVotes = candidates.reduce((acc, c) => acc + c.stats.median, 0);

          const prog = d.stationProgress
            ? {
                active:
                  d.stationProgress.total > 0
                    ? Math.min(d.stationProgress.total, Number(d.stationProgress.active) || 0)
                    : Number(d.stationProgress.active) || 0,
                total: Number(d.stationProgress.total) || 0,
              }
            : null;

          return {
            cityId: d.cityId,
            cityName: d.cityName,
            districtNo: d.districtNo,
            districtName: d.districtName,
            toponyms: d.toponyms,
            electedQuota: d.electedQuota,
            stationProgress: prog,
            castedVotes: d.castedVotes ?? totalMedianVotes,
            totalMedianVotes,
            candidates,
          };
        });

      const partySeatMap = new Map();
      let totalQuota = 0;
      for (const dist of districts) {
        if (!dist.electedQuota) continue;
        totalQuota += dist.electedQuota;
        if (dist.totalMedianVotes <= 0) continue;
        const winners = dist.candidates.slice(0, dist.electedQuota);
        for (const w of winners) {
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

      const partySeats = Array.from(partySeatMap.values()).sort((a, b) => b.seats - a.seats);
      const activeDistricts = districts.filter((d) => d.totalMedianVotes > 0).length;

      return {
        id: baseCity.id,
        name: baseCity.name,
        group: baseCity.group,
        districtCount: districts.length,
        activeDistricts,
        totalQuota,
        partySeats,
        districts,
      };
    });

    const now = Date.now();
    this.councilorSnapshot = {
      updatedAt: now,
      snapshotUpdatedAt: now,
      stationProgressUpdatedAt: this.councilorHealth.udn_councilor.lastSuccessAt || now,
      stations: COUNCILOR_STATIONS,
      health: Object.values(this.councilorHealth),
      cities: citiesOut,
    };

    this.emit('councilors', this.councilorSnapshot);
  }

  getCityDetail(cityId) {
    if (!this.snapshot) return null;
    const city = this.snapshot.cities.find((c) => c.id === cityId);
    if (!city) return null;
    return {
      updatedAt: this.snapshot.updatedAt,
      stations: this.snapshot.stations,
      city,
      history: this.historyByCity.get(cityId) || [],
    };
  }

  getCouncilorCity(cityId) {
    if (!this.councilorSnapshot) return null;
    const city = this.councilorSnapshot.cities.find((c) => c.id === cityId);
    if (!city) return null;
    return {
      updatedAt: this.councilorSnapshot.updatedAt,
      stations: this.councilorSnapshot.stations,
      city,
    };
  }
}
