import { escapeHtml as e } from './ui-utils.js';
import { mountVehicleMap } from './vehicle-route-map.js?v=live-gps1';

export const fleetMapMarkup = (
  single = false,
) => `<section class="card fleet-map-section" data-fleet-map-section aria-labelledby="fleet-map-title">
  <div class="card-head"><div><h2 id="fleet-map-title">${single ? 'Live vehicle map' : 'Fleet map'}</h2><p data-fleet-map-count></p></div>
    ${single ? '<label><input type="checkbox" data-follow-vehicle checked> Follow vehicle</label>' : ''}
  </div>
  <p class="empty" data-fleet-map-empty hidden>${single ? 'Waiting for the first GPS position.' : 'No vehicles with a GPS position match these filters.'}</p>
  <div class="vehicle-route fleet-map-viewport" data-fleet-map-viewport hidden>
    <div class="vehicle-route-tiles" data-route-tiles aria-hidden="true"></div>
    <div class="fleet-map-surface" data-fleet-map-surface tabindex="0" role="group"
      aria-label="${single ? 'Live vehicle map' : 'Fleet map'}. Use the arrow keys to pan or focus a vehicle marker for details."></div>
    <div class="vehicle-route-controls">
      <button type="button" class="btn secondary" data-route-zoom-in aria-label="Zoom in">+</button>
      <button type="button" class="btn secondary" data-route-zoom-out aria-label="Zoom out">−</button>
      <button type="button" class="btn secondary" data-route-fit>${single ? 'Center vehicle' : 'Fit vehicles'}</button>
    </div>
    <section class="fleet-map-popup" data-fleet-map-popup aria-label="Vehicle map details" hidden>
      <button class="linkbutton fleet-map-popup-close" type="button" data-close-marker aria-label="Close vehicle details">×</button>
      <div data-fleet-map-details></div>
    </section>
    <p class="vehicle-route-fallback" data-route-fallback hidden>Base map unavailable</p>
    <a class="vehicle-route-attribution" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>
  </div>
</section>`;

