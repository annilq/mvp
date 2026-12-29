const auth = require('./auth');
const app = require('./operator-application');
const duplicate = require('./venue-duplicate');
const slotDomain = require('./slots');

const DIRECT_FIELDS = ['name', 'openRules', 'closedDates', 'priceHint', 'bookingNote', 'parkingNote', 'region', 'isPaid'];
const PENDING_FIELDS = ['photoIds', 'layoutPhotoId', 'operatorContact', 'contactPhone', 'contactWechat',
  'location',
  'description', 'notices', 'entranceNote'];
const EDITABLE_FIELDS = DIRECT_FIELDS.concat(PENDING_FIELDS);
const MAX_PHOTOS = 5;
const PHOTO_PREFIX = '/avatars/venues/';
const LAYOUT_PREFIX = '/avatars/venue-layout/';
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const PHONE_RE = /^\d{11}$/;

function fail(msg) { throw new Error(msg); }

function has(input, key) {
  return Object.prototype.hasOwnProperty.call(input, key);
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

function isOwnedPhoto(fileID, openid, prefix) {
  return typeof fileID === 'string'
    && fileID.indexOf('cloud://') === 0
    && fileID.indexOf(prefix + openid + '-') > 0
    && /\.[a-zA-Z0-9]+$/.test(fileID);
}

function validatePhotos(value, openid) {
  if (!Array.isArray(value)) fail('BAD_PHOTO');
  if (value.length > MAX_PHOTOS) fail('TOO_MANY_PHOTOS');
  if (!value.length) fail('BAD_PHOTO');
  if (!value.every(f => isOwnedPhoto(f, openid, PHOTO_PREFIX))) fail('BAD_PHOTO');
  return value.slice();
}

function validateLayoutPhoto(value, openid) {
  if (value === undefined || value === null || value === '') return '';
  if (!isOwnedPhoto(value, openid, LAYOUT_PREFIX)) fail('BAD_PHOTO');
  return value;
}

function validateLocation(value) {
  if (!value || typeof value !== 'object') fail('BAD_LOCATION');
  const out = { address: text(value.address, 120, 'BAD_LOCATION') };
  if (value.name !== undefined && value.name !== null && value.name !== '') {
    out.name = optionalText(value.name, 60, 'BAD_LOCATION');
  }
  const lat = value.latitude;
  const lng = value.longitude;
  const hasLat = lat !== undefined && lat !== null && lat !== '';
  const hasLng = lng !== undefined && lng !== null && lng !== '';
  if (hasLat !== hasLng) fail('BAD_LOCATION');
  if (hasLat) {
    if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)
      || lat < -90 || lat > 90 || lng < -180 || lng > 180) fail('BAD_LOCATION');
    out.latitude = lat;
    out.longitude = lng;
  }
  return out;
}

function validateRegion(value) {
  if (!value || typeof value !== 'object') fail('BAD_REGION');
  return {
    province: text(value.province, 40, 'BAD_REGION'),
    city: text(value.city, 40, 'BAD_REGION'),
    district: text(value.district, 40, 'BAD_REGION')
  };
}

function validateOpenRules(value) {
  if (!Array.isArray(value) || !value.length || value.length > 50) fail('BAD_OPEN_RULES');
  return value.map(rule => {
    if (!rule || typeof rule !== 'object' || !Array.isArray(rule.weekdays) || !rule.weekdays.length) {
      fail('BAD_OPEN_RULES');
    }
    const weekdays = Array.from(new Set(rule.weekdays)).sort((a, b) => a - b);
    if (!weekdays.every(d => Number.isInteger(d) && d >= 1 && d <= 7)) fail('BAD_OPEN_RULES');
    if (typeof rule.start !== 'string' || typeof rule.end !== 'string'
      || !TIME_RE.test(rule.start) || !TIME_RE.test(rule.end) || rule.start >= rule.end) {
      fail('BAD_OPEN_RULES');
    }
    return { weekdays, start: rule.start, end: rule.end };
  });
}

