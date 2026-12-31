const { fail, pad2, sortByEntranceOrder } = require('./helpers');
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const MAX_SLOTS_PER_DAY = 480;
const HOURS_PER_DAY = 24;
const MAX_BLOCK_REASON = 200;

function validateDate(raw) {
  const m = typeof raw === 'string' && DATE_RE.exec(raw.trim());
  if (!m) fail('BAD_DATE');
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() + 1 !== month || d.getUTCDate() !== day) fail('BAD_DATE');
  return raw.trim();
}

function parseHour(raw) {
  const n = typeof raw === 'string' && /^\d{1,2}$/.test(raw.trim()) ? Number(raw.trim()) : raw;
  if (!Number.isInteger(n) || n < 0 || n >= HOURS_PER_DAY) fail('BAD_HOUR');
  return n;
}

function parseMinutes(str) {
  const m = typeof str === 'string' && TIME_RE.exec(str);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function weekdayOf(date) {
  const m = DATE_RE.exec(date);
  if (!m) fail('BAD_DATE');
  const day = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
  return day || 7;
}

function hoursForRules(rules, weekday) {
  const hours = new Set();
  for (const rule of Array.isArray(rules) ? rules : []) {
    if (!rule || !Array.isArray(rule.weekdays) || rule.weekdays.indexOf(weekday) < 0) continue;
    const start = parseMinutes(rule.start);
    const end = parseMinutes(rule.end);
    if (start === null || end === null || start >= end) continue;
    for (let h = 0; h < HOURS_PER_DAY; h++) {
      if (h * 60 >= start && (h + 1) * 60 <= end) hours.add(h);
    }
  }
  return Array.from(hours).sort((a, b) => a - b);
}

function effectiveRules(venue, court) {
  const override = court && court.openRules;
  if (Array.isArray(override) && override.length) return override;
  return venue && Array.isArray(venue.openRules) ? venue.openRules : [];
}

function mergedClosedDates(venue, court) {
  const venueDates = venue && Array.isArray(venue.closedDates) ? venue.closedDates : [];
  const courtDates = court && Array.isArray(court.closedDates) ? court.closedDates : [];
  return Array.from(new Set(venueDates.concat(courtDates)));
}

function dayHours(venue, court, date) {
  const valid = validateDate(date);
  if (mergedClosedDates(venue, court).indexOf(valid) >= 0) return [];
  return hoursForRules(effectiveRules(venue, court), weekdayOf(valid));
}

function slotTimeRange(hour) {
  const h = parseHour(hour);
  return { start: pad2(h) + ':00', end: pad2(h + 1) + ':00' };
}

function slotDoc(venueId, courtId, date, hour, now = new Date()) {
  const valid = validateDate(date);
  const h = parseHour(hour);
  const range = slotTimeRange(h);
  return {
    _id: courtId + '_' + valid + '_' + h,
    venueId,
    courtId,
    date: valid,
    hour: h,
    start: range.start,
    end: range.end,
    status: 'open',
    updatedAt: now
  };
}

function deriveSlotStatus(slot, ctx) {
  const m = DATE_RE.exec(ctx.date);
  const start = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), ctx.hour, 0, 0);
  if (start.getTime() <= ctx.now.getTime()) return 'past';
  if (slot && slot.status === 'reserved') return 'reserved';
  if (slot && slot.status === 'blocked') return 'blocked';
  if (ctx.closed || !ctx.allowed) return 'closed';
  if (ctx.mine) return 'mine';
  return 'open';
}

function sortCourts(courts) {
  return sortByEntranceOrder(courts);
}

async function findActiveVenue(col, venueId) {
  if (typeof venueId !== 'string' || !venueId.trim()) fail('VENUE_NOT_FOUND');
  const res = await col.where({ _id: venueId.trim(), status: 'active' }).limit(1).get();
  const doc = res.data[0];
  if (!doc) fail('VENUE_NOT_FOUND');
  return doc;
}

async function findActiveCourt(col, venueId, courtId) {
  if (typeof courtId !== 'string' || !courtId.trim()) fail('COURT_NOT_FOUND');
  const res = await col.where({ _id: courtId.trim(), venueId }).limit(1).get();
  const doc = res.data[0];
  if (!doc || doc.status !== 'active') fail('COURT_NOT_FOUND');
  return doc;
}

