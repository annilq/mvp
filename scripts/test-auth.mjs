import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const auth = require('../miniprogram/cloudfunctions/api/auth.js');

const SUPER_ADMIN = 'oviRfxixLa2JBTtS1R9NveiM9I0A';
const PLAYER = 'player-openid-1';

assert.deepEqual(auth.capabilitiesFromRole(SUPER_ADMIN, null), {
  isOperator: true,
  isVenueOperator: false,
  venueIds: []
});
assert.deepEqual(auth.capabilitiesFromRole(PLAYER, null), {
  isOperator: false,
  isVenueOperator: false,
  venueIds: []
});
assert.deepEqual(auth.capabilitiesFromRole(PLAYER, {
  role: 'venue_operator', status: 'active', venueIds: ['venue-1', 'venue-2']
}), {
  isOperator: false,
  isVenueOperator: true,
  venueIds: ['venue-1', 'venue-2']
});
assert.deepEqual(auth.capabilitiesFromRole(PLAYER, {
  role: 'venue_operator', status: 'pending', venueIds: ['venue-1']
}), {
  isOperator: false,
  isVenueOperator: false,
  venueIds: []
});
assert.deepEqual(auth.capabilitiesFromRole(PLAYER, {
  role: 'venue_operator', status: 'disabled', venueIds: ['venue-1']
}), {
  isOperator: false,
  isVenueOperator: false,
  venueIds: []
});
assert.deepEqual(auth.capabilitiesFromRole(PLAYER, {
  role: 'other', status: 'active', venueIds: ['venue-1']
}), {
  isOperator: false,
  isVenueOperator: false,
  venueIds: []
});
assert.deepEqual(auth.capabilitiesFromRole(PLAYER, {
  role: 'venue_operator', status: 'active', venueIds: ['venue-1', 7, null]
}), {
  isOperator: false,
  isVenueOperator: true,
  venueIds: ['venue-1']
});

assert.doesNotThrow(() => auth.requireOperator(SUPER_ADMIN));
assert.throws(() => auth.requireOperator(PLAYER), /^Error: NOT_OPERATOR$/);

const activeRole = { role: 'venue_operator', status: 'active', venueIds: ['venue-9'] };
const roles = {
  where(query) {
    assert.deepEqual(query, { openid: PLAYER, role: 'venue_operator', status: 'active' });
    return {
      limit(n) {
        assert.equal(n, 1);
        return { async get() { return { data: [activeRole] }; } };
      }
    };
  }
};
assert.deepEqual(await auth.resolveCapabilities(PLAYER, roles), {
  isOperator: false,
  isVenueOperator: true,
  venueIds: ['venue-9']
});
const superRoles = {
  where() { throw new Error('operator must be resolved without a roles query'); }
};
assert.deepEqual(await auth.resolveCapabilities(SUPER_ADMIN, superRoles), {
  isOperator: true,
  isVenueOperator: false,
  venueIds: []
});

console.log('auth behavior tests passed');
