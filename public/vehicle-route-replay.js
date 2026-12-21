import { routeGap } from './vehicle-route-map.js?v=day-route1';

export const replayMarkup = `<div class="vehicle-route-replay" data-route-replay>
  <div class="vehicle-replay-actions">
    <button type="button" class="btn" data-replay-play>Play</button>
    <button type="button" class="btn secondary" data-replay-restart>Restart</button>
    <label class="field">Playback speed<select data-replay-rate>
      <option value="1">1×</option><option value="10">10×</option><option value="30" selected>30×</option><option value="60">60×</option>
      <option value="120">120×</option><option value="600">600×</option><option value="1800">1800×</option>
    </select></label>
  </div>
  <label class="field vehicle-replay-scrub">Route position<input type="range" min="0" value="0" data-replay-scrub></label>
  <dl class="vehicle-replay-readings">
    <div><dt>Time · Nepal</dt><dd data-replay-time></dd></div>
    <div><dt>Recorded speed</dt><dd data-replay-speed></dd></div>
  </dl>
</div>`;

const replayTime = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'medium',
  timeZone: 'Asia/Kathmandu',
});

export function buildReplayTimeline(points) {
  let elapsed = 0;
  return points
    .map((point, index) => ({
      ...point,
      index,
      time: Date.parse(point.fix_at),
    }))
    .reverse()
    .map((frame, index, frames) => {
      const gap = index ? frame.time - frames[index - 1].time : 0;
      const jump = gap > routeGap;
      elapsed += jump ? 5000 : gap;
      return { ...frame, elapsed, jump };
    });
}

export function mountRouteReplay(root, points, { preview, units, onFix, defaultRate = 30 }) {
  const frames = buildReplayTimeline(points);
  const last = frames.length - 1;
  const duration = frames[last].elapsed;
  const play = root.querySelector('[data-replay-play]');
  const restart = root.querySelector('[data-replay-restart]');
  const scrub = root.querySelector('[data-replay-scrub]');
  const rate = root.querySelector('[data-replay-rate]');
  const clock = root.querySelector('[data-replay-time]');
  const speed = root.querySelector('[data-replay-speed]');
  let index = last;
  let cursor = duration;
  let running = false;
  let lastTick;
  let animation;
  let shownIndex;

  scrub.max = String(last);
  rate.value = String(defaultRate);
  play.disabled = restart.disabled = scrub.disabled = rate.disabled = last === 0;

  function draw() {
    const from = frames[index];
    const to = frames[index + 1];
    const fraction =
      to && !to.jump && to.elapsed > from.elapsed
        ? (cursor - from.elapsed) / (to.elapsed - from.elapsed)
        : 0;
    const recordedTime = from.time + (to ? (to.time - from.time) * fraction : 0);
    preview(from.index, to?.index ?? from.index, fraction);
    const timestamp = replayTime.format(recordedTime);
    const value = from.position.speed_kph;
    const reading = value == null ? 'Unavailable' : units(value, 'km/h');
    if (clock.textContent !== timestamp || speed.textContent !== reading) {
      clock.textContent = timestamp;
      speed.textContent = reading;
      scrub.setAttribute('aria-valuetext', timestamp + ' · ' + reading);
    }
    if (scrub.valueAsNumber !== index) scrub.value = String(index);
    if (shownIndex !== index) {
      shownIndex = index;
      onFix?.(from.index);
    }
  }
  function pause() {
    running = false;
    lastTick = undefined;
    cancelAnimationFrame(animation);
    play.textContent = 'Play';
  }
  function seek(indexValue) {
    pause();
    index = indexValue;
    cursor = frames[index].elapsed;
    draw();
  }
  function tick(now) {
    if (!running || !root.isConnected) {
      pause();
      return;
    }
    if (lastTick != null)
      cursor = Math.min(duration, cursor + Math.min(now - lastTick, 100) * Number(rate.value));
    lastTick = now;
    while (index < last && frames[index + 1].elapsed <= cursor) index++;
    draw();
    if (index === last) pause();
    else animation = requestAnimationFrame(tick);
  }

  play.onclick = () => {
    if (running) {
      pause();
      return;
    }
    if (index === last) seek(0);
    running = true;
    play.textContent = 'Pause';
    animation = requestAnimationFrame(tick);
  };
  restart.onclick = () => seek(0);
  scrub.oninput = () => seek(Number(scrub.value));
  draw();

  return {
    select: (pointIndex) => seek(last - pointIndex),
    pause,
    close() {
      pause();
      play.onclick = null;
      restart.onclick = null;
      scrub.oninput = null;
    },
  };
}
