import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const defaultReminderPolicy = { remind_after_hours: 24, escalate_after_hours: 72 };
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
export function decorateApprovalReminders(items, policy, now = Date.now()) {
  return items
    .map((item) => {
      if (!item.review_required) return item;
      const created = Date.parse(item.created_at),
        waiting = Number.isFinite(created) ? Math.max(0, (now - created) / 3600000) : null;
      const stage =
        waiting !== null && waiting >= policy.escalate_after_hours
          ? 'escalated'
          : item.overdue || (waiting !== null && waiting >= policy.remind_after_hours)
            ? 'reminder'
            : 'pending';
      return {
        ...item,
        waiting_hours: waiting === null ? null : Math.floor(waiting),
        reminder_stage: stage,
        reminder_label:
          stage === 'escalated'
            ? 'Escalated review'
            : stage === 'reminder'
              ? 'Review overdue'
              : 'Awaiting review',
        reminder_cycle: stage === 'pending' ? 0 : Math.floor((now + 20700000) / 86400000),
      };
    })
    .sort(
      (a, b) =>
        (({ escalated: 0, reminder: 1, pending: 2 })[a.reminder_stage] ?? 3) -
        ({ escalated: 0, reminder: 1, pending: 2 }[b.reminder_stage] ?? 3),
    );
}

export async function createApprovalReminders({
  pool,
  memory,
  root = fileURLToPath(new URL('./data/', import.meta.url)),
  ephemeral = process.env.COMMERCE_EPHEMERAL === 'true',
}) {
  memory.approval_reminder_policy ??= [];
  const path = join(root, 'approval-reminders.json');
  if (!pool && !ephemeral) {
    try {
      memory.approval_reminder_policy = JSON.parse(await readFile(path, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  let queue = Promise.resolve();
  const policy = (row) => ({
    remind_after_hours: row?.remind_after_hours ?? 24,
    escalate_after_hours: row?.escalate_after_hours ?? 72,
  });
  async function settings() {
    const row = pool
      ? (
          await pool.query(
            'SELECT remind_after_hours,escalate_after_hours FROM approval_reminder_policy WHERE id=1',
          )
        ).rows[0]
      : memory.approval_reminder_policy[0];
    return policy(row);
  }
  return {
    settings,
    async decorate(items, policy) {
      return decorateApprovalReminders(items, policy || (await settings()));
    },
    async save(user, body) {
      if (user.role !== 'director') fail('Only directors can change reminder timings.', 403);
      const { remind_after_hours, escalate_after_hours } = body;
      if (
        !Number.isInteger(remind_after_hours) ||
        remind_after_hours < 1 ||
        remind_after_hours > 720 ||
        !Number.isInteger(escalate_after_hours) ||
        escalate_after_hours <= remind_after_hours ||
        escalate_after_hours > 2160
      )
        fail('Use a reminder of 1–720 hours and a later escalation of up to 2160 hours.');
      if (pool) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          await client.query(
            `INSERT INTO approval_reminder_policy(id,remind_after_hours,escalate_after_hours,updated_by) VALUES(1,$1,$2,$3)
            ON CONFLICT(id) DO UPDATE SET remind_after_hours=$1,escalate_after_hours=$2,updated_by=$3,updated_at=now()`,
            [remind_after_hours, escalate_after_hours, user.id],
          );
          await client.query(
            "INSERT INTO audit_log(user_id,action,entity) VALUES($1,'update_reminder_timings','approval_reminder_policy')",
            [user.id],
          );
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          client.release();
        }
      } else {
        const operation = queue
          .catch(() => {})
          .then(async () => {
            const next = [
              {
                id: 1,
                remind_after_hours,
                escalate_after_hours,
                updated_by: user.id,
                updated_at: new Date().toISOString(),
              },
            ];
            if (!ephemeral) {
              await mkdir(root, { recursive: true });
              await writeFile(path + '.tmp', JSON.stringify(next), { mode: 0o600 });
              await rename(path + '.tmp', path);
            }
            memory.approval_reminder_policy = next;
          });
        queue = operation;
        await operation;
      }
      return { remind_after_hours, escalate_after_hours };
    },
  };
}
