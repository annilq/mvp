const WEEKDAYS = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const TIME_RE = /^\d{2}:\d{2}$/;

function formatWeekdays(days) {
  const list = Array.from(new Set((Array.isArray(days) ? days : [])
    .map(Number).filter(d => d >= 1 && d <= 7))).sort((a, b) => a - b);
  if (!list.length) return '';
  const parts = [];
  let start = list[0];
  let prev = list[0];
  for (let i = 1; i <= list.length; i++) {
    const cur = list[i];
    if (cur === prev + 1) {
      prev = cur;
      continue;
    }
    parts.push(start === prev ? WEEKDAYS[start] : WEEKDAYS[start] + '至' + WEEKDAYS[prev]);
    start = prev = cur;
  }
  return parts.join('、');
}

function formatOpenRules(rules) {
  if (!Array.isArray(rules)) return [];
  return rules.map(rule => {
    if (!rule || !Array.isArray(rule.weekdays)) return '';
    if (!TIME_RE.test(rule.start || '') || !TIME_RE.test(rule.end || '')) return '';
    const label = formatWeekdays(rule.weekdays);
    return label ? label + ' ' + rule.start + '-' + rule.end : '';
  }).filter(Boolean);
}

function formatClaimStatus(v) {
  const venue = v || {};
  if (venue.claimStatus === 'claimed') return '已认领';
  if (venue.isPaid && venue.claimStatus === 'unclaimed') return '待认领';
  return '';
}

function activeCourtCount(venue, courts) {
  if (Array.isArray(courts)) return courts.filter(c => c && c.status === 'active').length;
  const v = venue || {};
  if (Number.isFinite(v.activeCourtCount)) return v.activeCourtCount;
  if (Array.isArray(v.courts)) return v.courts.filter(c => c && c.status === 'active').length;
  return null;
}

function contactSummary(v) {
  const venue = v || {};
  const parts = [];
  if (venue.operatorContact) parts.push(venue.operatorContact);
  if (venue.contactPhone) parts.push(venue.contactPhone);
  if (venue.contactWechat) parts.push('微信 ' + venue.contactWechat);
  return parts.join(' · ');
}

function resolvePhotoUrls(ids, urlMap) {
  return (Array.isArray(ids) ? ids : [])
    .filter(id => typeof id === 'string' && id.length)
    .map(id => (urlMap && urlMap[id]) || id);
}

function courtCountText(count) {
  return count === null ? '' : '已启用 ' + count + ' 个场地';
}

function buildVenueCard(v, urlMap) {
  const venue = v || {};
  const count = activeCourtCount(venue);
  return {
    _id: venue._id || '',
    name: venue.name || '',
    address: (venue.location && venue.location.address) || '',
    priceHint: venue.priceHint || '',
    contactSummary: contactSummary(venue),
    photoUrl: resolvePhotoUrls(venue.photoIds, urlMap)[0] || '',
    activeCourtCount: count,
    activeCourtCountText: courtCountText(count),
    openSlotCount: Number.isFinite(venue.openSlotCount) ? venue.openSlotCount : null,
    openSlotCountText: Number.isFinite(venue.openSlotCount) ? '当日可约 ' + venue.openSlotCount + ' 个时段' : ''
  };
}

function buildVenueView(v, courts, urlMap) {
  const venue = v || {};
  const location = venue.location || {};
  const latitude = location.latitude;
  const longitude = location.longitude;
  const layoutPhotoId = venue.layoutPhotoId || '';
  const count = activeCourtCount(venue, courts);
  return {
    _id: venue._id || '',
    name: venue.name || '',
    address: location.address || '',
    locationName: location.name || '',
    latitude,
    longitude,
    hasLocation: typeof latitude === 'number' && Number.isFinite(latitude)
      && typeof longitude === 'number' && Number.isFinite(longitude),
    photoUrls: resolvePhotoUrls(venue.photoIds, urlMap),
    layoutPhotoUrl: layoutPhotoId ? ((urlMap && urlMap[layoutPhotoId]) || layoutPhotoId) : '',
    priceHint: venue.priceHint || '',
    description: venue.description || '',
    openRulesText: formatOpenRules(venue.openRules).join('\n'),
    entranceNote: venue.entranceNote || '',
    notices: venue.notices || '',
    bookingNote: venue.bookingNote || '',
    parkingNote: venue.parkingNote || '',
    operatorContact: venue.operatorContact || '',
    contactPhone: venue.contactPhone || '',
    contactWechat: venue.contactWechat || '',
    contactSummary: contactSummary(venue),
    claimStatusText: formatClaimStatus(venue),
    isPaid: !!venue.isPaid,
    activeCourtCount: count,
    activeCourtCountText: courtCountText(count)
  };
}

function todayDate(now = new Date()) {
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return now.getFullYear() + '-' + m + '-' + d;
}

function defaultCourtName(style, code) {
  return style === 'letter' ? code + '场' : code + '号场';
}