async function loadVenueSlots(collections, venueId, date, courtId) {
  const where = { venueId, date };
  if (courtId) where.courtId = courtId;
  const res = await collections.venueSlots.where(where).limit(MAX_SLOTS_PER_DAY).get();
  return { rows: res.data, truncated: res.data.length >= MAX_SLOTS_PER_DAY };
}

async function ensureVenueSlots(collections, venue, courts, date, now = new Date(), courtId) {
  const valid = validateDate(date);
  const active = (courts || []).filter(c => c && c.status === 'active'
    && (!courtId || c._id === courtId));
  const { rows, truncated } = await loadVenueSlots(collections, venue._id, valid, courtId);
  const byId = new Map(rows.map(r => [r._id, r]));
  const byKey = new Map(rows.map(r => [r.courtId + '|' + r.hour, r]));
  const pending = [];
  for (const court of active) {
    for (const hour of dayHours(venue, court, valid)) {
      const key = court._id + '|' + hour;
      const doc = slotDoc(venue._id, court._id, valid, hour, now);
      if (byId.has(doc._id) || byKey.has(key)) continue;
      pending.push(doc);
    }
  }
  for (let i = 0; i < pending.length; i += 20) {
    const batch = pending.slice(i, i + 20);
    await Promise.all(batch.map(async doc => {
      try {
        await collections.venueSlots.add({ data: doc });
      } catch (e) {
        const fresh = await collections.venueSlots.where({ _id: doc._id }).limit(1).get();
        if (!fresh.data[0]) throw e;
      }
      byId.set(doc._id, doc);
      byKey.set(doc.courtId + '|' + doc.hour, doc);
    }));
  }
  return { rows: Array.from(byId.values()), truncated, created: pending.length };
}

function reservationHours(reservation) {
  const start = parseMinutes(reservation.start);
  const end = parseMinutes(reservation.end);
  if (start === null || end === null || start >= end) return [];
  const hours = [];
  for (let h = Math.floor(start / 60); h < Math.ceil(end / 60); h++) {
    if (h >= 0 && h < HOURS_PER_DAY) hours.push(h);
  }
  return hours;
}

async function loadMyHours(collections, venueId, date, courtId, openid, now = new Date()) {
  const map = new Map();
  if (!openid) return map;
  const where = { venueId, date, creatorOpenid: openid, status: 'applied' };
  if (courtId) where.courtId = courtId;
  const res = await collections.venueReservations.where(where).limit(1000).get();
  for (const r of res.data) {
    const hours = reservationHours(r);
    if (!hours.length || isPast(r.date, hours[0], now)) continue;
    const list = map.get(r.courtId) || new Set();
    for (const h of hours) list.add(h);
    map.set(r.courtId, list);
  }
  return map;
}

function buildSlotGrid(venue, courts, date, rows, myHours, now, options = {}) {
  const valid = validateDate(date);
  const byCourt = new Map();
  for (const row of rows || []) {
    const list = byCourt.get(row.courtId) || new Map();
    list.set(row.hour, row);
    byCourt.set(row.courtId, list);
  }
  const slots = [];
  for (const court of sortCourts(courts)) {
    const closedDates = mergedClosedDates(venue, court);
    const closed = closedDates.indexOf(valid) >= 0;
    const allowed = new Set(dayHours(venue, court, valid));
    const mine = myHours.get(court._id) || new Set();
    const existing = byCourt.get(court._id) || new Map();
    for (let h = 0; h < HOURS_PER_DAY; h++) {
      const slot = existing.get(h) || null;
      const range = slotTimeRange(h);
      const status = deriveSlotStatus(slot, {
        date: valid, hour: h, allowed: allowed.has(h), closed, now, mine: mine.has(h)
      });
      const view = {
        key: court._id + '_' + valid + '_' + h,
        _id: slot ? slot._id : '',
        venueId: venue._id,
        courtId: court._id,
        date: valid,
        hour: h,
        start: range.start,
        end: range.end,
        status,
        storedStatus: slot ? slot.status : ''
      };
      if (options.includeBlockReason && slot && slot.blockReason) view.blockReason = slot.blockReason;
      slots.push(view);
    }
  }
  return { slots, truncated: !!options.truncated };
}

