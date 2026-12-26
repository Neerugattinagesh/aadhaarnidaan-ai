/**
 * Chooses which AI service answers questions, and lets the agent talk to any of them.
 *
 * The agent loop speaks the Anthropic message format. For every other provider this file translates
 * to and from the OpenAI "chat completions" format, which Groq, Google Gemini, OpenRouter, Mistral,
 * Ollama and many others accept. That is how one code path covers all the free options.
 */
export const DEFAULT_MODEL = 'claude-sonnet-5-5';

export const PRESETS = {
  // Free tiers, no card needed (checked November 2026). Model names change; override with LLM_MODEL or <PROVIDER>_MODEL.
  groq: { label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', keyVar: 'GROQ_API_KEY', model: 'openai/gpt-oss-120b', signup: 'https://console.groq.com/keys' },
  gemini: { label: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', keyVar: 'GEMINI_API_KEY', model: 'gemini-3.8-flash', fallbackModels: ['gemini-3.5-flash-lite'], signup: 'https://aistudio.google.com/apikey' },
  cerebras: { label: 'Cerebras', baseUrl: 'https://api.cerebras.ai/v1', keyVar: 'CEREBRAS_API_KEY', model: 'gpt-oss-120b', signup: 'https://cloud.cerebras.ai' },
  // openrouter/free picks a free model that supports the request's needs (tool calling); never bills.
  openrouter: { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', keyVar: 'OPENROUTER_API_KEY', model: 'openrouter/free', signup: 'https://openrouter.ai/keys' },
  ollama: { label: 'Ollama (on this computer)', baseUrl: 'http://127.0.0.1:11434/v1', keyVar: null, model: 'qwen2.5:7b' },
  custom: { label: 'Custom OpenAI-compatible service', baseUrl: '', keyVar: null, model: '' },
};

/** Free providers tried in this order when several keys are set. */
export const FREE_ORDER = ['groq', 'gemini', 'cerebras', 'openrouter'];

/** Reads the environment and returns { client, model, label, compact } or { client: null, reason }. */
export async function createLlm(env = process.env) {
  const explicit = (env.LLM_PROVIDER ?? '').toLowerCase();
  let provider = explicit;
  if (!provider) {
    if (env.ANTHROPIC_API_KEY) provider = 'anthropic';
    else {
      const free = FREE_ORDER.filter((p) => env[PRESETS[p].keyVar]);
      // Several free keys: answer with the first, move to the next when one hits its free limit or fails.
      if (free.length > 1 && env.LLM_FALLBACK !== '0') return failoverLlm(free, env);
      provider = free[0] ?? '';
    }
  }
  if (!provider) {
    return { client: null, reason: 'No AI provider is set up. Add one free key to .env: GROQ_API_KEY, GEMINI_API_KEY, CEREBRAS_API_KEY or OPENROUTER_API_KEY (or set LLM_PROVIDER=ollama). Add several for automatic failover.' };
  }

  if (provider === 'anthropic') {
    if (!env.ANTHROPIC_API_KEY) return { client: null, reason: 'LLM_PROVIDER=anthropic needs ANTHROPIC_API_KEY.' };
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    return { client: new Anthropic({ apiKey: env.ANTHROPIC_API_KEY }), model: env.LLM_MODEL || env.ANTHROPIC_MODEL || DEFAULT_MODEL, label: 'Anthropic Claude', compact: false };
  }

  const preset = PRESETS[provider];
  if (!preset) return { client: null, reason: `Unknown LLM_PROVIDER "${provider}". Use anthropic, groq, gemini, cerebras, openrouter, ollama or custom.` };
  const baseUrl = env.LLM_BASE_URL || preset.baseUrl;
  const apiKey = (preset.keyVar && env[preset.keyVar]) || env.LLM_API_KEY || '';
  const model = env.LLM_MODEL || env[`${provider.toUpperCase()}_MODEL`] || preset.model;
  if (!baseUrl) return { client: null, reason: 'LLM_PROVIDER=custom needs LLM_BASE_URL (and usually LLM_MODEL and LLM_API_KEY).' };
  if (!model) return { client: null, reason: 'LLM_PROVIDER=custom needs LLM_MODEL.' };
  if (preset.keyVar && !apiKey) return { client: null, reason: `${preset.label} needs ${preset.keyVar} in .env.` };
  return {
    client: openAiCompatible({ baseUrl, apiKey }),
    model,
    provider,
    baseUrl,
    label: preset.label,
    // Free tiers cap tokens per minute, so send shorter tool descriptions unless told not to.
    compact: env.LLM_COMPACT !== '0',
  };
}

/* ---------- failover across several free providers ---------- */

/** Errors worth trying the next provider for: rate limit, quota, server trouble, unknown model, rejected key, unreachable. */
const shouldFailOver = (e) => e?.unreachable || [401, 403, 404, 408, 409, 429, 500, 502, 503, 504, 529].includes(e?.status);

/**
 * One client over several free providers. Each request goes to the first provider that is not cooling down;
 * on a rate limit or failure it moves to the next, and a rate-limited provider is skipped for a minute.
 */
export function failoverClient(entries, { cooldownMs = 60_000, log = () => {} } = {}) {
  const until = new Map(); // provider -> time it may be used again
  return {
    entries,
    messages: {
      async create(req) {
        const now = Date.now();
        const ready = entries.filter((e) => (until.get(e.provider) ?? 0) <= now), order = ready.length ? [...ready, ...entries.filter((e) => !ready.includes(e))] : entries;
        let last;
        for (const e of order) {
          try {
            const out = await e.client.messages.create({ ...req, model: e.model });
            return Object.assign(out, { provider: e.label });
          } catch (err) {
            last = err;
            if (!shouldFailOver(err)) throw err;
            until.set(e.provider, Date.now() + (err.status === 401 || err.status === 403 || err.status === 404 ? 10 * cooldownMs : cooldownMs));
            log(`${e.label} unavailable (${err.status ?? 'unreachable'}); trying the next free provider.`);
          }
        }
        throw last ?? Object.assign(new Error('No AI provider answered.'), { status: 503 });
      },
    },
  };
}

function failoverLlm(providers, env) {
  const entries = providers.flatMap((p, i) => {
    // short retry wait: better to move to the next provider than to wait on one
    const client = openAiCompatible({ baseUrl: PRESETS[p].baseUrl, apiKey: env[PRESETS[p].keyVar], maxRetryWaitMs: 1500 });
    const main = (i === 0 && env.LLM_MODEL) || env[`${p.toUpperCase()}_MODEL`] || PRESETS[p].model;
    // a lighter model from the same provider, used when the main one is overloaded (Gemini 503 "high demand")
    const extra = (PRESETS[p].fallbackModels ?? []).filter((m) => m !== main);
    return [{ provider: p, label: PRESETS[p].label, model: main, client },
      ...extra.map((m) => ({ provider: `${p}:${m}`, label: `${PRESETS[p].label} (${m})`, model: m, client }))];
  });
  return {
    client: failoverClient(entries, { log: (m) => console.log(`[llm] ${m}`) }),
    model: entries[0].model, provider: 'failover', baseUrl: PRESETS[providers[0]].baseUrl,
    label: providers.map((p) => PRESETS[p].label).join(' → '),
    compact: env.LLM_COMPACT !== '0',
  };
}

/* ---------- translation: Anthropic-style conversation -> OpenAI chat format ---------- */

/** Some providers reject empty "required" lists. */
const cleanSchema = (s) => {
  if (Array.isArray(s)) return s.map(cleanSchema);
  if (s && typeof s === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(s)) {
      if (k === 'required' && Array.isArray(v) && v.length === 0) continue;
      out[k] = cleanSchema(v);
    }
    return out;
  }
  return s;
};

export function toOpenAiRequest({ model, max_tokens, system, tools, messages }) {
  const out = [];
  if (system) out.push({ role: 'system', content: system });
  for (const m of messages) {
    if (typeof m.content === 'string') {
      out.push({ role: m.role, content: m.content });
      continue;
    }
    if (m.role === 'assistant') {
      const text = m.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
      const calls = m.content.filter((b) => b.type === 'tool_use').map((b) => ({
        id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) },
        // Gemini 3 returns a thought signature with each tool call and rejects the next step without it.
        ...(b.extra_content ? { extra_content: b.extra_content } : {}),
      }));
      out.push({ role: 'assistant', content: text || null, ...(calls.length ? { tool_calls: calls } : {}) });
    } else {
      for (const b of m.content) {
        if (b.type === 'tool_result') out.push({ role: 'tool', tool_call_id: b.tool_use_id, content: typeof b.content === 'string' ? b.content : JSON.stringify(b.content) });
        else if (b.type === 'text') out.push({ role: 'user', content: b.text });
      }
    }
  }
  return {
    model,
    max_tokens,
    messages: out,
    ...(tools?.length ? { tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: cleanSchema(t.input_schema) } })), tool_choice: 'auto' } : {}),
  };
}

