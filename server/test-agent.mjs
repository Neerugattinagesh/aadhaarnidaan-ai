// Tests the agent loop and the HTTP server with a scripted fake Anthropic client. No key or network needed.
import assert from 'node:assert/strict';
import { loadData } from './data.mjs';
import { runAgent, buildSystemPrompt } from './agent.mjs';
import { createApp } from './index.mjs';

const data = loadData();
let passed = 0;
const t = async (name, fn) => { await fn(); passed++; console.log('ok  ', name); };

/** A fake client that replies from a script and records every request it receives. */
const fake = (script) => {
  const calls = [];
  return { calls, messages: { create: async (req) => { calls.push(JSON.parse(JSON.stringify(req))); const next = script.shift(); if (!next) throw new Error('script exhausted'); return typeof next === 'function' ? next(req) : next; } } };
};
const toolUse = (name, input, id = 'tu1') => ({ stop_reason: 'tool_use', usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'text', text: 'Checking.' }, { type: 'tool_use', id, name, input }] });
const text = (s) => ({ stop_reason: 'end_turn', usage: { input_tokens: 8, output_tokens: 4 }, content: [{ type: 'text', text: s }] });

await t('tool call result is fed back and the final text is returned', async () => {
  const c = fake([toolUse('count_centres', { state: 'Kerala' }), text('Kerala has centres.')]);
  const r = await runAgent({ client: c, data, messages: [{ role: 'user', content: 'How many centres in Kerala?' }] });
  assert.equal(r.answer, 'Kerala has centres.');
  assert.equal(r.trace.length, 1);
  assert.equal(r.trace[0].tool, 'count_centres');
  const second = c.calls[1].messages;
  const fedBack = second[second.length - 1].content[0];
  assert.equal(fedBack.type, 'tool_result');
  assert.equal(fedBack.tool_use_id, 'tu1');
  assert.equal(JSON.parse(fedBack.content).total_centres, data.manifest.states.find((s) => s.code === 'KL').centres);
  assert.equal(r.usage.input_tokens, 18);
});
await t('a failing tool is reported to the model as an error result', async () => {
  const c = fake([toolUse('count_centres', { state: 'Atlantis' }), text('No such state.')]);
  await runAgent({ client: c, data, messages: [{ role: 'user', content: 'x' }] });
  const fedBack = c.calls[1].messages.at(-1).content[0];
  assert.equal(fedBack.is_error, true);
});
await t('runaway tool loops are stopped', async () => {
  const c = fake(Array.from({ length: 10 }, () => toolUse('data_quality', {})));
  const r = await runAgent({ client: c, data, messages: [{ role: 'user', content: 'x' }], maxSteps: 3 });
  assert.equal(c.calls.length, 3);
  assert.match(r.answer, /more steps/);
});
await t('voice and page context reach the system prompt', async () => {
  const p = buildSystemPrompt(data, { voice: true, context: 'District dashboard: UP, agra' });
  assert.match(p, /read aloud/);
  assert.match(p, /District dashboard: UP, agra/);
  assert.doesNotMatch(buildSystemPrompt(data, { voice: false }), /read aloud/);
});
await t('system prompt tells the model whether a master area list exists', async () => {
  assert.match(buildSystemPrompt({ ...data, areas: null }), /No master list of areas is loaded/);
  assert.match(buildSystemPrompt({ ...data, areas: { pincodes: [] } }), /master list of areas is loaded/);
});

// ----- HTTP layer -----
const start = (client) => new Promise((resolve) => { const s = createApp({ client, data, ratePerMinute: 5 }).listen(0, '127.0.0.1', () => resolve(s)); });
const post = (s, body, raw) => fetch(`http://127.0.0.1:${s.address().port}/api/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: raw ?? JSON.stringify(body) });
const ask = (content) => ({ messages: [{ role: 'user', content }] });

await t('POST /api/ask returns an answer and a trace', async () => {
  const s = await start(fake([toolUse('data_quality', {}), text('Done.')]));
  const r = await post(s, { ...ask('How reliable is the data?'), voice: true, context: 'National overview' });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.answer, 'Done.');
  assert.equal(j.trace[0].tool, 'data_quality');
  s.close();
});
await t('Aadhaar-like numbers are blocked before reaching the model', async () => {
  const c = fake([text('should not be called')]);
  const s = await start(c);
  const j = await (await post(s, ask('my number is 1234 5678 9012, which centre?'))).json();
  assert.equal(j.blocked, 'aadhaar_number');
  assert.equal(c.calls.length, 0);
  const ok = await (await post(s, ask('centres in pincode 600001 and 600002'))).json();
  assert.notEqual(ok.blocked, 'aadhaar_number');
  s.close();
});
await t('missing API key gives a setup message, not a crash', async () => {
  const s = await start(null);
  const r = await post(s, ask('hello'));
  assert.equal(r.status, 503);
  assert.equal((await r.json()).error, 'not_configured');
  const h = await (await fetch(`http://127.0.0.1:${s.address().port}/api/health`)).json();
  assert.equal(h.assistant_configured, false);
  s.close();
});
await t('bad requests are rejected', async () => {
  const s = await start(fake([]));
  assert.equal((await post(s, { messages: [] })).status, 400);
  assert.equal((await post(s, { messages: [{ role: 'assistant', content: 'hi' }] })).status, 400);
  assert.equal((await post(s, ask('x'.repeat(2000)))).status, 400);
  assert.equal((await post(s, null, '{not json')).status, 400);
  s.close();
});
await t('upstream key errors map to a clear message without leaking details', async () => {
  const s = await start({ messages: { create: async () => { throw Object.assign(new Error('invalid x-api-key sk-ant-SECRET'), { status: 401 }); } } });
  const r = await post(s, ask('hi'));
  const text_ = await r.text();
  assert.equal(r.status, 502);
  assert.doesNotMatch(text_, /SECRET/);
  s.close();
});
await t('Ollama problems get an actionable message', async () => {
  const start2 = (client) => new Promise((resolve) => { const s = createApp({ client, data, label: 'Ollama (on this computer)', model: 'nidaan-qwen' }).listen(0, '127.0.0.1', () => resolve(s)); });
  const down = await start2({ messages: { create: async () => { throw Object.assign(new Error('x'), { status: 503, unreachable: true }); } } });
  let r = await post(down, ask('hi')); assert.equal(r.status, 503); assert.match((await r.json()).message, /Open the Ollama app/); down.close();
  const missing = await start2({ messages: { create: async () => { throw Object.assign(new Error('x'), { status: 404 }); } } });
  r = await post(missing, ask('hi')); assert.match((await r.json()).message, /ollama pull nidaan-qwen/); missing.close();
});
await t('rate limit kicks in', async () => {
  const s = await start(fake(Array.from({ length: 8 }, () => text('ok'))));
  const codes = [];
  for (let i = 0; i < 7; i++) codes.push((await post(s, ask('hi'))).status);
  assert.ok(codes.includes(429), codes.join(','));
  s.close();
});
console.log(`\n${passed} agent tests passed`);
