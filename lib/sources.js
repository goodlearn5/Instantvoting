import {
  CITIES,
  normalizeCandidateName,
  parseDistrictNo,
  resolveCity,
} from './cities.js';

const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const REQUEST_TIMEOUT_MS = 6000;

const DEFAULT_YAHOO_CHART_IDS = [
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

let cachedYahooChartIds = null;
let cachedTvbsToponyms = null;

async function fetchText(url, timeoutMs = REQUEST_TIMEOUT_MS) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      'Cache-Control': 'no-cache',
      Accept: 'application/json, text/html, text/plain, */*',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  return res.text();
}

async function fetchJson(url, timeoutMs = REQUEST_TIMEOUT_MS) {
  const text = await fetchText(url, timeoutMs);
  return JSON.parse(text);
}

async function fetchJsonWithRetry(url, timeoutMs = REQUEST_TIMEOUT_MS, retries = 1) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const text = await fetchText(url, timeoutMs);
    if (text && text.trim()) {
      try {
        return JSON.parse(text);
      } catch (err) {
        if (attempt >= retries) throw err;
      }
    } else if (attempt >= retries) {
      return null;
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  return null;
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let idx = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const current = idx++;
      results[current] = await worker(items[current], current);
    }
  });
  await Promise.all(runners);
  return results;
}

function parseVoteInt(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') {
    return Number.isFinite(val) && val >= 0 ? Math.round(val) : null;
  }
  const cleaned = String(val).replace(/[^\d.-]/g, '');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

