import { chooseVehicleMap, mountGoogleVehicleMap } from './vehicle-google-map.js?v=live-gps1';

const tileSize = 256;
const maxLat = 85.05112878;
export const routeGap = 15 * 60_000;

function project(position, originX) {
  const latitude = (Math.max(-maxLat, Math.min(maxLat, position.latitude)) * Math.PI) / 180;
  const x = (position.longitude + 180) / 360;
  return {
    x: x + Math.round(originX - x),
    y: (1 - Math.asinh(Math.tan(latitude)) / Math.PI) / 2,
  };
}

function mountOpenStreetMap(container, surface, drawOverlay, zoomTarget) {
  const tiles = container.querySelector('[data-route-tiles]');
  let locations = [];
  let bounds;
  let center;
  let zoom;
  let viewZoom;
  let tileKey;
  const zoomIn = container.querySelector('[data-route-zoom-in]');
  const zoomOut = container.querySelector('[data-route-zoom-out]');
  const fallback = container.querySelector('[data-route-fallback]');

  function fitZoom(width, height) {
    const scale = Math.min(
      Math.max(1, width - 80) / Math.max(bounds.width, 1e-10),
      Math.max(1, height - 80) / Math.max(bounds.height, 1e-10),
    );
    return Math.max(1, Math.min(17, Math.floor(Math.log2(scale / tileSize))));
  }

  function draw() {
    const width = surface.clientWidth;
    const height = surface.clientHeight;
    if (!bounds || !width || !height) return;
    viewZoom = zoom ?? fitZoom(width, height);
    const mapCenter = center ?? bounds.middle;
    const tileCount = 2 ** viewZoom;
    const world = tileSize * tileCount;
    const left = mapCenter.x * world - width / 2;
    const top = mapCenter.y * world - height / 2;
    const key = [width, height, viewZoom, left, top].join(':');
    if (tileKey !== key) {
      tileKey = key;
      tiles.replaceChildren();
      let pending = 0;
      let loaded = 0;
      fallback.hidden = true;
      for (
        let y = Math.max(0, Math.floor(top / tileSize));
        y < Math.min(tileCount, (top + height) / tileSize);
        y++
      ) {
        for (let x = Math.floor(left / tileSize); x < (left + width) / tileSize; x++) {
          const img = document.createElement('img');
          img.alt = '';
          img.referrerPolicy = 'strict-origin-when-cross-origin';
          img.style.left = x * tileSize - left + 'px';
          img.style.top = y * tileSize - top + 'px';
          pending++;
          const complete = (success) => {
            if (!img.isConnected) return;
            loaded += Number(success);
            if (--pending === 0) fallback.hidden = loaded > 0;
          };
          img.onload = () => complete(true);
          img.onerror = () => {
            img.hidden = true;
            complete(false);
          };
          const wrapped = ((x % tileCount) + tileCount) % tileCount;
          img.src = 'https://tile.openstreetmap.org/' + viewZoom + '/' + wrapped + '/' + y + '.png';
          tiles.append(img);
        }
      }
    }
    zoomIn.disabled = viewZoom >= 19;
    zoomOut.disabled = viewZoom <= 1;
    drawOverlay(
      locations.map(({ x, y }) => ({ x: x * world - left, y: y * world - top })),
      width,
      height,
    );
  }

  function setPoints(points, fit = false, keepView = false) {
    if (!points.length) return;
    if (keepView && !fit && bounds && viewZoom !== undefined) {
      zoom = viewZoom;
      center ??= bounds.middle;
    }
    const origin = (fit ? undefined : center?.x) ?? (points[0].position.longitude + 180) / 360;
    locations = points.map((row) => project(row.position, origin));
    let { x: minX, y: minY } = locations[0];
    let maxX = minX;
    let maxY = minY;
    for (const { x, y } of locations) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    bounds = {
      width: maxX - minX,
      height: maxY - minY,
      middle: { x: (maxX + minX) / 2, y: (maxY + minY) / 2 },
    };
    if (fit) {
      zoom = undefined;
      center = undefined;
    }
    draw();
  }

  function changeZoom(amount) {
    zoom = Math.min(19, Math.max(1, viewZoom + amount));
    if (zoomTarget) center = locations[zoomTarget()];
    draw();
  }
  zoomIn.onclick = () => changeZoom(1);
  zoomOut.onclick = () => changeZoom(-1);
  container.querySelector('[data-route-fit]').onclick = () => {
    zoom = undefined;
    center = undefined;
    draw();
  };
  const observer = new ResizeObserver(() => {
    if (container.isConnected) draw();
    else observer.disconnect();
  });
  observer.observe(surface);
  return {
    setPoints,
    centerOn(index) {
      if (!locations[index]) return;
      center = locations[index];
      draw();
    },
    panBy(x, y) {
      const middle = center ?? bounds.middle;
      zoom = viewZoom;
      const scale = tileSize * 2 ** zoom;
      center = { x: middle.x - x / scale, y: Math.min(1, Math.max(0, middle.y - y / scale)) };
      draw();
    },
    close: () => observer.disconnect(),
  };
}

