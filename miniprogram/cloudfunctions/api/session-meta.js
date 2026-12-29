const cloud = require('wx-server-sdk');
const _ = cloud.database().command;
const TIME_MAX = 16;
const LOCATION_MAX = 40;
const DETAILS_KEYS = ['time', 'location'];
const TIME_RE = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/;
const ASSIGN_MODES = ['captain', 'self'];
const TEAM_SIZE_MIN = 2;
const TEAM_SIZE_MAX = 6;

function fail(msg) { throw new Error(msg); }

function isValidTime(raw) {
  if (raw.length !== TIME_MAX) return false;
  const m = TIME_RE.exec(raw);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const h = Number(m[4]), mi = Number(m[5]);
  if (mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59) return false;
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return d <= days[mo - 1];
}

function buildDetailsPatch(input, current) {
  const patch = {};
  for (const key of DETAILS_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(input, key)) continue;
    if (key === 'location' && typeof input.venueId === 'string' && input.venueId.trim()) continue;
    const raw = input[key];
    if (raw != null && typeof raw !== 'string') fail(key === 'time' ? 'BAD_TIME' : 'BAD_LOCATION');
    const text = typeof raw === 'string' ? raw.trim() : '';
    if (!text) {
      if (current[key]) patch[key] = _.remove();
      continue;
    }
    if (key === 'time') {
      if (!isValidTime(text)) fail('BAD_TIME');
    } else if (Array.from(text).length > LOCATION_MAX) {
      fail('BAD_LOCATION');
    }
    if (text !== (current[key] || '')) patch[key] = text;
  }
  return patch;
}

function buildVenuePatch(input, current, venue) {
  const hasVenue = Object.prototype.hasOwnProperty.call(input, 'venueId');
  const rawVenue = hasVenue ? input.venueId : '';
  const venueId = rawVenue == null ? '' : String(rawVenue).trim();
  const patch = {};
  if (venueId) {
    if (!venue || venue.status !== 'active') fail('VENUE_NOT_FOUND');
    const name = typeof venue.name === 'string' ? venue.name.trim() : '';
    const chars = Array.from(name);
    if (!chars.length) fail('VENUE_NOT_FOUND');
    const location = chars.length <= LOCATION_MAX ? name : chars.slice(0, LOCATION_MAX).join('');
    if (venueId !== (current.venueId || '')) patch.venueId = venueId;
    if (location !== (current.location || '')) patch.location = location;
    return patch;
  }
  if (current.venueId && (hasVenue || Object.prototype.hasOwnProperty.call(input, 'location'))) {
    patch.venueId = _.remove();
  }
  return patch;
}

function sessionDetailsView(session) {
  return { time: session.time || '', location: session.location || '', venueId: session.venueId || '' };
}

function isSetupLocked(session) {
  return Object.keys(session.teams || {}).length > 0
    || Object.keys(session.captains || {}).length > 0
    || (session.matchIds || []).length > 0;
}

function evaluateSetupEdit(input, current) {
  const locked = isSetupLocked(current);
  const patch = {};
  const hasOwn = k => Object.prototype.hasOwnProperty.call(input, k);
  if (hasOwn('assignMode')) {
    if (ASSIGN_MODES.indexOf(input.assignMode) < 0) fail('BAD_ASSIGN_MODE');
    if (input.assignMode !== current.assignMode) patch.assignMode = input.assignMode;
  }
  if (hasOwn('teamSize')) {
    const n = Number(input.teamSize);
    if (!Number.isInteger(n) || n < TEAM_SIZE_MIN || n > TEAM_SIZE_MAX) fail('BAD_TEAM_SIZE');
    if (n !== Number(current.teamSize)) patch.teamSize = n;
  }
  if (locked && Object.keys(patch).length) fail('SETUP_LOCKED');
  return { patch, locked };
}

module.exports = { buildDetailsPatch, buildVenuePatch, sessionDetailsView, evaluateSetupEdit, isSetupLocked };