export function mountFleetMap(root, { openVehicle, statusBadge, units, updated, googleMaps }) {
  const viewport = root.querySelector('[data-fleet-map-viewport]');
  const surface = root.querySelector('[data-fleet-map-surface]');
  const tiles = root.querySelector('[data-route-tiles]');
  const count = root.querySelector('[data-fleet-map-count]');
  const empty = root.querySelector('[data-fleet-map-empty]');
  const popup = root.querySelector('[data-fleet-map-popup]');
  const details = root.querySelector('[data-fleet-map-details]');
  const follow = root.querySelector('[data-follow-vehicle]');
  let rows = [];
  let markers = new Map();
  let groups = new Map();
  let selectedKey;
  let shown;
  let drag;
  let pendingFocus;
  let followedPosition;

  function focusMarker() {
    if (!pendingFocus) return false;
    const key = [...groups].find(([, group]) =>
      group.vehicles.some((row) => row.id === pendingFocus),
    )?.[0];
    if (!key) return false;
    pendingFocus = undefined;
    markers.get(key).focus({ preventScroll: true });
    return true;
  }

  function show(key) {
    const group = groups.get(key);
    if (!group) return;
    if (selectedKey !== key) markers.get(selectedKey)?.setAttribute('aria-expanded', 'false');
    selectedKey = key;
    markers.get(key)?.setAttribute('aria-expanded', 'true');
    popup.hidden = false;
    const html = group.vehicles
      .map(
        (row) => `<article>
      <strong>${e(row.registration)}</strong>
      <span class="fleet-map-vehicle-name">${e(row.name)} · ${e(row.project_name || 'Unassigned')}</span>
      <div class="fleet-map-vehicle-status">${statusBadge(row.status)}
        <span>${units(row.position.speed_kph, 'km/h')}</span>
      </div>
      <p>Last GPS fix ${e(updated.format(new Date(row.fix_at)))}</p>
      ${openVehicle ? `<button class="linkbutton" type="button" data-map-details="${e(row.id)}">View details</button>` : ''}
    </article>`,
      )
      .join('');
    if (shown !== html) {
      details.innerHTML = html;
      shown = html;
    }
  }

  function hide(refocus = false) {
    const marker = markers.get(selectedKey);
    marker?.setAttribute('aria-expanded', 'false');
    popup.hidden = true;
    selectedKey = undefined;
    if (refocus) {
      // Return focus without reopening the same panel.
      if (marker) {
        marker.onfocus = null;
        marker.focus({ preventScroll: true });
        marker.onfocus = () => show(marker.dataset.group);
      } else surface.focus({ preventScroll: true });
    }
  }

  function drawMarkers(points, width, height) {
    if (!width || !height || points.length !== rows.length) return;
    if (follow?.checked && points.length) {
      const position = rows[0].position;
      const { x, y } = points[0];
      const moved =
        followedPosition &&
        (position.latitude !== followedPosition.latitude ||
          position.longitude !== followedPosition.longitude);
      followedPosition = position;
      if (moved && (x < 40 || y < 40 || x > width - 40 || y > height - 40)) {
        map.centerOn(0);
        return;
      }
    }
    const grouped = [];
    points.forEach(({ x, y }, index) => {
      if (x < 0 || y < 0 || x > width || y > height) return;
      const nearby = grouped.find((group) => Math.hypot(group.x - x, group.y - y) < 32);
      if (nearby) nearby.vehicles.push(rows[index]);
      else grouped.push({ x, y, vehicles: [rows[index]] });
    });
    groups = new Map(
      grouped.map((group) => [group.vehicles.map((row) => row.id).join(':'), group]),
    );
    for (const [key, button] of markers) {
      if (!groups.has(key)) {
        button.remove();
        markers.delete(key);
      }
    }
    for (const [key, group] of groups) {
      const clustered = group.vehicles.length > 1;
      const first = group.vehicles[0];
      let button = markers.get(key);
      if (!button) {
        button = document.createElement('button');
        button.type = 'button';
        button.className = 'fleet-map-marker';
        button.dataset.group = key;
        button.setAttribute('aria-expanded', 'false');
        button.onpointerenter = (event) => {
          if (event.pointerType !== 'touch') show(key);
        };
        button.onfocus = () => show(key);
        button.onclick = () => show(key);
        markers.set(key, button);
        surface.append(button);
      }
      button.dataset.markerKind = clustered ? 'group' : first.status;
      button.setAttribute(
        'aria-label',
        clustered
          ? `${group.vehicles.length} vehicles at this location`
          : `${first.registration} · ${first.name} · ${first.status}`,
      );
      button.textContent = clustered ? String(group.vehicles.length) : '';
      button.style.left = group.x + 'px';
      button.style.top = group.y + 'px';
    }
    if (selectedKey && groups.has(selectedKey)) show(selectedKey);
    else if (selectedKey) hide();
    focusMarker();
  }

  const map = mountVehicleMap(viewport, surface, drawMarkers, undefined, googleMaps);
  if (follow)
    follow.onchange = () => {
      if (follow.checked && rows.length) {
        followedPosition = rows[0].position;
        map.centerOn(0);
      }
    };
  root.querySelector('[data-close-marker]').onclick = () => hide(true);
  details.onclick = (event) => {
    const button = event.target.closest('[data-map-details]');
    if (button) openVehicle(button.dataset.mapDetails);
  };
  viewport.onkeydown = (event) => {
    if (event.key === 'Escape' && !popup.hidden) {
      event.preventDefault();
      hide(true);
    }
  };
  surface.onkeydown = (event) => {
    if (event.target !== surface) return;
    const offsets = {
      ArrowLeft: [80, 0],
      ArrowRight: [-80, 0],
      ArrowUp: [0, 80],
      ArrowDown: [0, -80],
    };
    if (Object.hasOwn(offsets, event.key)) {
      event.preventDefault();
      map.panBy(...offsets[event.key]);
    }
  };
  surface.onpointerdown = (event) => {
    if (!event.isPrimary || event.button !== 0 || event.target !== surface) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, dy: 0 };
    surface.setPointerCapture(event.pointerId);
  };
  surface.onpointermove = (event) => {
    if (drag?.id !== event.pointerId) return;
    drag.dx = event.clientX - drag.x;
    drag.dy = event.clientY - drag.y;
    const offset = `translate(${drag.dx}px, ${drag.dy}px)`;
    surface.style.transform = offset;
    tiles.style.transform = offset;
  };
  function endDrag(event) {
    if (drag?.id !== event.pointerId) return;
    if (event.type === 'pointerup' && Math.hypot(drag.dx, drag.dy) > 2) map.panBy(drag.dx, drag.dy);
    else if (event.type === 'pointerup') hide();
    surface.style.transform = '';
    tiles.style.transform = '';
    drag = null;
  }
  surface.onpointerup = endDrag;
  surface.onpointercancel = endDrag;
  surface.onlostpointercapture = endDrag;

  return {
    update(visible) {
      const next = visible.filter((row) => row.position);
      const membershipChanged =
        next.length !== rows.length || next.some((row, index) => row.id !== rows[index].id);
      rows = next;
      count.textContent = follow
        ? rows.length
          ? `${rows[0].status} · ${units(rows[0].position.speed_kph, 'km/h')} · Last GPS fix ${updated.format(new Date(rows[0].fix_at))}`
          : ''
        : `${rows.length} of ${visible.length} matching vehicles on map`;
      if (follow) follow.disabled = !rows.length;
      empty.hidden = Boolean(rows.length);
      viewport.hidden = !rows.length;
      if (rows.length) map.setPoints(rows, membershipChanged, true);
      else {
        followedPosition = undefined;
        hide();
      }
    },
    focusVehicle(id) {
      pendingFocus = id;
      if (!focusMarker()) surface.focus({ preventScroll: true });
    },
    close: map.close,
  };
}
