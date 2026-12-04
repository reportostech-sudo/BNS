import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
function setup() {
  const handlers = {},
    menu = { open: true, querySelector: () => ({ focus() {} }) },
    classes = new Set();
  const ctx = {
    sidebarCollapsed: false,
    matchMedia: () => ({ matches: true }),
    localStorage: { setItem() {} },
    close() {
      ctx.closed = true;
    },
    document: {
      addEventListener: (name, fn) => (handlers[name] = fn),
      querySelector: (s) =>
        s === '.layout'
          ? { classList: { add: (c) => classes.add(c) } }
          : s === '#sidebar-toggle'
            ? { setAttribute() {} }
            : s === '.account-menu[open]' && menu.open
              ? menu
              : null,
      querySelectorAll: () => [menu],
    },
  };
  vm.createContext(ctx);
  vm.runInContext(
    source.slice(
      source.lastIndexOf('function collapseMobileSidebar('),
      source.indexOf('async function searchNavigate('),
    ),
    ctx,
  );
  return { ctx, handlers, menu, classes };
}
test('outside tap closes profile and mobile navigation', () => {
  const { ctx, handlers, menu, classes } = setup();
  handlers.click({ target: { closest: () => null } });
  assert.equal(menu.open, false);
  assert.equal(ctx.sidebarCollapsed, true);
  assert(classes.has('sidebar-collapsed'));
});
test('tap within sidebar preserves navigation; Escape dismisses it', () => {
  const { ctx, handlers } = setup();
  handlers.click({ target: { closest: (s) => (s.includes('#workspace-sidebar') ? {} : null) } });
  assert.equal(ctx.sidebarCollapsed, false);
  handlers.keydown({ key: 'Escape' });
  assert.equal(ctx.sidebarCollapsed, true);
});
test('shared popup wiring binds every close control', () => {
  assert(source.includes("querySelectorAll('[data-close],#cancel,#cancel-user,#account-cancel')"));
  assert(!source.includes("querySelector('[data-close]')?.addEventListener('click',close)"));
});
