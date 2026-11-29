function fmtNum(val) {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return val.toLocaleString('zh-TW');
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function calculatePartyListClient(parties, totalSeats = 34, threshold = 0.05) {
  const totalValidVotes = parties.reduce((acc, p) => acc + Math.max(0, p.votes || 0), 0);
  if (totalValidVotes <= 0) {
    return {
      totalValidVotes: 0,
      thresholdPct: 5,
      seatsAllocated: 0,
      quota: 0,
      parties: parties.map((p) => ({
        ...p,
        voteShare: 0,
        qualified: false,
        seats: 0,
        remainder: 0,
        marginToThresholdPct: -5,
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
  const qualifiedVotes = qualifiedParties.reduce((a, p) => a + p.votes, 0);
  if (qualifiedVotes <= 0 || qualifiedParties.length === 0) {
    return { totalValidVotes, thresholdPct: 5, seatsAllocated: 0, quota: 0, parties: enriched };
  }

  const quota = qualifiedVotes / totalSeats;
  let allocated = 0;
  for (const p of qualifiedParties) {
    const exact = p.votes / quota;
    p.seats = Math.floor(exact);
    p.remainder = exact - p.seats;
    allocated += p.seats;
  }

  const remaining = totalSeats - allocated;
  const byRem = [...qualifiedParties].sort((a, b) => b.remainder - a.remainder || b.votes - a.votes);
  for (let i = 0; i < remaining && i < byRem.length; i++) {
    byRem[i].seats += 1;
    allocated += 1;
  }

  const cutoff = remaining > 0 && remaining <= byRem.length ? byRem[remaining - 1].remainder : 1;
  for (const p of qualifiedParties) {
    p.votesToNextSeat =
      p.remainder >= cutoff && remaining > 0
        ? Math.ceil((1 - p.remainder + cutoff) * quota)
        : Math.max(1, Math.ceil((cutoff - p.remainder) * quota));
  }

  return {
    totalValidVotes,
    thresholdPct: 5,
    seatsAllocated: allocated,
    quota: Math.round(quota),
    parties: enriched,
  };
}

export function simulateNationalProgress(baseSnap, progressPct) {
  if (!baseSnap) return null;
  const snap = structuredClone(baseSnap);
  const stations = snap.stations || [];
  const p = Math.max(0, Math.min(100, progressPct)) / 100;

  const multFor = (stId, idx) => {
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    const wave = ((idx % 5) - 2) * 0.008;
    if (stId === 'cec') return Math.max(0, Math.min(1, p * 0.84));
    if (stId === 'setn') return Math.max(0, Math.min(1, p * 1.05 + wave));
    if (stId === 'ebc') return Math.max(0, Math.min(1, p * 1.04 - wave));
    if (stId === 'ftv') return Math.max(0, Math.min(1, p * 1.03 + wave));
    if (stId === 'cts') return Math.max(0, Math.min(1, p * 0.91));
    return Math.max(0, Math.min(1, p * 0.98 + wave));
  };

  const presTarget = [5120000, 5580000, 3420000];
  const calcStats = (votesObj) => {
    const vals = stations
      .map((s) => votesObj[s.id])
      .filter((v) => typeof v === 'number' && v > 0)
      .sort((a, b) => a - b);
    if (!vals.length) return { median: 0, mean: 0, min: 0, max: 0, spread: 0, reportingCount: 0 };
    const mid = Math.floor(vals.length / 2);
    const median = vals.length % 2 ? vals[mid] : Math.round((vals[mid - 1] + vals[mid]) / 2);
    return {
      median,
      mean: Math.round(vals.reduce((a, b) => a + b, 0) / vals.length),
      min: vals[0],
      max: vals[vals.length - 1],
      spread: vals[vals.length - 1] - vals[0],
      reportingCount: vals.length,
    };
  };

  snap.progressPct = progressPct;
  snap.stationProgress = {
    active: Math.round((snap.stationProgress?.total || 17795) * p),
    total: snap.stationProgress?.total || 17795,
  };

  // Presidential national
  snap.presidential.candidates.forEach((cand, idx) => {
    const base = presTarget[idx % presTarget.length];
    for (const st of stations) {
      cand.votes[st.id] = p <= 0 ? null : Math.round(base * multFor(st.id, idx + cand.number));
    }
    cand.stats = calcStats(cand.votes);
    cand.elected = progressPct >= 95 && idx === 1;
  });
  snap.presidential.candidates.sort((a, b) => b.stats.median - a.stats.median);
  snap.presidential.totalMedianVotes = snap.presidential.candidates.reduce((a, c) => a + c.stats.median, 0);

  // Presidential by city
  snap.presidential.byCity.forEach((city, cIdx) => {
    city.stationProgress.active = Math.round(city.stationProgress.total * p);
    const cityScale = city.stationProgress.total / 17795;
    city.candidates.forEach((cand, idx) => {
      const base = Math.round((presTarget[idx % presTarget.length] || 3000000) * cityScale);
      for (const st of stations) {
        cand.votes[st.id] = p <= 0 ? null : Math.round(base * multFor(st.id, cIdx + idx));
      }
      cand.stats = calcStats(cand.votes);
    });
    city.candidates.sort((a, b) => b.stats.median - a.stats.median);
  });

  // Legislative 75 districts
  const seatMap = new Map();
  const addSeat = (party, bucket) => {
    const cur = seatMap.get(party.label) || {
      label: party.label,
      code: party.code,
      color: party.color,
      regional: 0,
      indigenous: 0,
      partyList: 0,
      total: 0,
    };
    cur[bucket] += 1;
    cur.total += 1;
    seatMap.set(party.label, cur);
  };

  snap.legislative.districts.forEach((dist, dIdx) => {
    dist.stationProgress.active = Math.round(dist.stationProgress.total * p);
    const distScale = dist.indigenous ? 118000 : 185000;
    dist.candidates.forEach((cand, cIdx) => {
      const share = Math.max(0.12, 0.48 - cIdx * 0.14);
      for (const st of stations) {
        cand.votes[st.id] = p <= 0 ? null : Math.round(distScale * share * multFor(st.id, dIdx + cIdx));
      }
      cand.stats = calcStats(cand.votes);
      cand.elected = progressPct >= 95 && cIdx < dist.quota;
    });
    dist.candidates.sort((a, b) => b.stats.median - a.stats.median);
    dist.totalMedianVotes = dist.candidates.reduce((a, c) => a + c.stats.median, 0);
    if (dist.totalMedianVotes > 0) {
      for (const w of dist.candidates.slice(0, dist.quota)) {
        addSeat(w.party, dist.indigenous ? 'indigenous' : 'regional');
      }
    }
  });

  // Party-list 34 seats
  const partyWeights = [0.358, 0.342, 0.205, 0.048, 0.018, 0.011, 0.008, 0.006, 0.004];
  const rawParties = snap.partyList.parties.map((party, idx) => {
    const w = partyWeights[idx] || 0.01;
    const votesByStation = {};
    for (const st of stations) {
      votesByStation[st.id] = p <= 0 ? null : Math.round(13600000 * w * multFor(st.id, idx));
    }
    const stats = calcStats(votesByStation);
    return { ...party, votesByStation, votes: stats.median, stats };
  });
  snap.partyList = calculatePartyListSeats(rawParties, 34, 0.05);
  snap.partyList.parties.sort((a, b) => b.votes - a.votes);

  for (const pt of snap.partyList.parties) {
    if (pt.seats > 0) {
      for (let i = 0; i < pt.seats; i++) {
        addSeat(
          { label: pt.shortName || pt.name, code: pt.code, color: pt.color },
          'partyList'
        );
      }
    }
  }

  const byParty = Array.from(seatMap.values()).sort((a, b) => b.total - a.total);
  snap.parliament = {
    totalSeats: 113,
    allocatedSeats: byParty.reduce((a, x) => a + x.total, 0),
    majorityThreshold: 57,
    byParty,
  };
  snap.updatedAt = Date.now();
  return snap;
}

export function renderParliamentBarHtml(parliament) {
  if (!parliament) return '';
  const total = parliament.totalSeats || 113;
  const allocated = parliament.allocatedSeats || 0;
  const byParty = parliament.byParty || [];

  return `
    <div class="parliament-box">
      <div class="parliament-head">
        <div>
          <strong>立法院 113 席總版圖推估</strong>
          <span class="muted" style="font-size:12px;margin-left:8px;">過半門檻 57 席（區域 73 ＋ 原住民 6 ＋ 不分區 34）</span>
        </div>
        <span class="mono muted">已推估 ${allocated} / ${total} 席</span>
      </div>
      <div class="parliament-bar-wrap">
        <div class="parliament-bar">
          ${
            allocated > 0
              ? byParty
                  .map(
                    (p) =>
                      `<div class="parl-seg" style="width:${((p.total / total) * 100).toFixed(2)}%;background:${p.color}" title="${escapeHtml(p.label)}: ${p.total}席 (區域${p.regional}+原民${p.indigenous}+不分區${p.partyList})"></div>`
                  )
                  .join('')
              : '<div class="parl-seg" style="width:100%;background:rgba(148,163,184,0.14)"></div>'
          }
        </div>
        <div class="majority-marker" title="57 席過半門檻"><span>57</span></div>
      </div>
      <div class="parliament-legend">
        ${
          byParty.length
            ? byParty
                .map(
                  (p) => `
                    <span class="seat-chip">
                      <span class="seat-dot" style="background:${p.color}"></span>
                      <span>${escapeHtml(p.label)}</span>
                      <strong class="mono">${p.total} 席</strong>
                      <span class="muted mono" style="font-size:10px;">(區${p.regional}/原${p.indigenous}/不${p.partyList})</span>
                    </span>
                  `
                )
                .join('')
            : '<span class="muted" style="font-size:12px;">等待開票數據或啟動模擬演練以試算 113 席分布</span>'
        }
      </div>
    </div>
  `;
}

export function renderPresidentialHtml(
  nationalSnap,
  { hiddenStations, sortMetric, isPinned, expandedCities, renderVoteCells, nextPrevVotes }
) {
  if (!nationalSnap?.presidential) {
    return `<div class="empty-state">正在載入總統大選即時戰情資料…</div>`;
  }
  const stations = (nationalSnap.stations || []).filter((s) => !hiddenStations.has(s.id));
  const cands = [...nationalSnap.presidential.candidates].sort((a, b) => {
    const vb = sortMetric === 'median' ? b.stats.median : b.votes[sortMetric] ?? -1;
    const va = sortMetric === 'median' ? a.stats.median : a.votes[sortMetric] ?? -1;
    return vb - va;
  });

  const totalVotes = cands.reduce((a, c) => a + Math.max(0, c.stats.median), 0);
  const prog = nationalSnap.stationProgress || { active: 0, total: 17795 };
  const pct = prog.total > 0 ? Math.min(100, Math.round((prog.active / prog.total) * 100)) : 0;

  const rowsHtml = cands
    .map((cand) => {
      const share = totalVotes > 0 ? ((cand.stats.median / totalVotes) * 100).toFixed(2) : '0.00';
      const cells = renderVoteCells(cand, stations, 'pres:national', nextPrevVotes);
      return `
        <tr class="${cand.elected ? 'is-elected' : ''}">
          <td>
            <div class="cand-cell">
              <span class="cand-no">${cand.number}</span>
              <span class="party-bar" style="background:${cand.party.color}"></span>
              <div class="cand-name-wrap">
                <span class="cand-name">
                  ${escapeHtml(cand.name)}
                  ${cand.elected ? '<span class="elected-tag">當選</span>' : ''}
                </span>
                <span class="cand-party">${escapeHtml(cand.party.label)}・副手 ${escapeHtml(cand.viceName || '—')} (${share}%)</span>
              </div>
            </div>
          </td>
          ${cells}
          <td class="summary-cell">
            <span class="vote-val mono">${fmtNum(cand.stats.median)}</span>
            <span class="spread-badge mono ${cand.stats.spread > 50000 ? 'wide' : ''}">差 ${fmtNum(cand.stats.spread)}</span>
          </td>
        </tr>
      `;
    })
    .join('');

  const byCityCards = (nationalSnap.presidential.byCity || [])
    .map((city) => {
      const leader = city.candidates[0];
      const citySum = city.candidates.reduce((a, c) => a + Math.max(0, c.stats.median), 0);
      const cityPct = city.stationProgress?.total
        ? Math.round((city.stationProgress.active / city.stationProgress.total) * 100)
        : 0;
      const expanded = expandedCities.has(city.id);
      return `
        <article class="city-card">
          <div class="city-card-head">
            <div class="city-title-group">
              <h3 class="city-name">${escapeHtml(city.name)}</h3>
              <span class="group-badge">${escapeHtml(city.group)}</span>
              ${leader && leader.stats.median > 0 ? `<span class="leader-badge">領先：${escapeHtml(leader.name)}</span>` : ''}
            </div>
            <div class="city-meta">
              <span class="mono">所數 ${fmtNum(city.stationProgress.active)}/${fmtNum(city.stationProgress.total)} (${cityPct}%)</span>
              <button class="drawer-btn" data-pres-city="${city.id}" type="button">${expanded ? '收合 ▲' : '各台明細 ▼'}</button>
            </div>
          </div>
          <div class="lead-bar-wrap">
            <div class="lead-bar">
              ${
                citySum > 0
                  ? city.candidates
                      .map(
                        (c) =>
                          `<div class="lead-segment" style="width:${((c.stats.median / citySum) * 100).toFixed(2)}%;background:${c.party.color}"></div>`
                      )
                      .join('')
                  : '<div class="lead-segment" style="width:100%;background:rgba(148,163,184,0.15)"></div>'
              }
            </div>
            <div class="lead-legend">
              <span>${citySum > 0 ? city.candidates.map((c) => `${escapeHtml(c.name)} ${fmtNum(c.stats.median)}`).join(' ｜ ') : '尚未開票'}</span>
            </div>
          </div>
          ${
            expanded
              ? `
                <div class="table-scroll">
                  <table class="vote-table">
                    <thead>
                      <tr>
                        <th>候選人</th>
                        ${stations.map((s) => `<th><span class="st-header"><span class="st-dot" style="background:${s.color}"></span>${escapeHtml(s.name)}</span></th>`).join('')}
                        <th>中位數 / 台差</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${city.candidates
                        .map(
                          (c) => `
                            <tr>
                              <td><div class="cand-cell"><span class="cand-no">${c.number}</span><span class="party-bar" style="background:${c.party.color}"></span><div class="cand-name-wrap"><span class="cand-name">${escapeHtml(c.name)}</span><span class="cand-party">${escapeHtml(c.party.label)}</span></div></div></td>
                              ${renderVoteCells(c, stations, `pres:${city.id}`, nextPrevVotes)}
                              <td class="summary-cell"><span class="vote-val mono">${fmtNum(c.stats.median)}</span></td>
                            </tr>
                          `
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>
              `
              : ''
          }
        </article>
      `;
    })
    .join('');

  return `
    <article class="city-card national-hero-card">
      <div class="city-card-head">
        <div class="city-title-group">
          <h2 class="city-name">總統・副總統 全國即時開票總表</h2>
          ${cands[0]?.elected ? `<span class="elected-header-badge">當選：${escapeHtml(cands[0].name)}</span>` : ''}
        </div>
        <div class="city-meta">
          <span class="mono">全國投開票所 ${fmtNum(prog.active)} / ${fmtNum(prog.total)} (${pct}%)</span>
          <button class="pin-btn ${isPinned('pres', 'national') ? 'pinned' : ''}" data-pin-national="pres" type="button">
            ${isPinned('pres', 'national') ? '✓ 已釘選' : '📌 戰情牆'}
          </button>
        </div>
      </div>
      <div class="lead-bar-wrap">
        <div class="lead-bar" style="height:11px;">
          ${
            totalVotes > 0
              ? cands
                  .map(
                    (c) =>
                      `<div class="lead-segment" style="width:${((c.stats.median / totalVotes) * 100).toFixed(2)}%;background:${c.party.color}"></div>`
                  )
                  .join('')
              : '<div class="lead-segment" style="width:100%;background:rgba(148,163,184,0.15)"></div>'
          }
        </div>
        <div class="lead-legend">
          <span>${totalVotes > 0 ? cands.map((c) => `${escapeHtml(c.name)}${c.elected ? '【當選】' : ''} ${fmtNum(c.stats.median)}`).join(' ｜ ') : '尚未開票，可點上方「本地模擬演練」測試開票動畫'}</span>
          <span class="mono">有效票中位數合計 ${fmtNum(totalVotes)}</span>
        </div>
      </div>
      <div class="table-scroll">
        <table class="vote-table">
          <thead>
            <tr>
              <th>組別 / 正副總統候選人</th>
              ${stations.map((s) => `<th><span class="st-header"><span class="st-dot" style="background:${s.color}"></span>${escapeHtml(s.name)}</span></th>`).join('')}
              <th>中位數 / 台差</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    </article>

    <div class="section-subhead">各縣市總統得票即時統計（22 縣市）</div>
    <div class="cities-grid">${byCityCards}</div>
  `;
}

export function renderLegislativeHtml(
  nationalSnap,
  { selectedCityId, searchQuery, hiddenStations, sortMetric, isPinned, renderVoteCells, nextPrevVotes }
) {
  if (!nationalSnap?.legislative) {
    return `<div class="empty-state">正在載入立法委員選區資料…</div>`;
  }
  const stations = (nationalSnap.stations || []).filter((s) => !hiddenStations.has(s.id));
  const allDists = nationalSnap.legislative.districts || [];

  // City buckets (22 cities + 原住民)
  const cityList = [];
  const seen = new Set();
  for (const d of allDists) {
    const key = d.indigenous ? 'indigenous' : d.cityId;
    if (!seen.has(key)) {
      seen.add(key);
      cityList.push({
        id: key,
        name: d.indigenous ? '原住民 (6席)' : d.cityName,
        count: allDists.filter((x) => (x.indigenous ? 'indigenous' : x.cityId) === key).length,
      });
    }
  }

  const activeCity = selectedCityId || cityList[0]?.id || 'taipei';
  const query = searchQuery.trim().toLowerCase();

  const filtered = allDists.filter((d) => {
    const matchesCity = activeCity === 'ALL' || (d.indigenous ? 'indigenous' : d.cityId) === activeCity;
    if (!matchesCity && !query) return false;
    if (!query) return true;
    return (
      d.districtName.toLowerCase().includes(query) ||
      d.cityName.toLowerCase().includes(query) ||
      d.candidates.some((c) => c.name.toLowerCase().includes(query))
    );
  });

  const cityTabsHtml = [
    `<button class="city-pill-btn ${activeCity === 'ALL' ? 'active' : ''}" data-leg-city="ALL" type="button">全部 (${allDists.length})</button>`,
    ...cityList.map(
      (c) =>
        `<button class="city-pill-btn ${activeCity === c.id ? 'active' : ''}" data-leg-city="${c.id}" type="button">${escapeHtml(c.name)} <span class="muted mono" style="font-size:10px;">${c.count}</span></button>`
    ),
  ].join('');

  const cardsHtml = filtered.length
    ? filtered
        .map((dist) => {
          const sorted = [...dist.candidates].sort((a, b) => {
            const vb = sortMetric === 'median' ? b.stats.median : b.votes[sortMetric] ?? -1;
            const va = sortMetric === 'median' ? a.stats.median : a.votes[sortMetric] ?? -1;
            return vb - va || a.number - b.number;
          });
          const colSpan = stations.length + 2;
          const prog = dist.stationProgress || { active: 0, total: 0 };
          const pct = prog.total > 0 ? Math.min(100, Math.round((prog.active / prog.total) * 100)) : 0;

          const rows = sorted
            .map((cand, idx) => {
              const rank = idx + 1;
              const inSafe = rank <= dist.quota && cand.stats.median > 0;
              const rowHtml = `
                <tr class="${cand.elected ? 'is-elected' : inSafe ? 'in-safety-zone' : ''}">
                  <td>
                    <div class="cand-cell">
                      <span class="cand-rank mono">${rank}</span>
                      <span class="cand-no">${cand.number}</span>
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
                  ${renderVoteCells(cand, stations, `leg:${dist.id}`, nextPrevVotes)}
                  <td class="summary-cell">
                    <span class="vote-val mono">${fmtNum(cand.stats.median)}</span>
                    <span class="spread-badge mono ${cand.stats.spread > 5000 ? 'wide' : ''}">差 ${fmtNum(cand.stats.spread)}</span>
                  </td>
                </tr>
              `;
              if (rank === dist.quota && rank < sorted.length) {
                return (
                  rowHtml +
                  `<tr class="cutoff-row"><td colspan="${colSpan}">── 應選 ${dist.quota} 席安全門檻線 ──</td></tr>`
                );
              }
              return rowHtml;
            })
            .join('');

          return `
            <article class="city-card">
              <div class="city-card-head">
                <div class="city-title-group">
                  <h3 class="city-name">${escapeHtml(dist.districtName)}</h3>
                  <span class="quota-badge">應選 ${dist.quota} 席</span>
                </div>
                <div class="city-meta">
                  <span class="mono">投開票所 ${fmtNum(prog.active)}/${fmtNum(prog.total)} (${pct}%)</span>
                  <button class="pin-btn ${isPinned('leg', dist.id) ? 'pinned' : ''}" data-pin-national="leg:${dist.id}" type="button">
                    ${isPinned('leg', dist.id) ? '✓ 已釘選' : '📌 戰情牆'}
                  </button>
                </div>
              </div>
              <div class="table-scroll">
                <table class="vote-table">
                  <thead>
                    <tr>
                      <th>排名 / 候選人</th>
                      ${stations.map((s) => `<th><span class="st-header"><span class="st-dot" style="background:${s.color}"></span>${escapeHtml(s.name)}</span></th>`).join('')}
                      <th>中位數 / 台差</th>
                    </tr>
                  </thead>
                  <tbody>${rows}</tbody>
                </table>
              </div>
            </article>
          `;
        })
        .join('')
    : `<div class="empty-state">找不到符合「${escapeHtml(searchQuery)}」的立委選區</div>`;

  return { cityTabsHtml, cardsHtml };
}

export function renderPartyListHtml(
  nationalSnap,
  { hiddenStations, isPinned, renderVoteCells, nextPrevVotes }
) {
  if (!nationalSnap?.partyList) {
    return `<div class="empty-state">正在載入政黨票與 113 席試算…</div>`;
  }
  const stations = (nationalSnap.stations || []).filter((s) => !hiddenStations.has(s.id));
  const pl = nationalSnap.partyList;

  const rows = pl.parties
    .map((party) => {
      const sharePct = (party.voteShare * 100).toFixed(2);
      const fakeCand = {
        normName: party.code,
        votes: party.votesByStation || {},
        stats: party.stats || { median: party.votes, spread: 0, reportingCount: 0, max: 0, min: 0 },
      };
      const cells = renderVoteCells(fakeCand, stations, 'party', nextPrevVotes);
      const thresholdBadge =
        pl.totalValidVotes <= 0
          ? `<span class="group-badge">待開票</span>`
          : party.qualified
            ? `<span class="leader-badge">達標 (+${party.marginToThresholdPct}%)</span>`
            : `<span class="spread-badge wide">未達 5% (${party.marginToThresholdPct}%)</span>`;

      const nextNote =
        pl.totalValidVotes <= 0
          ? '—'
          : party.qualified
            ? `剩約 ${fmtNum(party.votesToNextSeat)} 票搶下席`
            : `距 5% 差 ${fmtNum(party.votesToThreshold)} 票`;

      return `
        <tr class="${party.qualified && party.seats > 0 ? 'in-safety-zone' : ''}">
          <td>
            <div class="cand-cell">
              <span class="cand-no">${party.number}</span>
              <span class="party-bar" style="background:${party.color}"></span>
              <div class="cand-name-wrap">
                <span class="cand-name">${escapeHtml(party.shortName || party.name)}</span>
                <span class="cand-party">${escapeHtml(party.name)}</span>
              </div>
            </div>
          </td>
          ${cells}
          <td class="summary-cell"><span class="vote-val mono">${fmtNum(party.votes)}</span><span class="vote-sub mono">${sharePct}%</span></td>
          <td class="summary-cell">${thresholdBadge}</td>
          <td class="summary-cell">
            <span class="vote-val mono" style="color:${party.seats > 0 ? '#fbbf24' : 'var(--text-dim)'};font-size:14px;">${party.seats} 席</span>
            <span class="vote-sub">${nextNote}</span>
          </td>
        </tr>
      `;
    })
    .join('');

  return `
    ${renderParliamentBarHtml(nationalSnap.parliament)}
    <article class="city-card" style="margin-top:14px;">
      <div class="city-card-head">
        <div class="city-title-group">
          <h2 class="city-name">全國不分區政黨票（34 席・5% 門檻最大餘數法試算）</h2>
          ${pl.quota > 0 ? `<span class="quota-badge mono">每席基數約 ${fmtNum(pl.quota)} 票</span>` : ''}
        </div>
        <div class="city-meta">
          <span class="mono">有效政黨票合計 ${fmtNum(pl.totalValidVotes)}</span>
          <button class="pin-btn ${isPinned('party', 'national') ? 'pinned' : ''}" data-pin-national="party" type="button">
            ${isPinned('party', 'national') ? '✓ 已釘選' : '📌 戰情牆'}
          </button>
        </div>
      </div>
      <div class="table-scroll">
        <table class="vote-table">
          <thead>
            <tr>
              <th>政黨</th>
              ${stations.map((s) => `<th><span class="st-header"><span class="st-dot" style="background:${s.color}"></span>${escapeHtml(s.name)}</span></th>`).join('')}
              <th>中位數 / 得票率</th>
              <th>5% 門檻狀態</th>
              <th>推估席次 / 邊際</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </article>
  `;
}
