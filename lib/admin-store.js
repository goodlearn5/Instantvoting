import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CITIES, normalizeCandidateName } from './cities.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');
const STATE_PATH = path.join(DATA_DIR, 'admin-state.json');

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_AUDIT_LOG = 100;

// Exact statutory regional legislator seat counts per city/county (sum = 73)
export const LEGISLATIVE_SEATS_BY_CITY = {
  taipei: 8,
  'new-taipei': 12,
  taoyuan: 6,
  taichung: 8,
  tainan: 6,
  kaohsiung: 8,
  keelung: 1,
  'hsinchu-city': 1,
  'hsinchu-county': 2,
  miaoli: 2,
  changhua: 4,
  nantou: 2,
  yunlin: 2,
  'chiayi-city': 1,
  'chiayi-county': 2,
  pingtung: 2,
  yilan: 1,
  hualien: 1,
  taitung: 1,
  penghu: 1,
  kinmen: 1,
  lienchiang: 1,
};

export const DEFAULT_SOURCES = [
  {
    id: 'cec',
    name: '中選會',
    color: '#f59e0b',
    official: true,
    enabled: true,
    scope: 'both',
    url: 'https://vote.cec.gov.tw/',
    parserType: 'cec-static',
    notes: '法定最終計票來源',
  },
  {
    id: 'tvbs',
    name: 'TVBS',
    color: '#3b82f6',
    official: false,
    enabled: true,
    scope: 'both',
    url: 'https://news.tvbs.com.tw/events/2026election/json/2026/mayor.json',
    parserType: 'tvbs-json',
    notes: '支援瀏覽器 CORS 直連',
  },
  {
    id: 'setn',
    name: '三立',
    color: '#10b981',
    official: false,
    enabled: true,
    scope: 'both',
    url: 'https://elect.setn.com/2026/vote/getsixmunicipalitiesmayor',
    parserType: 'setn-html',
    notes: '市長亦可由 LTN 外掛 JSON 回填',
  },
  {
    id: 'ebc',
    name: '東森',
    color: '#ef4444',
    official: false,
    enabled: true,
    scope: 'both',
    url: 'https://udn.com/vote2026/api/votecounting_first',
    parserType: 'udn-first',
    notes: '由聯合報系報票端點聚合',
  },
  {
    id: 'cts',
    name: '華視',
    color: '#8b5cf6',
    official: false,
    enabled: true,
    scope: 'both',
    url: 'https://udn.com/vote2026/api/votecounting_first',
    parserType: 'udn-first',
    notes: '由聯合報系報票端點聚合',
  },
  {
    id: 'ftv',
    name: '民視',
    color: '#22c55e',
    official: false,
    enabled: true,
    scope: 'national',
    url: 'https://topic.ftvnews.com.tw/',
    parserType: 'ftv-json',
    notes: '大選預備頻道（2026 受 Cloudflare 保護）',
  },
  {
    id: 'ettoday',
    name: 'ETtoday',
    color: '#f97316',
    official: false,
    enabled: true,
    scope: 'both',
    url: 'https://www.ettoday.net/events/election2026/cec_data/json/html_ballotReport_A05.json',
    parserType: 'ettoday-json',
    notes: '新聞雲開票 JSON',
  },
  {
    id: 'yahoo',
    name: 'Yahoo奇摩',
    color: '#c084fc',
    official: false,
    enabled: true,
    scope: 'both',
    url: 'https://datawrapper.dwcdn.net/unnwd/',
    parserType: 'datawrapper-csv',
    notes: 'Datawrapper CSV（支援 CORS）',
  },
  {
    id: 'nexttv',
    name: '壹電視',
    color: '#06b6d4',
    official: false,
    enabled: true,
    scope: 'local-2026',
    url: 'https://www.ettoday.net/events/election2026/cec_data/json/html_ballotReport_A03.html',
    parserType: 'ettoday-a03',
    notes: '動態引述偵測頻道',
  },
];

