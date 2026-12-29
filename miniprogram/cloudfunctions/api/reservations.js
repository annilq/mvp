const slots = require('./slots');
const auth = require('./auth');
const app = require('./operator-application');

const PHONE_RE = /^1\d{10}$/;
const MAX_ORGANIZER_NAME = 30;
const MAX_NOTE = 300;
const MAX_REJECT_REASON = 300;
const MAX_CANCEL_REASON = 300;
const MAX_RESERVATIONS = 1000;

function fail(msg) { throw new Error(msg); }

function pad2(n) { return String(n).padStart(2, '0'); }

function parseHours(raw) {
  if (!Array.isArray(raw) || !raw.length) fail('BAD_HOURS');
  const hours = raw.map(h => {
    const n = typeof h === 'string' && /^\d{1,2}$/.test(h.trim()) ? Number(h.trim()) : h;
    if (!Number.isInteger(n) || n < 0 || n >= slots.HOURS_PER_DAY) fail('BAD_HOURS');
    return n;
  });
  for (let i = 1; i < hours.length; i++) {
    if (hours[i] !== hours[i - 1] + 1) fail('BAD_HOURS');
  }
  return hours;
}

function textField(raw, max, code) {
  if (typeof raw !== 'string') fail(code);
  const value = raw.trim();
  if (!value || Array.from(value).length > max) fail(code);
  return value;
}

function optionalText(raw, max, code) {
  if (raw === undefined || raw === null || raw === '') return '';
  if (typeof raw !== 'string') fail(code);
  const value = raw.trim();
  if (Array.from(value).length > max) fail(code);
  return value;
}

function normalizeApplication(data, now = new Date()) {
  const input = data || {};
  const venueId = typeof input.venueId === 'string' ? input.venueId.trim() : '';
  const courtId = typeof input.courtId === 'string' ? input.courtId.trim() : '';
  if (!venueId) fail('VENUE_NOT_FOUND');
  if (!courtId) fail('COURT_NOT_FOUND');
  const date = slots.validateDate(input.date);
  const hours = parseHours(input.hours);
  const organizerName = textField(input.organizerName, MAX_ORGANIZER_NAME, 'BAD_ORGANIZER_NAME');
  const contactPhone = typeof input.contactPhone === 'string' ? input.contactPhone.trim() : '';
  if (!PHONE_RE.test(contactPhone)) fail('BAD_PHONE');
  const note = optionalText(input.note, MAX_NOTE, 'BAD_NOTE');
  return {
    venueId,
    courtId,
    date,
    start: pad2(hours[0]) + ':00',
    end: pad2(hours[hours.length - 1] + 1) + ':00',
    slotIds: hours.map(h => slots.slotDoc(venueId, courtId, date, h, now)._id),
    status: 'applied',
    organizerName,
    contactPhone,
    note,
    payStatus: 'none',
    amount: 0,
    createdAt: now
  };
}

function slotHour(slotId) {
  const m = /_(\d{1,2})$/.exec(String(slotId || ''));
  return m ? Number(m[1]) : -1;
}

function sortSlotIds(slotIds) {
  return (Array.isArray(slotIds) ? slotIds : []).filter(id => typeof id === 'string' && id)
    .slice().sort((a, b) => slotHour(a) - slotHour(b) || a.localeCompare(b));
}

function startHour(reservation) {
  const m = /^(\d{1,2}):/.exec(String((reservation || {}).start || ''));
  return m ? Number(m[1]) : -1;
}

function isPendingApplied(reservation, now = new Date()) {
  const r = reservation || {};
  if (r.status !== 'applied') return false;
  const hour = startHour(r);
  if (!slots.DATE_RE.test(r.date || '') || hour < 0 || hour >= slots.HOURS_PER_DAY) return false;
  return !slots.isPast(r.date, hour, now);
}

function pendingAppliedCount(reservations, now = new Date()) {
  return (reservations || []).filter(r => isPendingApplied(r, now)).length;
}

function reservationStart(reservation) {
  const r = reservation || {};
  const m = slots.DATE_RE.exec(r.date || '');
  const hour = startHour(r);
  if (!m || hour < 0 || hour >= slots.HOURS_PER_DAY) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), hour, 0, 0);
}

function isReservationPast(reservation, now = new Date()) {
  const start = reservationStart(reservation);
  return start ? start.getTime() <= now.getTime() : false;
}

