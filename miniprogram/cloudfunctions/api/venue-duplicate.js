const { fail, validCoords, haversineKm, boundingBox } = require('./helpers');
const GENERIC_SUFFIXES = [
  '篮球场', '篮球馆', '羽毛球场', '羽毛球馆', '足球场', '网球场', '乒乓球馆',
  '体育馆', '体育场', '运动场', '球场', '球馆', '场馆'
];
const DUPLICATE_DISTANCE_M = 100;
const DUPLICATE_NAME_RADIUS_M = 3000;
const DUPLICATE_SCAN_RADIUS_KM = 3;
const MIN_NAME_SIMILARITY = 0.8;
const EARTH_RADIUS_M = 6371000;
const MAX_SCAN = 1000;

function normalizeName(raw) {
  let s = String(raw || '').toLowerCase().replace(/[\s·•.,，。()（）\-_]/g, '');
  for (const suffix of GENERIC_SUFFIXES) s = s.split(suffix).join('');
  return s;
}

function bigrams(text) {
  if (text.length === 1) return [text];
  const list = [];
  for (let i = 0; i < text.length - 1; i++) list.push(text.slice(i, i + 2));
  return list;
}

function nameSimilarity(a, b) {
  const x = normalizeName(a);
  const y = normalizeName(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const bx = bigrams(x);
  const by = bigrams(y);
  const counts = Object.create(null);
  bx.forEach(g => { counts[g] = (counts[g] || 0) + 1; });
  let shared = 0;
  by.forEach(g => {
    if (counts[g] > 0) {
      counts[g] -= 1;
      shared += 1;
    }
  });
  return (2 * shared) / (bx.length + by.length);
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  return haversineKm(lat1, lng1, lat2, lng2) * 1000;
}

function findDuplicates(input, rows) {
  const data = input || {};
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  const loc = data.location || {};
  const hasCoords = validCoords(loc.latitude, loc.longitude);
  const duplicates = [];
  for (const v of rows || []) {
    if (!v || v.status === 'disabled') continue;
    const vLoc = v.location || {};
    const hasVenueCoords = validCoords(vLoc.latitude, vLoc.longitude);
    let distanceM = null;
    let similarity = 0;
    if (hasCoords && hasVenueCoords) {
      distanceM = haversineMeters(loc.latitude, loc.longitude, vLoc.latitude, vLoc.longitude);
    }
    const near = distanceM !== null && distanceM <= DUPLICATE_DISTANCE_M;
    if (distanceM !== null && distanceM <= DUPLICATE_NAME_RADIUS_M) {
      similarity = nameSimilarity(name, v.name);
    }
    if (!near && similarity < MIN_NAME_SIMILARITY) continue;
    const hit = {
      _id: v._id,
      name: v.name || '',
      similarity: Math.round(similarity * 100) / 100
    };
    if (distanceM !== null) {
      hit.distanceM = Math.round(distanceM);
      hit.distanceKm = Math.round(distanceM / 100) / 10;
    }
    duplicates.push(hit);
  }
  duplicates.sort((a, b) => {
    const da = a.distanceM === undefined ? Number.MAX_SAFE_INTEGER : a.distanceM;
    const db = b.distanceM === undefined ? Number.MAX_SAFE_INTEGER : b.distanceM;
    return da - db || b.similarity - a.similarity || String(a._id).localeCompare(String(b._id));
  });
  return { duplicates, truncated: (rows || []).length >= MAX_SCAN };
}

async function findDuplicateCandidates(collections, data) {
  const loc = (data || {}).location || {};
  if (!validCoords(loc.latitude, loc.longitude)) fail('BAD_LOCATION');
  const box = boundingBox(collections.commands, loc.latitude, loc.longitude, DUPLICATE_SCAN_RADIUS_KM);
  const res = await collections.venues.where(box).limit(MAX_SCAN).get();
  const list = res.data || [];
  return { rows: list, truncated: list.length >= MAX_SCAN };
}

module.exports = {
  GENERIC_SUFFIXES, DUPLICATE_DISTANCE_M, DUPLICATE_NAME_RADIUS_M, DUPLICATE_SCAN_RADIUS_KM, MIN_NAME_SIMILARITY, MAX_SCAN,
  normalizeName, nameSimilarity, haversineMeters, findDuplicates, findDuplicateCandidates
};
