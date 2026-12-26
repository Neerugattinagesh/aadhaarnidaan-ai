// Tests the multi-provider adapter against a fake OpenAI-compatible server. No key or network needed.
import assert from 'node:assert/strict';
import http from 'node:http';
import { createLlm, openAiCompatible, toOpenAiRequest, fromOpenAiResponse, compactTools, checkOllama, hasModel } from './llm.mjs';
import { loadData } from './data.mjs';
import { runAgent } from './agent.mjs';
import { TOOL_DEFS } from './tools.mjs';

let passed = 0;
const t = async (name, fn) => { await fn(); passed++; console.log('ok  ', name); };

/** Starts a fake provider. `script` entries are functions (req, body) -> {status?, headers?, json}. */
const provider = (script) => new Promise((resolve) => {
  const seen = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = JSON.parse(raw || '{}');
      seen.push({ headers: req.headers, body, url: req.url });
      const out = script.shift()?.(req, body) ?? { status: 500, json: { error: 'script exhausted' } };
      res.writeHead(out.status ?? 200, { 'Content-Type': 'application/json', ...(out.headers ?? {}) });
      res.end(JSON.stringify(out.json));
    });
  }).listen(0, '127.0.0.1', () => resolve({ seen, server, base: `http://127.0.0.1:${server.address().port}/v1` }));
});
const say = (content, usage = { prompt_tokens: 20, completion_tokens: 6 }) => ({ json: { choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }], usage } });
const call = (name, args, id = 'call_1') => ({ json: { choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } }] }, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 30, completion_tokens: 10 } } });

await t('request translation: system, tools as functions, tool results as tool messages', async () => {
  const req = toOpenAiRequest({
    model: 'm', max_tokens: 100, system: 'SYS', tools: TOOL_DEFS,
    messages: [
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: [{ type: 'text', text: 'checking' }, { type: 'tool_use', id: 'a1', name: 'data_quality', input: {} }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'a1', content: '{"ok":1}' }] },
    ],
  });
  assert.deepEqual(req.messages.map((m) => m.role), ['system', 'user', 'assistant', 'tool']);
  assert.equal(req.messages[2].tool_calls[0].function.arguments, '{}');
  assert.equal(req.messages[3].tool_call_id, 'a1');
  assert.equal(req.tools.length, TOOL_DEFS.length);
  assert.equal(req.tools[0].type, 'function');
  // providers such as Gemini reject empty "required" lists
  assert.ok(!JSON.stringify(req.tools).includes('"required":[]'));
});
await t('response translation: text, tool call, missing id, empty and broken arguments', () => {
  const ok = fromOpenAiResponse(call('count_centres', { state: 'Kerala' }).json);
  assert.equal(ok.stop_reason, 'tool_use');
  assert.deepEqual(ok.content[0].input, { state: 'Kerala' });
  const noId = fromOpenAiResponse({ choices: [{ message: { tool_calls: [{ function: { name: 'data_quality', arguments: '' } }] } }] });
  assert.ok(noId.content[0].id && noId.content[0].id.length > 3);
  assert.deepEqual(noId.content[0].input, {});
  const broken = fromOpenAiResponse(call('count_centres', '{state: Kerala').json);
  assert.ok('_invalid_arguments' in broken.content[0].input);
  assert.equal(fromOpenAiResponse(say('hello').json).stop_reason, 'end_turn');
  assert.throws(() => fromOpenAiResponse({}), /no answer/);
});
await t('compact tools are smaller and keep names and enums', () => {
  const c = compactTools(TOOL_DEFS);
  assert.ok(JSON.stringify(c).length < JSON.stringify(TOOL_DEFS).length * 0.75);
  assert.deepEqual(c.map((x) => x.name), TOOL_DEFS.map((x) => x.name));
  assert.ok(JSON.stringify(c).includes('demographic_only'));
});

const data = loadData();

