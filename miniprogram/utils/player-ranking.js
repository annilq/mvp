const SORT_DIMENSIONS = [
  { key: 'winRate', label: '总胜率' },
  { key: 'avgPoints', label: '折算场均' }
];

function sortPlayers(players, key) {
  const dim = key === 'avgPoints' ? 'avgPoints' : 'winRate';
  const val = n => Number(n) || 0;
  const byName = (a, b) => String(a.nickName || '').localeCompare(String(b.nickName || ''));
  return (players || []).slice().sort((a, b) => {
    if (dim === 'avgPoints') {
      if (val(b.normAvg) !== val(a.normAvg)) return val(b.normAvg) - val(a.normAvg);
      if (val(b.winRate) !== val(a.winRate)) return val(b.winRate) - val(a.winRate);
    } else {
      if (val(b.winRate) !== val(a.winRate)) return val(b.winRate) - val(a.winRate);
      if (val(b.normAvg) !== val(a.normAvg)) return val(b.normAvg) - val(a.normAvg);
    }
    if (val(b.games) !== val(a.games)) return val(b.games) - val(a.games);
    return byName(a, b);
  });
}

module.exports = { SORT_DIMENSIONS, sortPlayers };
