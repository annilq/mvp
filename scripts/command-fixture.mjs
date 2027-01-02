export const commandStub = extra => Object.assign({
  remove: () => ({ __remove: true }),
  push: v => ({ __push: v }),
  gte: v => ({ __gte: v }),
  lte: v => ({ __lte: v }),
  exists: v => ({ __exists: v }),
  and: (...parts) => ({ __and: parts })
}, extra || {});

function compareValue(actual, expected) {
  if (expected && expected.__range) return actual >= expected.__range[0] && actual <= expected.__range[1];
  if (expected && expected.__and) return expected.__and.every(part => compareValue(actual, part));
  if (expected && expected.__gte !== undefined) return actual >= expected.__gte;
  if (expected && expected.__lte !== undefined) return actual <= expected.__lte;
  if (expected && expected.__exists !== undefined) return (actual !== undefined) === expected.__exists;
  if (expected && expected.__in) return expected.__in.indexOf(actual) >= 0;
  return actual === expected;
}

export function matchWhere(doc, where, nested = false) {
  return Object.keys(where).every(k => {
    const actual = nested
      ? k.split('.').reduce((o, part) => (o == null ? undefined : o[part]), doc)
      : doc[k];
    return compareValue(actual, where[k]);
  });
}