function buildDefaultLegislativeDistricts() {
  const districts = [];
  for (const city of CITIES) {
    const count = LEGISLATIVE_SEATS_BY_CITY[city.id] || 1;
    const isBlueLean = ['taipei', 'new-taipei', 'taoyuan', 'keelung', 'hsinchu-county', 'miaoli', 'nantou', 'hualien', 'taitung', 'kinmen', 'lienchiang'].includes(city.id);
    for (let no = 1; no <= count; no++) {
      const id = `${city.id}-${no}`;
      const name = count === 1 ? `${city.name}選舉區` : `${city.name}第${no}選區`;
      const isCompetitive = no % 2 === 1;
      const cands = [
        {
          number: 1,
          name: `${city.name.slice(0, 2)}${no}號藍營`,
          party: '國民黨',
          weight: isBlueLean ? (isCompetitive ? 0.44 : 0.49) : 0.36,
        },
        {
          number: 2,
          name: `${city.name.slice(0, 2)}${no}號綠營`,
          party: '民進黨',
          weight: isBlueLean ? (isCompetitive ? 0.43 : 0.37) : 0.48,
        },
      ];
      if (no % 3 === 1 || count === 1) {
        cands.push({
          number: 3,
          name: `${city.name.slice(0, 2)}${no}號白營`,
          party: '民眾黨',
          weight: 0.13,
        });
      }
      districts.push({
        id,
        cityId: city.id,
        cityName: city.name,
        group: city.group,
        districtNo: no,
        districtName: name,
        quota: 1,
        indigenous: false,
        candidates: cands.map((c) => ({
          ...c,
          normName: normalizeCandidateName(c.name),
        })),
      });
    }
  }

  // Indigenous constituencies (6 seats total)
  districts.push({
    id: 'indigenous-plain',
    cityId: 'indigenous-plain',
    cityName: '平地原住民',
    group: '原住民',
    districtNo: 1,
    districtName: '全國平地原住民選區',
    quota: 3,
    indigenous: true,
    candidates: [
      { number: 1, name: '平地藍營1號', normName: '平地藍營1號', party: '國民黨', weight: 0.28 },
      { number: 2, name: '平地綠營2號', normName: '平地綠營2號', party: '民進黨', weight: 0.24 },
      { number: 3, name: '平地藍營3號', normName: '平地藍營3號', party: '國民黨', weight: 0.22 },
      { number: 4, name: '平地無黨4號', normName: '平地無黨4號', party: '無黨籍', weight: 0.16 },
      { number: 5, name: '平地白營5號', normName: '平地白營5號', party: '民眾黨', weight: 0.10 },
    ],
  });

  districts.push({
    id: 'indigenous-mountain',
    cityId: 'indigenous-mountain',
    cityName: '山地原住民',
    group: '原住民',
    districtNo: 1,
    districtName: '全國山地原住民選區',
    quota: 3,
    indigenous: true,
    candidates: [
      { number: 1, name: '山地無黨1號', normName: '山地無黨1號', party: '無黨籍', weight: 0.27 },
      { number: 2, name: '山地藍營2號', normName: '山地藍營2號', party: '國民黨', weight: 0.25 },
      { number: 3, name: '山地綠營3號', normName: '山地綠營3號', party: '民進黨', weight: 0.23 },
      { number: 4, name: '山地藍營4號', normName: '山地藍營4號', party: '國民黨', weight: 0.15 },
      { number: 5, name: '山地白營5號', normName: '山地白營5號', party: '民眾黨', weight: 0.10 },
    ],
  });

  return districts;
}

