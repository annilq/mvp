// 项目运营人员 openid 白名单；身份由微信上下文给出，客户端不提供也不持有角色
const SUPER_ADMIN_OPENIDS = ['oviRfxixLa2JBTtS1R9NveiM9I0A'];

function fail(msg) { throw new Error(msg); }

function capabilitiesFromRole(openid, role) {
  const isOperator = SUPER_ADMIN_OPENIDS.includes(openid);
  const isVenueOperator = !!(role && role.role === 'venue_operator' && role.status === 'active');
  return {
    isOperator,
    isVenueOperator,
    venueIds: isVenueOperator && Array.isArray(role.venueIds)
      ? role.venueIds.filter(v => typeof v === 'string')
      : []
  };
}

async function resolveCapabilities(openid, roles) {
  if (SUPER_ADMIN_OPENIDS.includes(openid)) return capabilitiesFromRole(openid, null);
  const res = await roles.where({ openid, role: 'venue_operator', status: 'active' }).limit(1).get();
  return capabilitiesFromRole(openid, res.data[0] || null);
}

function requireOperator(openid) {
  if (!SUPER_ADMIN_OPENIDS.includes(openid)) fail('NOT_OPERATOR');
}

module.exports = { SUPER_ADMIN_OPENIDS, fail, capabilitiesFromRole, resolveCapabilities, requireOperator };
