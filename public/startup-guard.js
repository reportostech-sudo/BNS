(() => {
  let failure = '';
  const fallback = () => document.querySelector('.startup-fallback');
  const showRuntimeFailure = () => {
    if (document.querySelector('.runtime-error')) return;
    const panel = document.createElement('aside');
    panel.className = 'runtime-error';
    panel.setAttribute('role', 'alert');
    panel.innerHTML =
      '<strong>Something went wrong</strong>' +
      '<span>Your saved server data is unchanged. Reload the workspace to recover.</span>' +
      '<div class="runtime-error-actions"><button class="btn" data-runtime-reload>Reload</button><button class="btn secondary" data-runtime-dismiss>Dismiss</button></div>';
    panel.querySelector('[data-runtime-reload]').onclick = () => location.reload();
    panel.querySelector('[data-runtime-dismiss]').onclick = () => panel.remove();
    document.body.append(panel);
  };
  const showFailure = () => {
    const current = fallback();
    if (!current) return;
    current.className = 'startup-fallback startup-error';
    current.innerHTML =
      '<p class="eyebrow">Construction management</p>' +
      '<h1>Workspace could not start</h1>' +
      '<p>A required application file did not load. Check your connection and try again.</p>' +
      (failure ? `<p class="startup-error-detail">${failure}</p>` : '') +
      '<button type="button" class="btn" data-startup-retry>Retry</button>';
    current.querySelector('[data-startup-retry]').onclick = () => location.reload();
  };
  addEventListener(
    'error',
    (event) => {
      if (event.target?.classList?.contains('startup-logo')) {
        event.target.hidden = true;
        return;
      }
      if (!fallback()) {
        if (event instanceof ErrorEvent || event.target?.tagName === 'SCRIPT') showRuntimeFailure();
        return;
      }
      failure = event.target?.src
        ? 'Failed asset: ' + new URL(event.target.src).pathname
        : 'The application reported a startup error.';
      showFailure();
    },
    true,
  );
  addEventListener('unhandledrejection', () => {
    if (!fallback()) return showRuntimeFailure();
    failure = 'The application could not finish initialization.';
    showFailure();
  });
  const timer = setTimeout(showFailure, 12000);
  new MutationObserver(() => {
    if (!fallback()) clearTimeout(timer);
  }).observe(document.querySelector('#app'), { childList: true, subtree: true });
})();