async function getVenueSlots(collections, data, openid, now = new Date()) {
  const input = data || {};
  const venue = await findActiveVenue(collections.venues, input.venueId);
  const allRes = await collections.courts.where({ venueId: venue._id }).limit(1000).get();
  const allCourts = sortCourts(allRes.data);
  let courts = allCourts.filter(c => c.status === 'active');
  if (input.courtId) {
    courts = courts.filter(c => c._id === input.courtId);
    if (!courts.length) fail('COURT_NOT_FOUND');
  }
  const date = validateDate(input.date);
  let isManager = false;
  try {
    await collections.requireManager(venue, collections, openid);
    isManager = true;
  } catch (e) {}
  const ensured = await ensureVenueSlots(collections, venue, allCourts, date, now, input.courtId || '');
  const myHours = await loadMyHours(collections, venue._id, date, input.courtId || '', openid, now);
  return buildSlotGrid(venue, courts, date, ensured.rows, myHours, now, {
    truncated: ensured.truncated,
    includeBlockReason: isManager
  });
}

async function loadSlot(collections, slotId) {
  const res = await collections.venueSlots.where({ _id: slotId }).limit(1).get();
  return res.data[0] || null;
}

function isPast(date, hour, now) {
  const m = DATE_RE.exec(date);
  const start = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), hour, 0, 0);
  return start.getTime() <= now.getTime();
}

async function prepareSlotMutation(collections, data, openid, now) {
  const input = data || {};
  const venue = await findActiveVenue(collections.venues, input.venueId);
  await collections.requireManager(venue, collections, openid);
  const court = await findActiveCourt(collections.courts, venue._id, input.courtId);
  const date = validateDate(input.date);
  const hour = parseHour(input.hour);
  if (dayHours(venue, court, date).indexOf(hour) < 0) fail('SLOT_CLOSED');
  if (isPast(date, hour, now)) fail('SLOT_PAST');
  const ensured = await ensureVenueSlots(collections, venue, [court], date, now, court._id);
  const slotId = slotDoc(venue._id, court._id, date, hour, now)._id;
  const slot = ensured.rows.find(r => r._id === slotId)
    || (await loadSlot(collections, slotId));
  if (!slot) fail('SLOT_NOT_FOUND');
  return { venue, court, date, hour, slot };
}

async function blockVenueSlot(collections, data, openid, now = new Date()) {
  const input = data || {};
  const reason = typeof input.blockReason === 'string' ? input.blockReason.trim() : '';
  if (!reason) fail('BLOCK_REASON_REQUIRED');
  if (Array.from(reason).length > MAX_BLOCK_REASON) fail('BAD_BLOCK_REASON');
  const { slot } = await prepareSlotMutation(collections, input, openid, now);
  const res = await collections.venueSlots.where({ _id: slot._id, status: 'open' })
    .update({ data: { status: 'blocked', blockReason: reason, blockedBy: openid, updatedAt: now } });
  if (!res || !res.stats || !res.stats.updated) fail('SLOT_NOT_OPEN');
  return { slot: await loadSlot(collections, slot._id) };
}

async function unblockVenueSlot(collections, data, openid, now = new Date()) {
  const { slot } = await prepareSlotMutation(collections, data, openid, now);
  const res = await collections.venueSlots.where({ _id: slot._id, status: 'blocked', blockedBy: openid })
    .update({ data: {
      status: 'open',
      blockReason: collections.remove(),
      blockedBy: collections.remove(),
      updatedAt: now
    } });
  if (!res || !res.stats || !res.stats.updated) fail('SLOT_NOT_BLOCKED');
  return { slot: await loadSlot(collections, slot._id) };
}

module.exports = {
  DATE_RE, MAX_SLOTS_PER_DAY, HOURS_PER_DAY, MAX_BLOCK_REASON,
  fail, validateDate, parseHour, parseMinutes, weekdayOf, hoursForRules,
  effectiveRules, mergedClosedDates, dayHours, slotTimeRange, slotDoc, deriveSlotStatus,
  sortCourts, findActiveVenue, findActiveCourt, loadVenueSlots, ensureVenueSlots, isPast,
  reservationHours, loadMyHours, buildSlotGrid, getVenueSlots,
  blockVenueSlot, unblockVenueSlot
};