function deriveStatus(reservation, now = new Date()) {
  const r = reservation || {};
  if (r.status === 'applied' && isReservationPast(r, now)) return 'expired';
  return r.status;
}

function cancelDecision(reservation, openid, now = new Date(), options = {}) {
  if (!reservation) fail('RESERVATION_NOT_FOUND');
  if (reservation.status === 'cancelled') return { converged: true, reservation };
  if (reservation.status === 'expired') fail('RESERVATION_PAST');
  if (reservation.status !== 'applied' && reservation.status !== 'confirmed') fail('RESERVATION_NOT_APPLIED');
  const opts = options || {};
  const reason = typeof opts.cancelReason === 'string' ? opts.cancelReason.trim() : '';
  if (Array.from(reason).length > MAX_CANCEL_REASON) fail('BAD_CANCEL_REASON');
  if (isReservationPast(reservation, now)) fail('RESERVATION_PAST');
  const isOwner = reservation.creatorOpenid === openid;
  if (!isOwner && !(opts.isManager && reservation.status === 'confirmed')) fail('RESERVATION_NOT_OWNER');
  const patch = { status: 'cancelled', cancelledAt: now };
  if (reason) patch.cancelReason = reason;
  return { converged: false, releaseSlots: reservation.status === 'confirmed', patch };
}

function confirmDecision(reservation, now = new Date()) {
  if (!reservation) fail('RESERVATION_NOT_FOUND');
  if (reservation.status === 'confirmed') return { converged: true, reservation };
  if (reservation.status !== 'applied') fail('RESERVATION_NOT_APPLIED');
  const slotIds = sortSlotIds(reservation.slotIds);
  if (!slotIds.length) fail('BAD_HOURS');
  return { converged: false, slotIds, patch: { status: 'confirmed', confirmedAt: now } };
}

function rejectDecision(reservation, rawReason, now = new Date()) {
  const reason = typeof rawReason === 'string' ? rawReason.trim() : '';
  if (!reason) fail('REJECT_REASON_REQUIRED');
  if (Array.from(reason).length > MAX_REJECT_REASON) fail('BAD_REJECT_REASON');
  if (!reservation) fail('RESERVATION_NOT_FOUND');
  if (reservation.status === 'rejected') return { converged: true, reservation };
  if (reservation.status !== 'applied') fail('RESERVATION_NOT_APPLIED');
  return { converged: false, patch: { status: 'rejected', rejectReason: reason } };
}

async function loadReservation(col, reservationId) {
  const id = typeof reservationId === 'string' ? reservationId.trim() : '';
  if (!id) fail('RESERVATION_NOT_FOUND');
  const res = await col.where({ _id: id }).limit(1).get();
  if (!res.data[0]) fail('RESERVATION_NOT_FOUND');
  return res.data[0];
}

function courtLabel(court, style) {
  const c = court || {};
  const labelStyle = style || 'number';
  const defaultName = labelStyle === 'letter' ? String(c.code || '') + '场' : String(c.code || '') + '号场';
  const base = c.name || defaultName;
  const physical = String(c.physicalLabel || '').trim();
  if (!physical || physical === String(c.code) || physical === base || physical === defaultName) return base;
  return base + '（现场标牌：' + physical + '）';
}

async function enrichReservations(collections, rows) {
  const venueMap = new Map();
  const courtMap = new Map();
  for (const r of rows) {
    if (r.venueId && !venueMap.has(r.venueId)) {
      const res = await collections.venues.where({ _id: r.venueId }).limit(1).get();
      venueMap.set(r.venueId, res.data[0] || null);
    }
    if (r.courtId && !courtMap.has(r.courtId)) {
      const res = await collections.courts.where({ _id: r.courtId }).limit(1).get();
      courtMap.set(r.courtId, res.data[0] || null);
    }
  }
  return rows.map(r => {
    const venue = venueMap.get(r.venueId);
    const court = courtMap.get(r.courtId);
    return Object.assign({}, r, {
      venueName: venue ? venue.name || '' : '',
      courtLabel: court ? courtLabel(court, venue && venue.courtLabelStyle) : ''
    });
  });
}

