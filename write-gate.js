export function createWriteGate({ timeoutMs = 30000 } = {}) {
  let busy = false,
    active = 0;
  return {
    get busy() {
      return busy;
    },
    async runWrite(handler) {
      if (busy) throw Object.assign(Error('A local backup is being captured.'), { status: 503 });
      active++;
      try {
        return await handler();
      } finally {
        active--;
      }
    },
    wrap(handler) {
      return async (req, res) => {
        const pathname = new URL(req.url, 'http://localhost').pathname,
          write =
            pathname.startsWith('/api/') &&
            ['POST', 'PATCH', 'DELETE'].includes(req.method) &&
            !(
              ['/api/system/backups', '/api/system/readiness'].includes(pathname) &&
              req.method === 'POST'
            );
        if (write && busy) {
          res.writeHead(503, {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            'Retry-After': '5',
          });
          return res.end(
            JSON.stringify({
              error:
                'A local backup is being captured. Your record was not submitted; retry shortly.',
            }),
          );
        }
        if (write) active++;
        try {
          return await handler(req, res);
        } finally {
          if (write) active--;
        }
      };
    },
    async snapshot(fn) {
      if (busy) throw Object.assign(Error('A backup is already running'), { status: 409 });
      busy = true;
      try {
        const started = Date.now();
        while (active) {
          if (Date.now() - started > timeoutMs)
            throw Object.assign(
              Error(
                'Site records are still being saved. Retry backup after current submissions finish.',
              ),
              { status: 409 },
            );
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        return await fn();
      } finally {
        busy = false;
      }
    },
  };
}
