import { CITIES, normalizeCandidateName, normalizeParty } from './cities.js';

export const NATIONAL_STATIONS = [
  { id: 'cec', name: '中選會', color: '#f59e0b', official: true },
  { id: 'tvbs', name: 'TVBS', color: '#3b82f6', official: false },
  { id: 'setn', name: '三立', color: '#10b981', official: false },
  { id: 'ebc', name: '東森', color: '#ef4444', official: false },
  { id: 'cts', name: '華視', color: '#8b5cf6', official: false },
  { id: 'ftv', name: '民視', color: '#22c55e', official: false },
  { id: 'ettoday', name: 'ETtoday', color: '#f97316', official: false },
  { id: 'yahoo', name: 'Yahoo奇摩', color: '#c084fc', official: false },
];

const TOTAL_POLLING_STATIONS = 17795;

// Approximate eligible voter distribution across 22 cities for realistic national simulation
const CITY_VOTER_SCALE = {
  taipei: 2090000,
  'new-taipei': 3400000,
  taoyuan: 1880000,
  taichung: 2320000,
  tainan: 1560000,
  kaohsiung: 2310000,
  keelung: 310000,
  'hsinchu-city': 360000,
  'hsinchu-county': 460000,
  miaoli: 450000,
  yilan: 380000,
  changhua: 1030000,
  nantou: 410000,
  yunlin: 560000,
  'chiayi-city': 215000,
  'chiayi-county': 420000,
  pingtung: 680000,
  hualien: 270000,
  taitung: 178000,
  penghu: 92000,
  kinmen: 125000,
  lienchiang: 12000,
};

const CITY_STATION_COUNTS = {
  taipei: 1790,
  'new-taipei': 2728,
  taoyuan: 1479,
  taichung: 1980,
  tainan: 1563,
  kaohsiung: 2089,
  keelung: 288,
  'hsinchu-city': 359,
  'hsinchu-county': 492,
  miaoli: 508,
  yilan: 436,
  changhua: 1087,
  nantou: 496,
  yunlin: 638,
  'chiayi-city': 221,
  'chiayi-county': 540,
  pingtung: 740,
  hualien: 344,
  taitung: 236,
  penghu: 121,
  kinmen: 101,
  lienchiang: 12,
};

function computeStats(votes, stations) {
  const entries = stations
    .map((s) => ({ id: s.id, name: s.name, votes: votes[s.id] }))
    .filter((e) => typeof e.votes === 'number' && e.votes > 0);
  if (entries.length === 0) {
    return {
      median: 0,
      mean: 0,
      min: 0,
      max: 0,
      spread: 0,
      reportingCount: 0,
    };
  }
  const sorted = [...entries].sort((a, b) => a.votes - b.votes);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1
      ? sorted[mid].votes
      : Math.round((sorted[mid - 1].votes + sorted[mid].votes) / 2);
  const mean = Math.round(sorted.reduce((a, b) => a + b.votes, 0) / sorted.length);
  const min = sorted[0].votes;
  const max = sorted[sorted.length - 1].votes;
  return {
    median,
    mean,
    min,
    max,
    spread: max - min,
    reportingCount: entries.length,
  };
}

/**
 * Taiwan statutory Party-List PR calculation:
 * 5% threshold + Hare Quota Largest Remainder for 34 seats.
 */