async function applyReservation(collections, data, openid, now = new Date()) {
  const doc = normalizeApplication(data, now);
  const venue = await slots.findActiveVenue(collections.venues, doc.venueId);
  const court = await slots.findActiveCourt(collections.courts, venue._id, doc.courtId);
  const allowed = slots.dayHours(venue, court, doc.date);
  for (const hour of doc.slotIds.map(slotHour)) {
    if (allowed.indexOf(hour) < 0) fail('SLOT_CLOSED');
    if (slots.isPast(doc.date, hour, now)) fail('SLOT_PAST');
  }
  await slots.ensureVenueSlots(collections, venue, [court], doc.date, now, court._id);
  const requested = new Set(doc.slotIds);
  const existing = await collections.venueReservations.where({
    creatorOpenid: openid, courtId: court._id, date: doc.date, status: 'applied'
  }).limit(MAX_RESERVATIONS).get();
  for (const r of existing.data) {
    if ((r.slotIds || []).some(id => requested.has(id))) fail('ALREADY_APPLIED_SLOT');
  }
  const added = await collections.venueReservations.add({
    data: Object.assign({ creatorOpenid: openid }, doc)
  });
  return { reservation: Object.assign({ _id: added._id }, doc, { creatorOpenid: openid }) };
}

async function confirmReservation(collections, data, openid, now = new Date()) {
  const reservation = await loadReservation(collections.venueReservations, (data || {}).reservationId);
  const venue = await slots.findActiveVenue(collections.venues, reservation.venueId);
  await collections.requireManager(venue, collections, openid);
  const decision = confirmDecision(reservation, now);
  if (decision.converged) return { reservation };
  const reservationId = reservation._id;
  for (const slotId of decision.slotIds) {
    const res = await collections.venueSlots.where({ _id: slotId, status: 'open' })
      .update({ data: { status: 'reserved', reservationId, updatedAt: now } });
    if (!res || !res.stats || !res.stats.updated) {
      await collections.venueSlots.where({ reservationId, status: 'reserved' })
        .update({ data: { status: 'open', reservationId: collections.remove(), updatedAt: now } });
      fail('SLOT_TAKEN');
    }
  }
  const updated = await collections.venueReservations
    .where({ _id: reservationId, status: 'applied' }).update({ data: decision.patch });
  if (!updated || !updated.stats || !updated.stats.updated) {
    await collections.venueSlots.where({ reservationId, status: 'reserved' })
      .update({ data: { status: 'open', reservationId: collections.remove(), updatedAt: now } });
    fail('RESERVATION_NOT_APPLIED');
  }
  return { reservation: await loadReservation(collections.venueReservations, reservationId) };
}

async function rejectReservation(collections, data, openid, now = new Date()) {
  const input = data || {};
  const reason = typeof input.rejectReason === 'string' ? input.rejectReason.trim() : '';
  if (!reason) fail('REJECT_REASON_REQUIRED');
  if (Array.from(reason).length > MAX_REJECT_REASON) fail('BAD_REJECT_REASON');
  const reservation = await loadReservation(collections.venueReservations, input.reservationId);
  const venue = await slots.findActiveVenue(collections.venues, reservation.venueId);
  await collections.requireManager(venue, collections, openid);
  const decision = rejectDecision(reservation, reason, now);
  if (decision.converged) return { reservation };
  const updated = await collections.venueReservations
    .where({ _id: reservation._id, status: 'applied' }).update({ data: decision.patch });
  if (!updated || !updated.stats || !updated.stats.updated) fail('RESERVATION_NOT_APPLIED');
  return { reservation: await loadReservation(collections.venueReservations, reservation._id) };
}

async function listReservations(collections, data, openid, now = new Date()) {
  const input = data || {};
  const caps = await auth.resolveCapabilities(openid, collections.roles);
  const scope = input.scope || 'mine';
  const where = {};
  if (scope === 'mine') {
    where.creatorOpenid = openid;
  } else if (scope === 'venue') {
    if (!caps.isOperator && !caps.isVenueOperator) fail('NOT_VENUE_OPERATOR');
    if (!caps.isOperator) {
      if (!caps.venueIds.length) return { reservations: [], truncated: false, pendingCount: 0 };
      where.venueId = collections.in(caps.venueIds);
    }
  } else if (scope === 'all') {
    auth.requireOperator(openid);
  } else fail('BAD_SCOPE');
  if (input.date) where.date = slots.validateDate(input.date);
  const res = await collections.venueReservations.where(where)
    .orderBy('createdAt', 'desc').limit(MAX_RESERVATIONS).get();
  const rows = [];
  for (const r of res.data) {
    const status = deriveStatus(r, now);
    if (status === 'expired') {
      await collections.venueReservations.where({ _id: r._id, status: 'applied' })
        .update({ data: { status: 'expired' } });
    }
    rows.push(status === r.status ? r : Object.assign({}, r, { status }));
  }
  const reservations = await enrichReservations(collections, rows);
  return {
    reservations,
    truncated: res.data.length >= MAX_RESERVATIONS,
    pendingCount: pendingAppliedCount(res.data, now)
  };
}