function validateClosedDates(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > 100) fail('BAD_DATE');
  return value.map(raw => {
    const m = typeof raw === 'string' && DATE_RE.exec(raw);
    if (!m) fail('BAD_DATE');
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    if (d.getUTCFullYear() !== Number(m[1]) || d.getUTCMonth() + 1 !== Number(m[2])
      || d.getUTCDate() !== Number(m[3])) fail('BAD_DATE');
    return raw;
  });
}

function splitFields(input, status, current = {}, openid = current.operatorOpenid || '') {
  const data = input || {};
  const direct = {};
  const pending = {};
  const pendingRemove = [];
  const remove = [];
  const toPending = status === 'active';
  const assign = (key, value) => {
    if (toPending && PENDING_FIELDS.indexOf(key) >= 0) pending[key] = value;
    else direct[key] = value;
  };

  for (const key of EDITABLE_FIELDS) {
    if (!has(data, key)) continue;
    const raw = data[key];
    switch (key) {
      case 'name': assign(key, text(raw, 40, 'BAD_VENUE_NAME')); break;
      case 'operatorContact': assign(key, text(raw, 20, 'BAD_CONTACT')); break;
      case 'contactPhone':
      case 'contactWechat': {
        const phone = key === 'contactPhone' ? optionalText(raw, 11, 'BAD_PHONE') : undefined;
        const wechat = key === 'contactWechat' ? optionalText(raw, 40, 'BAD_WECHAT_ID') : undefined;
        if (key === 'contactPhone' && phone && !PHONE_RE.test(phone)) fail('BAD_PHONE');
        const effectivePhone = phone !== undefined ? phone : (current.contactPhone || '');
        const effectiveWechat = wechat !== undefined ? wechat : (current.contactWechat || '');
        if (!effectivePhone && !effectiveWechat) fail('BAD_CONTACT');
        assign(key, phone !== undefined ? phone : wechat);
        break;
      }
      case 'photoIds': assign(key, validatePhotos(raw, openid)); break;
      case 'location': assign(key, validateLocation(raw)); break;
      case 'region': assign(key, validateRegion(raw)); break;
      case 'isPaid':
        if (typeof raw !== 'boolean') fail('BAD_IS_PAID');
        assign(key, raw);
        break;
      case 'layoutPhotoId': {
        const layout = validateLayoutPhoto(raw, openid);
        if (layout) assign(key, layout);
        else if (toPending) pendingRemove.push(key);
        else remove.push(key);
        break;
      }
      case 'openRules': assign(key, validateOpenRules(raw)); break;
      case 'closedDates': assign(key, validateClosedDates(raw)); break;
      case 'description': assign(key, optionalText(raw, 500, 'BAD_VENUE_DETAIL')); break;
      case 'notices': assign(key, optionalText(raw, 500, 'BAD_VENUE_DETAIL')); break;
      case 'priceHint': assign(key, optionalText(raw, 60, 'BAD_VENUE_DETAIL')); break;
      case 'bookingNote': assign(key, optionalText(raw, 300, 'BAD_VENUE_DETAIL')); break;
      case 'parkingNote': assign(key, optionalText(raw, 200, 'BAD_VENUE_DETAIL')); break;
      case 'entranceNote': assign(key, text(raw, 200, 'BAD_ENTRANCE_NOTE')); break;
    }
  }
  if (!toPending) remove.push('pendingUpdate');
  return { direct, pending, pendingRemove, remove };
}

function buildFirstCourt(style, options = {}, now = new Date()) {
  const labelStyle = style || 'number';
  if (labelStyle !== 'number' && labelStyle !== 'letter') fail('BAD_COURT_LABEL_STYLE');
  const code = labelStyle === 'letter' ? 'A' : '1';
  const defaultName = labelStyle === 'letter' ? 'A场' : '1号场';
  const name = options && options.firstCourtName ? text(options.firstCourtName, 20, 'BAD_COURT_NAME') : defaultName;
  const physicalLabel = options && options.firstCourtPhysicalLabel
    ? optionalText(options.firstCourtPhysicalLabel, 30, 'BAD_PHYSICAL_LABEL') : '';
  const court = {
    code, name, entranceOrder: 1, courtType: 'full', status: 'active',
    createdAt: now, updatedAt: now
  };
  if (physicalLabel) court.physicalLabel = physicalLabel;
  return court;
}

