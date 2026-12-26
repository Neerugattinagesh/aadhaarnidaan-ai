import { useCallback, useEffect, useRef, useState } from 'react';

/** Minimal typing for the browser Web Speech API (not in TypeScript's DOM types). */
interface RecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface RecognitionEvent {
  results: ArrayLike<RecognitionResult>;
}
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type RecognitionCtor = new () => Recognition;

const recognitionCtor = (): RecognitionCtor | null => {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

export const LANGUAGES = [
  { code: 'en-IN', label: 'English' },
  { code: 'hi-IN', label: 'हिन्दी' },
  { code: 'ta-IN', label: 'தமிழ்' },
  { code: 'te-IN', label: 'తెలుగు' },
  { code: 'kn-IN', label: 'ಕನ್ನಡ' },
  { code: 'ml-IN', label: 'മലയാളം' },
  { code: 'mr-IN', label: 'मराठी' },
  { code: 'bn-IN', label: 'বাংলা' },
  { code: 'gu-IN', label: 'ગુજરાતી' },
];

const ERRORS: Record<string, string> = {
  'not-allowed': 'The microphone is blocked. Allow it in the browser address bar and try again.',
  'service-not-allowed': 'The microphone is blocked. Allow it in the browser address bar and try again.',
  'no-speech': 'I did not hear anything. Tap the microphone and speak again.',
  'audio-capture': 'No microphone was found.',
  network: 'The browser speech service could not be reached. Check your internet connection.',
  'language-not-supported': 'This browser cannot recognise that language. Try English or Hindi.',
};

/** Removes characters that sound odd when read aloud. */
const speakable = (t: string) =>
  t.replace(/[*#`_>]/g, '').replace(/^\s*[-•]\s+/gm, '').replace(/\n+/g, '. ').replace(/\s{2,}/g, ' ').trim();

const sameLang = (v: SpeechSynthesisVoice, lang: string) => v.lang.replace('_', '-').toLowerCase() === lang.toLowerCase();

export function useSpeech() {
  const Ctor = recognitionCtor();
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const recRef = useRef<Recognition | null>(null);
  const voices = useRef<SpeechSynthesisVoice[]>([]);

  useEffect(() => {
    if (!canSpeak) return;
    const load = () => {
      voices.current = window.speechSynthesis.getVoices();
    };
    load();
    window.speechSynthesis.addEventListener('voiceschanged', load);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', load);
  }, [canSpeak]);

  const stopSpeaking = useCallback(() => {
    if (canSpeak) window.speechSynthesis.cancel();
    setSpeaking(false);
  }, [canSpeak]);

  const stopListening = useCallback(() => {
    recRef.current?.stop();
  }, []);

  /** Starts listening. `onFinal` gets the full sentence once the person stops talking. */
  const listen = useCallback(
    (lang: string, onFinal: (text: string) => void) => {
      if (!Ctor) return;
      stopSpeaking(); // never listen to our own voice
      recRef.current?.abort();
      setError(null);
      setInterim('');
      const rec = new Ctor();
      rec.lang = lang;
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      let finalText = '';
      rec.onresult = (e) => {
        let live = '';
        for (let i = 0; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) finalText = `${finalText} ${r[0].transcript}`.trim();
          else live += r[0].transcript;
        }
        setInterim(`${finalText} ${live}`.trim());
      };
      rec.onerror = (e) => {
        if (e.error !== 'aborted') setError(ERRORS[e.error] ?? `Voice input stopped (${e.error}).`);
      };
      rec.onend = () => {
        setListening(false);
        setInterim('');
        recRef.current = null;
        if (finalText) onFinal(finalText);
      };
      recRef.current = rec;
      try {
        rec.start();
        setListening(true);
      } catch {
        setError('Could not start the microphone. Try again.');
      }
    },
    [Ctor, stopSpeaking],
  );

  const speak = useCallback(
    (text: string, lang: string) => {
      if (!canSpeak) return;
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(speakable(text));
        u.lang = lang;
        const prefix = lang.slice(0, 2).toLowerCase();
        const v = voices.current.find((x) => sameLang(x, lang)) ?? voices.current.find((x) => x.lang.toLowerCase().startsWith(prefix));
        if (v) u.voice = v;
        setVoiceNote(!v && voices.current.length > 0 && prefix !== 'en' ? 'No voice for this language is installed on this device, so the answer is read in the default voice.' : null);
        u.onstart = () => setSpeaking(true);
        u.onend = () => setSpeaking(false);
        u.onerror = () => setSpeaking(false);
        window.speechSynthesis.speak(u);
      } catch {
        // A speech failure must never hide the written answer.
        setSpeaking(false);
        setVoiceNote('The answer could not be read aloud on this device. It is shown in writing.');
      }
    },
    [canSpeak],
  );

  useEffect(
    () => () => {
      recRef.current?.abort();
      if (canSpeak) window.speechSynthesis.cancel();
    },
    [canSpeak],
  );

  return {
    canListen: !!Ctor,
    canSpeak,
    listening,
    interim,
    speaking,
    error,
    voiceNote,
    clearError: () => setError(null),
    listen,
    stopListening,
    speak,
    stopSpeaking,
  };
}