function formatCourtLabel(court, style) {
  const c = court || {};
  const labelStyle = style || 'number';
  const base = c.name || defaultCourtName(labelStyle, c.code);
  const physical = String(c.physicalLabel || '').trim();
  if (!physical || physical === String(c.code) || physical === base
    || physical === defaultCourtName(labelStyle, c.code)) return base;
  return base + '（现场标牌：' + physical + '）';
}

function suggestCourtCode(courts, style) {
  let max = 0;
  for (const c of courts || []) {
    const raw = String((c && c.code) || '').trim().toUpperCase();
    const n = style === 'letter'
      ? (/^[A-T]$/.test(raw) ? raw.charCodeAt(0) - 64 : 0)
      : (/^\d{1,2}$/.test(raw) ? Number(raw) : 0);
    if (n > max) max = n;
  }
  if (max >= 20) return '';
  return style === 'letter' ? String.fromCharCode(65 + max) : String(max + 1);
}

const SLOT_STATUS_TEXT = {
  open: '可约', reserved: '已约', blocked: '锁场', closed: '未开放', past: '已过期', mine: '已申请，待确认'
};

const SLOT_LEGEND = [
  { status: 'open', text: '可约' },
  { status: 'mine', text: '已申请，待确认' },
  { status: 'reserved', text: '已约' },
  { status: 'blocked', text: '锁场' },
  { status: 'closed', text: '未开放' },
  { status: 'past', text: '已过期' }
];

function slotStateText(status) {
  return SLOT_STATUS_TEXT[status] || '未开放';
}

function formatSlotRange(hour) {
  const h = Number(hour) || 0;
  return pad2(h) + ':00-' + pad2(h + 1) + ':00';
}

function pad2(n) { return String(n).padStart(2, '0'); }

function dateOptions(now = new Date()) {
  const list = [];
  for (let i = 0; i <= 7; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    list.push(todayDate(d));
  }
  return list;
}

function isPendingApplied(item, now = new Date()) {
  const r = item || {};
  if (r.status !== 'applied') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(r.date || '');
  const h = /^(\d{1,2}):/.exec(r.start || '');
  if (!m || !h) return false;
  const start = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(h[1]), 0, 0);
  return start.getTime() > now.getTime();
}

function openHoursForCourt(slots, courtId) {
  return (slots || []).filter(s => s && s.courtId === courtId && s.status === 'open')
    .map(s => Number(s.hour))
    .filter(h => Number.isInteger(h) && h >= 0 && h < 24)
    .sort((a, b) => a - b);
}

function maxConsecutiveFrom(hours, startIndex) {
  let count = 0;
  while (hours[startIndex + count] === hours[startIndex] + count) count++;
  return count;
}

function consecutiveOpenHours(rows, startHour) {
  const open = new Set((rows || []).filter(r => r && r.status === 'open').map(r => Number(r.hour)));
  if (!open.has(startHour)) return [startHour];
  const hours = [];
  for (let h = startHour; open.has(h); h++) hours.push(h);
  return hours;
}

function groupSlotGrid(courts, slots, options = {}) {
  const byCourt = new Map();
  for (const slot of (slots || [])) {
    if (!slot || !slot.courtId) continue;
    const list = byCourt.get(slot.courtId) || [];
    list.push(slot);
    byCourt.set(slot.courtId, list);
  }
  const style = options.style || 'number';
  const sorted = (courts || []).slice().sort((a, b) =>
    (Number(a.entranceOrder) || 0) - (Number(b.entranceOrder) || 0)
    || String(a._id || '').localeCompare(String(b._id || '')));
  return sorted.map(court => {
    const rows = (byCourt.get(court._id) || []).slice().sort((a, b) => a.hour - b.hour)
      .map(slot => Object.assign({}, slot, {
        key: slot.key || (court._id + '_' + slot.date + '_' + slot.hour),
        range: slot.start && slot.end ? slot.start + '-' + slot.end : formatSlotRange(slot.hour),
        statusText: slotStateText(slot.status),
        canApply: !options.operator && slot.status === 'open',
        canBlock: !!options.operator && slot.status === 'open',
        canUnblock: !!options.operator && slot.status === 'blocked'
      }));
    return {
      courtId: court._id,
      displayLabel: options.labels && options.labels[court._id]
        || formatCourtLabel(court, style),
      rows
    };
  }).filter(group => group.rows.length);
}

module.exports = {
  formatWeekdays, formatOpenRules, formatClaimStatus, contactSummary,
  activeCourtCount, buildVenueCard, buildVenueView, todayDate,
  defaultCourtName, formatCourtLabel, suggestCourtCode,
  SLOT_STATUS_TEXT, SLOT_LEGEND, slotStateText, formatSlotRange, dateOptions, isPendingApplied, groupSlotGrid,
  openHoursForCourt, maxConsecutiveFrom, consecutiveOpenHours
};
