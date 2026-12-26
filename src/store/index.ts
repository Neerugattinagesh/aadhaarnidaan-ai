import { configureStore, createAsyncThunk, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { useDispatch, useSelector, type TypedUseSelectorHook } from 'react-redux';
import { diagnosisApi } from '@/services/diagnosisApi';
import type { IndexRow, National } from '@/types/diagnosis';
import type { TraceItem } from '@/services/agent';

/* ---------- diagnosis data: loaded once, shared by every page ---------- */
type Load<T> = { data?: T; status: 'idle' | 'loading' | 'ready' | 'error'; error?: string };
const idle = <T,>(): Load<T> => ({ status: 'idle' });

export const loadIndex = createAsyncThunk('diagnosis/index', () => diagnosisApi.index());
export const loadNational = createAsyncThunk('diagnosis/national', () => diagnosisApi.national());

const diagnosis = createSlice({
  name: 'diagnosis',
  initialState: { index: idle<IndexRow[]>(), national: idle<National>() },
  reducers: {},
  extraReducers: (b) => {
    b.addCase(loadIndex.pending, (s) => { s.index = { status: 'loading' }; })
      .addCase(loadIndex.fulfilled, (s, a) => { s.index = { status: 'ready', data: a.payload as never }; })
      .addCase(loadIndex.rejected, (s, a) => { s.index = { status: 'error', error: a.error.message }; })
      .addCase(loadNational.pending, (s) => { s.national = { status: 'loading' }; })
      .addCase(loadNational.fulfilled, (s, a) => { s.national = { status: 'ready', data: a.payload as never }; })
      .addCase(loadNational.rejected, (s, a) => { s.national = { status: 'error', error: a.error.message }; });
  },
});

/* ---------- Ask Nidaan conversation ---------- */
export interface ChatMsg { role: 'user' | 'assistant'; content: string; trace?: TraceItem[]; error?: boolean; byVoice?: boolean }

const assistant = createSlice({
  name: 'assistant',
  initialState: { open: false, messages: [] as ChatMsg[] },
  reducers: {
    setOpen: (s, a: PayloadAction<boolean>) => { s.open = a.payload; },
    setMessages: (s, a: PayloadAction<ChatMsg[]>) => { s.messages = a.payload; },
    clearChat: (s) => { s.messages = []; },
  },
});

export const { setOpen, setMessages, clearChat } = assistant.actions;

export const store = configureStore({ reducer: { diagnosis: diagnosis.reducer, assistant: assistant.reducer } });
export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
export const useAppDispatch: () => AppDispatch = useDispatch;
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;
