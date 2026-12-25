const SHARE_TITLE_MAX = 26;
const FALLBACK_SHARE_TITLE = 'themvpis · 来加入这场篮球约球';
const TIME_RE = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const CLOCK_RE = /^(\d{2}):(\d{2})$/;
const LOCATION_MAX = 40;
const ASSIGN_MODE_OPTIONS = [
  { value: 'captain', label: '队长选人' },
  { value: 'self', label: '自选队伍' }
];
const TEAM_SIZE_OPTIONS = [3, 4, 5];

function pad2(n) { return String(n).padStart(2, '0'); }

function isValidDate(date) {
  const m = DATE_RE.exec(date);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return false;
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return d <= days[mo - 1];
}

function isValidClock(clock) {
  const m = CLOCK_RE.exec(clock);
  if (!m) return false;
  return Number(m[1]) <= 23 && Number(m[2]) <= 59;
}

function splitTime(time) {
  const m = typeof time === 'string' ? TIME_RE.exec(time) : null;
  if (!m || !isValidDate(time.slice(0, 10)) || !isValidClock(time.slice(11, 16))) {
    return { date: '', clock: '' };
  }
  return { date: time.slice(0, 10), clock: time.slice(11, 16) };
}

function composeTime(date, clock) {
  const d = typeof date === 'string' ? date.trim() : '';
  const c = typeof clock === 'string' ? clock.trim() : '';
  return isValidDate(d) && isValidClock(c) ? d + ' ' + c : '';
}

function normalizeLocation(location) {
  if (typeof location !== 'string') return '';
  const text = location.trim();
  const chars = Array.from(text);
  return chars.length <= LOCATION_MAX ? text : chars.slice(0, LOCATION_MAX).join('');
}

function formatTimeShort(time) {
  const parts = splitTime(time);
  if (!parts.date) return '';
  const mo = Number(parts.date.slice(5, 7));
  const d = Number(parts.date.slice(8, 10));
  return mo + '月' + d + '日 ' + parts.clock;
}

function formatSessionLine(session) {
  const s = session || {};
  return [formatTimeShort(s.time), normalizeLocation(s.location)].filter(Boolean).join(' · ');
}

function fitTail(text, max) {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  return chars.slice(0, Math.max(0, max - 1)).join('') + '…';
}

function composeShareTitle(session) {
  const s = session || {};
  const timeText = formatTimeShort(s.time);
  const location = normalizeLocation(s.location);
  if (!timeText && !location) return FALLBACK_SHARE_TITLE;
  const suffix = ' 约球';
  if (timeText && location) {
    const prefix = timeText + ' · ';
    return prefix + fitTail(location, SHARE_TITLE_MAX - Array.from(prefix).length);
  }
  if (timeText) return timeText + suffix;
  return fitTail(location, SHARE_TITLE_MAX - Array.from(suffix).length) + suffix;
}

module.exports = {
  splitTime, composeTime, normalizeLocation,
  formatTimeShort, formatSessionLine, composeShareTitle,
  SHARE_TITLE_MAX, FALLBACK_SHARE_TITLE,
  ASSIGN_MODE_OPTIONS, TEAM_SIZE_OPTIONS
};
