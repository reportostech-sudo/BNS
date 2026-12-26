import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAiAssistant } from '../ai-assistant.js';
import { seed } from '../seed.js';
process.env.COMMERCE_EPHEMERAL = 'true';
const director = { id: 'director-1', name: 'Director', role: 'director' };
const supervisor = {
  id: 'supervisor-1',
  name: 'Supervisor',
  role: 'site_supervisor',
  permissions: null,
};
const response = {
  activity: 'First floor shuttering',
  quantity: null,
  unit: null,
  workers: 12,
  weather: 'Rain',
  notes: 'Shuttering completed. Work stopped at 15:00 due to rain.',
  warnings: ['Confirm weather and worker count before saving.'],
};
const ok = () =>
  new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(response) } }] }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
test('AI settings are director-only and restricted to private endpoints', async () => {
  const service = await createAiAssistant({ memory: seed(), fetchImpl: async () => ok() });
  assert.equal(
    (
      await service.save(
        {
          enabled: true,
          base_url: 'http://127.0.0.1:8080/v1',
          model: 'test-model',
          language: 'English',
          timeout_seconds: 20,
        },
        director,
      )
    ).enabled,
    true,
  );
  await assert.rejects(
    () =>
      service.save(
        { enabled: true, base_url: 'https://public.example/v1', model: 'test' },
        director,
      ),
    /private network/,
  );
  await assert.rejects(
    () =>
      service.save(
        { enabled: true, base_url: 'http://127.0.0.1:8080/v1', model: 'test' },
        supervisor,
      ),
    (e) => e.status === 403,
  );
});
test('daily report AI drafts are scoped, structured and audited without financial context', async () => {
  const memory = seed();
  let request;
  const service = await createAiAssistant({
    memory,
    fetchImpl: async (_url, options) => {
      assert.equal(options.redirect, 'error');
      request = JSON.parse(options.body);
      return ok();
    },
  });
  await service.save(
    {
      enabled: true,
      base_url: 'http://10.0.0.5:8000/v1',
      model: 'construction-8b',
      language: 'English and Nepali',
      timeout_seconds: 20,
    },
    director,
  );
  const projectId = memory.projects[0].id,
    result = await service.draft(
      {
        project_id: projectId,
        report_date: '2026-10-25',
        site_notes: '12 workers completed shuttering. Rain after 3 PM.',
      },
      supervisor,
      (id) => id === projectId,
    );
  assert.equal(result.draft.activity, 'First floor shuttering');
  assert.equal(result.draft.quantity, null);
  assert.equal(result.provenance.model, 'construction-8b');
  const prompt = request.messages.at(-1).content;
  assert(prompt.includes(memory.projects[0].name));
  assert(!prompt.includes(String(memory.projects[0].budget)));
  assert(!prompt.includes('password_hash'));
  await assert.rejects(
    () =>
      service.draft(
        { project_id: memory.projects[1].id, report_date: '2026-10-25', site_notes: 'Work update' },
        supervisor,
        (id) => id === projectId,
      ),
    (e) => e.status === 403,
  );
  const events = await service.events(director);
  assert(events.some((e) => e.action === 'daily_report_draft_generated'));
});
test('invalid model output is never accepted as a report draft', async () => {
  const memory = seed(),
    service = await createAiAssistant({
      memory,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({ choices: [{ message: { content: '{"activity":"invented"}' } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });
  await service.save(
    { enabled: true, base_url: 'http://192.168.1.20:8000/v1', model: 'test', timeout_seconds: 20 },
    director,
  );
  await assert.rejects(
    () =>
      service.draft(
        { project_id: memory.projects[0].id, report_date: '2026-10-25', site_notes: 'Update' },
        director,
        () => true,
      ),
    (e) => e.status === 502,
  );
});
test('project chat is read-only, project-scoped and excludes financial values', async () => {
  const memory = seed();
  let request;
  const service = await createAiAssistant({
    memory,
    ephemeral: true,
    fetchImpl: async (_url, options) => {
      assert.equal(options.redirect, 'error');
      request = JSON.parse(options.body);
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'The project has one pending task.' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    },
  });
  await service.save(
    { enabled: true, base_url: 'http://127.0.0.1:11434', model: 'qwen3:8b', timeout_seconds: 20 },
    director,
  );
  const projectId = memory.projects[0].id,
    result = await service.chat(
      { project_id: projectId, question: 'What needs attention?', history: [] },
      supervisor,
      (id) => id === projectId,
    );
  assert.equal(result.answer, 'The project has one pending task.');
  assert.equal(service.publicSettings().base_url, 'http://127.0.0.1:11434/v1');
  const prompt = request.messages[0].content;
  assert(prompt.includes(memory.projects[0].name));
  assert(!prompt.includes(String(memory.projects[0].budget)));
  assert.equal(request.response_format, undefined);
  await assert.rejects(
    () =>
      service.chat(
        { project_id: memory.projects[1].id, question: 'Status?', history: [] },
        supervisor,
        (id) => id === projectId,
      ),
    (e) => e.status === 403,
  );
});
