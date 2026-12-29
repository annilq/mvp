import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import Module from 'node:module';

const require = createRequire(import.meta.url);
const ann = require('../miniprogram/cloudfunctions/api/announcements.js');

const OPERATOR = 'oviRfxixLa2JBTtS1R9NveiM9I0A';
const PLAYER = 'player-openid-1';

const t = ms => new Date('2026-12-20T00:00:00Z').getTime() + ms * 60000;
const created = ann.buildCreate({ title: ' 测试公告 ', content: ' 第一行\n第二行 ', status: 'published' }, new Date(t(1)));
assert.equal(created.title, '测试公告');
assert.equal(created.content, '第一行\n第二行');
assert.equal(created.pinned, false);
assert.equal(created.status, 'published');
assert.equal(created.publishedAt.getTime(), t(1));
assert.equal(created.createdBy, '');

const draft = ann.buildCreate({ title: '草稿', content: '内容' }, new Date(t(2)));
assert.equal(draft.status, 'draft');
assert.equal('publishedAt' in draft, false);
assert.equal(ann.buildCreate({ title: '字'.repeat(40), content: '文'.repeat(1000) }).title.length, 40);

assert.throws(() => ann.buildCreate({ title: '', content: '内容' }), /^Error: BAD_ANNOUNCEMENT$/);
assert.throws(() => ann.buildCreate({ title: '字'.repeat(41), content: '内容' }), /^Error: BAD_ANNOUNCEMENT$/);
assert.throws(() => ann.buildCreate({ title: '标题', content: '文'.repeat(1001) }), /^Error: BAD_ANNOUNCEMENT$/);
assert.throws(() => ann.buildCreate({ title: '标题', content: '内容', status: 'deleted' }), /^Error: BAD_ANNOUNCEMENT$/);
assert.throws(() => ann.buildCreate({ title: '标题', content: '内容', pinned: 'yes' }), /^Error: BAD_ANNOUNCEMENT$/);

const firstPublish = ann.buildStatusPatch({ status: 'published' }, draft, new Date(t(3)));
assert.equal(firstPublish.status, 'published');
assert.equal(firstPublish.publishedAt.getTime(), t(3));
const republish = ann.buildStatusPatch({ status: 'published' }, { publishedAt: new Date(t(1)) }, new Date(t(4)));
assert.equal('publishedAt' in republish, false);
assert.equal(ann.buildStatusPatch({ status: 'offline' }, draft).status, 'offline');
assert.throws(() => ann.buildStatusPatch({ status: 'bogus' }, draft), /^Error: BAD_ANNOUNCEMENT$/);

const update = ann.buildUpdate({ title: '新标题', pinned: true }, draft, new Date(t(5)));
assert.deepEqual(update, { title: '新标题', pinned: true, updatedAt: new Date(t(5)) });
assert.throws(() => ann.buildUpdate({}, draft), /^Error: BAD_ANNOUNCEMENT$/);
assert.throws(() => ann.buildUpdate({ content: '文'.repeat(1001) }, draft), /^Error: BAD_ANNOUNCEMENT$/);
assert.equal(ann.buildUpdate({ status: 'published' }, draft, new Date(t(6))).publishedAt.getTime(), t(6));

const docs = [
  { _id: 'a', title: '第一条', status: 'published', publishedAt: new Date(t(1)) },
  { _id: 'b', title: '第二条', status: 'published', publishedAt: new Date(t(2)) },
  { _id: 'c', title: '第三条', status: 'published', publishedAt: new Date(t(3)) },
  { _id: 'd', title: '第四条', status: 'published', publishedAt: new Date(t(4)) },
  { _id: 'e', title: '草稿', status: 'draft', publishedAt: new Date(t(5)) },
  { _id: 'f', title: '已下架', status: 'offline', publishedAt: new Date(t(6)) }
];
assert.deepEqual(ann.bannerFrom(docs), [
  { _id: 'd', title: '第四条' },
  { _id: 'c', title: '第三条' },
  { _id: 'b', title: '第二条' }
]);
assert.deepEqual(ann.bannerFrom([
  { _id: 'x', title: 'X', status: 'published', publishedAt: { $date: t(9) } },
  { _id: 'y', title: 'Y', status: 'published', publishedAt: { $date: t(10) } }
]), [{ _id: 'y', title: 'Y' }, { _id: 'x', title: 'X' }]);
assert.deepEqual(ann.bannerFrom([{ _id: 'e', title: '草稿', status: 'draft' }]), []);

