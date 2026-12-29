const auth = require('./auth');
const venueDomain = require('./venues');

const MAX_COURTS = 20;
const COURT_TYPES = ['full', 'half'];
const COURT_STATUSES = ['active', 'disabled'];

function fail(msg) { throw new Error(msg); }

function has(input, key) {
  return Object.prototype.hasOwnProperty.call(input || {}, key);
}

function text(value, max, code) {
  if (typeof value !== 'string') fail(code);
  const s = value.trim();
  if (!s || Array.from(s).length > max) fail(code);
  return s;
}

function optionalText(value, max, code) {
  if (value === undefined || value === null || value === '') return '';
  return text(value, max, code);
}

function codeForIndex(style, index) {
  if (style !== 'number' && style !== 'letter') fail('BAD_COURT_LABEL_STYLE');
  if (!Number.isInteger(index) || index < 1) fail('BAD_COURT_CODE');
  if (index > MAX_COURTS) fail('TOO_MANY_COURTS');
  return style === 'letter' ? String.fromCharCode(64 + index) : String(index);
}

function parseCode(style, raw) {
  if (style !== 'number' && style !== 'letter') fail('BAD_COURT_LABEL_STYLE');
  const s = String(raw === undefined || raw === null ? '' : raw).trim().toUpperCase();
  let index;
  if (style === 'number') {
    if (!/^\d{1,2}$/.test(s)) fail('BAD_COURT_CODE');
    index = Number(s);
  } else {
    if (!/^[A-T]$/.test(s)) fail('BAD_COURT_CODE');
    index = s.charCodeAt(0) - 64;
  }
  if (index < 1 || index > MAX_COURTS) fail('BAD_COURT_CODE');
  return { code: style === 'letter' ? s : String(index), index };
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

function suggestNextCode(courts, style) {
  let max = 0;
  for (const c of courts || []) {
    try {
      const parsed = parseCode(style, c && c.code);
      if (parsed.index > max) max = parsed.index;
    } catch (e) {}
  }
  return codeForIndex(style, max + 1);
}

function nextEntranceOrder(courts) {
  return (courts || []).reduce((max, c) => Math.max(max, Number(c && c.entranceOrder) || 0), 0) + 1;
}

function sortByEntranceOrder(courts) {
  return (courts || []).slice().sort((a, b) =>
    (Number(a.entranceOrder) || 0) - (Number(b.entranceOrder) || 0)
    || String(a._id || '').localeCompare(String(b._id || '')));
}

function bookingDates(now = new Date()) {
  const pad = n => String(n).padStart(2, '0');
  const dates = [];
  for (let i = 0; i <= 7; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    dates.push(d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()));
  }
  return dates;
}

function hasBlockingBookings(slots, reservations, courtId, dates) {
  const window = dates || [];
  return (slots || []).some(s => s && s.courtId === courtId && s.status === 'reserved'
    && window.indexOf(s.date) >= 0)
    || (reservations || []).some(r => r && r.courtId === courtId && r.status === 'confirmed'
      && window.indexOf(r.date) >= 0);
}

async function findVenue(col, venueId) {
  if (typeof venueId !== 'string' || !venueId) fail('VENUE_NOT_FOUND');
  const res = await col.where({ _id: venueId }).limit(1).get();
  const doc = res.data[0];
  if (!doc) fail('VENUE_NOT_FOUND');
  return doc;
}

async function findCourt(col, courtId) {
  if (typeof courtId !== 'string' || !courtId) fail('COURT_NOT_FOUND');
  const res = await col.where({ _id: courtId }).limit(1).get();
  const doc = res.data[0];
  if (!doc) fail('COURT_NOT_FOUND');
  return doc;
}

async function venueCourts(collections, venueId) {
  const res = await collections.courts.where({ venueId }).limit(1000).get();
  return sortByEntranceOrder(res.data);
}

async function requireVenueManager(collections, venue, openid) {
  const caps = await auth.resolveCapabilities(openid, collections.roles);
  if (caps.isOperator || venue.operatorOpenid === openid || caps.venueIds.indexOf(venue._id) >= 0) return caps;
  fail('NOT_VENUE_OPERATOR');
}