function buildCreateDoc(input, openid, now = new Date()) {
  const data = input || {};
  const parts = splitFields(data, 'pending', {}, openid);
  const fields = parts.direct;
  if (!has(data, 'name')) fail('BAD_VENUE_NAME');
  if (!has(data, 'operatorContact')) fail('BAD_CONTACT');
  if (!has(data, 'location')) fail('BAD_LOCATION');
  fields.location = validateLocation(data.location);
  if (!has(data, 'openRules')) fail('BAD_OPEN_RULES');
  if (!has(data, 'entranceNote')) fail('BAD_ENTRANCE_NOTE');
  if (!has(data, 'courtLabelStyle') && data.courtLabelStyle !== undefined) fail('BAD_COURT_LABEL_STYLE');
  const labelStyle = data.courtLabelStyle === undefined ? 'number' : data.courtLabelStyle;
  if (labelStyle !== 'number' && labelStyle !== 'letter') fail('BAD_COURT_LABEL_STYLE');
  fields.courtLabelStyle = labelStyle;

  const venue = Object.assign({
    source: 'operator_created', submittedBy: '',
    operatorOpenid: openid, claimStatus: 'claimed', claimedBy: openid, claimedAt: now,
    status: 'pending', createdAt: now, updatedAt: now
  }, fields);
  if (has(data, 'region')) fields.region = validateRegion(data.region);
  if (typeof data.isPaid === 'boolean') venue.isPaid = data.isPaid;

  const court = buildFirstCourt(labelStyle, data, now);
  return { venue, court };
}

function buildUpdateData(input, current, now, removeCommand, openid) {
  const data = input || {};
  if (has(data, 'courtLabelStyle') && data.courtLabelStyle !== current.courtLabelStyle) {
    fail('BAD_COURT_LABEL_STYLE');
  }
  const parts = splitFields(data, current.status, current, openid);
  const patch = Object.assign({}, parts.direct, { updatedAt: now });
  if (current.status === 'active') {
    if (Object.keys(parts.pending).length || parts.pendingRemove.length) {
      const pendingUpdate = Object.assign({}, current.pendingUpdate || {}, parts.pending);
      for (const key of parts.pendingRemove) pendingUpdate[key] = '';
      patch.pendingUpdate = pendingUpdate;
    }
  } else {
    for (const key of parts.remove) patch[key] = removeCommand();
  }
  return patch;
}

function buildReviewDecision(venue, input, now = new Date()) {
  const data = input || {};
  const action = data.action;
  const set = { updatedAt: now };
  const remove = [];

  if (action === 'reject') {
    const reason = optionalText(data.reason === undefined ? data.reviewReason : data.reason, 300, 'REJECT_REASON_REQUIRED');
    if (!reason) fail('REJECT_REASON_REQUIRED');
    set.status = venue.status === 'pending' ? 'disabled' : venue.status;
    set.reviewReason = reason;
    remove.push('pendingUpdate');
    return { set, remove };
  }
  if (action !== 'approve') fail('BAD_REVIEW_ACTION');
  if (venue.status === 'disabled') fail('VENUE_NOT_RESUBMITTABLE');
  set.status = 'active';
  if (venue.status === 'pending' || venue.reviewReason) remove.push('reviewReason');
  for (const [key, value] of Object.entries(venue.pendingUpdate || {})) {
    if (key === 'layoutPhotoId' && value === '') remove.push('layoutPhotoId');
    else set[key] = value;
  }
  remove.push('pendingUpdate');
  return { set, remove };
}

function buildResubmitData(venue, now = new Date()) {
  if (venue.status !== 'disabled') fail('VENUE_NOT_RESUBMITTABLE');
  return {
    set: { status: 'pending', updatedAt: now },
    remove: ['reviewReason', 'pendingUpdate']
  };
}

