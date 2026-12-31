const EARTH_RADIUS_KM = 6371;

function fail(msg) { throw new Error(msg); }

function pad2(n) { return String(n).padStart(2, '0'); }

function text(value, max, code) {
  if (max === undefined) return typeof value === 'string' ? value.trim() : '';
  if (typeof value !== 'string') fail(code);
  const s = value.trim();
  if (!s || Array.from(s).length > max) fail(code);
  return s;
}

function optionalText(value, max, code) {
  if (value === undefined || value === null || value === '') return '';
  return text(value, max, code);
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

function sortByEntranceOrder(courts) {
  return (courts || []).slice().sort((a, b) =>
    ((a && Number(a.entranceOrder)) || 0) - ((b && Number(b.entranceOrder)) || 0)
    || String((a && a._id) || '').localeCompare(String((b && b._id) || '')));
}

function validCoords(lat, lng) {
  return typeof lat === 'number' && typeof lng === 'number'
    && Number.isFinite(lat) && Number.isFinite(lng)
    && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const rad = d => d * Math.PI / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

function boundingBox(commands, lat, lng, radiusKm) {
  const latDelta = radiusKm / 111.195;
  const cosLat = Math.max(0.01, Math.cos(lat * Math.PI / 180));
  const lngDelta = radiusKm / (111.195 * cosLat);
  const where = {
    'location.latitude': commands.range(Math.max(-90, lat - latDelta), Math.min(90, lat + latDelta))
  };
  if (lng - lngDelta >= -180 && lng + lngDelta <= 180) {
    where['location.longitude'] = commands.range(lng - lngDelta, lng + lngDelta);
  }
  return where;
}

async function requireVenueManager(collections, venue, openid) {
  const auth = require('./auth');
  const caps = await auth.resolveCapabilities(openid, collections.roles);
  if (caps.isOperator || venue.operatorOpenid === openid || caps.venueIds.indexOf(venue._id) >= 0) return caps;
  fail('NOT_VENUE_OPERATOR');
}

module.exports = {
  fail, pad2, text, optionalText, defaultCourtName, formatCourtLabel,
  sortByEntranceOrder, validCoords, haversineKm, boundingBox, requireVenueManager
};
