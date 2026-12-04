const DB_NAME = 'nirman-field-v1';
const DB_VERSION = 1;
const QUEUE = 'queue';
const CACHE = 'context';
const cacheable =
  /^(session$|settings$|ai\/settings$|access-catalog$|attention$|dashboard\/layout$|data\?|screen-data|records\/(daily_reports|tasks)|labour|site-resources|procurement|quality|safety|timeline|projects\/[^/]+\/material-use)/;
const queueable =
  /^(daily_reports|tasks|labour\/(attendance|muster)|site-resources\/equipment-logs|projects\/[^/]+\/material-use|quality|safety)(\/|$)/;

const openDb = () =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(QUEUE)) db.createObjectStore(QUEUE, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(CACHE)) db.createObjectStore(CACHE, { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
  });
const request = (store, method, value) =>
  new Promise((resolve, reject) => {
    const operation = store[method](value);
    operation.onerror = () => reject(operation.error);
    operation.onsuccess = () => resolve(operation.result);
  });
const store = async (name, mode, work) => {
  const db = await openDb();
  try {
    const transaction = db.transaction(name, mode);
    return await work(transaction.objectStore(name));
  } finally {
    db.close();
  }
};
const all = (name) => store(name, 'readonly', (s) => request(s, 'getAll'));
const put = (name, value) => store(name, 'readwrite', (s) => request(s, 'put', value));
const remove = (name, key) => store(name, 'readwrite', (s) => request(s, 'delete', key));
const clear = (name) => store(name, 'readwrite', (s) => request(s, 'clear'));
const networkError = (error) => error instanceof TypeError || !navigator.onLine;
const base64Bytes = (value) => Math.floor(String(value || '').length * 0.75);

async function compressPhoto(file) {
  if (!file?.type?.startsWith('image/') || !file.data || base64Bytes(file.data) < 300000)
    return file;
  try {
    const blob = await (await fetch(`data:${file.type};base64,${file.data}`)).blob();
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const output = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.78));
    if (!output || output.size >= blob.size) return file;
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => resolve(String(reader.result).split(',')[1]);
      reader.readAsDataURL(output);
    });
    return { ...file, name: file.name.replace(/\.[^.]+$/, '') + '.jpg', type: 'image/jpeg', data };
  } catch {
    return file;
  }
}
async function prepareBody(value) {
  if (Array.isArray(value)) return Promise.all(value.map(prepareBody));
  if (!value || typeof value !== 'object') return value;
  if (value.type?.startsWith?.('image/') && value.data) return compressPhoto(value);
  return Object.fromEntries(
    await Promise.all(
      Object.entries(value).map(async ([key, item]) => [key, await prepareBody(item)]),
    ),
  );
}

