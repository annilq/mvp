const STORAGE_KEY = 'themvpis.privacy.consent';
const POLICY_VERSION = '2026-12-31';
const waiters = [];
const guardedClouds = new WeakSet();

function savedConsent() {
  try {
    const saved = wx.getStorageSync(STORAGE_KEY);
    return saved && typeof saved === 'object' ? saved : null;
  } catch (e) {
    return null;
  }
}

function hasAccepted() {
  const saved = savedConsent();
  return !!(saved && saved.version === POLICY_VERSION && saved.acceptedAt);
}

function accept() {
  const record = { version: POLICY_VERSION, acceptedAt: new Date().toISOString() };
  wx.setStorageSync(STORAGE_KEY, record);
  while (waiters.length) waiters.shift()();
  return record;
}

function whenAccepted() {
  if (hasAccepted()) return Promise.resolve();
  return new Promise(resolve => waiters.push(resolve));
}

function guardCloudCalls(cloud) {
  if (!cloud || typeof cloud.callFunction !== 'function' || guardedClouds.has(cloud)) return false;
  const original = cloud.callFunction;
  guardedClouds.add(cloud);
  try {
    cloud.callFunction = function (options) {
      return whenAccepted().then(() => original.call(cloud, options));
    };
  } catch (e) {
    guardedClouds.delete(cloud);
    return false;
  }
  if (cloud.callFunction === original) {
    guardedClouds.delete(cloud);
    return false;
  }
  return true;
}

module.exports = { STORAGE_KEY, POLICY_VERSION, hasAccepted, accept, whenAccepted, guardCloudCalls };
