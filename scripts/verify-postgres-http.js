import pg from '../postgres.js';
import { randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import assert from 'node:assert/strict';

export async function verifyPostgresHttp(connectionString, database) {
  const url = new URL(connectionString);
  url.pathname = '/' + database;
  const port = randomInt(20000, 60000),
    base = `http://127.0.0.1:${port}`;
  const env = {
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: url.href,
    PORT: String(port),
    HOST: '127.0.0.1',
    COOKIE_SECURE: 'false',
    PUBLIC_ORIGIN: '',
    ADMIN_EMAIL: 'postgres-http@test.invalid',
    ADMIN_USERNAME: 'pg-http',
    ADMIN_PASSWORD: 'Postgres-http-password-2026!',
  };
  const server = spawn(process.execPath, ['server.js'], {
    env,
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  server.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  const stopped = new Promise((resolve) => server.once('exit', resolve));
  try {
    let ready = false;
    for (let attempt = 0; attempt < 100 && server.exitCode === null; attempt++) {
      ready = await fetch(base + '/health/ready')
        .then((response) => response.ok)
        .catch(() => false);
      if (ready) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert(ready, 'PostgreSQL HTTP fixture failed to start: ' + stderr);
    const login = await fetch(base + '/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'pg-http', password: env.ADMIN_PASSWORD }),
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    for (const path of [
      '/api/data?include=projects,tasks,expenses',
      '/api/attention',
      '/api/records/expenses?limit=1',
      '/api/records/daily_reports?limit=1',
    ]) {
      const response = await fetch(base + path, { headers: { Cookie: cookie } });
      assert.equal(response.status, 200, path + ': ' + (await response.text()));
      assert.match(response.headers.get('x-request-id'), /^[a-f0-9-]{36}$/);
    }
    const session = await (
      await fetch(base + '/api/session', { headers: { Cookie: cookie } })
    ).json();
    const current = await (
      await fetch(base + '/api/dashboard/layout', { headers: { Cookie: cookie } })
    ).json();
    assert.equal(current.version, 0);
    const widgets = [
      { id: 'attention', visible: true, width: 'half' },
      { id: 'expenses', visible: false, width: 'full' },
    ];
    const saveLayout = () =>
      fetch(base + '/api/dashboard/layout', {
        method: 'PATCH',
        headers: {
          Cookie: cookie,
          'Content-Type': 'application/json',
          'X-CSRF-Token': session.csrf_token,
        },
        body: JSON.stringify({ version: 0, widgets }),
      });
    const layouts = await Promise.all([saveLayout(), saveLayout()]);
    assert.equal(layouts.filter((response) => response.status === 200).length, 1);
    assert.equal(layouts.filter((response) => response.status === 409).length, 1);
    const saved = await (
      await fetch(base + '/api/dashboard/layout', { headers: { Cookie: cookie } })
    ).json();
    assert.equal(saved.widgets[0].id, 'attention');
    assert.equal(saved.widgets.find((widget) => widget.id === 'expenses').visible, false);
    assert.equal((await fetch(base + '/api/dashboard/layout')).status, 401);
    console.log(
      'PostgreSQL personal dashboard persistence and concurrent layout protection passed.',
    );
    const searchResponse = await fetch(base + '/api/search?q=Synthetic', {
      headers: { Cookie: cookie },
    });
    assert.equal(searchResponse.status, 200, await searchResponse.text());
    const db = new pg.Client({ connectionString: url.href });
    await db.connect();
    try {
      const project = (await db.query('SELECT id FROM projects ORDER BY id LIMIT 1')).rows[0].id;
      const actor = (
        await db.query('SELECT id FROM users WHERE email<>$1 ORDER BY id LIMIT 1', [
          env.ADMIN_EMAIL,
        ])
      ).rows[0].id;
      const expenseId = randomUUID();
      await db.query(
        "INSERT INTO expenses(id,project_id,expense_date,category,description,amount,status,submitted_by,created_at) VALUES($1,$2,CURRENT_DATE,'Other','HTTP reminder followup',99,'Pending',$3,now()-interval '4 days')",
        [expenseId, project, actor],
      );
      const reminders = await (
        await fetch(base + '/api/reminders', { headers: { Cookie: cookie } })
      ).json();
      assert.equal(
        reminders.items.find((item) => item.id === expenseId).reminder_stage,
        'escalated',
      );
      const settingsResponse = await fetch(base + '/api/reminders/settings', {
        method: 'PATCH',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ remind_after_hours: 8, escalate_after_hours: 48 }),
      });
      assert.equal(settingsResponse.status, 200);
      const search = await (
        await fetch(base + '/api/search?q=HTTP%20reminder&type=expenses', {
          headers: { Cookie: cookie },
        })
      ).json();
      assert(search.results.some((item) => item.id === expenseId));
      assert(!JSON.stringify(search.results).includes('amount'));
      await db.query("UPDATE expenses SET status='Approved' WHERE id=$1", [expenseId]);
      const resolved = await (
        await fetch(base + '/api/reminders', { headers: { Cookie: cookie } })
      ).json();
      assert(!resolved.items.some((item) => item.id === expenseId));
      const operatorEmail = 'search-operator@test.invalid';
      const operatorResponse = await fetch(base + '/api/users', {
        method: 'POST',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Search operator',
          email: operatorEmail,
          password: 'Search-operator-password!',
          role: 'driver',
          project_ids: [],
        }),
      });
      assert.equal(operatorResponse.status, 201);
      const operator = await operatorResponse.json();
      const assigned = (
        await db.query(
          'UPDATE equipment SET assigned_user_id=$1 WHERE id=(SELECT id FROM equipment ORDER BY id LIMIT 1) RETURNING id,name',
          [operator.id],
        )
      ).rows[0];
      const operatorLogin = await fetch(base + '/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: operatorEmail, password: 'Search-operator-password!' }),
      });
      assert.equal(operatorLogin.status, 200);
      const operatorCookie = operatorLogin.headers.get('set-cookie').split(';')[0];
      const operatorResults = await (
        await fetch(base + '/api/search?' + new URLSearchParams({ q: assigned.name }), {
          headers: { Cookie: operatorCookie },
        })
      ).json();
      assert.equal(operatorResults.results.length, 1);
      assert.equal(operatorResults.results[0].id, assigned.id);
      assert.deepEqual(
        operatorResults.types.map((type) => type.id),
        ['equipment'],
      );
      const forbiddenPolicy = await fetch(base + '/api/reminders/settings', {
        method: 'PATCH',
        headers: { Cookie: operatorCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ remind_after_hours: 1, escalate_after_hours: 2 }),
      });
      assert.equal(forbiddenPolicy.status, 403);
      const portfolioForecast = await fetch(base + '/api/cash-forecast', {
        headers: { Cookie: cookie },
      });
      assert.equal(portfolioForecast.status, 200, await portfolioForecast.clone().text());
      const portfolioData = await portfolioForecast.json();
      assert(portfolioData.projects.some((item) => item.project.id === project));
      const saveCashPlan = () =>
        fetch(base + '/api/cash-forecast?project_id=' + project, {
          method: 'POST',
          headers: {
            Cookie: cookie,
            'Content-Type': 'application/json',
            'X-CSRF-Token': session.csrf_token,
          },
          body: JSON.stringify({
            version: 0,
            rows: [{ month: '2026-12', category: 'Insurance renewal', amount: '1234.50' }],
            note: 'Disposable PostgreSQL cash forecast verification',
          }),
        });
      const cashSaves = await Promise.all([saveCashPlan(), saveCashPlan()]);
      assert.equal(cashSaves.filter((response) => response.status === 200).length, 1);
      assert.equal(cashSaves.filter((response) => response.status === 409).length, 1);
      const projectForecast = await (
        await fetch(base + '/api/cash-forecast?project_id=' + project, {
          headers: { Cookie: cookie },
        })
      ).json();
      assert.equal(projectForecast.revision.version, 1);
      assert.equal(projectForecast.summary.other_planned_cash, '1234.50');
      console.log(
        'PostgreSQL global search, reminder resolution, cash forecasting and concurrent revision protection passed.',
      );
    } finally {
      await db.end();
    }
    const recovered = spawnSync(process.execPath, ['scripts/reset-password.js', env.ADMIN_EMAIL], {
      env,
      encoding: 'utf8',
    });
    assert.equal(recovered.status, 0, recovered.stderr);
    // The generated password remains in this disposable process, never in test logs.
    const password = /Temporary password \(shown once\): (\S+)/.exec(recovered.stdout)?.[1];
    assert(password);
    assert.equal((await fetch(base + '/api/data', { headers: { Cookie: cookie } })).status, 401);
    const next = await fetch(base + '/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'pg-http', password }),
    });
    assert.equal(next.status, 200);
    console.log(
      'PostgreSQL HTTP startup, scoped overview, request IDs and operator recovery passed.',
    );
  } finally {
    if (server.exitCode === null) server.kill('SIGTERM');
    await stopped;
  }
}
