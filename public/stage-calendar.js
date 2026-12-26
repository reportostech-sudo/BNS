export const stageCalendars = {
  all: 'Every day',
  sat: 'Saturday off',
  sat_sun: 'Saturday & Sunday off',
};
const day = (v) => {
  if (
    typeof v !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
    !Number.isFinite(Date.parse(v)) ||
    new Date(v).toISOString().slice(0, 10) !== v
  )
    throw Error('Choose a valid stage start date');
  return new Date(v + 'T00:00:00Z');
};
const working = (d, c) =>
  c === 'all' ||
  (c === 'sat' && d.getUTCDay() !== 6) ||
  (c === 'sat_sun' && ![0, 6].includes(d.getUTCDay()));
export function stageStartOnOrAfter(start, calendar = 'all', holidays = []) {
  if (!Object.hasOwn(stageCalendars, calendar)) throw Error('Choose a working calendar');
  const d = day(start);
  while (!working(d, calendar) || holidays.includes(d.toISOString().slice(0, 10))) {
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return d.toISOString().slice(0, 10);
}
export function stageFinish(start, days, calendar = 'all', holidays = []) {
  if (!Object.hasOwn(stageCalendars, calendar)) throw Error('Choose a working calendar');
  if (!/^\d+$/.test(String(days)) || Number(days) < 1 || Number(days) > 3660)
    throw Error('Target must be 1–3660 whole working days');
  const d = day(start);
  if (!working(d, calendar) || holidays.includes(start))
    throw Error('Choose a start date that is a working day');
  let left = Number(days) - 1;
  while (left) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (working(d, calendar) && !holidays.includes(d.toISOString().slice(0, 10))) left--;
  }
  return d.toISOString().slice(0, 10);
}
export function stageDayCount(start, end, calendar = 'all', holidays = []) {
  if (!Object.hasOwn(stageCalendars, calendar)) throw Error('Choose a working calendar');
  const d = day(start),
    last = day(end);
  if (last < d) throw Error('Stage finish must follow start');
  let n = 0;
  while (d <= last) {
    if (working(d, calendar) && !holidays.includes(d.toISOString().slice(0, 10))) n++;
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return n;
}
