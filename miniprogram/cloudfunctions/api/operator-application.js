function fail(msg) { throw new Error(msg); }

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeApplication(data) {
  const input = data || {};
  const contactName = text(input.contactName);
  if (!contactName || Array.from(contactName).length > 20) fail('BAD_CONTACT');
  const contactPhone = text(input.contactPhone);
  const contactWechat = text(input.contactWechat);
  if (!contactPhone && !contactWechat) fail('BAD_CONTACT');
  if (contactPhone && !/^\d{11}$/.test(contactPhone)) fail('BAD_PHONE');
  if (Array.from(contactWechat).length > 40) fail('BAD_WECHAT_ID');
  const venueIntent = text(input.venueIntent);
  if (Array.from(venueIntent).length > 500) fail('BAD_CONTACT');
  return { contactName, contactPhone, contactWechat, venueIntent };
}

function applyDecision(existing, fields, now) {
  const patch = Object.assign({ status: 'pending', venueIds: [] }, fields, { updatedAt: now });
  if (!existing) {
    return {
      create: true,
      doc: Object.assign({ role: 'venue_operator', venueIds: [], createdAt: now }, patch)
    };
  }
  if (existing.role !== 'venue_operator' || existing.status === 'pending' || existing.status === 'active') {
    fail('ALREADY_APPLIED');
  }
  return { create: false, id: existing._id, set: patch, remove: ['reviewReason'] };
}

function requireRole(role) {
  if (!role || role.role !== 'venue_operator') fail('ROLE_NOT_FOUND');
}

function approveDecision(role, now, actorOpenid) {
  requireRole(role);
  if (role.status !== 'pending') fail('ROLE_NOT_PENDING');
  return {
    set: { status: 'active', venueIds: [], grantedBy: actorOpenid, updatedAt: now },
    remove: ['reviewReason']
  };
}

function disableDecision(role, reason, now, actorOpenid) {
  requireRole(role);
  const reviewReason = text(reason);
  if (role.status === 'pending' && !reviewReason) fail('REJECT_REASON_REQUIRED');
  if (Array.from(reviewReason).length > 300) fail('REJECT_REASON_REQUIRED');
  return {
    set: { status: 'disabled', reviewReason, grantedBy: actorOpenid, updatedAt: now },
    remove: []
  };
}

function grantDecision(role, venueIds, now) {
  requireRole(role);
  if (role.status !== 'active') fail('ROLE_NOT_FOUND');
  if (!Array.isArray(venueIds) || !venueIds.length || !venueIds.every(v => typeof v === 'string' && v.trim())) {
    fail('BAD_VENUE_IDS');
  }
  const existing = Array.isArray(role.venueIds) ? role.venueIds : [];
  const merged = Array.from(new Set(existing.concat(venueIds.map(v => v.trim()))));
  return { set: { venueIds: merged, updatedAt: now }, remove: [] };
}

function toUpdateData(patch, removeCommand) {
  const data = Object.assign({}, (patch && patch.set) || {});
  for (const key of (patch && patch.remove) || []) data[key] = removeCommand();
  return data;
}

function logEntry(actorOpenid, action, targetType, targetId, detail, now) {
  const short = Array.from(text(detail)).slice(0, 300).join('');
  return { actorOpenid, action, targetType, targetId, detail: short, createdAt: now };
}

module.exports = {
  fail, normalizeApplication, applyDecision, approveDecision,
  disableDecision, grantDecision, toUpdateData, logEntry
};
