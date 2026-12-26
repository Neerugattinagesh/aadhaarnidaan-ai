import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { ChevronDown, Loader2, Mic, MessageCircle, Send, Sparkles, Square, Volume2, VolumeX, X } from 'lucide-react';
import { askAgent, type AgentReply, type HistoryItem } from '@/services/agent';
import { LANGUAGES, useSpeech } from '@/hooks/useSpeech';
import { askLocal, HELP } from '@/services/localAssistant';
import { describeRoute } from './routeContext';
import { setMessages, setOpen as setOpen_, useAppDispatch, useAppSelector, type ChatMsg } from '@/store';

type Msg = ChatMsg;

/** Drops failed turns (and the question that caused them) so the history sent to the server stays valid. */
const toHistory = (msgs: Msg[]): HistoryItem[] => {
  const out: HistoryItem[] = [];
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    if (m.error) continue;
    if (m.role === 'user' && msgs[i + 1]?.error) continue;
    out.push({ role: m.role, content: m.content });
  }
  return out.slice(-12);
};

export default function AgentChat() {
  const { pathname } = useLocation();
  const page = describeRoute(pathname);
  const speech = useSpeech();

  const dispatch = useAppDispatch();
  const open = useAppSelector((x) => x.assistant.open);
  const msgs = useAppSelector((x) => x.assistant.messages);
  const setOpen = (v: boolean) => dispatch(setOpen_(v));
  const setMsgs = (m: Msg[]) => dispatch(setMessages(m));
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [slow, setSlow] = useState(false);
  const [lang, setLang] = useState('en-IN');
  const [readAloud, setReadAloud] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const msgsRef = useRef<Msg[]>([]);
  msgsRef.current = msgs;
  const langRef = useRef(lang);
  langRef.current = lang;
  const readRef = useRef(readAloud);
  readRef.current = readAloud;

  // A model running on your own computer can take a while, especially the first answer while it loads.
  useEffect(() => {
    if (!loading) { setSlow(false); return; }
    const t = setTimeout(() => setSlow(true), 12000);
    return () => clearTimeout(t);
  }, [loading]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [msgs, loading]);
  useEffect(() => {
    if (open) inputRef.current?.focus();
    else {
      speech.stopSpeaking();
      speech.stopListening();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const send = async (text: string, byVoice = false) => {
    const q = text.trim();
    if (!q || loading) return;
    speech.stopSpeaking();
    const next: Msg[] = [...msgsRef.current, { role: 'user', content: q, byVoice }];
    setMsgs(next);
    setInput('');
    setLoading(true);
    const spoken = byVoice || readRef.current;
    try {
      // 1) The AI agent answers any question, using tools over the district data.
      // 2) If it is not running or not configured, fall back to the built-in rule-based answers and say so.
      let reply: AgentReply | null = null;
      let why = '';
      try { reply = await askAgent(toHistory(next), page.text, spoken); }
      catch (e) { why = e instanceof Error ? e.message : 'The AI assistant is not available.'; }
      if (!reply) {
        const local = await askLocal(q, pathname).catch(() => null);
        const note = `\n\n(Built-in answer. The AI assistant is not answering, so free-form questions cannot be handled: ${why} To enable it, add an AI key to .env and run "npm run dev:all".)`;
        reply = local
          ? { answer: local.answer + note, trace: local.trace }
          : { answer: `I can only answer fixed question types right now. ${why}\n\nTo answer any question, add an AI key to .env (for example GROQ_API_KEY or GEMINI_API_KEY, both have free tiers; or use a local Ollama model) and run "npm run dev:all". Meanwhile try:\n• ` + HELP.join('\n• '), trace: [] };
      }
      setMsgs([...next, { role: 'assistant', content: reply.answer, trace: reply.trace }]);
      if (spoken && reply.answer) speech.speak(reply.answer, langRef.current);
    } catch (e) {
      setMsgs([...next, { role: 'assistant', content: e instanceof Error ? e.message : 'Something went wrong.', error: true }]);
    } finally {
      setLoading(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void send(input);
  };

  const toggleMic = () => {
    if (speech.listening) return speech.stopListening();
    speech.listen(lang, (text) => void send(text, true));
  };

  const shown = speech.listening ? speech.interim : input;

  return (
    <>
      {!open && (
        <button
          onClick={() => setOpen(true)}
          className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-full bg-gradient-to-r from-[#0B66C3] to-[#0A3F8F] px-5 py-3 font-semibold text-white shadow-xl transition hover:-translate-y-0.5"
          aria-label="Open the Nidaan assistant"
        >
          <MessageCircle size={20} aria-hidden /> Ask Nidaan
        </button>
      )}

      {open && (
        <section
          role="dialog"
          aria-label="Nidaan assistant"
          className="fixed inset-0 z-50 flex flex-col bg-white shadow-2xl sm:inset-auto sm:bottom-5 sm:right-5 sm:h-[36rem] sm:max-h-[calc(100vh-2.5rem)] sm:w-[25rem] sm:rounded-2xl sm:border sm:border-sky-100"
        >
          <header className="flex items-center justify-between rounded-t-2xl bg-gradient-to-r from-[#0B66C3] to-[#0A3F8F] px-4 py-3 text-white">
            <div className="flex items-center gap-2">
              <Sparkles size={18} aria-hidden />
              <div className="leading-tight">
                <p className="font-semibold">Nidaan assistant</p>
                <p className="text-[11px] text-sky-100">Answers from the district data</p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <label className="sr-only" htmlFor="agent-lang">Language</label>
              <select
                id="agent-lang"
                value={lang}
                onChange={(e) => setLang(e.target.value)}
                className="rounded-md border border-white/30 bg-white/10 px-2 py-1 text-xs text-white [&>option]:text-slate-900"
              >
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>{l.label}</option>
                ))}
              </select>
              <button
                onClick={() => (speech.speaking ? speech.stopSpeaking() : setReadAloud((v) => !v))}
                className={`rounded-md p-1.5 hover:bg-white/15 ${readAloud || speech.speaking ? 'bg-white/20' : ''}`}
                aria-pressed={readAloud}
                aria-label={speech.speaking ? 'Stop reading aloud' : readAloud ? 'Turn off reading answers aloud' : 'Read every answer aloud'}
                title={speech.speaking ? 'Stop speaking' : readAloud ? 'Reading answers aloud: on' : 'Read answers aloud: off'}
              >
                {speech.speaking ? <Square size={16} /> : readAloud ? <Volume2 size={18} /> : <VolumeX size={18} />}
              </button>
              <button onClick={() => setOpen(false)} className="rounded-md p-1.5 hover:bg-white/15" aria-label="Close assistant">
                <X size={18} />
              </button>
            </div>
          </header>

          <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
            {msgs.length === 0 && (
              <div className="space-y-3">
                <p className="text-sm text-slate-700">
                  Ask about any state or district by typing or tapping the microphone. For example: <em>How many people and Aadhaar holders are in Chittoor?</em>
                </p>
                <div className="flex flex-wrap gap-2">
                  {[...(/\/diagnosis\/[^/]+$/.test(pathname) ? ['Give me a summary of this district', 'Population and Aadhaar holders here', 'Which pincodes need attention here?'] : []), 'Top 5 high-priority districts in India', 'Which districts need a new-enrolment review?'].map((s) => (
                    <button
                      key={s}
                      onClick={() => void send(s)}
                      className="rounded-full border border-sky-200 bg-sky-50 px-3 py-1.5 text-left text-xs font-medium text-brand hover:bg-sky-100"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {msgs.map((m, i) => (
              <div key={i} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
                <div
                  className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                    m.role === 'user'
                      ? 'rounded-br-md bg-[#0B66C3] text-white'
                      : m.error
                        ? 'rounded-bl-md bg-red-50 text-red-800'
                        : 'rounded-bl-md bg-sky-50 text-slate-800'
                  }`}
                >
                  {m.byVoice && <Mic size={12} className="mb-0.5 mr-1 inline opacity-80" aria-label="Asked by voice" />}
                  {m.content}
                  {m.role === 'assistant' && !m.error && (
                    <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                      {speech.canSpeak && (
                        <button onClick={() => speech.speak(m.content, lang)} className="flex items-center gap-1 hover:text-brand" aria-label="Read this answer aloud">
                          <Volume2 size={13} aria-hidden /> Listen
                        </button>
                      )}
                      {m.trace && m.trace.length > 0 && (
                        <details className="group">
                          <summary className="flex cursor-pointer list-none items-center gap-1 hover:text-brand">
                            How I got this <ChevronDown size={13} className="transition group-open:rotate-180" aria-hidden />
                          </summary>
                          <ul className="mt-1.5 space-y-1 text-[11px]">
                            {m.trace.map((t, k) => (
                              <li key={k} className="rounded bg-white/70 p-1.5">
                                <span className="font-semibold">{t.tool}</span> {JSON.stringify(t.input)}
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {loading && (
              <div className="flex items-center gap-2 text-sm text-slate-500" role="status">
                <Loader2 className="animate-spin" size={16} aria-hidden /> {slow ? 'Still working. A model on your own computer can take up to a minute, especially the first time.' : 'Looking at the data'}
              </div>
            )}
            <div ref={endRef} />
          </div>

          {(speech.error || speech.voiceNote) && (
            <p role="alert" className="mx-4 mb-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {speech.error ?? speech.voiceNote}
            </p>
          )}

          <form onSubmit={onSubmit} className="border-t border-sky-100 p-3">
            <div className="flex items-center gap-2">
              {speech.canListen ? (
                <button
                  type="button"
                  onClick={toggleMic}
                  disabled={loading}
                  aria-pressed={speech.listening}
                  aria-label={speech.listening ? 'Stop listening' : 'Ask by voice'}
                  className={`grid h-11 w-11 shrink-0 place-items-center rounded-full text-white transition disabled:opacity-50 ${
                    speech.listening ? 'animate-pulse bg-red-600' : 'bg-[#0B66C3] hover:bg-[#0A3F8F]'
                  }`}
                >
                  {speech.listening ? <Square size={16} /> : <Mic size={20} />}
                </button>
              ) : (
                <span
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-slate-200 text-slate-500"
                  title="Voice input needs Chrome or Edge on https or localhost"
                >
                  <Mic size={20} aria-label="Voice input is not available in this browser" />
                </span>
              )}
              <input
                ref={inputRef}
                value={shown}
                onChange={(e) => setInput(e.target.value)}
                readOnly={speech.listening}
                placeholder={speech.listening ? 'Listening...' : 'Ask about a state or district'}
                maxLength={1000}
                aria-label="Your question"
                className="h-11 min-w-0 flex-1 rounded-xl border border-sky-200 px-3 text-sm"
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                aria-label="Send question"
                className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#0B2A66] text-white disabled:opacity-40"
              >
                <Send size={18} />
              </button>
            </div>
            <p className="mt-2 text-[10px] leading-snug text-slate-400">
              Voice is recognised by your browser's speech service, which may send audio to its provider. Do not say personal details such as Aadhaar numbers.
            </p>
          </form>
        </section>
      )}
    </>
  );
}
