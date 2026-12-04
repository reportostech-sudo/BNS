import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { AsyncLocalStorage } from 'node:async_hooks';

const requestContext = new AsyncLocalStorage();

const emit = (record) => console.log(JSON.stringify({ time: new Date().toISOString(), ...record }));

export function observeRequest(req, res) {
  req.requestId = randomUUID();
  res.setHeader('X-Request-ID', req.requestId);
  const start = performance.now();
  res.once('finish', () => {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (!path.startsWith('/api/') && res.statusCode < 400) return;
    emit({
      event: 'http_request',
      request_id: req.requestId,
      method: req.method,
      path,
      status: res.statusCode,
      duration_ms: Math.round(performance.now() - start),
    });
  });
}

export function withRequestContext(handler) {
  return (req, res) => {
    observeRequest(req, res);
    return requestContext.run({ request_id: req.requestId }, () => handler(req, res));
  };
}

export function logError(error, req) {
  // Do not log bodies, credentials, cookies, query parameters, or SQL parameters.
  emit({
    event: 'request_error',
    request_id: req?.requestId,
    status: error.status || 500,
    code: error.code,
    message: error.status ? error.message : 'Unexpected server failure',
    stack: error.status
      ? undefined
      : String(error.stack || '')
          .split('\n')
          .slice(1)
          .join('\n'),
  });
}

export function instrumentPool(pool) {
  // Instrument clients as well as pool calls, including queries inside transactions.
  pool.on('connect', (client) => {
    const query = client.query.bind(client);
    client.query = (...args) => {
      const start = performance.now(),
        context = requestContext.getStore();
      const finish = () => {
        const duration = Math.round(performance.now() - start);
        if (duration >= 500)
          emit({ event: 'slow_database_query', ...context, duration_ms: duration });
      };
      if (typeof args.at(-1) === 'function') {
        const callback = args.pop();
        return query(...args, (...result) => {
          finish();
          callback(...result);
        });
      }
      try {
        const result = query(...args);
        if (result?.then) return result.finally(finish);
        finish();
        return result;
      } catch (error) {
        finish();
        throw error;
      }
    };
  });
  pool.on('error', (error) => logError(error));
  return pool;
}