export function calculatePartyListSeats(parties, totalSeats = 34, threshold = 0.05) {
  const totalValidVotes = parties.reduce((acc, p) => acc + Math.max(0, p.votes || 0), 0);
  if (totalValidVotes <= 0) {
    return {
      totalValidVotes: 0,
      thresholdPct: threshold * 100,
      seatsAllocated: 0,
      quota: 0,
      parties: parties.map((p) => ({
        ...p,
        voteShare: 0,
        qualified: false,
        seats: 0,
        remainder: 0,
        marginToThresholdPct: -(threshold * 100),
        votesToThreshold: 0,
        votesToNextSeat: 0,
      })),
    };
  }

  const enriched = parties.map((p) => {
    const votes = Math.max(0, p.votes || 0);
    const voteShare = votes / totalValidVotes;
    const qualified = voteShare >= threshold;
    return {
      ...p,
      votes,
      voteShare,
      qualified,
      seats: 0,
      remainder: 0,
      marginToThresholdPct: Number(((voteShare - threshold) * 100).toFixed(2)),
      votesToThreshold: qualified ? 0 : Math.max(0, Math.ceil(totalValidVotes * threshold - votes)),
      votesToNextSeat: 0,
    };
  });

  const qualifiedParties = enriched.filter((p) => p.qualified);
  const qualifiedVotes = qualifiedParties.reduce((acc, p) => acc + p.votes, 0);

  if (qualifiedVotes <= 0 || qualifiedParties.length === 0) {
    return {
      totalValidVotes,
      thresholdPct: threshold * 100,
      seatsAllocated: 0,
      quota: 0,
      parties: enriched,
    };
  }

  const quota = qualifiedVotes / totalSeats;
  let allocated = 0;

  for (const p of qualifiedParties) {
    const exact = p.votes / quota;
    const base = Math.floor(exact);
    p.seats = base;
    p.remainder = exact - base;
    allocated += base;
  }

  const remaining = totalSeats - allocated;
  const byRemainder = [...qualifiedParties].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder - a.remainder;
    return b.votes - a.votes;
  });

  for (let i = 0; i < remaining && i < byRemainder.length; i++) {
    byRemainder[i].seats += 1;
    allocated += 1;
  }

  // Approximate votes needed for next seat (based on lowest winning remainder or Hare quota)
  const cutoffRemainder =
    remaining > 0 && remaining <= byRemainder.length
      ? byRemainder[remaining - 1].remainder
      : 1;
  for (const p of qualifiedParties) {
    if (p.remainder >= cutoffRemainder && remaining > 0) {
      p.votesToNextSeat = Math.ceil((1 - p.remainder + cutoffRemainder) * quota);
    } else {
      p.votesToNextSeat = Math.max(1, Math.ceil((cutoffRemainder - p.remainder) * quota));
    }
  }

  return {
    totalValidVotes,
    thresholdPct: threshold * 100,
    seatsAllocated: allocated,
    quota: Math.round(quota),
    parties: enriched,
  };
}

export class NationalElectionEngine {
  constructor(adminStore, onUpdate) {
    this.adminStore = adminStore;
    this.onUpdate = onUpdate;
    this.sim = {
      running: false,
      progressPct: 0, // 0..100
      speed: 1,
      seed: 2028,
      timer: null,
      tickCount: 0,
    };
    this.snapshot = null;
  }

  getActiveStations() {
    const enabledMap = new Map(
      (this.adminStore.state.customSources || []).map((s) => [s.id, s.enabled !== false])
    );
    return NATIONAL_STATIONS.filter((st) => enabledMap.get(st.id) !== false);
  }