const pinnedDocs = [
  { _id: 'a', title: 'A', status: 'published', pinned: false, publishedAt: new Date(t(4)) },
  { _id: 'b', title: 'B', status: 'published', pinned: true, publishedAt: new Date(t(1)) },
  { _id: 'c', title: 'C', status: 'published', pinned: true, publishedAt: new Date(t(3)) }
];
assert.deepEqual(ann.listFrom(pinnedDocs, 50).announcements.map(d => d._id), ['c', 'b', 'a']);
const many = Array.from({ length: 53 }, (_, i) => ({
  _id: 'a' + i, title: '公告' + i, status: 'published', pinned: false, publishedAt: new Date(t(i))
}));
const capped = ann.listFrom(many);
assert.equal(capped.announcements.length, 50);
assert.equal(capped.truncated, true);
assert.equal(ann.listFrom(many.slice(0, 3)).truncated, false);
assert.equal(ann.listFrom(many, 200).announcements.length, 50);

const store = [];
let seq = 1;
let currentOpenid = OPERATOR;
const cloudMock = {
  DYNAMIC_CURRENT_ENV: 'env',
  init() {},
  database() {
    const command = { remove: () => ({ $unset: '' }) };
    const makeQuery = (name, where = {}, limit = 1000) => ({
      where(q) { return makeQuery(name, Object.assign({}, where, q), limit); },
      limit(n) { return makeQuery(name, where, n); },
      orderBy() { return makeQuery(name, where, limit); },
      async get() {
        return { data: store.filter(d => d._col === name
          && Object.keys(where).every(k => d[k] === where[k])).slice(0, limit) };
      },
      async update({ data }) {
        const matched = store.filter(d => d._col === name
          && Object.keys(where).every(k => d[k] === where[k]));
        matched.forEach(d => Object.assign(d, data));
        return { stats: { updated: matched.length } };
      }
    });
    return {
      command,
      createCollection: async () => {},
      collection: name => Object.assign(makeQuery(name), {
        add({ data }) {
          const doc = Object.assign({ _id: 'ann-' + seq++, _col: name }, data);
          store.push(doc);
          return { _id: doc._id };
        }
      })
    };
  },
  getWXContext: () => ({ OPENID: currentOpenid })
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return cloudMock;
  return originalLoad.apply(this, arguments);
};
const api = require('../miniprogram/cloudfunctions/api/index.js');
Module._load = originalLoad;

const invoke = async (action, data = {}, openid = OPERATOR) => {
  currentOpenid = openid;
  return api.main({ action, data });
};

currentOpenid = PLAYER;
assert.deepEqual(await invoke('createAnnouncement', { title: 'X', content: 'Y' }, PLAYER),
  { ok: false, error: 'NOT_OPERATOR' });
assert.deepEqual(await invoke('listAnnouncements', { status: 'all' }, PLAYER),
  { ok: false, error: 'NOT_OPERATOR' });
assert.deepEqual(await invoke('updateAnnouncement', { announcementId: 'ann-1', title: 'X' }, PLAYER),
  { ok: false, error: 'NOT_OPERATOR' });
assert.deepEqual(await invoke('setAnnouncementStatus', { announcementId: 'ann-1', status: 'published' }, PLAYER),
  { ok: false, error: 'NOT_OPERATOR' });

let r = await invoke('createAnnouncement', { title: '草稿', content: '内容', pinned: false, status: 'draft' });
assert.equal(r.ok, true);
assert.equal(r.announcementId, 'ann-1');

const ids = [];
for (let i = 1; i <= 4; i++) {
  r = await invoke('createAnnouncement', { title: '公告' + i, content: '正文' + i, pinned: i === 1, status: 'published' });
  assert.equal(r.ok, true);
  ids.push(r.announcementId);
}
const banner = await invoke('getAnnouncementBanner', {}, PLAYER);
assert.deepEqual(banner.banners.map(b => b.title), ['公告4', '公告3', '公告2']);
assert.deepEqual(Object.keys(banner.banners[0]).sort(), ['_id', 'title']);

r = await invoke('listAnnouncements', {}, PLAYER);
assert.deepEqual(r.announcements.map(a => a.title), ['公告1', '公告4', '公告3', '公告2']);
assert.equal(r.truncated, false);

r = await invoke('setAnnouncementStatus', { announcementId: ids[3], status: 'offline' });
assert.equal(r.announcement.status, 'offline');
assert.deepEqual((await invoke('getAnnouncementBanner', {}, PLAYER)).banners.map(b => b.title),
  ['公告3', '公告2', '公告1']);

r = await invoke('updateAnnouncement', { announcementId: ids[0], title: '新标题', pinned: false });
assert.equal(r.announcement.title, '新标题');
assert.equal(r.announcement.pinned, false);
assert.deepEqual((await invoke('listAnnouncements', {}, PLAYER)).announcements.map(a => a.title),
  ['公告3', '公告2', '新标题']);

r = await invoke('setAnnouncementStatus', { announcementId: 'missing', status: 'published' });
assert.deepEqual(r, { ok: false, error: 'ANNOUNCEMENT_NOT_FOUND' });
r = await invoke('createAnnouncement', { title: '字'.repeat(41), content: '正文' });
assert.deepEqual(r, { ok: false, error: 'BAD_ANNOUNCEMENT' });

console.log('announcement behavior tests passed');
