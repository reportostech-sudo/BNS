import { kathmanduToday } from './public/ui-utils.js';

export function projectOpeningProgress(body, project, user) {
  const fail = (message) => {
    throw Object.assign(new Error(message), { status: 400 });
  };
  const {
    opening_percent: percent,
    opening_date: asOf,
    opening_work: work,
    opening_scope: scope,
  } = body;
  if ((percent == null || percent === '') && !asOf && !work) return null;
  if (
    !['number', 'string'].includes(typeof percent) ||
    !/^\d{1,3}(\.\d{1,2})?$/.test(String(percent)) ||
    Number(percent) > 100
  )
    fail('Enter an opening progress percentage between 0 and 100, with up to two decimal places.');
  if (
    typeof asOf !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(asOf) ||
    !Number.isFinite(Date.parse(asOf)) ||
    new Date(asOf).toISOString().slice(0, 10) !== asOf ||
    asOf < String(project.start_date).slice(0, 10) ||
    asOf > kathmanduToday()
  )
    fail('Enter an opening date from the project start date through today.');
  if (work != null && (typeof work !== 'string' || work.length > 4000))
    fail('Keep the completed work summary within 4,000 characters.');
  if (scope != null && !['full', 'remaining'].includes(scope))
    fail('Select which work the project schedule covers.');
  return {
    percent: Number(percent),
    as_of: asOf,
    completed_work: work?.trim() || '',
    scope: scope ?? 'full',
    recorded_by_name: user.name,
    recorded_at: new Date().toISOString(),
  };
}
