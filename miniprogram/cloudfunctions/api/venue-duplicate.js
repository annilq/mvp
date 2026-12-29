const GENERIC_SUFFIXES = [
  '篮球场', '篮球馆', '羽毛球场', '羽毛球馆', '足球场', '网球场', '乒乓球馆',
  '体育馆', '体育场', '运动场', '球场', '球馆', '场馆'
];
const DUPLICATE_DISTANCE_M = 100;
const MIN_NAME_SIMILARITY = 0.8;
const EARTH_RADIUS_M = 6371000;
const MAX_SCAN = 1000;

function fail(msg) { throw new Error(msg); }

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

function validCoords(lat, lng) {
  return typeof lat === 'number' && typeof lng === 'number'
    && Number.isFinite(lat) && Number.isFinite(lng)
    && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  const rad = d => d * Math.PI / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

function sameRegion(a, b) {
  return !!a && !!b && a.province === b.province && a.city === b.city && a.district === b.district;
}

function findDuplicates(input, rows) {
  const data = input || {};
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  const region = data.region || {};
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
    if (sameRegion(region, v.region)) similarity = nameSimilarity(name, v.name);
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
  const region = (data || {}).region || {};
  const city = typeof region.city === 'string' ? region.city.trim() : '';
  const district = typeof region.district === 'string' ? region.district.trim() : '';
  if (!city && !district) fail('BAD_REGION');
  const queries = [{ 'region.city': city }];
  if (district && district !== city) queries.push({ 'region.district': district });
  const results = await Promise.all(queries.map(q =>
    collections.venues.where(q).limit(MAX_SCAN).get()));
  const seen = Object.create(null);
  const rows = [];
  let truncated = false;
  for (const res of results) {
    const list = res.data || [];
    if (list.length >= MAX_SCAN) truncated = true;
    for (const row of list) {
      if (seen[row._id]) continue;
      seen[row._id] = true;
      rows.push(row);
    }
  }
  return { rows, truncated };
}

module.exports = {
  GENERIC_SUFFIXES, DUPLICATE_DISTANCE_M, MIN_NAME_SIMILARITY, MAX_SCAN,
  normalizeName, nameSimilarity, haversineMeters, findDuplicates, findDuplicateCandidates
};