async function cancelReservation(collections, data, openid, now = new Date()) {
  const input = data || {};
  const reservation = await loadReservation(collections.venueReservations, input.reservationId);
  const venue = await slots.findActiveVenue(collections.venues, reservation.venueId);
  let isManager = false;
  try {
    await collections.requireManager(venue, collections, openid);
    isManager = true;
  } catch (e) {}
  const decision = cancelDecision(reservation, openid, now, {
    isManager, cancelReason: input.cancelReason
  });
  if (decision.converged) return { reservation };
  const updated = await collections.venueReservations
    .where({ _id: reservation._id, status: reservation.status }).update({ data: decision.patch });
  if (!updated || !updated.stats || !updated.stats.updated) fail('RESERVATION_NOT_APPLIED');
  if (decision.releaseSlots) {
    await collections.venueSlots.where({ reservationId: reservation._id, status: 'reserved' })
      .update({ data: { status: 'open', reservationId: collections.remove(), updatedAt: now } });
    const reasonText = decision.patch.cancelReason ? '，原因：' + decision.patch.cancelReason : '';
    await collections.adminLogs.add({ data: app.logEntry(openid, 'cancelReservation', 'reservation',
      reservation._id, '取消预约：' + venue.name + ' ' + reservation.date + ' '
        + reservation.start + '-' + reservation.end + '（申请人 ' + reservation.creatorOpenid + '）'
        + reasonText, now) });
  }
  return { reservation: await loadReservation(collections.venueReservations, reservation._id) };
}

async function listAdminLogs(collections, data, openid) {
  const caps = await auth.resolveCapabilities(openid, collections.roles);
  if (!caps.isOperator && !caps.isVenueOperator) fail('NOT_VENUE_OPERATOR');
  const input = data || {};
  const where = {};
  if (typeof input.action === 'string' && input.action.trim()) where.action = input.action.trim();
  const limit = Number.isInteger(input.limit) && input.limit > 0 && input.limit <= 100 ? input.limit : 100;
  const res = await collections.adminLogs.where(where).orderBy('createdAt', 'desc').limit(limit).get();
  let logs = res.data;
  if (!caps.isOperator) {
    const ids = Array.from(new Set(logs.filter(l => l.targetType === 'reservation')
      .map(l => l.targetId).filter(Boolean)));
    if (!ids.length) return { logs: [], truncated: false };
    const resRows = await collections.venueReservations.where({ _id: collections.in(ids) })
      .limit(MAX_RESERVATIONS).get();
    const venues = new Map();
    for (const venueId of caps.venueIds) {
      const found = await collections.venues.where({ _id: venueId }).limit(1).get();
      if (found.data[0]) venues.set(venueId, found.data[0]);
    }
    logs = logs.filter(l => {
      if (l.targetType !== 'reservation') return false;
      const row = resRows.data.find(r => r._id === l.targetId);
      if (!row) return false;
      if (caps.venueIds.indexOf(row.venueId) >= 0) return true;
      const venue = venues.get(row.venueId);
      return !!(venue && venue.operatorOpenid === openid);
    });
  }
  return { logs, truncated: res.data.length >= limit };
}

module.exports = {
  MAX_ORGANIZER_NAME, MAX_NOTE, MAX_REJECT_REASON, MAX_CANCEL_REASON,
  fail, parseHours, normalizeApplication, sortSlotIds, isPendingApplied,
  pendingAppliedCount, reservationStart, isReservationPast, deriveStatus,
  confirmDecision, rejectDecision, cancelDecision, courtLabel,
  applyReservation, confirmReservation, rejectReservation, cancelReservation,
  listReservations, listAdminLogs
};
