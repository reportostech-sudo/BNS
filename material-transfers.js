import { canReviewSubmission } from './public/review-access.js';
import { randomUUID } from 'node:crypto';
import { can } from './access.js';
import { materialUnits, storeUnits } from './material-use.js';
import { submissionReference } from './submission-reference.js';
const fail = (m, status = 400) => {
    throw Object.assign(Error(m), { status });
  },
  qty = (n) => (n / 1e6).toFixed(6),
  today = () => new Date(Date.now() + 20700000).toISOString().slice(0, 10),
  norm = (v) =>
    String(v || '')
      .trim()
      .toLowerCase(),
  text = (v, max = 1000) => {
    if (typeof v !== 'string' || !v.trim() || v.length > max)
      fail('Enter a valid reference or explanation');
    return v.trim();
  };
export const transferCompatible = (a, b) =>
  norm(a.material_name ?? a.name) === norm(b.name) &&
  norm(a.unit) === norm(b.unit) &&
  norm(a.specification) === norm(b.specification);
const day = (v) => {
  if (
    typeof v !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
    !Number.isFinite(Date.parse(v)) ||
    new Date(v).toISOString().slice(0, 10) !== v ||
    v > today()
  )
    fail('Choose a valid date, no later than today');
  return v;
};
export function transferBalance(t, losses = []) {
  const pending = losses
      .filter((l) => l.transfer_id === t.id && l.status === 'Pending')
      .reduce((n, l) => n + materialUnits(l.quantity), 0),
    transit =
      materialUnits(t.quantity) -
      materialUnits(t.received) -
      materialUnits(t.returned || 0) -
      materialUnits(t.lost || 0);
  return {
    in_transit: qty(transit),
    pending_loss: qty(pending),
    remaining: qty(transit - pending),
  };
}
export function createMaterialTransfers({ pool }) {
  const insert = async (db, table, row) => {
    const k = Object.keys(row);
    await db.query(
      'INSERT INTO ' +
        table +
        '(' +
        k.join(',') +
        ') VALUES(' +
        k.map((_, i) => '$' + (i + 1)).join(',') +
        ')',
      Object.values(row),
    );
  };
  return {
    async handle({ method, body = {}, user, allowed }) {
      if (!can(user, 'create:materials')) fail('Site stock management permission required', 403);
      if (!pool) fail('Controlled transfers require PostgreSQL', 409);
      if (method === 'GET') {
        const projects = (await pool.query('SELECT id,name FROM projects ORDER BY name')).rows,
          owned = projects.filter((p) => allowed(p.id));
        const transfers = (
          await pool.query(
            'SELECT * FROM material_transfers WHERE source_project_id=ANY($1::uuid[]) OR destination_project_id=ANY($1::uuid[]) ORDER BY created_at DESC',
            [owned.map((p) => p.id)],
          )
        ).rows;
        const events = transfers.length
          ? (
              await pool.query(
                'SELECT * FROM material_transfer_events WHERE transfer_id=ANY($1::uuid[]) ORDER BY created_at DESC',
                [transfers.map((t) => t.id)],
              )
            ).rows
          : [];
        const losses = transfers.length
          ? (
              await pool.query(
                'SELECT * FROM material_transfer_losses WHERE transfer_id=ANY($1::uuid[]) ORDER BY created_at DESC',
                [transfers.map((t) => t.id)],
              )
            ).rows
          : [];
        const corrections = transfers.length
          ? (
              await pool.query(
                'SELECT * FROM material_transfer_corrections WHERE transfer_id=ANY($1::uuid[]) ORDER BY created_at DESC',
                [transfers.map((t) => t.id)],
              )
            ).rows
          : [];
        const materials = owned.length
          ? (
              await pool.query(
                'SELECT id,project_id,name,unit,specification,active FROM materials WHERE project_id=ANY($1::uuid[])',
                [owned.map((p) => p.id)],
              )
            ).rows
          : [];
        return {
          projects: owned.length ? projects : [],
          materials: materials.filter((m) => m.active !== false),
          transfers: transfers.map((t) => ({
            ...t,
            request_hash: undefined,
            ...transferBalance(t, losses),
            can_return: allowed(t.source_project_id),
            can_receive: allowed(t.destination_project_id),
          })),
          events: events.map((v) => ({
            ...v,
            request_hash: undefined,
            can_correct:
              ['Received', 'Returned', 'Loss approved'].includes(v.action) &&
              allowed(v.project_id) &&
              !corrections.some(
                (c) => c.event_id === v.id && ['Pending', 'Approved'].includes(c.status),
              ),
          })),
          corrections: corrections.map((c) => ({
            ...c,
            can_review:
              c.status === 'Pending' &&
              canReviewSubmission(user, c.created_by) &&
              allowed(c.project_id) &&
              can(user, 'approve:transfer_corrections'),
            can_cancel: c.status === 'Pending' && c.created_by === user.id,
          })),
          losses: losses.map((l) => ({
            ...l,
            can_review:
              l.status === 'Pending' &&
              canReviewSubmission(user, l.created_by) &&
              can(user, 'approve:transfer_losses') &&
              allowed(transfers.find((t) => t.id === l.transfer_id).source_project_id),
            can_cancel: l.status === 'Pending' && l.created_by === user.id,
          })),
        };
      }
      if (method !== 'POST') fail('Method not allowed', 405);
      const request = submissionReference({ ...body, submission_id: body.request_id });
      if (!request) fail('A submission identifier is required');
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        let t, material;
        const event_date = day(body.event_date),
          note = text(body.note);
        if (body.action === 'dispatch') {
          material = (
            await db.query('SELECT * FROM materials WHERE id=$1 FOR UPDATE', [body.material_id])
          ).rows[0];
          if (!material || !allowed(material.project_id)) fail('Source material not found', 404);
          if (material.active === false) fail('Source material is inactive', 409);
          const prior = (
            await db.query(
              'SELECT * FROM material_transfers WHERE source_project_id=$1 AND lower(reference)=lower($2)',
              [material.project_id, text(body.reference, 100)],
            )
          ).rows[0];
          if (prior) {
            if (prior.created_by === user.id && prior.request_hash === request.hash) {
              await db.query('COMMIT');
              return { id: prior.id, replayed: true };
            }
            fail('Dispatch reference already exists', 409);
          }
          if (body.destination_project_id === material.project_id)
            fail('Choose a different destination project');
          if (
            !(await db.query('SELECT id FROM projects WHERE id=$1', [body.destination_project_id]))
              .rowCount
          )
            fail('Destination project not found', 404);
          const n = materialUnits(body.quantity),
            movements = (
              await db.query('SELECT * FROM material_transactions WHERE material_id=$1', [
                material.id,
              ])
            ).rows,
            stock = storeUnits(material, movements);
          if (n <= 0 || n > stock) fail('Insufficient source store stock', 409);
          t = {
            id: randomUUID(),
            source_project_id: material.project_id,
            destination_project_id: body.destination_project_id,
            material_id: material.id,
            material_name: material.name,
            unit: material.unit,
            specification: material.specification || '',
            quantity: qty(n),
            reference: body.reference.trim(),
            request_hash: request.hash,
            dispatch_date: event_date,
            note,
            created_by: user.id,
            created_by_name: user.name,
          };
          await insert(db, 'material_transfers', t);
          await insert(db, 'material_transactions', {
            id: randomUUID(),
            project_id: material.project_id,
            material_id: material.id,
            transaction_date: event_date,
            type: 'Transfer out',
            quantity: qty(n),
            unit_rate: 0,
            reference: 'TR-OUT-' + t.id,
            party: user.name,
            destination: body.destination_project_id,
            remarks: 'Controlled dispatch ' + t.reference + ' · ' + note,
            created_by: user.id,
            created_by_name: user.name,
          });
          await db.query('UPDATE materials SET stock=$1 WHERE id=$2', [
            qty(stock - n),
            material.id,
          ]);
          await insert(db, 'material_transfer_events', {
            id: randomUUID(),
            transfer_id: t.id,
            project_id: material.project_id,
            action: 'Dispatched',
            quantity: qty(n),
            material_id: material.id,
            event_date,
            note,
            request_hash: request.hash,
            request_id: request.id,
            actor_id: user.id,
            actor_name: user.name,
          });
        } else {
          t = (
            await db.query('SELECT * FROM material_transfers WHERE id=$1 FOR UPDATE', [
              body.transfer_id,
            ])
          ).rows[0];
          if (!t || (!allowed(t.source_project_id) && !allowed(t.destination_project_id)))
            fail('Transfer not found', 404);
          const prior = (
            await db.query('SELECT * FROM material_transfer_events WHERE request_id=$1', [
              request.id,
            ])
          ).rows[0];
          if (prior) {
            if (
              prior.transfer_id === t.id &&
              prior.actor_id === user.id &&
              prior.request_hash === request.hash
            ) {
              await db.query('COMMIT');
              return { id: t.id, replayed: true };
            }
            fail('This submission identifier was already used', 409);
          }
          if (Number(body.version) !== t.version) fail('Transfer changed. Refresh and retry.', 409);
          if (event_date < String(t.dispatch_date).slice(0, 10))
            fail('Date cannot be before dispatch');
          let n = 0;
          const losses = (
              await db.query('SELECT * FROM material_transfer_losses WHERE transfer_id=$1', [t.id])
            ).rows,
            balance = transferBalance(t, losses);
          let action,
            loss_id = null,
            correction_id = null,
            eventProject = allowed(t.source_project_id)
              ? t.source_project_id
              : t.destination_project_id;
          if (
            [
              'request_correction',
              'approve_correction',
              'reject_correction',
              'cancel_correction',
            ].includes(body.action)
          ) {
            let correction, target;
            if (body.action === 'request_correction') {
              target = (
                await db.query(
                  'SELECT * FROM material_transfer_events WHERE id=$1 AND transfer_id=$2',
                  [body.event_id, t.id],
                )
              ).rows[0];
              if (!target || !['Received', 'Returned', 'Loss approved'].includes(target.action))
                fail('Choose an original receipt, return or approved loss', 404);
              if (!allowed(target.project_id)) fail('Affected project access required', 403);
              if (event_date < String(target.event_date).slice(0, 10))
                fail('Correction cannot predate the original event');
              if (
                (
                  await db.query(
                    "SELECT id FROM material_transfer_corrections WHERE event_id=$1 AND status IN ('Pending','Approved')",
                    [target.id],
                  )
                ).rowCount
              )
                fail('This event already has an active or completed correction', 409);
              n = materialUnits(target.quantity);
              correction_id = randomUUID();
              await insert(db, 'material_transfer_corrections', {
                id: correction_id,
                transfer_id: t.id,
                event_id: target.id,
                project_id: target.project_id,
                quantity: qty(n),
                status: 'Pending',
                event_date,
                note,
                created_by: user.id,
                created_by_name: user.name,
              });
              action = 'Correction requested';
              eventProject = target.project_id;
            } else {
              correction = (
                await db.query(
                  'SELECT * FROM material_transfer_corrections WHERE id=$1 AND transfer_id=$2',
                  [body.correction_id, t.id],
                )
              ).rows[0];
              if (!correction) fail('Correction request not found', 404);
              if (correction.status !== 'Pending') fail('Correction already resolved', 409);
              if (event_date < String(correction.event_date).slice(0, 10))
                fail('Review cannot predate the correction request');
              correction_id = correction.id;
              eventProject = correction.project_id;
              n = materialUnits(correction.quantity);
              let status;
              if (body.action === 'cancel_correction') {
                if (correction.created_by !== user.id)
                  fail('Only the requester can cancel this correction', 403);
                status = 'Cancelled';
                action = 'Correction cancelled';
              } else {
                if (!allowed(correction.project_id) || !can(user, 'approve:transfer_corrections'))
                  fail('Affected-project correction approval permission required', 403);
                if (!canReviewSubmission(user, correction.created_by))
                  fail('Another authorised user must review this correction', 403);
                status = body.action === 'approve_correction' ? 'Approved' : 'Rejected';
                action = 'Correction rejected';
                if (status === 'Approved') {
                  target = (
                    await db.query('SELECT * FROM material_transfer_events WHERE id=$1', [
                      correction.event_id,
                    ])
                  ).rows[0];
                  if (target.action === 'Loss approved') {
                    const loss = losses.find((l) => l.id === target.loss_id);
                    if (!loss || loss.status !== 'Approved')
                      fail('Original loss is no longer approved', 409);
                    loss_id = loss.id;
                    await db.query(
                      "UPDATE material_transfer_losses SET status='Reversed' WHERE id=$1",
                      [loss.id],
                    );
                    await db.query('UPDATE material_transfers SET lost=lost-$1 WHERE id=$2', [
                      qty(n),
                      t.id,
                    ]);
                    action = 'Loss reversed';
                  } else {
                    material = (
                      await db.query('SELECT * FROM materials WHERE id=$1 FOR UPDATE', [
                        target.material_id,
                      ])
                    ).rows[0];
                    if (!material || material.project_id !== correction.project_id)
                      fail('Original stock item no longer matches the affected project', 409);
                    const movements = (
                        await db.query('SELECT * FROM material_transactions WHERE material_id=$1', [
                          material.id,
                        ])
                      ).rows,
                      stock = storeUnits(material, movements);
                    if (stock < n)
                      fail(
                        'Insufficient store stock to reverse this event. Reconcile downstream usage first.',
                        409,
                      );
                    await insert(db, 'material_transactions', {
                      id: randomUUID(),
                      project_id: material.project_id,
                      material_id: material.id,
                      transaction_date: event_date,
                      type: 'Transfer out',
                      quantity: qty(n),
                      unit_rate: 0,
                      reference: 'TR-COR-' + correction.id,
                      party: user.name,
                      destination: 'Correction of ' + t.reference,
                      remarks: 'Approved correction of event ' + target.id + ' · ' + note,
                      created_by: user.id,
                      created_by_name: user.name,
                    });
                    await db.query('UPDATE materials SET stock=$1 WHERE id=$2', [
                      qty(stock - n),
                      material.id,
                    ]);
                    const column = target.action === 'Received' ? 'received' : 'returned';
                    await db.query(
                      'UPDATE material_transfers SET ' + column + '=' + column + '-$1 WHERE id=$2',
                      [qty(n), t.id],
                    );
                    action = target.action === 'Received' ? 'Receipt reversed' : 'Return reversed';
                  }
                }
              }
              await db.query(
                'UPDATE material_transfer_corrections SET status=$1,reviewed_by=$2,reviewed_by_name=$3,reviewed_at=now(),review_note=$4 WHERE id=$5',
                [status, user.id, user.name, note, correction.id],
              );
            }
          } else if (['receive', 'return'].includes(body.action)) {
            const returning = body.action === 'return',
              project = returning ? t.source_project_id : t.destination_project_id;
            if (!allowed(project))
              fail(
                returning
                  ? 'Source project access required'
                  : 'Destination project access required',
                403,
              );
            material = (
              await db.query('SELECT * FROM materials WHERE id=$1 FOR UPDATE', [
                returning ? t.material_id : body.material_id,
              ])
            ).rows[0];
            if (
              !material ||
              material.project_id !== project ||
              (!returning && (material.active === false || !transferCompatible(t, material)))
            )
              fail('Choose an active destination item with matching name, unit and specification');
            n = materialUnits(body.quantity);
            if (n <= 0 || n > materialUnits(balance.remaining))
              fail('Quantity exceeds unreserved stock remaining in transit', 409);
            const movements = (
              await db.query('SELECT * FROM material_transactions WHERE material_id=$1', [
                material.id,
              ])
            ).rows;
            await insert(db, 'material_transactions', {
              id: randomUUID(),
              project_id: project,
              material_id: material.id,
              transaction_date: event_date,
              type: 'Transfer in',
              quantity: qty(n),
              unit_rate: 0,
              reference: (returning ? 'TR-RET-' : 'TR-IN-') + request.id,
              party: user.name,
              destination: returning ? t.destination_project_id : t.source_project_id,
              remarks:
                (returning ? 'Physical return to source ' : 'Confirmed receipt ') +
                t.reference +
                ' · ' +
                note,
              created_by: user.id,
              created_by_name: user.name,
            });
            await db.query('UPDATE materials SET stock=$1 WHERE id=$2', [
              qty(storeUnits(material, movements) + n),
              material.id,
            ]);
            await db.query(
              'UPDATE material_transfers SET ' +
                (returning ? 'returned' : 'received') +
                '=' +
                (returning ? 'returned' : 'received') +
                '+$1 WHERE id=$2',
              [qty(n), t.id],
            );
            action = returning ? 'Returned' : 'Received';
            eventProject = project;
          } else if (body.action === 'request_loss') {
            n = materialUnits(body.quantity);
            if (n <= 0 || n > materialUnits(balance.remaining))
              fail('Loss exceeds unreserved stock remaining in transit', 409);
            loss_id = randomUUID();
            await insert(db, 'material_transfer_losses', {
              id: loss_id,
              transfer_id: t.id,
              quantity: qty(n),
              status: 'Pending',
              event_date,
              note,
              created_by: user.id,
              created_by_name: user.name,
            });
            action = 'Loss requested';
          } else if (['approve_loss', 'reject_loss', 'cancel_loss'].includes(body.action)) {
            const loss = losses.find((l) => l.id === body.loss_id);
            if (!loss) fail('Loss request not found', 404);
            if (loss.status !== 'Pending') fail('Loss request is already resolved', 409);
            if (event_date < String(loss.event_date).slice(0, 10))
              fail('Review date cannot precede the loss request');
            loss_id = loss.id;
            n = materialUnits(loss.quantity);
            let status;
            if (body.action === 'cancel_loss') {
              if (loss.created_by !== user.id)
                fail('Only the requester can cancel this loss request', 403);
              status = 'Cancelled';
              action = 'Loss cancelled';
            } else {
              if (!allowed(t.source_project_id) || !can(user, 'approve:transfer_losses'))
                fail('Source-project loss approval permission required', 403);
              if (!canReviewSubmission(user, loss.created_by))
                fail('Another authorised user must review this loss request', 403);
              status = body.action === 'approve_loss' ? 'Approved' : 'Rejected';
              action = status === 'Approved' ? 'Loss approved' : 'Loss rejected';
              eventProject = t.source_project_id;
            }
            await db.query(
              'UPDATE material_transfer_losses SET status=$1,reviewed_by=$2,reviewed_by_name=$3,reviewed_at=now(),review_note=$4 WHERE id=$5',
              [status, user.id, user.name, note, loss.id],
            );
            if (status === 'Approved')
              await db.query('UPDATE material_transfers SET lost=lost+$1 WHERE id=$2', [
                qty(n),
                t.id,
              ]);
          } else if (body.action === 'note') action = 'Note';
          else fail('Choose a valid transfer action');
          await insert(db, 'material_transfer_events', {
            id: randomUUID(),
            transfer_id: t.id,
            project_id: eventProject,
            action,
            quantity: qty(n),
            material_id: material?.id || null,
            loss_id,
            correction_id,
            event_date,
            note,
            request_hash: request.hash,
            request_id: request.id,
            actor_id: user.id,
            actor_name: user.name,
          });
          await db.query('UPDATE material_transfers SET version=version+1 WHERE id=$1', [t.id]);
        }
        await db.query('COMMIT');
        return { id: t.id };
      } catch (error) {
        await db.query('ROLLBACK');
        if (error.code === '23505')
          fail(
            'This transfer reference or submission was already used. Refresh and check its history.',
            409,
          );
        throw error;
      } finally {
        db.release();
      }
    },
  };
}