async function loadBlockingBookings(collections, venueId, courtId, dates) {
  const [slotRes, reservationRes] = await Promise.all([
    collections.venueSlots.where({ venueId, courtId, status: 'reserved' }).limit(1000).get(),
    collections.venueReservations.where({ venueId, courtId, status: 'confirmed' }).limit(1000).get()
  ]);
  return { slots: slotRes.data, reservations: reservationRes.data, dates };
}

function parseEntranceOrder(raw, fallback) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) fail('BAD_ENTRANCE_ORDER');
  return n;
}

function buildCourtPatch(input, current, style, now, removeCommand) {
  const data = input || {};
  const patch = { updatedAt: now };
  if (has(data, 'code')) {
    const parsed = parseCode(style, data.code);
    if (parsed.code !== current.code && !has(data, 'name')
      && current.name === defaultCourtName(style, current.code)) {
      patch.name = defaultCourtName(style, parsed.code);
    }
    patch.code = parsed.code;
  }
  if (has(data, 'name')) patch.name = text(data.name, 20, 'BAD_COURT_NAME');
  if (has(data, 'physicalLabel')) {
    const physical = optionalText(data.physicalLabel, 30, 'BAD_PHYSICAL_LABEL');
    if (physical) patch.physicalLabel = physical;
    else patch.physicalLabel = removeCommand();
  }
  if (has(data, 'entranceOrder')) patch.entranceOrder = parseEntranceOrder(data.entranceOrder, current.entranceOrder);
  if (has(data, 'courtType')) {
    if (COURT_TYPES.indexOf(data.courtType) < 0) fail('BAD_COURT_TYPE');
    patch.courtType = data.courtType;
  }
  if (has(data, 'status')) {
    if (COURT_STATUSES.indexOf(data.status) < 0) fail('BAD_COURT_STATUS');
    patch.status = data.status;
  }
  if (has(data, 'openRules')) {
    const rules = venueDomain.validateOpenRules(data.openRules);
    if (rules.length) patch.openRules = rules;
    else patch.openRules = removeCommand();
  }
  if (has(data, 'closedDates')) {
    const dates = venueDomain.validateClosedDates(data.closedDates);
    if (dates.length) patch.closedDates = dates;
    else patch.closedDates = removeCommand();
  }
  if (has(data, 'priceHint')) {
    const hint = optionalText(data.priceHint, 60, 'BAD_COURT_DETAIL');
    if (hint) patch.priceHint = hint;
    else patch.priceHint = removeCommand();
  }
  if (has(data, 'notes')) {
    const notes = optionalText(data.notes, 200, 'BAD_COURT_DETAIL');
    if (notes) patch.notes = notes;
    else patch.notes = removeCommand();
  }
  return patch;
}

async function addCourt(collections, data, openid, now = new Date()) {
  const input = data || {};
  const venue = await findVenue(collections.venues, input.venueId);
  await requireVenueManager(collections, venue, openid);
  const existing = await venueCourts(collections, venue._id);
  if (existing.length >= MAX_COURTS) fail('TOO_MANY_COURTS');
  const style = venue.courtLabelStyle || 'number';
  const code = has(input, 'code') && String(input.code || '').trim()
    ? parseCode(style, input.code).code
    : suggestNextCode(existing, style);
  if (existing.some(c => c.code === code)) fail('DUPLICATE_COURT_CODE');
  const patch = buildCourtPatch(Object.assign({}, input, { code }),
    { entranceOrder: nextEntranceOrder(existing) }, style, now, collections.remove);
  const court = Object.assign({
    venueId: venue._id,
    code,
    name: defaultCourtName(style, code),
    entranceOrder: nextEntranceOrder(existing),
    courtType: 'full',
    status: 'active',
    createdAt: now
  }, patch);
  if (has(input, 'name')) court.name = text(input.name, 20, 'BAD_COURT_NAME');
  if (has(input, 'entranceOrder')) court.entranceOrder = parseEntranceOrder(input.entranceOrder, court.entranceOrder);
  const added = await collections.courts.add({ data: court });
  return { court: Object.assign({ _id: added._id }, court) };
}

