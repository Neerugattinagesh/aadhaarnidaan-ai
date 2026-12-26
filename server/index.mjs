import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from './env.mjs';
import { loadData } from './data.mjs';
import { DEFAULT_MODEL, runAgent } from './agent.mjs';
import { checkOllama, createLlm } from './llm.mjs';

const MAX_BODY = 64 * 1024;
const MAX_MESSAGES = 20;
const MAX_CHARS = 1500;
// 12 digits in a row, optionally grouped 4-4-4: the shape of an Aadhaar number.
const AADHAAR_LIKE = /(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/;

const json = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('Request too large'), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(Object.assign(new Error('Body must be JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function validate(body) {
  const { messages, context, voice } = body;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) return 'messages must be a list of 1 to 20 items';
  for (const m of messages) {
    if (!m || !['user', 'assistant'].includes(m.role) || typeof m.content !== 'string' || !m.content.trim() || m.content.length > MAX_CHARS) {
      return `each message needs a role and text up to ${MAX_CHARS} characters`;
    }
  }
  if (messages[messages.length - 1].role !== 'user') return 'the last message must be from the user';
  if (context !== undefined && (typeof context !== 'string' || context.length > 300)) return 'context must be a short string';
  if (voice !== undefined && typeof voice !== 'boolean') return 'voice must be true or false';
  return null;
}

/** Builds the HTTP server. Pass `client` (Anthropic SDK or a test double) and `data`; nothing listens until you call .listen(). */
export function createApp({ client, data, model = DEFAULT_MODEL, compact = false, label = '', ratePerMinute = 20, corsOrigin = '' }) {
  const hits = new Map();
  const limited = (ip) => {
    const now = Date.now();
    const list = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
    list.push(now);
    hits.set(ip, list);
    return list.length > ratePerMinute;
  };

  return http.createServer(async (req, res) => {
    const cors = corsOrigin ? { 'Access-Control-Allow-Origin': corsOrigin, 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS' } : {};
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (req.method === 'OPTIONS') return json(res, 204, {}, cors);
      if (req.method === 'GET' && url.pathname === '/api/health') {
        return json(res, 200, { ok: true, assistant_configured: !!client, provider: label || undefined, model: client ? model : undefined, centres: data.manifest.totals.centres, master_area_list: !!data.areas }, cors);
      }
      if (req.method === 'POST' && url.pathname === '/api/ask') {
        if (limited(req.socket.remoteAddress ?? 'unknown')) return json(res, 429, { error: 'rate_limited', message: 'Too many questions. Please wait a minute.' }, cors);
        const body = await readBody(req);
        const problem = validate(body);
        if (problem) return json(res, 400, { error: 'bad_request', message: problem }, cors);

        const last = body.messages[body.messages.length - 1].content;
        if (AADHAAR_LIKE.test(last)) {
          return json(res, 200, {
            answer: 'Please do not share Aadhaar numbers here. I do not need them: I answer questions about centres and areas only. Ask again without the number.',
            trace: [], blocked: 'aadhaar_number',
          }, cors);
        }
        if (!client) {
          return json(res, 503, { error: 'not_configured', message: 'The assistant is not set up. Add an AI provider key (for example GROQ_API_KEY or GEMINI_API_KEY) to the .env file and restart the assistant server.' }, cors);
        }
        try {
          const out = await runAgent({ client, model, data, messages: body.messages.slice(-12), context: body.context, voice: body.voice === true, compact });
          return json(res, 200, out, cors);
        } catch (e) {
          const status = e?.status;
          console.error('assistant error:', status ?? '', String(e?.message ?? '').replace(/(sk-ant-|sk-or-|gsk_|AIza)[\w-]+/g, '[redacted]').slice(0, 200));
          if (e?.unreachable) {
            const msg = label.startsWith('Ollama')
              ? 'Cannot reach Ollama. Open the Ollama app (or run "ollama serve" in a terminal) and ask again.'
              : 'Cannot reach the AI service. Check your internet connection.';
            return json(res, 503, { error: 'unreachable', message: msg }, cors);
          }
          if (status === 401 || status === 403) return json(res, 502, { error: 'bad_key', message: 'The AI provider rejected the API key. Check the key in .env.' }, cors);
          if (status === 404) {
            const msg = label.startsWith('Ollama')
              ? `Ollama does not have the model "${model}". Download it with: ollama pull ${model}`
              : 'The AI provider does not know this model name. Set LLM_MODEL in .env to a model from the provider\'s list.';
            return json(res, 502, { error: 'bad_model', message: msg }, cors);
          }
          if (status === 429 || status === 529) return json(res, 503, { error: 'busy', message: 'The free AI quota is used up for the moment. Wait a minute and try again.' }, cors);
          return json(res, 502, { error: 'upstream', message: 'The assistant could not answer right now.' }, cors);
        }
      }
      return json(res, 404, { error: 'not_found' }, cors);
    } catch (e) {
      return json(res, e.status ?? 500, { error: 'error', message: e.status ? e.message : 'Server error' }, cors);
    }
  });
}

// Run directly: npm run agent
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  loadEnv();
  const data = loadData();
  const llm = await createLlm();
  const port = Number(process.env.AGENT_PORT ?? 8787);
  createApp({ client: llm.client, data, model: llm.model, compact: llm.compact, label: llm.label, corsOrigin: process.env.AGENT_CORS_ORIGIN ?? '' }).listen(port, '127.0.0.1', () => {
    console.log(`Nidaan assistant on http://127.0.0.1:${port}  (${data.manifest.totals.centres} centres)`);
    console.log(llm.client ? `AI provider: ${llm.label}, model ${llm.model}${llm.compact ? ' (compact tool descriptions for free-tier limits)' : ''}.` : `No AI provider yet: ${llm.reason}`);
    if (llm.provider === 'ollama') {
      checkOllama(llm.baseUrl, llm.model).then((c) => {
        if (!c.running) console.log('!! Ollama is NOT running. Open the Ollama app (or run: ollama serve), then ask a question.');
        else if (!c.hasModel) console.log(`!! Ollama is running but does not have "${llm.model}". Run: ollama pull ${llm.model}${c.models.length ? `   (installed: ${c.models.join(', ')})` : ''}`);
        else console.log(`Ollama is running and "${llm.model}" is installed.`);
      });
    }
    console.log(data.areas ? 'Master area list loaded.' : 'No master area list (run: npm run areas -- <file>), so "areas with no centre" cannot be answered exactly.');
  });
}
