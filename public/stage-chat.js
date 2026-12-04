import { newSubmissionId } from './field-drafts.js?v=machineretry1';
const e = (v) =>
    String(v ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    ),
  url = (f) => '/api/stage-chat-files/' + encodeURIComponent(f.id);
const when = (v) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kathmandu',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(v));
export function stageChatMessages(messages, userId) {
  return (
    messages
      .map(
        (m) =>
          '<article class="stage-chat-bubble ' +
          (m.actor_id === userId ? 'mine' : '') +
          '"><div class="stage-chat-sender">' +
          e(m.actor_id === userId ? 'You' : m.actor_name) +
          '</div>' +
          (m.message ? '<p>' + e(m.message) + '</p>' : '') +
          ((m.attachments || []).length
            ? '<div class="stage-chat-photos">' +
              m.attachments
                .map(
                  (f) =>
                    '<button type="button" data-stage-photo="' +
                    e(f.id) +
                    '" aria-label="View photo ' +
                    e(f.name) +
                    '"><img src="' +
                    url(f) +
                    '" alt="' +
                    e(f.name) +
                    '" loading="lazy"></button>',
                )
                .join('') +
              '</div>'
            : '') +
          '<time datetime="' +
          e(m.created_at) +
          '">' +
          e(when(m.created_at)) +
          '</time></article>',
      )
      .join('') ||
    '<p class="stage-chat-empty">Start the conversation. Share site updates, questions or photos.</p>'
  );
}
const readPhoto = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, data: String(reader.result).split(',')[1] });
    reader.onerror = () => reject(Error('Could not read photo. Select it again.'));
    reader.readAsDataURL(file);
  });
