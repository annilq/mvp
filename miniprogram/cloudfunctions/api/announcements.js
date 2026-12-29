const auth = require('./auth');

const TITLE_MAX = 40;
const CONTENT_MAX = 1000;
const BANNER_LIMIT = 3;
const LIST_LIMIT = 50;
const STATUSES = ['draft', 'published', 'offline'];

function fail(msg) { throw new Error(msg); }

function text(value, max) {
  if (typeof value !== 'string') fail('BAD_ANNOUNCEMENT');
  const s = value.trim();
  if (!s || Array.from(s).length > max) fail('BAD_ANNOUNCEMENT');
  return s;
}

function status(value) {
  if (STATUSES.indexOf(value) < 0) fail('BAD_ANNOUNCEMENT');
  return value;
}

function pinned(value) {
  if (typeof value !== 'boolean') fail('BAD_ANNOUNCEMENT');
  return value;
}

function timeOf(value) {
  if (!value) return 0;
  const raw = typeof value === 'object' && value.$date ? value.$date : value;
  const t = new Date(raw).getTime();
  return Number.isFinite(t) ? t : 0;
}

function buildCreate(input, now = new Date()) {
  const data = input || {};
  const st = data.status === undefined ? 'draft' : status(data.status);
  const doc = {
    title: text(data.title, TITLE_MAX),
    content: text(data.content, CONTENT_MAX),
    pinned: data.pinned === undefined ? false : pinned(data.pinned),
    status: st,
    createdBy: data.createdBy || '',
    createdAt: now,
    updatedAt: now
  };
  if (st === 'published') doc.publishedAt = now;
  return doc;
}

function buildUpdate(input, current, now = new Date()) {
  const data = input || {};
  const has = k => Object.prototype.hasOwnProperty.call(data, k);
  const patch = {};
  if (has('title')) patch.title = text(data.title, TITLE_MAX);
  if (has('content')) patch.content = text(data.content, CONTENT_MAX);
  if (has('pinned')) patch.pinned = pinned(data.pinned);
  if (has('status')) patch.status = status(data.status);
  if (!Object.keys(patch).length) fail('BAD_ANNOUNCEMENT');
  patch.updatedAt = now;
  if (patch.status === 'published' && !current.publishedAt) patch.publishedAt = now;
  return patch;
}

function buildStatusPatch(input, current, now = new Date()) {
  const st = status((input || {}).status);
  const patch = { status: st, updatedAt: now };
  if (st === 'published' && !current.publishedAt) patch.publishedAt = now;
  return patch;
}

function bannerFrom(docs, limit = BANNER_LIMIT) {
  return (docs || [])
    .filter(d => d && d.status === 'published')
    .sort((a, b) => timeOf(b.publishedAt) - timeOf(a.publishedAt)
      || String(b._id || '').localeCompare(String(a._id || '')))
    .slice(0, limit)
    .map(d => ({ _id: d._id, title: d.title }));
}

function sortList(docs) {
  return (docs || []).slice().sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)
    || timeOf(b.publishedAt || b.createdAt) - timeOf(a.publishedAt || a.createdAt)
    || String(b._id || '').localeCompare(String(a._id || '')));
}

function listFrom(docs, limit = LIST_LIMIT) {
  const n = Math.floor(Number(limit));
  const cap = Number.isFinite(n) && n > 0 ? Math.min(n, LIST_LIMIT) : LIST_LIMIT;
  const sorted = sortList(docs);
  return { announcements: sorted.slice(0, cap), truncated: sorted.length > cap };
}

async function getBanner(col) {
  const res = await col.where({ status: 'published' }).limit(1000).get();
  return { banners: bannerFrom(res.data) };
}

async function list(col, data, openid) {
  const all = (data || {}).status === 'all';
  if (all) auth.requireOperator(openid);
  const query = all ? col.limit(1000) : col.where({ status: 'published' }).limit(1000);
  const res = await query.get();
  return listFrom(res.data, (data || {}).limit);
}

async function findById(col, id) {
  if (typeof id !== 'string' || !id) fail('ANNOUNCEMENT_NOT_FOUND');
  const res = await col.where({ _id: id }).limit(1).get();
  const doc = res.data[0];
  if (!doc) fail('ANNOUNCEMENT_NOT_FOUND');
  return doc;
}

async function create(col, data, openid, now = new Date()) {
  auth.requireOperator(openid);
  const doc = Object.assign(buildCreate(data, now), { createdBy: openid });
  const added = await col.add({ data: doc });
  return { announcementId: added._id };
}

async function update(col, data, openid, now = new Date()) {
  auth.requireOperator(openid);
  const current = await findById(col, data.announcementId);
  const patch = buildUpdate(data, current, now);
  await col.where({ _id: current._id }).update({ data: patch });
  return { announcement: Object.assign({}, current, patch) };
}

async function setStatus(col, data, openid, now = new Date()) {
  auth.requireOperator(openid);
  const current = await findById(col, data.announcementId);
  const patch = buildStatusPatch(data, current, now);
  await col.where({ _id: current._id }).update({ data: patch });
  return { announcement: Object.assign({}, current, patch) };
}

module.exports = {
  buildCreate, buildUpdate, buildStatusPatch, bannerFrom, sortList, listFrom,
  getBanner, list, create, update, setStatus
};
