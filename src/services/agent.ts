import { errorMessage, http } from './http';

export interface TraceItem {
  tool: string;
  input: Record<string, unknown>;
  ok: boolean;
  preview: string;
}

export interface AgentReply {
  answer: string;
  trace: TraceItem[];
  blocked?: string;
}

export interface HistoryItem {
  role: 'user' | 'assistant';
  content: string;
}

const NOT_RUNNING = 'The assistant server is not running. Start it with: npm run dev:all (Node assistant) or docker compose up (FastAPI backend).';

export async function askAgent(messages: HistoryItem[], context: string, voice: boolean): Promise<AgentReply> {
  try {
    const { data } = await http.post<Partial<AgentReply>>('/api/ask', { messages, context, voice });
    return { answer: data?.answer ?? '', trace: data?.trace ?? [], blocked: data?.blocked };
  } catch (e) {
    // A proxy answers with plain text (not our JSON) when the server is not running.
    throw new Error(errorMessage(e, NOT_RUNNING));
  }
}