export function createDefaultNationalRoster() {
  return {
    presidential: [
      {
        number: 1,
        name: '藍營總統候選人',
        viceName: '藍營副總統候選人',
        normName: '藍營總統候選人',
        party: '國民黨',
        weight: 0.365,
      },
      {
        number: 2,
        name: '綠營總統候選人',
        viceName: '綠營副總統候選人',
        normName: '綠營總統候選人',
        party: '民進黨',
        weight: 0.395,
      },
      {
        number: 3,
        name: '白營總統候選人',
        viceName: '白營副總統候選人',
        normName: '白營總統候選人',
        party: '民眾黨',
        weight: 0.24,
      },
    ],
    partyList: [
      { number: 1, name: '中國國民黨', shortName: '國民黨', code: 'KMT', color: '#3b82f6', weight: 0.342 },
      { number: 2, name: '民主進步黨', shortName: '民進黨', code: 'DPP', color: '#10b981', weight: 0.358 },
      { number: 3, name: '台灣民眾黨', shortName: '民眾黨', code: 'TPP', color: '#06b6d4', weight: 0.205 },
      { number: 4, name: '時代力量', shortName: '時代力量', code: 'NPP', color: '#f59e0b', weight: 0.048 },
      { number: 5, name: '小民參政歐巴桑聯盟', shortName: '歐巴桑聯盟', code: 'OBASAN', color: '#ec4899', weight: 0.018 },
      { number: 6, name: '台灣基進', shortName: '台灣基進', code: 'TSP', color: '#dc2626', weight: 0.011 },
      { number: 7, name: '台灣綠黨', shortName: '綠黨', code: 'GPT', color: '#22c55e', weight: 0.008 },
      { number: 8, name: '親民黨', shortName: '親民黨', code: 'PFP', color: '#fb923c', weight: 0.006 },
      { number: 9, name: '新黨', shortName: '新黨', code: 'NP', color: '#eab308', weight: 0.004 },
    ],
    districts: buildDefaultLegislativeDistricts(),
  };
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasswordHash(password, stored) {
  const [salt, keyHex] = String(stored || '').split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(keyHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export class AdminStore {
  constructor() {
    this.sessions = new Map(); // token -> { expiresAt }
    this.listeners = new Set();
    this.writeQueue = Promise.resolve();
    this.state = null;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emitConfig() {
    const cfg = this.getPublicConfig();
    for (const fn of this.listeners) {
      try {
        fn(cfg);
      } catch {
        // Ignore
      }
    }
  }

  createInitialState() {
    const initialPassword = process.env.ADMIN_PASSWORD || 'admin2026';
    return {
      version: 2,
      passwordHash: hashPassword(initialPassword),
      activeProfile: 'national-next', // 'national-next' | 'local-2026'
      electionStatus: 'countdown', // 'countdown' | 'live' | 'simulation' | 'archived'
      bannerText: '2026 九合一選舉已全數開票完成並封存；系統已切換至 2028 總統＋立委大選備戰模式，可於後台啟動即時模擬演練或編輯名單。',
      targetDate: '2028-01-15T16:00:00+08:00',
      pollingConfig: {
        fastMs: 5000,
        slowMs: 20000,
        councilorMs: 10000,
        paused: false,
      },
      customSources: structuredClone(DEFAULT_SOURCES),
      manualOverrides: {
        votes: {}, // key -> { cec?, tvbs?, ... }
        elected: {}, // key -> boolean
        stationProgress: {}, // key -> { active, total }
      },
      nationalRoster: createDefaultNationalRoster(),
      auditLog: [
        {
          t: Date.now(),
          action: 'init',
          detail: '系統升級至 v2.0 總統＋立委備戰與管理後台架構',
        },
      ],
    };
  }

  async init() {
    await fs.mkdir(DATA_DIR, { recursive: true });
    try {
      const raw = await fs.readFile(STATE_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      const defaults = this.createInitialState();
      this.state = {
        ...defaults,
        ...parsed,
        pollingConfig: { ...defaults.pollingConfig, ...(parsed.pollingConfig || {}) },
        manualOverrides: {
          votes: { ...(parsed.manualOverrides?.votes || {}) },
          elected: { ...(parsed.manualOverrides?.elected || {}) },
          stationProgress: { ...(parsed.manualOverrides?.stationProgress || {}) },
        },
        customSources:
          Array.isArray(parsed.customSources) && parsed.customSources.length > 0
            ? parsed.customSources
            : defaults.customSources,
        nationalRoster: {
          presidential: parsed.nationalRoster?.presidential?.length
            ? parsed.nationalRoster.presidential
            : defaults.nationalRoster.presidential,
          partyList: parsed.nationalRoster?.partyList?.length
            ? parsed.nationalRoster.partyList
            : defaults.nationalRoster.partyList,
          districts: parsed.nationalRoster?.districts?.length
            ? parsed.nationalRoster.districts
            : defaults.nationalRoster.districts,
        },
        auditLog: Array.isArray(parsed.auditLog) ? parsed.auditLog : defaults.auditLog,
      };
      if (process.env.ADMIN_PASSWORD) {
        this.state.passwordHash = hashPassword(process.env.ADMIN_PASSWORD);
      }
    } catch {
      this.state = this.createInitialState();
      await this.save();
    }
    return this.state;
  }

  async save() {
    this.writeQueue = this.writeQueue.then(async () => {
      await fs.mkdir(DATA_DIR, { recursive: true });
      const tmpPath = `${STATE_PATH}.tmp`;
      await fs.writeFile(tmpPath, JSON.stringify(this.state, null, 2), 'utf8');
      await fs.rename(tmpPath, STATE_PATH);
    });
    return this.writeQueue;
  }

  logAudit(action, detail) {
    this.state.auditLog.unshift({ t: Date.now(), action, detail });
    if (this.state.auditLog.length > MAX_AUDIT_LOG) {
      this.state.auditLog.length = MAX_AUDIT_LOG;
    }
  }

  verifyPassword(password) {
    return verifyPasswordHash(password, this.state.passwordHash);
  }

  createSession() {
    const token = crypto.randomBytes(32).toString('hex');
    this.sessions.set(token, { expiresAt: Date.now() + SESSION_TTL_MS });
    return token;
  }

  verifyToken(req) {
    const auth = req.headers.authorization || '';
    const headerToken = req.headers['x-admin-token'] || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : String(headerToken).trim();
    if (!token) return false;
    const sess = this.sessions.get(token);
    if (!sess) return false;
    if (Date.now() > sess.expiresAt) {
      this.sessions.delete(token);
      return false;
    }
    return true;
  }

  async updatePassword(currentPassword, newPassword) {
    if (!this.verifyPassword(currentPassword)) {
      return { ok: false, error: '目前密碼不正確' };
    }
    if (!newPassword || String(newPassword).length < 4) {
      return { ok: false, error: '新密碼至少需要 4 個字元' };
    }
    this.state.passwordHash = hashPassword(newPassword);
    this.logAudit('password', '已更新管理員密碼');
    await this.save();
    return { ok: true };
  }

  async updateSettings(patch) {
    const allowedProfiles = new Set(['national-next', 'local-2026']);
    const allowedStatus = new Set(['countdown', 'live', 'simulation', 'archived']);
    if (patch.activeProfile && allowedProfiles.has(patch.activeProfile)) {
      this.state.activeProfile = patch.activeProfile;
    }
    if (patch.electionStatus && allowedStatus.has(patch.electionStatus)) {
      this.state.electionStatus = patch.electionStatus;
    }
    if (typeof patch.bannerText === 'string') {
      this.state.bannerText = patch.bannerText.trim().slice(0, 300);
    }
    if (typeof patch.targetDate === 'string' && patch.targetDate.trim()) {
      this.state.targetDate = patch.targetDate.trim();
    }
    if (patch.pollingConfig && typeof patch.pollingConfig === 'object') {
      const pc = patch.pollingConfig;
      this.state.pollingConfig = {
        fastMs: Math.max(2000, Math.min(60000, Number(pc.fastMs) || this.state.pollingConfig.fastMs)),
        slowMs: Math.max(5000, Math.min(120000, Number(pc.slowMs) || this.state.pollingConfig.slowMs)),
        councilorMs: Math.max(3000, Math.min(120000, Number(pc.councilorMs) || this.state.pollingConfig.councilorMs)),
        paused: typeof pc.paused === 'boolean' ? pc.paused : this.state.pollingConfig.paused,
      };
    }
    this.logAudit('settings', `模式=${this.state.activeProfile}, 狀態=${this.state.electionStatus}`);
    await this.save();
    this.emitConfig();
    return this.getSafeState();
  }

  async updateSources(sources) {
    if (!Array.isArray(sources)) throw new Error('sources must be an array');
    this.state.customSources = sources.map((s) => ({
      id: String(s.id || '').trim(),
      name: String(s.name || s.id || '').trim(),
      color: String(s.color || '#38bdf8').trim(),
      official: Boolean(s.official),
      enabled: s.enabled !== false,
      scope: String(s.scope || 'both'),
      url: String(s.url || '').trim(),
      parserType: String(s.parserType || 'json'),
      notes: String(s.notes || '').trim(),
    })).filter((s) => s.id);
    this.logAudit('sources', `更新資料源設定（共 ${this.state.customSources.length} 組）`);
    await this.save();
    this.emitConfig();
    return this.state.customSources;
  }

  async updateOverrides({ action = 'set', key, votes, elected, stationProgress }) {
    const ov = this.state.manualOverrides;
    if (action === 'clearAll') {
      ov.votes = {};
      ov.elected = {};
      ov.stationProgress = {};
      this.logAudit('override', '清空全部手動校票與當選覆寫');
    } else if (action === 'delete' && key) {
      delete ov.votes[key];
      delete ov.elected[key];
      delete ov.stationProgress[key];
      this.logAudit('override', `移除覆寫 ${key}`);
    } else if (key) {
      if (votes && typeof votes === 'object') {
        ov.votes[key] = { ...(ov.votes[key] || {}), ...votes };
      }
      if (typeof elected === 'boolean') {
        ov.elected[key] = elected;
      } else if (elected === null) {
        delete ov.elected[key];
      }
      if (stationProgress && typeof stationProgress === 'object') {
        ov.stationProgress[key] = {
          active: Math.max(0, Number(stationProgress.active) || 0),
          total: Math.max(0, Number(stationProgress.total) || 0),
        };
      }
      this.logAudit('override', `更新手動校票 ${key}`);
    }
    await this.save();
    return this.state.manualOverrides;
  }

  async updateRoster(patch) {
    const r = this.state.nationalRoster;
    if (Array.isArray(patch.presidential)) {
      r.presidential = patch.presidential.map((p, idx) => ({
        number: Number(p.number) || idx + 1,
        name: String(p.name || '').trim(),
        viceName: String(p.viceName || '').trim(),
        normName: normalizeCandidateName(p.name),
        party: String(p.party || '無黨籍').trim(),
        weight: Math.max(0.01, Number(p.weight) || 0.2),
      })).filter((p) => p.name);
    }
    if (Array.isArray(patch.partyList)) {
      r.partyList = patch.partyList.map((p, idx) => ({
        number: Number(p.number) || idx + 1,
        name: String(p.name || '').trim(),
        shortName: String(p.shortName || p.name || '').trim(),
        code: String(p.code || 'OTH').trim().toUpperCase(),
        color: String(p.color || '#94a3b8').trim(),
        weight: Math.max(0.001, Number(p.weight) || 0.05),
      })).filter((p) => p.name);
    }
    if (patch.district && patch.district.id) {
      const idx = r.districts.findIndex((d) => d.id === patch.district.id);
      if (idx > -1) {
        const prev = r.districts[idx];
        r.districts[idx] = {
          ...prev,
          districtName: String(patch.district.districtName || prev.districtName).trim(),
          quota: Math.max(1, Number(patch.district.quota) || prev.quota),
          candidates: Array.isArray(patch.district.candidates)
            ? patch.district.candidates.map((c, cIdx) => ({
                number: Number(c.number) || cIdx + 1,
                name: String(c.name || '').trim(),
                normName: normalizeCandidateName(c.name),
                party: String(c.party || '無黨籍').trim(),
                weight: Math.max(0.01, Number(c.weight) || 0.25),
              })).filter((c) => c.name)
            : prev.candidates,
        };
      }
    }
    if (Array.isArray(patch.districts)) {
      r.districts = patch.districts;
    }
    this.logAudit('roster', '更新總統／政黨票或立委候選人名單');
    await this.save();
    return this.state.nationalRoster;
  }

  getPublicConfig() {
    const enabledStations = this.state.customSources
      .filter((s) => s.enabled)
      .map(({ id, name, color, official, scope }) => ({ id, name, color, official, scope }));
    return {
      updatedAt: Date.now(),
      activeProfile: this.state.activeProfile,
      electionStatus: this.state.electionStatus,
      bannerText: this.state.bannerText,
      targetDate: this.state.targetDate,
      pollingConfig: this.state.pollingConfig,
      stations: enabledStations,
    };
  }

  getSafeState() {
    const { passwordHash, ...rest } = this.state;
    return rest;
  }
}
