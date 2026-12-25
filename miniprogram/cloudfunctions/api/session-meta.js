const cloud = require('wx-server-sdk');
const _ = cloud.database().command;
const TIME_MAX = 16;
const LOCATION_MAX = 40;
const DETAILS_KEYS = ['time', 'location'];
const TIME_RE = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/;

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

function sessionDetailsView(session) {
  return { time: session.time || '', location: session.location || '' };
}

module.exports = { buildDetailsPatch, sessionDetailsView };