function buildTransferDecision(venue, input, newRole, now = new Date()) {
  const newOperatorOpenid = typeof (input || {}).newOperatorOpenid === 'string'
    ? input.newOperatorOpenid.trim() : '';
  if (!newOperatorOpenid) fail('BAD_OPERATOR_OPENID');
  if (!newRole || newRole.role !== 'venue_operator') fail('ROLE_NOT_FOUND');
  if (newRole.status !== 'active') fail('VENUE_OPERATOR_NOT_ACTIVE');
  if (newOperatorOpenid === venue.operatorOpenid) return { set: {}, remove: [], changed: false };
  return { set: { operatorOpenid: newOperatorOpenid, updatedAt: now }, remove: [], changed: true };
}

function buildStatusDecision(venue, input, now = new Date()) {
  const status = (input || {}).status;
  if (status !== 'active' && status !== 'disabled') fail('BAD_VENUE_STATUS');
  const remove = status === 'disabled' ? ['pendingUpdate'] : [];
  return { set: { status, updatedAt: now }, remove };
}

function buildSubmissionDoc(input, openid, now = new Date()) {
  const data = input || {};
  const name = text(data.name, 40, 'BAD_VENUE_NAME');
  if (!Array.isArray(data.photoIds) || data.photoIds.length !== 1) fail('BAD_PHOTO');
  const photoIds = validatePhotos(data.photoIds, openid);
  const location = validateLocation(data.location);
  const region = validateRegion(data.region);
  if (typeof data.isPaid !== 'boolean') fail('BAD_IS_PAID');
  const doc = {
    name, photoIds, location, region, isPaid: data.isPaid,
    source: 'user_submitted', submittedBy: openid, claimStatus: 'unclaimed',
    status: 'pending', createdAt: now, updatedAt: now
  };
  if (data.note !== undefined && data.note !== null && data.note !== '') {
    doc.note = optionalText(data.note, 500, 'BAD_VENUE_DETAIL');
  }
  return doc;
}

function duplicateError(result) {
  const err = new Error('DUPLICATE_VENUE');
  err.duplicates = result.duplicates;
  err.truncated = !!result.truncated;
  return err;
}

function claimWhere(venueId) {
  return { _id: venueId, status: 'active', isPaid: true, claimStatus: 'unclaimed' };
}

function claimDecision(venue, role, openid) {
  if (!role || role.role !== 'venue_operator' || role.status !== 'active' || role.openid !== openid) {
    return { claimable: false, error: 'NOT_VENUE_OPERATOR' };
  }
  if (!venue || venue.status !== 'active' || venue.isPaid !== true || venue.claimStatus !== 'unclaimed') {
    return { claimable: false, error: 'VENUE_NOT_CLAIMABLE' };
  }
  return { claimable: true, error: '' };
}

async function claimVenue(collections, data, openid, now = new Date()) {
  const roleRes = await collections.roles.where({ openid, role: 'venue_operator', status: 'active' }).limit(1).get();
  const role = roleRes.data[0] || null;
  if (!role) fail('NOT_VENUE_OPERATOR');
  const venueId = (data || {}).venueId;
  if (typeof venueId !== 'string' || !venueId) fail('VENUE_NOT_CLAIMABLE');
  const current = (await collections.venues.where({ _id: venueId }).limit(1).get()).data[0] || null;
  const decision = claimDecision(current, role, openid);
  if (!decision.claimable) fail(decision.error);
  const res = await collections.venues.where(claimWhere(venueId)).update({
    data: { claimStatus: 'claimed', claimedBy: openid, operatorOpenid: openid, claimedAt: now }
  });
  if (!res || !res.stats || !res.stats.updated) fail('VENUE_NOT_CLAIMABLE');
  const venueIds = Array.from(new Set((Array.isArray(role.venueIds) ? role.venueIds : []).concat([venueId])));
  await collections.roles.where({ _id: role._id, status: 'active' }).update({
    data: { venueIds, updatedAt: now }
  });
  return { venue: await findById(collections.venues, venueId) };
}