export function createOfflineField({ toast, refresh }) {
  const installable = isSecureContext && 'serviceWorker' in navigator;
  let account = sessionStorage.getItem('nirman-offline-account') || '',
    csrf = '',
    syncing = false,
    button,
    panel;
  const scoped = (path) => `${account}:${path}`;
  const items = async () => (await all(QUEUE)).filter((item) => item.account === account);
  const update = async () => {
    if (!button) return;
    if (!installable) {
      button.dataset.state = 'conflict';
      button.innerHTML = '<span class="offline-dot"></span><span>HTTPS required for offline</span>';
      return;
    }
    const queued = await items();
    const conflicts = queued.filter((item) => item.state === 'Conflict').length;
    button.dataset.state = conflicts
      ? 'conflict'
      : navigator.onLine
        ? queued.length
          ? 'syncing'
          : 'online'
        : 'offline';
    button.innerHTML = `<span class="offline-dot"></span><span>${navigator.onLine ? (queued.length ? `${queued.length} pending` : 'Online') : `Offline${queued.length ? ` · ${queued.length} pending` : ''}`}${conflicts ? ` · ${conflicts} conflict` : ''}</span>`;
    if (panel?.open) drawPanel(queued);
  };
  const drawPanel = (queued) => {
    if (!installable) {
      panel.innerHTML =
        '<div class="offline-panel-head"><div><strong>Offline setup required</strong><small>This address is not a secure browser origin.</small></div><button aria-label="Close sync status">×</button></div><div class="offline-panel-body"><p>Open Nirman through HTTPS, or use localhost on this computer. Browsers do not permit offline application workers on an HTTP LAN address.</p></div>';
      panel.querySelector('[aria-label="Close sync status"]').onclick = () => {
        panel.open = false;
      };
      return;
    }
    panel.innerHTML = `<div class="offline-panel-head"><div><strong>Field sync</strong><small>${navigator.onLine ? 'Connected' : 'Working without connection'}</small></div><button aria-label="Close sync status">×</button></div><div class="offline-panel-body">${queued.map((item) => `<article><strong>${item.method} ${item.path}</strong><small>${item.state} · ${new Date(item.created_at).toLocaleString()}</small>${item.error ? `<p>${item.error}</p>` : ''}${item.state === 'Conflict' ? `<button data-discard="${item.id}" class="linkbutton danger">Discard local change</button>` : ''}</article>`).join('') || '<p>Everything is synchronized.</p>'}</div>${queued.length && navigator.onLine ? '<button class="btn" id="offline-retry">Sync now</button>' : ''}`;
    panel.querySelector('[aria-label="Close sync status"]').onclick = () => {
      panel.open = false;
    };
    panel.querySelector('#offline-retry')?.addEventListener('click', sync);
    panel.querySelectorAll('[data-discard]').forEach(
      (control) =>
        (control.onclick = async () => {
          await remove(QUEUE, control.dataset.discard);
          await update();
        }),
    );
  };
  const sync = async () => {
    if (syncing || !navigator.onLine || !account || !csrf) return;
    syncing = true;
    let attempted = 0;
    try {
      const pending = await items();
      attempted = pending.length;
      for (const item of pending) {
        if (item.state === 'Conflict') continue;
        try {
          const response = await fetch('/api/' + item.path, {
            method: item.method,
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
            body: JSON.stringify(item.body),
          });
          if (response.ok) await remove(QUEUE, item.id);
          else if (response.status === 409 || response.status === 412)
            await put(QUEUE, {
              ...item,
              state: 'Conflict',
              error: (await response.json().catch(() => ({}))).error || 'Server record changed',
            });
          else if (response.status === 401 || response.status === 403) break;
          else
            await put(QUEUE, {
              ...item,
              state: 'Failed',
              error:
                (await response.json().catch(() => ({}))).error ||
                `Sync failed (${response.status})`,
            });
        } catch (error) {
          if (networkError(error)) break;
          await put(QUEUE, { ...item, state: 'Failed', error: error.message });
        }
      }
    } finally {
      syncing = false;
      await update();
      if (attempted && !(await items()).length) refresh?.().catch(() => {});
    }
  };
  return {
    configure(user, token) {
      account = user?.id || '';
      csrf = token || '';
      if (account) sessionStorage.setItem('nirman-offline-account', account);
      else sessionStorage.removeItem('nirman-offline-account');
      update().catch(() => {});
      if (account && navigator.onLine) sync();
    },
    async call(path, method, body, online) {
      const prepared = body ? await prepareBody(body) : body;
      try {
        const result = await online(prepared);
        if (method === 'GET' && account && cacheable.test(path))
          await put(CACHE, {
            key: scoped(path),
            account,
            path,
            value: result,
            saved_at: Date.now(),
          });
        return result;
      } catch (error) {
        if (method === 'GET' && account && networkError(error) && cacheable.test(path)) {
          const cached = await store(CACHE, 'readonly', (s) => request(s, 'get', scoped(path)));
          if (cached) return cached.value;
        }
        if (method === 'POST' && account && networkError(error) && queueable.test(path)) {
          const id = crypto.randomUUID();
          const queuedBody = { ...prepared, submission_id: prepared?.submission_id || id };
          await put(QUEUE, {
            id,
            account,
            path,
            method,
            body: queuedBody,
            state: 'Queued',
            created_at: new Date().toISOString(),
          });
          await update();
          toast?.('Saved offline. It will sync when connection returns.');
          return { ...queuedBody, id, offline_queued: true, status: 'Queued' };
        }
        throw error;
      }
    },
    mount() {
      if (button) return;
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'offline-status';
      button.setAttribute('aria-label', 'Field synchronization status');
      panel = document.createElement('dialog');
      panel.className = 'offline-panel';
      button.onclick = async () => {
        panel.open = true;
        drawPanel(await items());
      };
      document.body.append(button, panel);
      window.addEventListener('online', () => {
        update();
        sync();
      });
      window.addEventListener('offline', update);
      update();
    },
    sync,
    async clearAccount() {
      if (!account) return;
      for (const item of await all(QUEUE))
        if (item.account === account) await remove(QUEUE, item.id);
      for (const item of await all(CACHE))
        if (item.account === account) await remove(CACHE, item.key);
      account = '';
      csrf = '';
      sessionStorage.removeItem('nirman-offline-account');
      await update();
    },
    async clearAll() {
      await Promise.all([clear(QUEUE), clear(CACHE)]);
      account = '';
      csrf = '';
      sessionStorage.removeItem('nirman-offline-account');
      await update();
    },
  };
}
