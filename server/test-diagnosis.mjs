import assert from 'node:assert/strict';
import { loadData } from './data.mjs';
import { executeTool } from './tools.mjs';
import { runAgent } from './agent.mjs';

const data = loadData();
const ok = (name, fn) => { fn(); console.log('ok  ', name); };
const call = (n, a) => executeTool(n, a, data);

ok('diagnosis data loads for 781 districts', () => assert.equal(data.diagnosis.rows.length, 781));
ok('district_profile returns an estimate-labelled profile', () => {
  const r = call('district_profile', { district: 'Chittoor' });
  assert.equal(r.district, 'Chittoor');
  assert.ok(r.headline && r.dcri);
});
ok('misspelt district resolves, unknown one errors', () => {
  assert.equal(call('district_profile', { district: 'chitor' }).district, 'Chittoor');
  assert.ok(call('district_profile', { district: 'Atlantis' }).error);
});
ok('rank_districts skips missing values and rejects unknown metric', () => {
  const r = call('rank_districts', { metric: 'nfhs_health_insurance', order: 'asc', limit: 5 });
  assert.equal(r.rows.length, 5);
  assert.ok(r.rows.every((x) => typeof x.nfhs_health_insurance === 'number'));
  assert.ok(call('rank_districts', { metric: 'nonsense' }).error);
});
ok('district_section returns weather and rejects bad section', () => {
  assert.ok(call('district_section', { district: 'Chittoor', section: 'weather' }).data);
  assert.ok(call('district_section', { district: 'Chittoor', section: 'x' }).error);
});
ok('compare_districts', () => assert.equal(call('compare_districts', { districts: ['Chittoor', 'Namchi'] }).districts.length, 2));

// A scripted model that chains two tools then answers: proves the multi-step loop works with the new tools.
const script = [
  { content: [{ type: 'tool_use', id: 't1', name: 'find_district', input: { query: 'chittor' } }], stop_reason: 'tool_use' },
  { content: [{ type: 'tool_use', id: 't2', name: 'district_section', input: { district: 'Chittoor', section: 'connectivity' } }], stop_reason: 'tool_use' },
  { content: [{ type: 'text', text: 'done' }], stop_reason: 'end_turn' },
];
let i = 0;
const client = { messages: { create: async () => ({ ...script[i++], usage: {} }) } };
const out = await runAgent({ client, data, messages: [{ role: 'user', content: 'internet access in chittor?' }] });
assert.equal(out.answer, 'done');
assert.deepEqual(out.trace.map((t) => [t.tool, t.ok]), [['find_district', true], ['district_section', true]]);
console.log('ok   agent chains diagnosis tools');