export function mountVehicleMap(container, surface, drawOverlay, zoomTarget, googleMaps) {
  const status = container.querySelector('[data-route-fallback]');
  const fallback = () => {
    status.textContent = 'Base map unavailable';
    return mountOpenStreetMap(container, surface, drawOverlay, zoomTarget);
  };
  if (!googleMaps?.browser_key) return fallback();
  status.textContent = 'Loading Google Maps…';
  status.hidden = false;
  return chooseVehicleMap(
    googleMaps.browser_key,
    (maps, unavailable) => {
      status.hidden = true;
      return mountGoogleVehicleMap(container, surface, drawOverlay, zoomTarget, maps, unavailable);
    },
    fallback,
  );
}

export function mountVehicleRouteMap(container, points, onSelect, googleMaps) {
  const canvas = container.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const cursor = container.querySelector('[data-route-cursor]');
  if (!ctx) return { select() {}, preview() {}, update() {}, close() {} };
  let selected = 0;
  let projected = [];
  let following;
  let progress = 0;
  let centered;
  let times = points.map(({ fix_at }) => Date.parse(fix_at));
  const connected = (index) => times[index - 1] - times[index] <= routeGap;
  function drawCursor() {
    const first = projected[selected];
    cursor.hidden = !first;
    if (!first) return;
    const next = projected[following] ?? first;
    cursor.style.left = first.x + (next.x - first.x) * progress + 'px';
    cursor.style.top = first.y + (next.y - first.y) * progress + 'px';
  }

  function renderRoute(locations, width, height) {
    if (!locations.length || locations.length !== points.length || !width || !height) return;
    projected = locations;
    const pixelRatio = window.devicePixelRatio || 1;
    canvas.width = width * pixelRatio;
    canvas.height = height * pixelRatio;
    ctx.scale(pixelRatio, pixelRatio);
    ctx.beginPath();
    projected.forEach(({ x, y }, index) => {
      if (connected(index)) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.strokeStyle = '#23659c';
    ctx.lineWidth = 3;
    ctx.stroke();
    function dot({ x, y }, fill, radius) {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, 2 * Math.PI);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
    }
    projected.forEach((point, index) => {
      if (points.length <= 100 || (!connected(index) && !connected(index + 1)))
        dot(point, '#23659c', 4);
    });
    dot(projected.at(-1), '#187657', 6);
    dot(projected[0], '#153e6a', 6);
    drawCursor();
  }
  const map = mountVehicleMap(container, canvas, renderRoute, () => selected, googleMaps);

  function preview(index, nextIndex = index, fraction = 0) {
    selected = index;
    following = nextIndex;
    progress = fraction;
    const point = projected[index];
    if (
      point &&
      centered !== index &&
      (point.x < 10 ||
        point.x > canvas.clientWidth - 10 ||
        point.y < 10 ||
        point.y > canvas.clientHeight - 10)
    ) {
      centered = index;
      map.centerOn(index);
    }
    drawCursor();
  }

  function select(index) {
    preview(index);
    onSelect(index);
  }
  canvas.onclick = (event) => {
    let picked = -1;
    let nearest = 16;
    projected.forEach(({ x, y }, index) => {
      const distance = Math.hypot(x - event.offsetX, y - event.offsetY);
      if (distance < nearest) {
        picked = index;
        nearest = distance;
      }
    });
    if (picked >= 0) select(picked);
  };

  map.setPoints(points);
  select(0);
  return {
    select,
    preview,
    update(next, callback) {
      points = next;
      times = points.map(({ fix_at }) => Date.parse(fix_at));
      onSelect = callback;
      selected = 0;
      projected = [];
      centered = undefined;
      map.setPoints(points, true);
      select(0);
    },
    close: map.close,
  };
}