async function updateCourt(collections, data, openid, now = new Date()) {
  const input = data || {};
  const current = await findCourt(collections.courts, input.courtId);
  const venue = await findVenue(collections.venues, current.venueId);
  await requireVenueManager(collections, venue, openid);
  const style = venue.courtLabelStyle || 'number';
  const existing = await venueCourts(collections, venue._id);
  let nextCode = current.code;
  if (has(input, 'code')) {
    nextCode = parseCode(style, input.code).code;
    if (nextCode !== current.code) {
      const bookings = await loadBlockingBookings(collections, venue._id, current._id, bookingDates(now));
      if (hasBlockingBookings(bookings.slots, bookings.reservations, current._id, bookings.dates)) {
        fail('COURT_NUMBER_LOCKED');
      }
      if (existing.some(c => c._id !== current._id && c.code === nextCode)) fail('DUPLICATE_COURT_CODE');
    }
  }
  const patch = buildCourtPatch(input, current, style, now, collections.remove);
  await collections.courts.where({ _id: current._id }).update({ data: patch });
  const fresh = await findCourt(collections.courts, current._id);
  return { court: fresh };
}

async function reorderCourts(collections, data, openid, now = new Date()) {
  const input = data || {};
  const venue = await findVenue(collections.venues, input.venueId);
  await requireVenueManager(collections, venue, openid);
  const existing = await venueCourts(collections, venue._id);
  const rawOrders = input.orders;
  if (!Array.isArray(rawOrders)) fail('BAD_ORDERS');
  const byId = Object.create(null);
  existing.forEach(c => { byId[c._id] = c; });
  const requested = Object.create(null);
  if (rawOrders.length && typeof rawOrders[0] === 'string') {
    const seen = new Set();
    for (const id of rawOrders) {
      if (!byId[id] || seen.has(id)) fail('COURT_NOT_FOUND');
      seen.add(id);
      requested[id] = seen.size;
    }
  } else {
    for (const item of rawOrders) {
      if (!item || !byId[item.courtId]) fail('COURT_NOT_FOUND');
      const n = Number(item.entranceOrder);
      if (!Number.isInteger(n) || n < 1) fail('BAD_ORDERS');
      requested[item.courtId] = n;
    }
  }
  const ordered = existing.slice().sort((a, b) =>
    (requested[a._id] || a.entranceOrder || 0) - (requested[b._id] || b.entranceOrder || 0)
    || String(a._id).localeCompare(String(b._id)));
  for (let i = 0; i < ordered.length; i++) {
    const item = ordered[i];
    const entranceOrder = i + 1;
    if (item.entranceOrder !== entranceOrder) {
      await collections.courts.where({ _id: item._id }).update({ data: { entranceOrder, updatedAt: now } });
      item.entranceOrder = entranceOrder;
    }
  }
  return { courts: ordered };
}

async function deleteCourt(collections, data, openid, now = new Date()) {
  const input = data || {};
  const current = await findCourt(collections.courts, input.courtId);
  const venue = await findVenue(collections.venues, current.venueId);
  await requireVenueManager(collections, venue, openid);
  const bookings = await loadBlockingBookings(collections, venue._id, current._id, bookingDates(now));
  if (hasBlockingBookings(bookings.slots, bookings.reservations, current._id, bookings.dates)) {
    fail('COURT_HAS_RESERVATIONS');
  }
  const res = await collections.courts.where({ _id: current._id }).remove();
  if (!res || !res.stats || !res.stats.removed) fail('COURT_NOT_FOUND');
  return { deleted: true, courtId: current._id };
}

async function setCourtStatus(collections, data, openid, now = new Date()) {
  const input = data || {};
  const current = await findCourt(collections.courts, input.courtId);
  const venue = await findVenue(collections.venues, current.venueId);
  await requireVenueManager(collections, venue, openid);
  if (COURT_STATUSES.indexOf(input.status) < 0) fail('BAD_COURT_STATUS');
  await collections.courts.where({ _id: current._id }).update({ data: { status: input.status, updatedAt: now } });
  return { court: await findCourt(collections.courts, current._id) };
}

async function listVenueCourts(collections, data, openid) {
  const venue = await findVenue(collections.venues, (data || {}).venueId);
  await requireVenueManager(collections, venue, openid);
  const courts = await venueCourts(collections, venue._id);
  return { venue: venueDomain.publicVenue(venue), courts };
}

module.exports = {
  MAX_COURTS, codeForIndex, parseCode, defaultCourtName, suggestNextCode, nextEntranceOrder,
  sortByEntranceOrder, formatCourtLabel, bookingDates, hasBlockingBookings,
  addCourt, updateCourt, reorderCourts, deleteCourt, setCourtStatus, listVenueCourts
};
