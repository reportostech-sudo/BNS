import test from 'node:test';
import assert from 'node:assert/strict';
import { validateProductionEnvironment } from '../production-config.js';
import { createClientIpResolver } from '../client-ip.js';
const valid = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://user:password@private-db/company',
  COOKIE_SECURE: 'true',
  PUBLIC_ORIGIN: 'https://company.example',
};
test('production refuses demo mode, insecure cookies, invalid origins and the Windows-managed database', () => {
  assert.doesNotThrow(() => validateProductionEnvironment(valid));
  assert.doesNotThrow(() => validateProductionEnvironment({}));
  for (const change of [
    { DATABASE_URL: '' },
    { DATABASE_URL: 'https://db.example' },
    { COOKIE_SECURE: 'false' },
    { PUBLIC_ORIGIN: 'http://company.example' },
    { PUBLIC_ORIGIN: 'https://company.example/path' },
    { MANAGED_LOCAL_POSTGRES: 'true' },
  ])
    assert.throws(() => validateProductionEnvironment({ ...valid, ...change }));
});
test('client IP ignores spoofed forwarding headers except through explicitly trusted proxies', () => {
  const req = (peer, forwarded) => ({
    socket: { remoteAddress: peer },
    headers: { 'x-forwarded-for': forwarded },
  });
  assert.equal(createClientIpResolver({})(req('127.0.0.1', '203.0.113.4')), '127.0.0.1');
  const resolve = createClientIpResolver({
    TRUST_PROXY_HOPS: '1',
    TRUSTED_PROXY_CIDRS: '10.0.0.0/8',
  });
  assert.equal(resolve(req('10.0.0.2', '198.51.100.7, 203.0.113.4')), '203.0.113.4');
  assert.equal(resolve(req('198.51.100.2', '203.0.113.4')), '198.51.100.2');
  assert.equal(resolve(req('::ffff:10.0.0.2', 'invalid')), '10.0.0.2');
  assert.throws(() => createClientIpResolver({ TRUST_PROXY_HOPS: '1' }));
  assert.throws(() =>
    createClientIpResolver({ TRUST_PROXY_HOPS: '1', TRUSTED_PROXY_CIDRS: '0.0.0.0/0' }),
  );
});