export async function loadStageChat({ root, stage, api, user, modal }) {
  let selected = [],
    previews = [],
    reference = newSubmissionId(),
    sending = false,
    loading = false,
    refreshPending = false,
    signature = '',
    first = true,
    timer;
  root.innerHTML =
    '<div class="stage-chat-heading"><div><h3>' +
    e(stage.title) +
    ' · Chat</h3><small data-chat-status>Connecting…</small></div><button type="button" class="linkbutton" data-chat-refresh>Refresh</button></div><div class="stage-chat-thread" role="log" aria-label="Stage messages" aria-live="polite"></div><form class="stage-chat-composer"><label class="field">Message<textarea name="message" rows="2" maxlength="2000" placeholder="Write a message or add photos…"></textarea></label><div class="stage-chat-selected"></div><div class="stage-chat-sendbar"><label class="stage-chat-attach">＋ Photos<input name="photos" type="file" accept="image/jpeg,image/png,image/webp" multiple></label><small>5 photos · 5 MB each · 10 MB total</small><button class="btn" type="submit">Send</button></div><p class="form-error" role="alert"></p></form>';
  const thread = root.querySelector('.stage-chat-thread'),
    form = root.querySelector('form'),
    status = root.querySelector('[data-chat-status]'),
    error = form.querySelector('.form-error');
  const release = () => {
    previews.forEach((v) => URL.revokeObjectURL(v));
    previews = [];
  };
  const selectedView = () => {
    release();
    root.querySelector('.stage-chat-selected').innerHTML = selected
      .map((file, index) => {
        const src = URL.createObjectURL(file);
        previews.push(src);
        return (
          '<div><img src="' +
          src +
          '" alt="' +
          e(file.name) +
          '"><button type="button" data-remove-photo="' +
          index +
          '" aria-label="Remove ' +
          e(file.name) +
          '">×</button></div>'
        );
      })
      .join('');
    root.querySelectorAll('[data-remove-photo]').forEach(
      (b) =>
        (b.onclick = () => {
          selected.splice(Number(b.dataset.removePhoto), 1);
          selectedView();
        }),
    );
  };
  const refresh = async (forceBottom = false) => {
    if (!root.isConnected) return;
    if (loading) {
      if (forceBottom) refreshPending = true;
      return;
    }
    loading = true;
    try {
      const result = await api('timeline/' + stage.id + '/messages');
      if (!root.isConnected) return;
      const next = JSON.stringify(result.messages),
        bottom =
          first || forceBottom || thread.scrollHeight - thread.scrollTop - thread.clientHeight < 80,
        position = thread.scrollTop;
      if (next !== signature) {
        signature = next;
        thread.innerHTML = stageChatMessages(result.messages, user?.id);
        thread.querySelectorAll('[data-stage-photo]').forEach(
          (button) =>
            (button.onclick = () => {
              const file = result.messages
                .flatMap((m) => m.attachments || [])
                .find((f) => f.id === button.dataset.stagePhoto);
              if (!file) return;
              modal(
                '<div class="modal-header"><h2>' +
                  e(file.name) +
                  '</h2><button type="button" data-close aria-label="Close">×</button></div><div class="detail-body stage-photo-view"><img src="' +
                  url(file) +
                  '" alt="' +
                  e(file.name) +
                  '"></div><div class="modal-footer"><a class="btn secondary" href="' +
                  url(file) +
                  '" target="_blank" rel="noopener">Open full photo</a><button type="button" class="btn" data-close>Close</button></div>',
              );
            }),
        );
        thread.querySelectorAll('img').forEach(
          (img) =>
            (img.onload = () => {
              if (bottom) thread.scrollTop = thread.scrollHeight;
            }),
        );
        thread.scrollTop = bottom ? thread.scrollHeight : position;
      }
      first = false;
      status.textContent = result.total + ' messages · refreshes automatically';
    } catch (err) {
      status.textContent = 'Could not refresh · retrying';
      if (first) error.textContent = err.message;
    } finally {
      loading = false;
      if (refreshPending && root.isConnected) {
        refreshPending = false;
        void refresh(true);
      }
    }
  };
  form.elements.photos.onchange = () => {
    if (sending) return;
    const files = [...form.elements.photos.files];
    if (
      files.length > 5 ||
      files.some((f) => f.size > 5 * 1024 * 1024 || !f.size) ||
      files.reduce((n, f) => n + f.size, 0) > 10 * 1024 * 1024
    ) {
      error.textContent = 'Choose up to 5 photos, 5 MB each and 10 MB total.';
      form.elements.photos.value = '';
      return;
    }
    selected = files;
    error.textContent = '';
    selectedView();
  };
  form.elements.message.onkeydown = (event) => {
    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.isComposing &&
      typeof matchMedia === 'function' &&
      matchMedia('(pointer:fine)').matches
    ) {
      event.preventDefault();
      form.requestSubmit();
    }
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (sending) return;
    const message = form.elements.message.value.trim();
    if (!message && !selected.length) {
      error.textContent = 'Write a message or choose photos.';
      return;
    }
    sending = true;
    const send = form.querySelector('[type=submit]');
    send.disabled = true;
    send.textContent = 'Sending…';
    form.elements.message.disabled = true;
    form.elements.photos.disabled = true;
    root.querySelectorAll('[data-remove-photo]').forEach((b) => (b.disabled = true));
    error.textContent = '';
    try {
      const attachments = await Promise.all(selected.map(readPhoto));
      await api('timeline/' + stage.id + '/messages', 'POST', {
        message,
        attachments,
        request_id: reference,
      });
      reference = newSubmissionId();
      form.elements.message.value = '';
      form.elements.photos.value = '';
      selected = [];
      selectedView();
      await refresh(true);
    } catch (err) {
      error.textContent = err.message + ' Your message and photos are kept here; retry sending.';
    } finally {
      sending = false;
      if (root.isConnected) {
        send.disabled = false;
        send.textContent = 'Send';
        form.elements.message.disabled = false;
        form.elements.photos.disabled = false;
        root.querySelectorAll('[data-remove-photo]').forEach((b) => (b.disabled = false));
      }
    }
  };
  root.querySelector('[data-chat-refresh]').onclick = () => refresh();
  await refresh(true);
  if (
    root.isConnected &&
    typeof matchMedia === 'function' &&
    matchMedia('(max-width:750px)').matches
  )
    root.scrollIntoView({ block: 'start' });
  const poll = async () => {
    if (!root.isConnected) {
      release();
      clearTimeout(timer);
      return;
    }
    if (!sending && document.visibilityState !== 'hidden') await refresh();
    timer = setTimeout(poll, 8000);
  };
  if (root.isConnected) timer = setTimeout(poll, 8000);
}
