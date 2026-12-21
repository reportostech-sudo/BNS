let mapsPromise;
let authFailed = false;
const authListeners = new Set();

function loadGoogleMaps(key) {
  if (mapsPromise) return mapsPromise;
  mapsPromise = new Promise((resolve, reject) => {
    const callback = 'nirmanGoogleMapsReady';
    const script = document.createElement('script');
    const abort = (error) => {
      clearTimeout(timeout);
      delete window[callback];
      script.remove();
      reject(error);
    };
    const timeout = setTimeout(() => abort(Error('Google Maps did not load.')), 10000);
    window.gm_authFailure = () => {
      authFailed = true;
      abort(Error('Google Maps authorization failed.'));
      for (const listener of [...authListeners]) listener();
    };
    window[callback] = () => {
      clearTimeout(timeout);
      delete window[callback];
      const maps = window.google?.maps;
      if (maps?.Map && maps.OverlayView) resolve(maps);
      else abort(Error('Google Maps is unavailable.'));
    };
    const url = new URL('https://maps.googleapis.com/maps/api/js');
    url.search = new URLSearchParams({
      key,
      callback,
      loading: 'async',
      auth_referrer_policy: 'origin',
      v: 'quarterly',
    });
    script.src = url.href;
    script.async = true;
    script.referrerPolicy = 'strict-origin-when-cross-origin';
    script.onerror = () => abort(Error('Google Maps could not load.'));
    document.head.append(script);
  });
  return mapsPromise;
}

const coordinate = (row) => ({ lat: row.position.latitude, lng: row.position.longitude });

export function mountGoogleVehicleMap(
  container,
  surface,
  drawOverlay,
  zoomTarget,
  maps,
  unavailable,
) {
  const layer = document.createElement('div');
  layer.className = 'vehicle-google-map';
  container.prepend(layer);
  const controls = {
    zoomIn: container.querySelector('[data-route-zoom-in]'),
    zoomOut: container.querySelector('[data-route-zoom-out]'),
    fit: container.querySelector('[data-route-fit]'),
  };
  let rows = [];
  let map;
  try {
    map = new maps.Map(layer, {
      center: { lat: 27.7172, lng: 85.324 },
      zoom: 12,
      minZoom: 1,
      maxZoom: 19,
      disableDefaultUI: true,
      gestureHandling: zoomTarget ? 'none' : 'cooperative',
      keyboardShortcuts: false,
    });
  } catch (error) {
    layer.remove();
    throw error;
  }
  container.dataset.mapProvider = 'google';
  const tileTimeout = setTimeout(unavailable, 10000);
  const tiles = map.addListener('tilesloaded', () => clearTimeout(tileTimeout));
  const overlay = new maps.OverlayView();

  function draw() {
    const projection = overlay.getProjection();
    if (!projection || !rows.length) return;
    const width = surface.clientWidth;
    const height = surface.clientHeight;
    const zoom = map.getZoom();
    controls.zoomIn.disabled = zoom >= 19;
    controls.zoomOut.disabled = zoom <= 1;
    const points = rows.map((row) =>
      projection.fromLatLngToContainerPixel(new maps.LatLng(coordinate(row))),
    );
    if (points.every(Boolean)) drawOverlay(points, width, height);
  }
  overlay.onAdd = () => {};
  overlay.draw = draw;
  overlay.onRemove = () => {};
  overlay.setMap(map);
  const resize = new ResizeObserver(() => {
    if (container.isConnected) draw();
    else resize.disconnect();
  });
  resize.observe(surface);

  function fit() {
    if (!rows.length) return;
    const first = coordinate(rows[0]);
    if (
      rows.every(
        (row) => row.position.latitude === first.lat && row.position.longitude === first.lng,
      )
    ) {
      map.setCenter(first);
      map.setZoom(17);
    } else {
      const bounds = new maps.LatLngBounds();
      for (const row of rows) bounds.extend(coordinate(row));
      map.fitBounds(bounds, 44);
    }
  }

  function zoomBy(amount) {
    if (zoomTarget && rows[zoomTarget()]) map.setCenter(coordinate(rows[zoomTarget()]));
    map.setZoom(Math.min(19, Math.max(1, map.getZoom() + amount)));
  }
  controls.zoomIn.onclick = () => zoomBy(1);
  controls.zoomOut.onclick = () => zoomBy(-1);
  controls.fit.onclick = fit;
  return {
    setPoints(points, reset = false) {
      const first = !rows.length;
      rows = points;
      if (first || reset) fit();
      draw();
    },
    centerOn(index) {
      if (rows[index]) map.setCenter(coordinate(rows[index]));
    },
    panBy(x, y) {
      map.panBy(-x, -y);
    },
    close() {
      clearTimeout(tileTimeout);
      tiles.remove();
      resize.disconnect();
      overlay.setMap(null);
      maps.event.clearInstanceListeners(map);
      layer.remove();
      delete container.dataset.mapProvider;
    },
  };
}

export function chooseVehicleMap(key, createGoogle, createFallback) {
  let latest;
  let map;
  let closed = false;
  let requested = false;
  function activate(create) {
    if (closed) return;
    authListeners.delete(fallback);
    map?.close();
    map = create();
    if (latest) map.setPoints(latest.points, true);
  }
  function fallback() {
    activate(createFallback);
  }
  function load() {
    if (authFailed) {
      fallback();
      return;
    }
    loadGoogleMaps(key)
      .then((maps) => {
        if (closed) return;
        if (authFailed) {
          fallback();
          return;
        }
        activate(() => createGoogle(maps, fallback));
        authListeners.add(fallback);
      })
      .catch(fallback);
  }
  return {
    setPoints(points, reset = false, keepView = false) {
      latest = { points };
      if (map) map.setPoints(points, reset, keepView);
      else if (!requested) {
        requested = true;
        load();
      }
    },
    centerOn: (index) => map?.centerOn(index),
    panBy: (x, y) => map?.panBy(x, y),
    close() {
      closed = true;
      authListeners.delete(fallback);
      map?.close();
    },
  };
}
