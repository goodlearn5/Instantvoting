export const CITIES = [
  { id: 'taipei', name: '台北市', group: '六都', districtId: '63000', ltnId: 2, udnCode: 'tpc' },
  { id: 'new-taipei', name: '新北市', group: '六都', districtId: '65000', ltnId: 3, udnCode: 'ntpc' },
  { id: 'taoyuan', name: '桃園市', group: '六都', districtId: '68000', ltnId: 4, udnCode: 'tyh' },
  { id: 'taichung', name: '台中市', group: '六都', districtId: '66000', ltnId: 5, udnCode: 'tcc' },
  { id: 'tainan', name: '台南市', group: '六都', districtId: '67000', ltnId: 6, udnCode: 'tnh' },
  { id: 'kaohsiung', name: '高雄市', group: '六都', districtId: '64000', ltnId: 7, udnCode: 'khc' },
  { id: 'keelung', name: '基隆市', group: '北部', districtId: '10017', ltnId: 21, udnCode: 'klc' },
  { id: 'hsinchu-city', name: '新竹市', group: '北部', districtId: '10018', ltnId: 22, udnCode: 'hct' },
  { id: 'hsinchu-county', name: '新竹縣', group: '北部', districtId: '10004', ltnId: 10, udnCode: 'hch' },
  { id: 'miaoli', name: '苗栗縣', group: '北部', districtId: '10005', ltnId: 11, udnCode: 'mlh' },
  { id: 'yilan', name: '宜蘭縣', group: '北部', districtId: '10002', ltnId: 17, udnCode: 'ilh' },
  { id: 'changhua', name: '彰化縣', group: '中部', districtId: '10007', ltnId: 12, udnCode: 'chh' },
  { id: 'nantou', name: '南投縣', group: '中部', districtId: '10008', ltnId: 13, udnCode: 'ntc' },
  { id: 'yunlin', name: '雲林縣', group: '中部', districtId: '10009', ltnId: 14, udnCode: 'ylh' },
  { id: 'chiayi-city', name: '嘉義市', group: '中部', districtId: '10020', ltnId: 23, udnCode: 'cic' },
  { id: 'chiayi-county', name: '嘉義縣', group: '中部', districtId: '10010', ltnId: 15, udnCode: 'cih' },
  { id: 'pingtung', name: '屏東縣', group: '南部', districtId: '10013', ltnId: 16, udnCode: 'pth' },
  { id: 'hualien', name: '花蓮縣', group: '東部', districtId: '10015', ltnId: 18, udnCode: 'hlh' },
  { id: 'taitung', name: '台東縣', group: '東部', districtId: '10014', ltnId: 19, udnCode: 'tth' },
  { id: 'penghu', name: '澎湖縣', group: '離島', districtId: '10016', ltnId: 20, udnCode: 'phc' },
  { id: 'kinmen', name: '金門縣', group: '離島', districtId: '09020', ltnId: 24, udnCode: 'kmc' },
  { id: 'lienchiang', name: '連江縣', group: '離島', districtId: '09007', ltnId: 25, udnCode: 'lcc' },
];

export const CITY_BY_NAME = new Map(CITIES.map((c) => [c.name, c]));
export const CITY_BY_ID = new Map(CITIES.map((c) => [c.id, c]));
export const CITY_BY_DISTRICT_ID = new Map(CITIES.map((c) => [c.districtId, c]));

export const GROUPS = ['全部', '六都', '北部', '中部', '南部', '東部', '離島'];

export function normalizeCityName(name) {
  return String(name ?? '')
    .trim()
    .replace(/臺/g, '台')
    .replace(/\s+/g, '');
}

export function normalizeCandidateName(name) {
  return String(name ?? '')
    .trim()
    .replace(/^\d+[.\s、]+/, '')
    .replace(/臺/g, '台')
    .replace(/溫/g, '温')
    .replace(/啟/g, '啓')
    .replace(/[\s\u3000]+/g, '');
}