function decodeHtmlEntities(str) {
  return String(str ?? '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function stripTags(html) {
  return decodeHtmlEntities(String(html ?? '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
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

function createCandidateRecord({
  cityId,
  cityName,
  number = null,
  name,
  party = '',
  votes = null,
  elected = false,
  meta = null,
}) {
  return {
    cityId,
    cityName,
    number: number !== null && number !== undefined ? Number(number) || null : null,
    name: String(name ?? '').trim(),
    normName: normalizeCandidateName(name),
    party: String(party ?? '').trim(),
    votes: parseVoteInt(votes),
    elected: Boolean(elected),
    meta,
  };
}

// 1. TVBS Mayor
export async function fetchTVBS() {
  const url = `https://news.tvbs.com.tw/events/2026election/json/2026/mayor.json?_=${Date.now()}`;
  const data = await fetchJson(url);
  const block = data?.voteCountingList?.[0]?.data;
  if (!block || !Array.isArray(block.byDistrict)) {
    throw new Error('Invalid TVBS mayor.json payload');
  }

  const records = [];
  const cityCastedVotes = {};
  for (const district of block.byDistrict) {
    const city =
      resolveCity(district.districtId) || resolveCity(district.districtName);
    if (!city) continue;
    const casted = parseVoteInt(district.castedVotes);
    if (casted !== null) cityCastedVotes[city.id] = casted;
    for (const cand of district.candidates || []) {
      records.push(
        createCandidateRecord({
          cityId: city.id,
          cityName: city.name,
          number: cand.no,
          name: cand.profileName,
          party: cand.partyName,
          votes: cand.votes,
          elected: cand.elected,
        })
      );
    }
  }

  return {
    sourceId: 'tvbs',
    updatedAt: block.updateDateTime || Date.now(),
    stations: { tvbs: records },
    cityCastedVotes,
  };
}

// 2. UDN Mayor: votecounting_first + votecounting
export async function fetchUDN() {
  const ts = Date.now();
  const [firstRes, officialRes] = await Promise.allSettled([
    fetchJsonWithRetry(`https://udn.com/vote2026/api/votecounting_first?_=${ts}`),
    fetchJsonWithRetry(`https://udn.com/vote2026/api/votecounting?_=${ts}`),
  ]);

  if (firstRes.status !== 'fulfilled' && officialRes.status !== 'fulfilled') {
    throw new Error(
      firstRes.reason?.message || officialRes.reason?.message || 'UDN fetch failed'
    );
  }

  const stations = {
    ebc: [],
    cts: [],
    cec: [],
  };
  const stationProgress = {};

  const sourceMap = {
    東森: 'ebc',
    華視: 'cts',
    中選會: 'cec',
    TVBS: 'tvbs',
    三立: 'setn',
    壹電視: 'nexttv',
  };

  if (firstRes.status === 'fulfilled' && firstRes.value && typeof firstRes.value === 'object') {
    for (const cityEntry of Object.values(firstRes.value)) {
      if (!cityEntry || typeof cityEntry !== 'object') continue;
      const city = resolveCity(cityEntry.city);
      if (!city) continue;

      if (cityEntry.station && typeof cityEntry.station === 'object') {
        const prev = stationProgress[city.id] || { active: 0, total: 0 };
        stationProgress[city.id] = {
          active: Math.max(prev.active, Number(cityEntry.station.active) || 0),
          total: Math.max(prev.total, Number(cityEntry.station.total) || 0),
        };
      }

      for (const cand of cityEntry.candidate || []) {
        const elected = Boolean(cand.stamp_elected || cand.stamp_own);
        const party = cand.faction?.name || cand.faction?.code || '';
        for (const item of cand.list || []) {
          const stationKey = sourceMap[String(item.source || '').trim()];
          if (!stationKey) continue;
          if (!stations[stationKey]) stations[stationKey] = [];
          stations[stationKey].push(
            createCandidateRecord({
              cityId: city.id,
              cityName: city.name,
              number: cand.number,
              name: cand.name,
              party,
              votes: item.votes,
              elected,
            })
          );
        }
      }
    }
  }

  if (
    officialRes.status === 'fulfilled' &&
    officialRes.value &&
    typeof officialRes.value === 'object'
  ) {
    for (const cityEntry of Object.values(officialRes.value)) {
      if (!cityEntry || typeof cityEntry !== 'object') continue;
      const city = resolveCity(cityEntry.city);
      if (!city) continue;

      if (cityEntry.station && typeof cityEntry.station === 'object') {
        const prev = stationProgress[city.id] || { active: 0, total: 0 };
        stationProgress[city.id] = {
          active: Math.max(prev.active, Number(cityEntry.station.active) || 0),
          total: Math.max(prev.total, Number(cityEntry.station.total) || 0),
        };
      }

      for (const cand of cityEntry.candidate || []) {
        if (cand.votes === undefined || cand.votes === null) continue;
        stations.cec.push(
          createCandidateRecord({
            cityId: city.id,
            cityName: city.name,
            number: cand.number,
            name: cand.name,
            party: cand.faction?.name || '',
            votes: cand.votes,
            elected: Boolean(cand.stamp_elected || cand.stamp_own),
          })
        );
      }
    }
  }

  return {
    sourceId: 'udn',
    updatedAt: Date.now(),
    stations,
    stationProgress,
  };
}

// 3. SETN Mayor
export async function fetchSETN() {
  const urls = [
    'https://elect.setn.com/2026/vote/getsixmunicipalitiesmayor',
    'https://elect.setn.com/2026/vote/getcountymayor?reg=north',
    'https://elect.setn.com/2026/vote/getcountymayor?reg=central',
    'https://elect.setn.com/2026/vote/getcountymayor?reg=south',
    'https://elect.setn.com/2026/vote/getcountymayor?reg=east',
    'https://elect.setn.com/2026/vote/getcountymayor?reg=offshore',
  ];

  const settled = await Promise.allSettled(urls.map((u) => fetchText(u)));
  const htmlPages = settled
    .filter((r) => r.status === 'fulfilled')
    .map((r) => r.value);

  if (htmlPages.length === 0) {
    throw new Error(settled[0]?.reason?.message || 'All SETN endpoints failed');
  }

  const records = [];
  const seenKey = new Set();

  for (const html of htmlPages) {
    const regions = html.split('<div class="candidate-region"');
    for (let i = 1; i < regions.length; i++) {
      const regionBlock = regions[i];
      const cityMatch =
        regionBlock.match(/<div class="region-title">[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i) ||
        regionBlock.match(/<div class="region-title"[^>]*>([\s\S]*?)<\/div>/i);
      if (!cityMatch) continue;
      const city = resolveCity(stripTags(cityMatch[1]));
      if (!city) continue;

      const candBlocks = regionBlock.split('<div class="candidate">');
      for (let j = 1; j < candBlocks.length; j++) {
        const block = candBlocks[j];
        const nameMatch = block.match(/<h3[^>]*class="[^"]*identity-name[^"]*"[^>]*>([\s\S]*?)<\/h3>/i);
        const voteMatch = block.match(/<span[^>]*class="[^"]*votes-number[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
        const numMatch = block.match(/<div[^>]*class="[^"]*number[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
        const partyMatch = block.match(/<div[^>]*class="[^"]*identity-party[^"]*"[^>]*>[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/i);
        if (!nameMatch || !voteMatch) continue;

        const name = stripTags(nameMatch[1]);
        const votes = parseVoteInt(stripTags(voteMatch[1]));
        const elected = /elected|當選|is-elected/i.test(block);
        const record = createCandidateRecord({
          cityId: city.id,
          cityName: city.name,
          number: numMatch ? stripTags(numMatch[1]) : null,
          name,
          party: partyMatch ? stripTags(partyMatch[1]) : '',
          votes,
          elected,
        });
        const key = `${record.cityId}:${record.normName}`;
        if (!seenKey.has(key)) {
          seenKey.add(key);
          records.push(record);
        }
      }
    }
  }

  if (records.length === 0) {
    throw new Error('SETN parsed 0 candidates');
  }

  return {
    sourceId: 'setn',
    updatedAt: Date.now(),
    stations: { setn: records },
    partialFailures: settled.filter((r) => r.status === 'rejected').length,
  };
}

// 4. ETtoday Mayor
export async function fetchETtoday() {
  const ts = Date.now();
  const [a05Res, a03Res] = await Promise.allSettled([
    fetchJson(
      `https://www.ettoday.net/events/election2026/cec_data/json/html_ballotReport_A05.json?_=${ts}`
    ),
    fetchText(
      `https://www.ettoday.net/events/election2026/cec_data/json/html_ballotReport_A03.html?_=${ts}`
    ),
  ]);

  if (a05Res.status !== 'fulfilled' && a03Res.status !== 'fulfilled') {
    throw new Error(
      a05Res.reason?.message || a03Res.reason?.message || 'ETtoday fetch failed'
    );
  }

  const ettodayMap = new Map();
  const nexttvMap = new Map();
  const ebcFallback = [];
  let updatedAt = Date.now();

  if (a05Res.status === 'fulfilled' && a05Res.value?.cities) {
    const a05 = a05Res.value;
    if (a05.updated_at) {
      const parsedTime = Date.parse(a05.updated_at);
      if (Number.isFinite(parsedTime)) updatedAt = parsedTime;
    }
    for (const cityObj of Object.values(a05.cities)) {
      const city = resolveCity(cityObj.city_id) || resolveCity(cityObj.name);
      if (!city) continue;
      for (const cand of cityObj.mayor?.candidates || []) {
        const rec = createCandidateRecord({
          cityId: city.id,
          cityName: city.name,
          number: cand.number,
          name: cand.name,
          party: cand.party_name || cand.party,
          votes: cand.votes,
          elected: cand.elected,
        });
        ettodayMap.set(`${rec.cityId}:${rec.normName}`, rec);
      }
    }
  }

  if (a03Res.status === 'fulfilled' && a03Res.value) {
    const boxes = a03Res.value.split('<div class="box_0"');
    for (let i = 1; i < boxes.length; i++) {
      const box = boxes[i];
      const cityMatch = box.match(/<h3[^>]*class="[^"]*title[^"]*"[^>]*>([\s\S]*?)<\/h3>/i);
      if (!cityMatch) continue;
      const cityRaw = stripTags(cityMatch[1].replace(/<a[\s\S]*?<\/a>/gi, ''));
      const city = resolveCity(cityRaw);
      if (!city) continue;

      const pieces = box.split('<div class="piece');
      for (let j = 1; j < pieces.length; j++) {
        const piece = pieces[j];
        const nameMatch = piece.match(/<div class="name">([\s\S]*?)<\/div>/i);
        const numBlock = piece.match(/<div class="num">([\s\S]*?)<\/div>/i);
        if (!nameMatch || !numBlock) continue;

        const spans = [...numBlock[1].matchAll(/<span([^>]*)>([\s\S]*?)<\/span>/gi)];
        let voteText = '';
        let sourceText = '';
        for (const sp of spans) {
          if (/class="[^"]*source[^"]*"/i.test(sp[1])) {
            sourceText = stripTags(sp[2]);
          } else if (!voteText) {
            voteText = stripTags(sp[2]);
          }
        }
        const nameRaw = stripTags(nameMatch[1]);
        const votes = parseVoteInt(voteText);
        const cleanSource = sourceText.trim();
        const key = `${city.id}:${normalizeCandidateName(nameRaw)}`;

        const existing = ettodayMap.get(key);
        if (existing) {
          if (cleanSource) existing.meta = cleanSource;
          if ((existing.votes === null || existing.votes === 0) && votes !== null) {
            existing.votes = votes;
          }
        } else {
          ettodayMap.set(
            key,
            createCandidateRecord({
              cityId: city.id,
              cityName: city.name,
              name: nameRaw,
              votes,
              meta: cleanSource || null,
            })
          );
        }

        if (cleanSource === '壹電視' && votes !== null) {
          nexttvMap.set(
            key,
            createCandidateRecord({
              cityId: city.id,
              cityName: city.name,
              name: nameRaw,
              votes,
            })
          );
        } else if (cleanSource === '東森' && votes !== null) {
          ebcFallback.push(
            createCandidateRecord({
              cityId: city.id,
              cityName: city.name,
              name: nameRaw,
              votes,
            })
          );
        }
      }
    }
  }

  return {
    sourceId: 'ettoday',
    updatedAt,
    stations: {
      ettoday: [...ettodayMap.values()],
      nexttv: [...nexttvMap.values()],
      ebc_fallback: ebcFallback,
    },
  };
}

// 5. LTN Mayor
export async function fetchLTN() {
  const cecRecords = [];
  const ltnSetRecords = [];
  const ltnTvbsRecords = [];
  const electedWinners = [];
  let successCount = 0;

  const electedPromise = fetchJson(
    `https://vote2-dot-ltn-election.de.r.appspot.com/outer/realtime_elected.txt?_=${Date.now()}`,
    5000
  ).catch(() => null);

  await mapLimit(CITIES, 6, async (city) => {
    const url = `https://vote2-dot-ltn-election.de.r.appspot.com/outer/mayorVote_1_${city.ltnId}.txt?_=${Date.now()}`;
    try {
      const json = await fetchJson(url);
      if (json?.code !== '200' || !Array.isArray(json?.data?.candidates)) return;
      successCount++;
      for (const cand of json.data.candidates) {
        const elected = Number(cand.Elected) === 1;
        const votesObj = cand.votes || {};
        cecRecords.push(
          createCandidateRecord({
            cityId: city.id,
            cityName: city.name,
            number: cand.Number,
            name: cand.Name,
            votes: votesObj.CEC ?? 0,
            elected,
          })
        );
        if (votesObj.SET !== null && votesObj.SET !== undefined) {
          ltnSetRecords.push(
            createCandidateRecord({
              cityId: city.id,
              cityName: city.name,
              number: cand.Number,
              name: cand.Name,
              votes: votesObj.SET,
              elected,
            })
          );
        }
        if (votesObj.TVBS !== null && votesObj.TVBS !== undefined) {
          ltnTvbsRecords.push(
            createCandidateRecord({
              cityId: city.id,
              cityName: city.name,
              number: cand.Number,
              name: cand.Name,
              votes: votesObj.TVBS,
              elected,
            })
          );
        }
      }
    } catch {
      // Individual city timeout tolerated
    }
  });

  const electedJson = await electedPromise;
  if (electedJson?.code === '200' && Array.isArray(electedJson?.data?.winners)) {
    for (const w of electedJson.data.winners) {
      const city = CITIES.find((c) => c.ltnId === Number(w.RNo)) || resolveCity(w.RName);
      if (!city || !w.Name) continue;
      electedWinners.push({
        cityId: city.id,
        normName: normalizeCandidateName(w.Name),
        name: String(w.Name).trim(),
        number: Number(w.Number) || null,
      });
    }
  }

  if (successCount === 0) {
    throw new Error('All LTN city endpoints failed');
  }

  return {
    sourceId: 'ltn',
    updatedAt: Date.now(),
    successCount,
    electedWinners,
    stations: {
      cec: cecRecords,
      ltn_set: ltnSetRecords,
      ltn_tvbs: ltnTvbsRecords,
    },
  };
}

async function resolveYahooChartIds() {
  if (cachedYahooChartIds) return cachedYahooChartIds;
  try {
    const html = await fetchText(
      'https://s.yimg.com/cv/apiv2/twnews/Utility_Formal_v16.3.14_embed.html',
      4500
    );
    const ids = [
      ...new Set(
        [...html.matchAll(/datawrapper\.dwcdn\.net\/([a-zA-Z0-9]+)\//g)].map(
          (m) => m[1]
        )
      ),
    ];
    if (ids.length >= 20) {
      cachedYahooChartIds = ids;
      return ids;
    }
  } catch {
    // Fallback
  }
  cachedYahooChartIds = DEFAULT_YAHOO_CHART_IDS;
  return cachedYahooChartIds;
}

// 6. Yahoo Mayor
export async function fetchYahoo(knownCandidateToCityMap) {
  const chartIds = await resolveYahooChartIds();
  const records = [];
  let successCount = 0;

  await mapLimit(chartIds, 6, async (id) => {
    try {
      const redirectHtml = await fetchText(`https://datawrapper.dwcdn.net/${id}/`);
      const versionMatch =
        redirectHtml.match(
          /window\.location\.href\s*=\s*"(https:\/\/datawrapper\.dwcdn\.net\/[^"]+)"/i
        ) ||
        redirectHtml.match(/url=(https:\/\/datawrapper\.dwcdn\.net\/[^"'>\s]+)/i);
      if (!versionMatch) return;

      let baseUrl = versionMatch[1];
      if (!baseUrl.endsWith('/')) baseUrl += '/';
      const csvText = await fetchText(`${baseUrl}dataset.csv`);
      const rows = parseCsvRFC4180(csvText);
      if (rows.length < 2) return;

      const header = rows[0].map((h) => h.trim());
      const nameIdx = header.findIndex((h) => h.includes('候選人'));
      const voteIdx = header.findIndex((h) => h.includes('得票'));
      const partyIdx = header.findIndex((h) => h.includes('政黨'));
      const resIdx = header.findIndex((h) => h.includes('結果'));
      const noIdx = header.findIndex((h) => h.includes('號次'));
      if (nameIdx === -1 || voteIdx === -1) return;

      successCount++;
      const parsedRows = [];
      let inferredCity = null;

      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const rawName = (row[nameIdx] || '').trim();
        if (!rawName) continue;
        const normName = normalizeCandidateName(rawName);
        if (!inferredCity && knownCandidateToCityMap?.has(normName)) {
          inferredCity = knownCandidateToCityMap.get(normName);
        }
        parsedRows.push({
          rawName,
          normName,
          votes: parseVoteInt(row[voteIdx]),
          party: partyIdx > -1 ? (row[partyIdx] || '').trim() : '',
          elected:
            resIdx > -1 && /當選|elected/i.test(String(row[resIdx] || '')),
          number: noIdx > -1 ? parseVoteInt(stripTags(row[noIdx])) : null,
        });
      }

      if (!inferredCity) return;

      for (const r of parsedRows) {
        records.push(
          createCandidateRecord({
            cityId: inferredCity.id,
            cityName: inferredCity.name,
            number: r.number,
            name: r.rawName,
            party: r.party,
            votes: r.votes,
            elected: r.elected,
          })
        );
      }
    } catch {
      // Tolerated
    }
  });

  if (successCount === 0) {
    throw new Error('All Yahoo Datawrapper endpoints failed');
  }

  return {
    sourceId: 'yahoo',
    updatedAt: Date.now(),
    successCount,
    stations: { yahoo: records },
  };
}

// ========================
// Councilors (縣市議員)
// ========================

async function resolveTvbsToponyms() {
  if (cachedTvbsToponyms) return cachedTvbsToponyms;
  const map = new Map();
  try {
    const data = await fetchJson(
      'https://news.tvbs.com.tw/events/2026election/json/electoral-districts_plus.json',
      8000
    );
    for (const city of data?.cities || []) {
      for (const dist of city?.districts || []) {
        if (dist.sub_district_Id && dist.electoral_district_toponyms) {
          map.set(dist.sub_district_Id, dist.electoral_district_toponyms);
        }
      }
    }
    if (map.size > 0) cachedTvbsToponyms = map;
  } catch {
    // Non-fatal
  }
  return map;
}

// 7. TVBS Councilors (221 districts)
export async function fetchTVBSCouncilors() {
  const ts = Date.now();
  const [data, toponymsMap] = await Promise.all([
    fetchJson(`https://news.tvbs.com.tw/events/2026election/json/2026/councilor.json?_=${ts}`, 10000),
    resolveTvbsToponyms(),
  ]);

  const block = data?.voteCountingList?.[0]?.data;
  if (!block || !Array.isArray(block.byDistrict)) {
    throw new Error('Invalid TVBS councilor.json payload');
  }

  const districts = [];
  for (const dist of block.byDistrict) {
    const city = resolveCity(dist.districtId) || resolveCity(dist.districtName);
    if (!city) continue;
    const districtNo =
      parseDistrictNo(dist.subDistrictName) || parseDistrictNo(dist.subDistrictId);
    if (!districtNo) continue;

    districts.push({
      cityId: city.id,
      cityName: city.name,
      districtNo,
      districtName: `${city.name}第${districtNo}選區`,
      toponyms: toponymsMap.get(dist.subDistrictId) || '',
      castedVotes: parseVoteInt(dist.castedVotes),
      candidates: (dist.candidates || []).map((c) => ({
        number: Number(c.no) || null,
        name: String(c.profileName || '').trim(),
        normName: normalizeCandidateName(c.profileName),
        party: String(c.partyName || '').trim(),
        votes: parseVoteInt(c.votes),
        elected: Boolean(c.elected),
      })),
    });
  }

  return {
    sourceId: 'tvbs_councilor',
    updatedAt: block.updateDateTime || Date.now(),
    districts,
  };
}

// 8. SETN Councilors
export async function fetchSETNCouncilors() {
  const regs = ['six-cities', 'north', 'central', 'south', 'east', 'offshore'];
  const settled = await Promise.allSettled(
    regs.map((reg) =>
      fetchText(`https://elect.setn.com/2026/vote/getcouncilmember?reg=${reg}`, 10000)
    )
  );

  const htmlPages = settled
    .filter((r) => r.status === 'fulfilled')
    .map((r) => r.value);

  if (htmlPages.length === 0) {
    throw new Error(settled[0]?.reason?.message || 'All SETN councilor endpoints failed');
  }

  const districts = [];
  const seenDistrict = new Set();

  for (const html of htmlPages) {
    const regions = html.split('<div class="candidate-region"');
    for (let i = 1; i < regions.length; i++) {
      const regionBlock = regions[i];
      const titleMatch = regionBlock.match(
        /<div class="region-info">[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i
      );
      if (!titleMatch) continue;
      const titleText = stripTags(titleMatch[1]);
      const city = resolveCity(titleText);
      const districtNo = parseDistrictNo(titleText);
      if (!city || !districtNo) continue;

      const distKey = `${city.id}:${districtNo}`;
      if (seenDistrict.has(distKey)) continue;
      seenDistrict.add(distKey);

      const quotaMatch = regionBlock.match(/<span class="quota">[\s\S]*?選\s*(\d+)/i);
      const electedQuota = quotaMatch ? Number(quotaMatch[1]) : null;

      const candidates = [];
      const candBlocks = regionBlock.split('<div class="candidate">');
      for (let j = 1; j < candBlocks.length; j++) {
        const block = candBlocks[j];
        const nameMatch = block.match(
          /<h3[^>]*class="[^"]*identity-name[^"]*"[^>]*>([\s\S]*?)<\/h3>/i
        );
        const voteMatch = block.match(
          /<span[^>]*class="[^"]*votes-number[^"]*"[^>]*>([\s\S]*?)<\/span>/i
        );
        const numMatch = block.match(/<div[^>]*class="[^"]*number[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
        const partyMatch = block.match(
          /<div[^>]*class="[^"]*identity-party[^"]*"[^>]*>[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/i
        );
        if (!nameMatch || !voteMatch) continue;

        const name = stripTags(nameMatch[1]);
        candidates.push({
          number: numMatch ? parseVoteInt(stripTags(numMatch[1])) : null,
          name,
          normName: normalizeCandidateName(name),
          party: partyMatch ? stripTags(partyMatch[1]) : '',
          votes: parseVoteInt(stripTags(voteMatch[1])),
          elected: /elected|當選|is-elected/i.test(block),
        });
      }

      districts.push({
        cityId: city.id,
        cityName: city.name,
        districtNo,
        districtName: `${city.name}第${districtNo}選區`,
        electedQuota,
        candidates,
      });
    }
  }

  if (districts.length === 0) {
    throw new Error('SETN councilor parsed 0 districts');
  }

  return {
    sourceId: 'setn_councilor',
    updatedAt: Date.now(),
    districts,
  };
}

// 9. UDN Councilors (votecounting_member?city=...)
export async function fetchUDNCouncilors() {
  const districts = [];
  let successCount = 0;

  await mapLimit(CITIES, 6, async (city) => {
    const url = `https://udn.com/vote2026/api/votecounting_member?city=${city.udnCode}&_=${Date.now()}`;
    try {
      const json = await fetchJsonWithRetry(url, 7000, 1);
      if (!Array.isArray(json?.area_list)) return;
      successCount++;

      for (const area of json.area_list) {
        const districtNo = parseDistrictNo(area.name) || parseDistrictNo(area.code);
        if (!districtNo) continue;

        const toponyms = String(area.desc || '')
          .replace(/^第[一二三四五六七八九十\d]+選區包含[「『]?/, '')
          .replace(/[」』]?$/, '')
          .trim();

        districts.push({
          cityId: city.id,
          cityName: city.name,
          districtNo,
          districtName: `${city.name}第${districtNo}選區`,
          toponyms,
          electedQuota: Number(area.electedQuota) || null,
          stationProgress: area.station
            ? {
                active: Number(area.station.active) || 0,
                total: Number(area.station.total) || 0,
              }
            : null,
          candidates: (area.candidates || []).map((c) => ({
            number: Number(c.number) || null,
            name: String(c.name || '').trim(),
            normName: normalizeCandidateName(c.name),
            party: c.faction?.name || c.faction?.code || '',
            votes: parseVoteInt(c.votes),
            elected: Boolean(c.stamp_elected),
            womenQuota: Boolean(c.stamp_she),
          })),
        });
      }
    } catch {
      // Tolerate empty/timeout city
    }
  });

  if (successCount === 0) {
    throw new Error('All UDN councilor city endpoints returned empty or failed');
  }

  return {
    sourceId: 'udn_councilor',
    updatedAt: Date.now(),
    successCount,
    districts,
  };
}