/** OpenAI response -> Anthropic-style response. */
export function fromOpenAiResponse(json) {
  const choice = json?.choices?.[0];
  if (!choice) throw Object.assign(new Error('The AI service returned no answer.'), { status: 502 });
  const msg = choice.message ?? {};
  const content = [];
  if (typeof msg.content === 'string' && msg.content.trim()) content.push({ type: 'text', text: msg.content });
  (msg.tool_calls ?? []).forEach((c, i) => {
    let input;
    const raw = c.function?.arguments;
    if (raw == null || (typeof raw === 'string' && raw.trim() === '')) input = {};
    else if (typeof raw === 'object') input = raw;
    else {
      try {
        input = JSON.parse(raw);
      } catch {
        input = { _invalid_arguments: String(raw).slice(0, 200) };
      }
    }
    content.push({ type: 'tool_use', id: c.id || `call_${Date.now().toString(36)}_${i}`, name: c.function?.name ?? '', input, ...(c.extra_content ? { extra_content: c.extra_content } : {}) });
  });
  const wantsTools = content.some((b) => b.type === 'tool_use');
  return {
    stop_reason: wantsTools ? 'tool_use' : 'end_turn',
    content,
    usage: { input_tokens: json.usage?.prompt_tokens ?? 0, output_tokens: json.usage?.completion_tokens ?? 0 },
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** An object with the same `messages.create` shape as the Anthropic SDK, backed by any OpenAI-compatible service. */
export function openAiCompatible({ baseUrl, apiKey, fetchImpl = fetch, maxRetryWaitMs = 15000 }) {
  const url = `${baseUrl.replace(/\/$/, '')}/chat/completions`;
  return {
    messages: {
      async create(req) {
        const oreq = toOpenAiRequest(req);
        // Gemini 3 rejects earlier tool calls that carry no thought signature, which happens when another provider
        // made them before a failover. Google's documented placeholder lets those through; Gemini's own calls keep theirs.
        if (/generativelanguage\.googleapis\.com|aiplatform\.googleapis\.com/.test(url)) {
          for (const m of oreq.messages) {
            if (m.role === 'assistant' && m.tool_calls?.length && !m.tool_calls.some((c) => c.extra_content?.google?.thought_signature)) {
              m.tool_calls[0] = { ...m.tool_calls[0], extra_content: { google: { thought_signature: 'skip_thought_signature_validator' } } };
            }
          }
        }
        const body = JSON.stringify(oreq);
        for (let attempt = 0; attempt < 2; attempt++) {
          let res;
          try {
            res = await fetchImpl(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
              body,
            });
          } catch {
            throw Object.assign(new Error(`Cannot reach ${new URL(url).origin}`), { status: 503, unreachable: true });
          }
          if (res.status === 429 && attempt === 0) {
            const wait = Math.min(Number(res.headers.get('retry-after')) * 1000 || 4000, maxRetryWaitMs);
            await sleep(wait);
            continue;
          }
          if (!res.ok) {
            const detail = (await res.text().catch(() => '')).replace(/(sk-|gsk_|AIza)[\w-]+/g, '[redacted]').slice(0, 300);
            throw Object.assign(new Error(`AI service error ${res.status}: ${detail}`), { status: res.status });
          }
          return fromOpenAiResponse(await res.json());
        }
        throw Object.assign(new Error('Rate limited'), { status: 429 });
      },
    },
  };
}

/** Shorter tool descriptions, to fit free-tier token-per-minute limits. Keeps names, types and enum values. */
export function compactTools(defs) {
  return defs.map((t) => ({
    name: t.name,
    description: t.description.split('. ')[0].replace(/\.$/, '') + '.',
    input_schema: {
      ...t.input_schema,
      properties: Object.fromEntries(
        Object.entries(t.input_schema.properties).map(([k, v]) => [k, k === 'service_level' || k === 'level' || k === 'metric' ? v : { type: v.type, ...(v.enum ? { enum: v.enum } : {}) }]),
      ),
    },
  }));
}

/** True when `wanted` (e.g. "qwen2.5:7b" or "qwen2.5") is among Ollama's installed model names. */
export const hasModel = (installed, wanted) =>
  installed.some((n) => n === wanted || n === `${wanted}:latest` || (!wanted.includes(':') && n.split(':')[0] === wanted));

/** Asks a local Ollama whether it is running and has the model. Never throws. */
export async function checkOllama(baseUrl, model, fetchImpl = fetch) {
  try {
    const res = await fetchImpl(`${new URL(baseUrl).origin}/api/tags`, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) return { running: false, hasModel: false, models: [] };
    const models = ((await res.json()).models ?? []).map((m) => m.name ?? m.model).filter(Boolean);
    return { running: true, hasModel: hasModel(models, model), models };
  } catch {
    return { running: false, hasModel: false, models: [] };
  }
}