  deterministicJitter(key, tick) {
    let h = 2166136261 ^ tick;
    for (let i = 0; i < key.length; i++) {
      h ^= key.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return ((h >>> 0) % 1000) / 1000;
  }

  stationMultiplier(stationId, progressPct, key) {
    if (progressPct <= 0) return 0;
    const p = progressPct / 100;
    if (progressPct >= 100) return 1;
    const jitter = (this.deterministicJitter(`${stationId}:${key}`, this.sim.tickCount) - 0.5) * 0.04;
    if (stationId === 'cec') return Math.max(0, Math.min(1, p * 0.84 + jitter * 0.3));
    if (stationId === 'tvbs') return Math.max(0, Math.min(1, p * 0.96 + jitter));
    if (stationId === 'setn') return Math.max(0, Math.min(1, p * 1.05 + jitter));
    if (stationId === 'ebc') return Math.max(0, Math.min(1, p * 1.04 + jitter));
    if (stationId === 'ftv') return Math.max(0, Math.min(1, p * 1.03 + jitter));
    if (stationId === 'ettoday') return Math.max(0, Math.min(1, p * 1.01 + jitter));
    if (stationId === 'cts') return Math.max(0, Math.min(1, p * 0.91 + jitter));
    if (stationId === 'yahoo') return Math.max(0, Math.min(1, p * 0.98 + jitter));
    return p;
  }

  getSimulatorStatus() {
    return {
      running: this.sim.running,
      progressPct: this.sim.progressPct,
      speed: this.sim.speed,
      tickCount: this.sim.tickCount,
    };
  }

  start(speed = 1) {
    this.sim.speed = Math.max(1, Math.min(25, Number(speed) || 1));
    this.sim.running = true;
    if (this.sim.progressPct >= 100) {
      this.sim.progressPct = 0;
      this.sim.tickCount = 0;
    }
    if (this.sim.progressPct === 0) {
      this.sim.progressPct = 4;
    }
    if (this.sim.timer) clearInterval(this.sim.timer);
    this.sim.timer = setInterval(() => this.tick(), 1500);
    this.rebuild();
    return this.getSimulatorStatus();
  }

  pause() {
    this.sim.running = false;
    if (this.sim.timer) {
      clearInterval(this.sim.timer);
      this.sim.timer = null;
    }
    this.rebuild();
    return this.getSimulatorStatus();
  }

  step() {
    this.sim.tickCount += 1;
    this.sim.progressPct = Math.min(100, this.sim.progressPct + 6 * this.sim.speed);
    if (this.sim.progressPct >= 100 && this.sim.timer) {
      this.pause();
    } else {
      this.rebuild();
    }
    return this.getSimulatorStatus();
  }

  finish() {
    this.sim.running = false;
    if (this.sim.timer) {
      clearInterval(this.sim.timer);
      this.sim.timer = null;
    }
    this.sim.progressPct = 100;
    this.sim.tickCount += 1;
    this.rebuild();
    return this.getSimulatorStatus();
  }

  reset() {
    this.sim.running = false;
    if (this.sim.timer) {
      clearInterval(this.sim.timer);
      this.sim.timer = null;
    }
    this.sim.progressPct = 0;
    this.sim.tickCount = 0;
    this.rebuild();
    return this.getSimulatorStatus();
  }

  tick() {
    if (!this.sim.running) return;
    this.sim.tickCount += 1;
    this.sim.progressPct = Math.min(100, this.sim.progressPct + 3 * this.sim.speed);
    if (this.sim.progressPct >= 100) {
      this.sim.running = false;
      if (this.sim.timer) {
        clearInterval(this.sim.timer);
        this.sim.timer = null;
      }
    }
    this.rebuild();
  }

  applyManualOverrides(key, votesObj, stations, defaultElected = false) {
    const ov = this.adminStore.state.manualOverrides;
    const voteOv = ov.votes?.[key];
    if (voteOv && typeof voteOv === 'object') {
      for (const st of stations) {
        if (voteOv[st.id] !== undefined && voteOv[st.id] !== null && voteOv[st.id] !== '') {
          votesObj[st.id] = Math.max(0, Math.round(Number(voteOv[st.id]) || 0));
        }
      }
    }
    const electedOv = ov.elected?.[key];
    const elected = typeof electedOv === 'boolean' ? electedOv : defaultElected;
    return { votes: votesObj, elected };
  }

  rebuild() {
    const roster = this.adminStore.state.nationalRoster;
    const stations = this.getActiveStations();
    const pPct = this.sim.progressPct;
    const ovStations = this.adminStore.state.manualOverrides.stationProgress || {};

    // 1. Presidential per-city and national totals
    const presTickets = roster.presidential || [];
    const presTotalsByTicket = presTickets.map((t) => ({
      number: t.number,
      name: t.name,
      viceName: t.viceName,
      normName: t.normName || normalizeCandidateName(t.name),
      party: normalizeParty(t.party),
      votes: Object.fromEntries(stations.map((s) => [s.id, pPct > 0 ? 0 : null])),
      elected: false,
    }));

    const presByCity = CITIES.map((city) => {
      const voterBase = Math.round((CITY_VOTER_SCALE[city.id] || 300000) * 0.72);
      const totalSt = CITY_STATION_COUNTS[city.id] || 200;
      const baseActive = Math.round((totalSt * pPct) / 100);
      const stOv = ovStations[`pres:${city.id}`];
      const stationProgress = stOv
        ? { active: Math.min(stOv.total || totalSt, stOv.active), total: stOv.total || totalSt }
        : { active: baseActive, total: totalSt };

      const isNorthOrEast = ['taipei', 'new-taipei', 'taoyuan', 'keelung', 'hsinchu-county', 'miaoli', 'nantou', 'hualien', 'taitung', 'kinmen', 'lienchiang'].includes(city.id);

      const candidates = presTickets.map((ticket, tIdx) => {
        const votes = {};
        let cityBias = 1;
        if (isNorthOrEast && ticket.party.includes('國民')) cityBias = 1.14;
        else if (!isNorthOrEast && ticket.party.includes('民進')) cityBias = 1.22;
        else if (city.id === 'hsinchu-city' && ticket.party.includes('民眾')) cityBias = 1.25;

        for (const st of stations) {
          if (pPct <= 0) {
            votes[st.id] = null;
          } else {
            const mult = this.stationMultiplier(st.id, pPct, `pres:${city.id}:${ticket.number}`);
            const v = Math.round(voterBase * ticket.weight * cityBias * mult);
            votes[st.id] = v;
          }
        }

        const key = `pres:${city.id}:${ticket.normName || normalizeCandidateName(ticket.name)}`;
        const merged = this.applyManualOverrides(key, votes, stations, false);
        for (const st of stations) {
          if (typeof merged.votes[st.id] === 'number') {
            presTotalsByTicket[tIdx].votes[st.id] =
              (presTotalsByTicket[tIdx].votes[st.id] || 0) + merged.votes[st.id];
          }
        }

        return {
          number: ticket.number,
          name: ticket.name,
          viceName: ticket.viceName,
          normName: ticket.normName || normalizeCandidateName(ticket.name),
          party: normalizeParty(ticket.party),
          votes: merged.votes,
          elected: merged.elected,
          stats: computeStats(merged.votes, stations),
        };
      });

      candidates.sort((a, b) => b.stats.median - a.stats.median);
      return {
        id: city.id,
        name: city.name,
        group: city.group,
        stationProgress,
        candidates,
      };
    });

    // Apply national-level presidential overrides + winner declaration
    const presCandidatesOut = presTotalsByTicket.map((t) => {
      const key = `pres:national:${t.normName}`;
      const defaultElected = false;
      const merged = this.applyManualOverrides(key, t.votes, stations, defaultElected);
      return {
        ...t,
        votes: merged.votes,
        elected: merged.elected,
        stats: computeStats(merged.votes, stations),
      };
    });
    presCandidatesOut.sort((a, b) => b.stats.median - a.stats.median);
    if (pPct >= 95 && presCandidatesOut[0] && presCandidatesOut[0].stats.median > 0) {
      const ovKey = `pres:national:${presCandidatesOut[0].normName}`;
      if (this.adminStore.state.manualOverrides.elected?.[ovKey] === undefined) {
        presCandidatesOut[0].elected = true;
      }
    }

    // 2. Legislative 73 regional + 2 indigenous districts (79 seats)
    const legislativeDistricts = (roster.districts || []).map((dist) => {
      const distBaseVotes = dist.indigenous
        ? 118000
        : Math.round(((CITY_VOTER_SCALE[dist.cityId] || 300000) / (dist.quota === 1 ? (CITIES.find((c) => c.id === dist.cityId) ? 1 : 1) : 1)) * 0.16);
      const citySeatDivisor = dist.indigenous
        ? 1
        : Math.max(1, (roster.districts || []).filter((d) => d.cityId === dist.cityId).length);
      const expectedTotalVotes = dist.indigenous
        ? 118000
        : Math.round(((CITY_VOTER_SCALE[dist.cityId] || 300000) * 0.7) / citySeatDivisor);

      const cityStTotal = CITY_STATION_COUNTS[dist.cityId] || 220;
      const distStTotal = dist.indigenous ? TOTAL_POLLING_STATIONS : Math.max(12, Math.round(cityStTotal / citySeatDivisor));
      const stOv = ovStations[`leg:${dist.id}`];
      const stationProgress = stOv
        ? { active: Math.min(stOv.total || distStTotal, stOv.active), total: stOv.total || distStTotal }
        : { active: Math.round((distStTotal * pPct) / 100), total: distStTotal };

      const candidates = dist.candidates.map((cand) => {
        const votes = {};
        for (const st of stations) {
          if (pPct <= 0) {
            votes[st.id] = null;
          } else {
            const mult = this.stationMultiplier(st.id, pPct, `leg:${dist.id}:${cand.number}`);
            votes[st.id] = Math.round(expectedTotalVotes * cand.weight * mult);
          }
        }
        const key = `leg:${dist.id}:${cand.normName || normalizeCandidateName(cand.name)}`;
        const merged = this.applyManualOverrides(key, votes, stations, false);
        return {
          number: cand.number,
          name: cand.name,
          normName: cand.normName || normalizeCandidateName(cand.name),
          party: normalizeParty(cand.party),
          votes: merged.votes,
          elected: merged.elected,
          stats: computeStats(merged.votes, stations),
        };
      });

      candidates.sort((a, b) => b.stats.median - a.stats.median || a.number - b.number);
      if (pPct >= 95) {
        for (let i = 0; i < dist.quota && i < candidates.length; i++) {
          if (candidates[i].stats.median > 0) {
            const ovKey = `leg:${dist.id}:${candidates[i].normName}`;
            if (this.adminStore.state.manualOverrides.elected?.[ovKey] === undefined) {
              candidates[i].elected = true;
            }
          }
        }
      }

      const totalMedianVotes = candidates.reduce((a, c) => a + c.stats.median, 0);
      return {
        id: dist.id,
        cityId: dist.cityId,
        cityName: dist.cityName,
        group: dist.group,
        districtNo: dist.districtNo,
        districtName: dist.districtName,
        quota: dist.quota,
        indigenous: Boolean(dist.indigenous),
        stationProgress,
        totalMedianVotes,
        candidates,
      };
    });

    // 3. Party-List PR (34 seats, 5% threshold, Hare quota largest remainder)
    const partyListBaseTotal = 13600000;
    const partyRowsRaw = (roster.partyList || []).map((party) => {
      const votes = {};
      for (const st of stations) {
        if (pPct <= 0) {
          votes[st.id] = null;
        } else {
          const mult = this.stationMultiplier(st.id, pPct, `party:${party.code}`);
          votes[st.id] = Math.round(partyListBaseTotal * party.weight * mult);
        }
      }
      const key = `party:${party.code}`;
      const merged = this.applyManualOverrides(key, votes, stations, false);
      const stats = computeStats(merged.votes, stations);
      return {
        number: party.number,
        name: party.name,
        shortName: party.shortName,
        code: party.code,
        color: party.color,
        votesByStation: merged.votes,
        votes: stats.median,
        stats,
      };
    });

    const partyCalc = calculatePartyListSeats(partyRowsRaw, 34, 0.05);
    partyCalc.parties.sort((a, b) => b.votes - a.votes);

    // 4. Aggregate 113-seat Parliament summary
    const seatByParty = new Map();
    const addSeats = (label, code, color, bucket, count) => {
      if (count <= 0) return;
      const cur = seatByParty.get(label) || {
        label,
        code,
        color,
        regional: 0,
        indigenous: 0,
        partyList: 0,
        total: 0,
      };
      cur[bucket] += count;
      cur.total += count;
      seatByParty.set(label, cur);
    };

    for (const dist of legislativeDistricts) {
      if (dist.totalMedianVotes <= 0) continue;
      const winners = dist.candidates.slice(0, dist.quota);
      for (const w of winners) {
        if (w.stats.median <= 0) continue;
        addSeats(
          w.party.label,
          w.party.code,
          w.party.color,
          dist.indigenous ? 'indigenous' : 'regional',
          1
        );
      }
    }

    for (const p of partyCalc.parties) {
      if (p.seats > 0) {
        addSeats(p.shortName || p.name, p.code, p.color, 'partyList', p.seats);
      }
    }

    const parliamentParties = Array.from(seatByParty.values()).sort((a, b) => b.total - a.total);
    const totalAllocated = parliamentParties.reduce((a, p) => a + p.total, 0);

    const nationalStationActive = presByCity.reduce((a, c) => a + c.stationProgress.active, 0);
    const nationalStationTotal = presByCity.reduce((a, c) => a + c.stationProgress.total, 0);

    this.snapshot = {
      updatedAt: Date.now(),
      electionStatus: this.sim.running ? 'simulation' : this.adminStore.state.electionStatus,
      simulator: this.getSimulatorStatus(),
      progressPct: pPct,
      stationProgress: {
        active: nationalStationActive,
        total: nationalStationTotal || TOTAL_POLLING_STATIONS,
      },
      stations,
      presidential: {
        totalMedianVotes: presCandidatesOut.reduce((a, c) => a + c.stats.median, 0),
        candidates: presCandidatesOut,
        byCity: presByCity,
      },
      legislative: {
        districtCount: legislativeDistricts.length,
        totalDistrictSeats: legislativeDistricts.reduce((a, d) => a + d.quota, 0),
        districts: legislativeDistricts,
      },
      partyList: partyCalc,
      parliament: {
        totalSeats: 113,
        allocatedSeats: totalAllocated,
        majorityThreshold: 57,
        byParty: parliamentParties,
      },
    };

    if (this.onUpdate) {
      this.onUpdate(this.snapshot);
    }
    return this.snapshot;
  }

  getSnapshot() {
    if (!this.snapshot) {
      return this.rebuild();
    }
    return this.snapshot;
  }
}
