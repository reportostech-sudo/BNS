const DAY = 86400000;

const parseDay = (value) => Date.parse(String(value).slice(0, 10) + 'T00:00:00Z');

export function shiftDate(value, days) {
  const time = parseDay(value);
  if (!Number.isFinite(time) || !Number.isInteger(days)) throw Error('Invalid schedule shift');
  return new Date(time + days * DAY).toISOString().slice(0, 10);
}

export function buildGanttModel(milestones, today) {
  if (!milestones.length) return null;
  const dates = milestones.flatMap((stage) => [
    parseDay(stage.start_date),
    parseDay(stage.end_date),
    parseDay(stage.baseline_start || stage.start_date),
    parseDay(stage.baseline_end || stage.end_date),
  ]);
  const start = Math.min(...dates) - 3 * DAY;
  const end = Math.max(...dates, parseDay(today)) + 3 * DAY;
  const span = Math.max(1, Math.round((end - start) / DAY) + 1);
  const percent = (value) => ((parseDay(value) - start) / DAY / span) * 100;
  const width = (from, to) =>
    Math.max(0.65, (((parseDay(to) - parseDay(from)) / DAY + 1) / span) * 100);
  const rows = milestones.map((stage) => {
    const predecessorFinish = (stage.dependencies || [])
      .map((id) => milestones.find((candidate) => candidate.id === id)?.end_date)
      .filter(Boolean)
      .sort()
      .at(-1);
    return {
      ...stage,
      left: percent(stage.start_date),
      width: width(stage.start_date, stage.end_date),
      baselineLeft: percent(stage.baseline_start || stage.start_date),
      baselineWidth: width(
        stage.baseline_start || stage.start_date,
        stage.baseline_end || stage.end_date,
      ),
      dependencyConflict: Boolean(predecessorFinish && stage.start_date <= predecessorFinish),
    };
  });
  const ticks = [];
  for (let cursor = start; cursor <= end; cursor += DAY) {
    const day = new Date(cursor);
    if (day.getUTCDate() === 1 || cursor === start)
      ticks.push({
        date: day.toISOString().slice(0, 10),
        label: day.toLocaleDateString('en-GB', {
          month: 'short',
          year: 'numeric',
          timeZone: 'UTC',
        }),
        left: ((cursor - start) / DAY / span) * 100,
      });
  }
  return {
    rows,
    ticks,
    start: new Date(start).toISOString().slice(0, 10),
    end: new Date(end).toISOString().slice(0, 10),
    span,
    todayLeft: percent(today),
  };
}