await t('full agent loop through the adapter, with real tools on real data', async () => {
  const p = await provider([() => call('count_centres', { state: 'Kerala' }), () => say('Kerala has many centres.')]);
  const client = openAiCompatible({ baseUrl: p.base, apiKey: 'test-key' });
  const r = await runAgent({ client, model: 'fake', data, messages: [{ role: 'user', content: 'How many centres in Kerala?' }], compact: true });
  assert.equal(r.answer, 'Kerala has many centres.');
  assert.equal(r.trace[0].tool, 'count_centres');
  assert.equal(p.seen[0].headers.authorization, 'Bearer test-key');
  assert.equal(p.seen[0].url, '/v1/chat/completions');
  const toolMsg = p.seen[1].body.messages.at(-1);
  assert.equal(toolMsg.role, 'tool');
  assert.equal(JSON.parse(toolMsg.content).total_centres, data.manifest.states.find((s) => s.code === 'KL').centres);
  assert.equal(r.usage.input_tokens, 50);
  p.server.close();
});
await t('malformed tool arguments are bounced back to the model, not run', async () => {
  const p = await provider([() => call('count_centres', '{state: Kerala'), () => call('count_centres', { state: 'Kerala' }, 'call_2'), () => say('Fixed.')]);
  const r = await runAgent({ client: openAiCompatible({ baseUrl: p.base }), model: 'fake', data, messages: [{ role: 'user', content: 'x' }] });
  assert.equal(r.answer, 'Fixed.');
  assert.equal(r.trace[0].ok, false);
  assert.equal(r.trace[1].ok, true);
  p.server.close();
});
await t('no Authorization header is sent for a local provider without a key (Ollama)', async () => {
  const p = await provider([() => say('hi')]);
  await openAiCompatible({ baseUrl: p.base }).messages.create({ model: 'm', max_tokens: 10, system: 's', messages: [{ role: 'user', content: 'x' }] });
  assert.equal(p.seen[0].headers.authorization, undefined);
  p.server.close();
});
await t('a 429 is retried once after the wait, then succeeds', async () => {
  const p = await provider([() => ({ status: 429, headers: { 'retry-after': '0' }, json: { error: 'slow down' } }), () => say('ok now')]);
  const r = await openAiCompatible({ baseUrl: p.base, maxRetryWaitMs: 50 }).messages.create({ model: 'm', max_tokens: 10, messages: [{ role: 'user', content: 'x' }] });
  assert.equal(r.content[0].text, 'ok now');
  assert.equal(p.seen.length, 2);
  p.server.close();
});
await t('repeated 429 surfaces status 429; 401 and 404 keep their status; secrets are redacted', async () => {
  const p = await provider([
    () => ({ status: 429, headers: { 'retry-after': '0' }, json: {} }), () => ({ status: 429, headers: { 'retry-after': '0' }, json: {} }),
    () => ({ status: 401, json: { error: 'bad key gsk_ABCDEF123456' } }), () => ({ status: 404, json: { error: 'model not found' } }),
  ]);
  const c = openAiCompatible({ baseUrl: p.base, maxRetryWaitMs: 10 });
  const req = { model: 'm', max_tokens: 10, messages: [{ role: 'user', content: 'x' }] };
  await assert.rejects(c.messages.create(req), (e) => e.status === 429);
  await assert.rejects(c.messages.create(req), (e) => e.status === 401 && !e.message.includes('ABCDEF'));
  await assert.rejects(c.messages.create(req), (e) => e.status === 404);
  p.server.close();
});

await t('provider selection from environment', async () => {
  assert.equal((await createLlm({})).client, null);
  assert.match((await createLlm({})).reason, /GROQ_API_KEY/);
  const g = await createLlm({ GROQ_API_KEY: 'gsk_x' });
  assert.equal(g.label, 'Groq'); assert.equal(g.compact, true); assert.ok(g.model);
  assert.equal((await createLlm({ GEMINI_API_KEY: 'k' })).label, 'Google Gemini');
  assert.equal((await createLlm({ OPENROUTER_API_KEY: 'k' })).label, 'OpenRouter');
  const o = await createLlm({ LLM_PROVIDER: 'ollama' });
  assert.ok(o.client && o.label.startsWith('Ollama'));
  assert.equal((await createLlm({ GROQ_API_KEY: 'k', LLM_MODEL: 'my-model' })).model, 'my-model');
  assert.equal((await createLlm({ GROQ_API_KEY: 'k', LLM_COMPACT: '0' })).compact, false);
  assert.match((await createLlm({ LLM_PROVIDER: 'groq' })).reason, /GROQ_API_KEY/);
  assert.match((await createLlm({ LLM_PROVIDER: 'nope' })).reason, /Unknown/);
  assert.match((await createLlm({ LLM_PROVIDER: 'custom' })).reason, /LLM_BASE_URL/);
  const custom = await createLlm({ LLM_PROVIDER: 'custom', LLM_BASE_URL: 'http://x/v1', LLM_MODEL: 'm' });
  assert.ok(custom.client);
  // an explicit provider beats whichever key happens to be present
  assert.equal((await createLlm({ LLM_PROVIDER: 'gemini', GEMINI_API_KEY: 'k', GROQ_API_KEY: 'k' })).label, 'Google Gemini');
});
await t('an unreachable service (Ollama not running) gives a clear marked error', async () => {
  const c = openAiCompatible({ baseUrl: 'http://127.0.0.1:1/v1' });
  await assert.rejects(c.messages.create({ model: 'm', max_tokens: 5, messages: [{ role: 'user', content: 'x' }] }), (e) => e.unreachable === true && e.status === 503);
});
await t('checkOllama: not running, running without the model, and ready', async () => {
  assert.deepEqual(await checkOllama('http://127.0.0.1:1/v1', 'qwen2.5:7b'), { running: false, hasModel: false, models: [] });
  const tags = (models) => new Promise((resolve) => {
    const s = http.createServer((req, res) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ models })); }).listen(0, '127.0.0.1', () => resolve(s));
  });
  const a = await tags([{ name: 'llama3.1:8b' }]);
  const r1 = await checkOllama(`http://127.0.0.1:${a.address().port}/v1`, 'qwen2.5:7b');
  assert.equal(r1.running, true); assert.equal(r1.hasModel, false); assert.deepEqual(r1.models, ['llama3.1:8b']);
  a.close();
  const b = await tags([{ name: 'qwen2.5:7b' }, { name: 'nidaan-qwen:latest' }]);
  assert.equal((await checkOllama(`http://127.0.0.1:${b.address().port}/v1`, 'qwen2.5:7b')).hasModel, true);
  assert.equal((await checkOllama(`http://127.0.0.1:${b.address().port}/v1`, 'nidaan-qwen')).hasModel, true);
  b.close();
});
await t('model name matching', () => {
  assert.ok(hasModel(['qwen2.5:7b'], 'qwen2.5:7b'));
  assert.ok(hasModel(['qwen2.5:7b'], 'qwen2.5'));
  assert.ok(!hasModel(['qwen2.5:3b'], 'qwen2.5:7b'));
});
console.log(`\n${passed} provider tests passed`);
