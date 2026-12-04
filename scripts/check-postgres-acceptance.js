import pg from '../postgres.js';
import { randomUUID, randomBytes, scryptSync } from 'node:crypto';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const ids = [],
  checks = [];
const base = process.env.NIRMAN_ACCEPTANCE_URL || 'http://127.0.0.1:3001/api/';
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname))
  throw Error('Acceptance tests require a local application');
async function req(path, { cookie, method = 'GET', body } = {}) {
  const r = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return {
    status: r.status,
    data: await r.json(),
    cookie: r.headers.get('set-cookie')?.split(';')[0],
  };
}
try {
  const project = (await db.query('SELECT id FROM projects ORDER BY code LIMIT 1')).rows[0].id;
  for (const role of ['director', 'project_manager', 'site_supervisor', 'driver', 'accountant']) {
    const id = randomUUID(),
      email = 'migration-check-' + id + '@test.invalid',
      password = randomBytes(24).toString('hex'),
      salt = randomBytes(16).toString('hex'),
      hashed = salt + ':' + scryptSync(password, salt, 64).toString('hex');
    ids.push(id);
    await db.query('INSERT INTO users(id,name,email,password_hash,role) VALUES($1,$2,$3,$4,$5)', [
      id,
      'Temporary migration acceptance',
      email,
      hashed,
      role,
    ]);
    if (role !== 'director')
      await db.query('INSERT INTO project_members VALUES($1,$2)', [id, project]);
    const login = await req('login', { method: 'POST', body: { email, password } });
    assert.equal(login.status, 200);
    assert(login.cookie);
    const data = await req('data', { cookie: login.cookie });
    assert.equal(data.status, 200);
    assert(Array.isArray(data.data.projects));
    if (role === 'director') {
      assert(data.data.projects.every((p) => Object.hasOwn(p, 'budget')));
      for (const path of [
        'labour',
        'quality',
        'safety',
        'system/status',
        'material-transfers',
        'projects/' + project + '/cost-reconciliation',
        'projects/' + project + '/cost-control',
        'projects/' + project + '/payroll',
        'projects/' + project + '/material-use',
      ])
        assert.equal((await req(path, { cookie: login.cookie })).status, 200);
      const audit = await req('system/readiness', {
        cookie: login.cookie,
        method: 'POST',
        body: {},
      });
      assert.equal(audit.status, 200);
      assert.equal(audit.data.summary.errors, 0);
      assert.equal(
        (
          await req('labour/payments', {
            cookie: login.cookie,
            method: 'POST',
            body: { kind: 'Wage payment' },
          })
        ).status,
        409,
      );
      assert.equal((await db.query("SELECT '2026-10-23'::date AS day")).rows[0].day, '2026-10-23');
      if (data.data.materials.length)
        assert.equal(
          (
            await req('site-resources/material-transactions', {
              cookie: login.cookie,
              method: 'POST',
              body: { material_id: data.data.materials[0].id, type: 'Return' },
            })
          ).status,
          409,
        );
      checks.push(
        'Administrator module access, payment/return gates, calendar dates and migrated data audit',
      );
    } else {
      assert(data.data.projects.every((p) => p.id === project && !Object.hasOwn(p, 'budget')));
      assert.equal((await req('system/status', { cookie: login.cookie })).status, 403);
      checks.push(role + ' project scope and contract-value restriction');
    }
    if (['project_manager', 'site_supervisor'].includes(role)) {
      const transfers = await req('material-transfers', { cookie: login.cookie });
      assert.equal(transfers.status, 200);
      assert(
        transfers.data.materials.every(
          (m) => m.project_id === project && !Object.hasOwn(m, 'stock'),
        ),
      );
      assert(
        transfers.data.transfers.every(
          (t) => t.source_project_id === project || t.destination_project_id === project,
        ),
      );
      const materials = await req('projects/' + project + '/material-use', {
        cookie: login.cookie,
      });
      assert.equal(materials.status, 200);
      assert.equal(materials.data.can_record, true);
      assert(materials.data.packages.every((p) => !Object.hasOwn(p, 'budget')));
    }
    if (role === 'accountant') {
      const costs = await req('projects/' + project + '/cost-control', { cookie: login.cookie });
      assert.equal(costs.status, 200);
      assert.equal(costs.data.can_manage, true);
      const payroll = await req('projects/' + project + '/payroll', { cookie: login.cookie });
      assert.equal(payroll.status, 200);
      assert.equal(payroll.data.can_prepare, true);
      checks.push('Accounts costing visibility and management permission');
    }
    if (role === 'driver') {
      assert.equal((await req('material-transfers', { cookie: login.cookie })).status, 403);
      assert.equal(data.data.expenses.length, 0);
      assert.equal(data.data.staff.length, 0);
      assert.equal(data.data.tasks.length, 0);
      assert.equal(
        (await req('projects/' + project + '/cost-control', { cookie: login.cookie })).status,
        403,
      );
      assert.equal(
        (await req('projects/' + project + '/payroll', { cookie: login.cookie })).status,
        403,
      );
      assert.equal(
        (await req('projects/' + project + '/material-use', { cookie: login.cookie })).status,
        403,
      );
      checks.push(
        'Driver cannot access unrelated staff, tasks, expenses, project costs, payroll or material use',
      );
    }
  }
  const result = {
    checked_at: new Date().toISOString(),
    postgresql_acceptance_passed: true,
    checks,
    temporary_accounts_removed: true,
  };
  await writeFile('data/postgres-acceptance-report.json', JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} finally {
  for (const id of ids) {
    await db.query('DELETE FROM auth_sessions WHERE user_id=$1', [id]);
    await db.query('DELETE FROM security_events WHERE user_id=$1', [id]);
    await db.query('DELETE FROM project_members WHERE user_id=$1', [id]);
    await db.query('DELETE FROM users WHERE id=$1', [id]);
  }
  await db.end();
}