async function checkVenueDuplicate(collections, data) {
  const input = data || {};
  text(input.name, 40, 'BAD_VENUE_NAME');
  validateLocation(input.location);
  validateRegion(input.region);
  const found = await duplicate.findDuplicateCandidates(collections, input);
  const result = duplicate.findDuplicates(input, found.rows);
  result.truncated = result.truncated || found.truncated;
  return result;
}

async function submitVenue(collections, data, openid, now = new Date()) {
  const doc = buildSubmissionDoc(data, openid, now);
  const found = await duplicate.findDuplicateCandidates(collections, doc);
  const result = duplicate.findDuplicates(doc, found.rows);
  result.truncated = result.truncated || found.truncated;
  if (result.duplicates.length) throw duplicateError(result);
  const added = await collections.venues.add({ data: doc });
  return { venueId: added._id, truncated: result.truncated };
}

function publicVenue(venue) {
  const out = Object.assign({}, venue);
  delete out.pendingUpdate;
  delete out.reviewReason;
  return out;
}

const EARTH_RADIUS_KM = 6371;
const DEFAULT_NEARBY_RADIUS_KM = 5;

function haversineKm(lat1, lng1, lat2, lng2) {
  const rad = d => d * Math.PI / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

function validCoords(lat, lng) {
  return typeof lat === 'number' && typeof lng === 'number'
    && Number.isFinite(lat) && Number.isFinite(lng)
    && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

function buildNearbyResult(rows, input) {
  const data = input || {};
  const lat = data.latitude;
  const lng = data.longitude;
  if (!validCoords(lat, lng)) fail('BAD_LOCATION');
  const radius = data.radius === undefined || data.radius === null || data.radius === ''
    ? DEFAULT_NEARBY_RADIUS_KM : Number(data.radius);
  if (!Number.isFinite(radius) || radius <= 0 || radius > 100) fail('BAD_LOCATION');
  const venues = (rows || []).filter(v => v && v.status === 'active' && v.location
    && validCoords(v.location.latitude, v.location.longitude))
    .map(v => ({ venue: publicVenue(v), distanceKm: haversineKm(lat, lng, v.location.latitude, v.location.longitude) }))
    .filter(x => x.distanceKm <= radius)
    .sort((a, b) => a.distanceKm - b.distanceKm || String(a.venue._id).localeCompare(String(b.venue._id)))
    .map(x => Object.assign({ distanceKm: Math.round(x.distanceKm * 100) / 100 }, x.venue));
  return { venues, radius, truncated: (rows || []).length >= 1000 };
}

function buildAllResult(rows, input) {
  const data = input || {};
  const filters = ['province', 'city', 'district']
    .filter(k => typeof data[k] === 'string' && data[k].trim())
    .map(k => [k, data[k].trim()]);
  const venues = (rows || []).filter(v => v && v.status === 'active' && filters.every(([k, val]) =>
    v.region && v.region[k] === val)).map(publicVenue);
  return { venues, truncated: (rows || []).length >= 1000 };
}

async function listNearbyVenues(collections, data) {
  const res = await collections.venues.where({ status: 'active' }).limit(1000).get();
  return buildNearbyResult(res.data, data);
}

async function listAllVenues(collections, data) {
  const input = data || {};
  const where = { status: 'active' };
  for (const key of ['province', 'city', 'district']) {
    if (typeof input[key] === 'string' && input[key].trim()) where['region.' + key] = input[key].trim();
  }
  const res = await collections.venues.where(where).limit(1000).get();
  return buildAllResult(res.data, input);
}

async function findById(col, id) {
  if (typeof id !== 'string' || !id) fail('VENUE_NOT_FOUND');
  const res = await col.where({ _id: id }).limit(1).get();
  const doc = res.data[0];
  if (!doc) fail('VENUE_NOT_FOUND');
  return doc;
}

async function requireManager(venue, collections, openid) {
  const caps = await auth.resolveCapabilities(openid, collections.roles);
  if (caps.isOperator || venue.operatorOpenid === openid || caps.venueIds.indexOf(venue._id) >= 0) return caps;
  fail('NOT_VENUE_OPERATOR');
}

async function createVenue(collections, data, openid, now = new Date()) {
  const caps = await auth.resolveCapabilities(openid, collections.roles);
  if (!caps.isOperator && !caps.isVenueOperator) fail('NOT_VENUE_OPERATOR');
  const { venue, court } = buildCreateDoc(data, openid, now);
  const added = await collections.venues.add({ data: venue });
  const courtAdded = await collections.courts.add({ data: Object.assign({ venueId: added._id }, court) });
  if (!caps.isOperator) {
    const res = await collections.roles.where({ openid, role: 'venue_operator', status: 'active' }).limit(1).get();
    const role = res.data[0];
    if (role) {
      const venueIds = Array.from(new Set((Array.isArray(role.venueIds) ? role.venueIds : []).concat([added._id])));
      await collections.roles.doc(role._id).update({ data: { venueIds, updatedAt: now } });
    }
  }
  await collections.adminLogs.add({ data: app.logEntry(openid, 'createVenue', 'venue', added._id,
    '创建场馆：' + venue.name + '，首场地 ' + court.name, now) });
  return {
    venue: Object.assign({ _id: added._id }, venue),
    court: Object.assign({ _id: courtAdded._id, venueId: added._id }, court)
  };
}

async function updateVenue(collections, data, openid, now = new Date()) {
  const current = await findById(collections.venues, data.venueId);
  await requireManager(current, collections, openid);
  const patch = buildUpdateData(data, current, now, collections.remove, openid);
  await collections.venues.where({ _id: current._id }).update({ data: patch });
  return { venue: await findById(collections.venues, current._id) };
}

async function reviewVenue(collections, data, openid, now = new Date()) {
  auth.requireOperator(openid);
  const current = await findById(collections.venues, data.venueId);
  const fields = data && data.fields;
  const parts = fields && typeof fields === 'object'
    ? splitFields(fields, current.status, current, openid) : null;
  if (parts && has(fields, 'courtLabelStyle') && fields.courtLabelStyle !== current.courtLabelStyle) {
    fail('BAD_COURT_LABEL_STYLE');
  }
  const decision = buildReviewDecision(current, data, now);
  if (parts && Object.keys(parts.pending).length) Object.assign(decision.set, parts.pending);
  const patch = Object.assign({}, parts ? parts.direct : {}, decision.set);
  for (const key of decision.remove) patch[key] = collections.remove();
  await collections.venues.where({ _id: current._id }).update({ data: patch });
  await collections.adminLogs.add({ data: app.logEntry(openid, 'reviewVenue', 'venue', current._id,
    (data.action === 'reject' ? '审核拒绝场馆：' : '审核通过场馆：') + current.name, now) });
  return { venue: await findById(collections.venues, current._id) };
}

async function resubmitVenue(collections, data, openid, now = new Date()) {
  const current = await findById(collections.venues, data.venueId);
  await requireManager(current, collections, openid);
  const decision = buildResubmitData(current, now);
  const patch = Object.assign({}, decision.set);
  for (const key of decision.remove) patch[key] = collections.remove();
  await collections.venues.where({ _id: current._id }).update({ data: patch });
  return { venue: await findById(collections.venues, current._id) };
}

async function transferVenueOwner(collections, data, openid, now = new Date()) {
  auth.requireOperator(openid);
  const current = await findById(collections.venues, data.venueId);
  const newOperatorOpenid = typeof (data || {}).newOperatorOpenid === 'string'
    ? data.newOperatorOpenid.trim() : '';
  if (!newOperatorOpenid) fail('BAD_OPERATOR_OPENID');
  const roleRes = await collections.roles.where({ openid: newOperatorOpenid, role: 'venue_operator' }).limit(1).get();
  const newRole = roleRes.data[0] || null;
  const decision = buildTransferDecision(current, data, newRole, now);
  if (!decision.changed) return { venue: current };
  const oldOpenid = current.operatorOpenid;
  await collections.venues.where({ _id: current._id }).update({ data: decision.set });
  if (oldOpenid) {
    const oldRes = await collections.roles.where({ openid: oldOpenid, role: 'venue_operator' }).limit(1).get();
    const oldRole = oldRes.data[0];
    if (oldRole) {
      const venueIds = (Array.isArray(oldRole.venueIds) ? oldRole.venueIds : []).filter(id => id !== current._id);
      await collections.roles.doc(oldRole._id).update({ data: { venueIds, updatedAt: now } });
    }
  }
  const newVenueIds = Array.from(new Set((Array.isArray(newRole.venueIds) ? newRole.venueIds : [])
    .concat([current._id])));
  await collections.roles.doc(newRole._id).update({ data: { venueIds: newVenueIds, updatedAt: now } });
  await collections.adminLogs.add({ data: app.logEntry(openid, 'transferVenueOwner', 'venue', current._id,
    '转交场馆负责人：' + (oldOpenid || '无') + ' -> ' + newOperatorOpenid, now) });
  return { venue: await findById(collections.venues, current._id) };
}

async function setVenueStatus(collections, data, openid, now = new Date()) {
  auth.requireOperator(openid);
  const current = await findById(collections.venues, data.venueId);
  const decision = buildStatusDecision(current, data, now);
  const patch = Object.assign({}, decision.set);
  for (const key of decision.remove) patch[key] = collections.remove();
  await collections.venues.where({ _id: current._id }).update({ data: patch });
  await collections.adminLogs.add({ data: app.logEntry(openid, 'setVenueStatus', 'venue', current._id,
    (decision.set.status === 'disabled' ? '暂时下架场馆：' : '恢复上线场馆：') + current.name, now) });
  return { venue: await findById(collections.venues, current._id) };
}

async function listVenues(collections, data, openid) {
  if ((data || {}).review) {
    const caps = await auth.resolveCapabilities(openid, collections.roles);
    if (!caps.isOperator && !caps.isVenueOperator) fail('NOT_OPERATOR');
    const res = await collections.venues.orderBy('createdAt', 'desc').limit(1000).get();
    const venues = caps.isOperator ? res.data : res.data.filter(v =>
      v.operatorOpenid === openid || caps.venueIds.indexOf(v._id) >= 0);
    return { venues, truncated: res.data.length >= 1000 };
  }
  const res = await collections.venues.where({ status: 'active' }).limit(1000).get();
  return { venues: res.data.map(publicVenue), truncated: res.data.length >= 1000 };
}

function todayDate(now = new Date()) {
  const pad = n => String(n).padStart(2, '0');
  return now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
}

async function getVenueDetail(collections, data, openid, now = new Date()) {
  const input = data || {};
  const venueId = input.venueId;
  const res = await collections.venues.where({ _id: venueId, status: 'active' }).limit(1).get();
  if (!res.data[0]) fail('VENUE_NOT_FOUND');
  const venue = res.data[0];
  const courtsRes = await collections.courts.where({ venueId, status: 'active' }).limit(1000).get();
  const courts = slotDomain.sortCourts(courtsRes.data);
  const date = input.date ? slotDomain.validateDate(input.date) : todayDate(now);
  const ensured = await slotDomain.ensureVenueSlots(collections, venue, courts, date, now);
  const myHours = await slotDomain.loadMyHours(collections, venue._id, date, '', openid);
  const grid = slotDomain.buildSlotGrid(venue, courts, date, ensured.rows, myHours, now,
    { truncated: ensured.truncated });
  return { venue: publicVenue(venue), courts, slots: grid.slots, truncated: grid.truncated };
}

module.exports = {
  DIRECT_FIELDS, PENDING_FIELDS, splitFields, buildCreateDoc, buildFirstCourt,
  buildUpdateData, buildReviewDecision, buildResubmitData, buildTransferDecision, buildStatusDecision,
  publicVenue,
  validatePhotos, validateLayoutPhoto, validateLocation, validateOpenRules, validateClosedDates,
  createVenue, updateVenue, reviewVenue, resubmitVenue, transferVenueOwner, setVenueStatus,
  listVenues, getVenueDetail,
  requireManager,
  validateRegion, haversineKm, buildNearbyResult, buildAllResult,
  listNearbyVenues, listAllVenues,
  checkVenueDuplicate, submitVenue,
  claimDecision, claimWhere, claimVenue
};