const ZH_DIGITS = {
  零: 0,
  〇: 0,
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

function parseChineseNumeral(text) {
  const s = String(text ?? '').trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s);
  if (s === '十') return 10;
  if (s.startsWith('十') && s.length === 2 && ZH_DIGITS[s[1]] !== undefined) {
    return 10 + ZH_DIGITS[s[1]];
  }
  if (s.endsWith('十') && s.length === 2 && ZH_DIGITS[s[0]] !== undefined) {
    return ZH_DIGITS[s[0]] * 10;
  }
  if (s.length === 3 && s[1] === '十' && ZH_DIGITS[s[0]] !== undefined && ZH_DIGITS[s[2]] !== undefined) {
    return ZH_DIGITS[s[0]] * 10 + ZH_DIGITS[s[2]];
  }
  if (s.length === 1 && ZH_DIGITS[s] !== undefined) {
    return ZH_DIGITS[s];
  }
  return null;
}

export function parseDistrictNo(str) {
  const raw = String(str ?? '').trim();
  if (!raw) return null;

  const numMatch = raw.match(/第\s*0*(\d+)\s*選/);
  if (numMatch) return Number(numMatch[1]);

  const zhMatch = raw.match(/第\s*([一二三四五六七八九十]+)\s*選/);
  if (zhMatch) {
    const parsed = parseChineseNumeral(zhMatch[1]);
    if (parsed !== null) return parsed;
  }

  const dashMatch = raw.match(/-0*(\d+)$/);
  if (dashMatch) return Number(dashMatch[1]);

  const tailMatch = raw.match(/[a-zA-Z]+0*(\d+)$/);
  if (tailMatch) return Number(tailMatch[1]);

  return null;
}

export function resolveCity(nameOrId) {
  const str = String(nameOrId ?? '').trim();
  if (CITY_BY_ID.has(str)) return CITY_BY_ID.get(str);
  if (CITY_BY_DISTRICT_ID.has(str)) return CITY_BY_DISTRICT_ID.get(str);
  const norm = normalizeCityName(str);
  if (CITY_BY_NAME.has(norm)) return CITY_BY_NAME.get(norm);
  for (const city of CITIES) {
    if (norm.includes(city.name) || city.name.includes(norm)) {
      return city;
    }
  }
  return null;
}

export function normalizeParty(partyName) {
  const raw = String(partyName ?? '').trim();
  if (!raw || raw === '無' || raw.includes('無黨')) {
    return { label: '無黨籍', code: 'IND', color: '#94a3b8' };
  }
  if (raw.includes('國民黨') || raw.toUpperCase() === 'KMT') {
    return { label: '國民黨', code: 'KMT', color: '#3b82f6' };
  }
  if (raw.includes('民進黨') || raw.includes('民主進步') || raw.toUpperCase() === 'DPP') {
    return { label: '民進黨', code: 'DPP', color: '#10b981' };
  }
  if (raw.includes('民眾黨') || raw.toUpperCase() === 'TPP') {
    return { label: '民眾黨', code: 'TPP', color: '#06b6d4' };
  }
  if (raw.includes('時代力量') || raw.toUpperCase() === 'NPP') {
    return { label: '時代力量', code: 'NPP', color: '#f59e0b' };
  }
  if (raw.includes('台聯') || raw.includes('台灣團結')) {
    return { label: '台聯', code: 'TSU', color: '#a855f7' };
  }
  if (raw.includes('新黨')) {
    return { label: '新黨', code: 'NP', color: '#eab308' };
  }
  if (raw.includes('親民黨')) {
    return { label: '親民黨', code: 'PFP', color: '#fb923c' };
  }
  if (raw.includes('綠黨')) {
    return { label: '綠黨', code: 'GPT', color: '#22c55e' };
  }
  if (raw.includes('基進')) {
    return { label: '台灣基進', code: 'TSP', color: '#dc2626' };
  }
  if (raw.includes('社民') || raw.includes('社會民主')) {
    return { label: '社民黨', code: 'SDP', color: '#ec4899' };
  }
  return { label: raw, code: 'OTH', color: '#a1a1aa' };
}
