export const workStageComplete = (stage) => Number(stage.displayProgress ?? stage.progress) >= 100;

export function workStageRunning(stage, day, historical = false) {
  return Boolean(
    stage.actual_start &&
    stage.actual_start <= day &&
    (historical
      ? !stage.actual_finish || stage.actual_finish >= day
      : !workStageComplete(stage) && !stage.actual_finish),
  );
}

export function workStageOptions(stages, day, { selected, runningOnly, historical } = {}) {
  const running = stages.filter((stage) => workStageRunning(stage, day, historical));
  const packages = running.filter((stage) => stage.is_work_package || stage.depth > 0);
  const preferred = packages.length ? packages : running;
  const available = stages.filter(
    (stage) =>
      stage.id === selected ||
      running.includes(stage) ||
      (!runningOnly && !workStageComplete(stage)),
  );
  return {
    stages: [...available].sort(
      (a, b) =>
        Number(preferred.includes(b)) - Number(preferred.includes(a)) ||
        Number(running.includes(b)) - Number(running.includes(a)) ||
        String(a.start_date || '').localeCompare(String(b.start_date || '')) ||
        a.title.localeCompare(b.title),
    ),
    preferred,
  };
}
