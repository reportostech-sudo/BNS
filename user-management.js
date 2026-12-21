import { randomUUID } from 'node:crypto';
import { passwordPolicy } from './security.js';
import { roles, validatePermissions, effectivePermissions } from './access.js';
export function publicUser(u, members) {
  const { password_hash, ...safe } = u;
  return {
    ...safe,
    head_office_accounts: u.head_office_accounts === true,
    permissions: u.permissions ?? null,
    effective_permissions: effectivePermissions(u),
    project_ids: members.filter((m) => m.user_id === u.id).map((m) => m.project_id),
  };
}
export function validateUser(body, projects, existing) {
  const name = String(body.name || '').trim(),
    email = String(body.email || '')
      .trim()
      .toLowerCase(),
    role = body.role;
  if (
    !name ||
    name.length > 100 ||
    email.length > 254 ||
    !/^\S+@\S+\.\S+$/.test(email) ||
    !roles.includes(role)
  )
    throw Object.assign(Error('Provide a name, valid email and supported role.'), { status: 400 });
  if (
    !existing &&
    (typeof body.password !== 'string' || body.password.length < 12 || body.password.length > 200)
  )
    throw Object.assign(Error('Password must contain 12–200 characters.'), { status: 400 });
  if (!existing) passwordPolicy(body.password);
  if (
    !Array.isArray(body.project_ids) ||
    body.project_ids.some((id) => !projects.some((p) => p.id === id)) ||
    new Set(body.project_ids).size !== body.project_ids.length
  )
    throw Object.assign(Error('Select valid, unique project assignments.'), { status: 400 });
  if (!validatePermissions(body.permissions ?? null))
    throw Object.assign(Error('Unsupported permission selection.'), { status: 400 });
  const permissions = body.permissions ?? null;
  if (
    permissions !== null &&
    permissions.includes('create:projects') &&
    !permissions.includes('view:project_values')
  )
    throw Object.assign(
      Error('Creating projects also requires View project contract values and portfolio total.'),
      { status: 400 },
    );
  if (
    permissions !== null &&
    permissions.some((p) =>
      ['view:labour_pay', 'manage:labour', 'pay:labour', 'void:labour'].includes(p),
    ) &&
    !permissions.includes('view:labour')
  )
    throw Object.assign(
      Error('Labour actions also require View individual labour and attendance.'),
      { status: 400 },
    );
  if (
    permissions !== null &&
    permissions.includes('pay:labour') &&
    !permissions.includes('view:labour_pay')
  )
    throw Object.assign(
      Error('Labour payments require View labour wages, payments and balances.'),
      { status: 400 },
    );
  if (
    permissions !== null &&
    permissions.some((p) =>
      ['manage:parties', 'create:bills', 'post:bills', 'create:payments', 'void:commerce'].includes(
        p,
      ),
    ) &&
    !permissions.includes('view:commerce')
  )
    throw Object.assign(
      Error('Accounts actions also require View parties, bills, payments and ledgers.'),
      { status: 400 },
    );
  if (
    permissions !== null &&
    permissions.some((p) => ['create:expenses', 'approve:expenses'].includes(p)) &&
    !permissions.includes('view:expenses')
  )
    throw Object.assign(
      Error('Expense submission or approval also requires View financial expenses.'),
      { status: 400 },
    );
  if (
    (body.head_office_accounts !== undefined && typeof body.head_office_accounts !== 'boolean') ||
    (body.head_office_accounts === true && role !== 'accountant')
  )
    throw Object.assign(Error('Head Office accounting scope requires the Accountant role.'), {
      status: 400,
    });
  const head_office_accounts =
    role === 'accountant' && (body.head_office_accounts ?? existing?.head_office_accounts ?? false);
  return { name, email, role, active: body.active !== false, permissions, head_office_accounts };
}
export async function saveUser({ pool, memory, body, existing, hash, actor }) {
  const projects = pool ? (await pool.query('SELECT id FROM projects')).rows : memory.projects;
  const clean = validateUser(body, projects, existing),
    id = existing?.id || randomUUID();
  if (existing?.id === actor.id && (!clean.active || clean.role !== 'director'))
    throw Object.assign(Error('You cannot deactivate or remove your own director access.'), {
      status: 400,
    });
  const row = { id, ...clean, ...(!existing ? { password_hash: await hash(body.password) } : {}) };
  if (pool) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (existing)
        await client.query(
          'UPDATE users SET name=$1,email=$2,role=$3,active=$4,permissions=$5,head_office_accounts=$6 WHERE id=$7',
          [
            clean.name,
            clean.email,
            clean.role,
            clean.active,
            JSON.stringify(clean.permissions),
            clean.head_office_accounts,
            id,
          ],
        );
      else
        await client.query(
          'INSERT INTO users(id,name,email,role,active,permissions,head_office_accounts,password_hash) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
          [
            id,
            clean.name,
            clean.email,
            clean.role,
            clean.active,
            JSON.stringify(clean.permissions),
            clean.head_office_accounts,
            row.password_hash,
          ],
        );
      await client.query('DELETE FROM project_members WHERE user_id=$1', [id]);
      for (const pid of body.project_ids)
        await client.query('INSERT INTO project_members(user_id,project_id) VALUES($1,$2)', [
          id,
          pid,
        ]);
      await client.query(
        'INSERT INTO audit_log(user_id,action,entity,entity_id) VALUES($1,$2,$3,$4)',
        [actor.id, existing ? 'update_access' : 'create_user', 'users', id],
      );
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      if (e.code === '23505')
        throw Object.assign(Error('An account with this email already exists.'), { status: 409 });
      throw e;
    } finally {
      client.release();
    }
  } else {
    if (memory.users.some((u) => u.email === clean.email && u.id !== id))
      throw Object.assign(Error('An account with this email already exists.'), { status: 409 });
    if (existing) Object.assign(existing, row);
    else memory.users.push(row);
    memory.project_members = memory.project_members.filter((m) => m.user_id !== id);
    memory.project_members.push(
      ...body.project_ids.map((project_id) => ({ user_id: id, project_id })),
    );
  }
  return publicUser(
    row,
    body.project_ids.map((project_id) => ({ user_id: id, project_id })),
  );
}
