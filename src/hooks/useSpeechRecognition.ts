import { useCallback, useEffect, useRef, useState } from "react";

type SpeechRecognitionLike = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

type SpeechRecognitionEventLike = {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
};

type SpeechWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};

export type SpeechRecognitionState = "unsupported" | "idle" | "listening" | "error";

export function useSpeechRecognition(opts: {
  lang?: string;
  onFinal: (transcript: string) => void;
  onInterim?: (transcript: string) => void;
}) {
  const { lang = "en-US", onFinal, onInterim } = opts;
  const [state, setState] = useState<SpeechRecognitionState>("idle");
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const wantRef = useRef(false);
  const onFinalRef = useRef(onFinal);
  const onInterimRef = useRef(onInterim);

  useEffect(() => {
    onFinalRef.current = onFinal;
    onInterimRef.current = onInterim;
  }, [onFinal, onInterim]);

  useEffect(() => {
    const w = window as SpeechWindow;
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      setState("unsupported");
      return;
    }

    const rec = new Ctor();
    rec.continuous = false;
    rec.interimResults = true;
    rec.lang = lang;
    rec.onresult = (ev) => {
      let interim = "";
      let finalText = "";
      for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
        const piece = ev.results[i][0].transcript;
        if (ev.results[i].isFinal) finalText += piece;
        else interim += piece;
      }
      if (interim) onInterimRef.current?.(interim);
      if (finalText.trim()) {
        // One-shot command mode: stop after a final utterance so the agent can run.
        wantRef.current = false;
        onFinalRef.current(finalText.trim());
      }
    };
    rec.onerror = (ev) => {
      if (ev.error === "aborted" || ev.error === "no-speech") {
        setState(wantRef.current ? "listening" : "idle");
        return;
      }
      setError(ev.error);
      setState("error");
      wantRef.current = false;
    };
    rec.onend = () => {
      if (wantRef.current) {
        try {
          rec.start();
          setState("listening");
        } catch {
          wantRef.current = false;
          setState("idle");
        }
        return;
      }
      setState("idle");
    };
    recRef.current = rec;

    return () => {
      wantRef.current = false;
      try {
        rec.abort();
      } catch {
        // ignore
      }
      recRef.current = null;
    };
  }, [lang]);

  const start = useCallback(() => {
    const rec = recRef.current;
    if (!rec) {
      setState("unsupported");
      return;
    }
    setError(null);
    wantRef.current = true;
    try {
      rec.start();
      setState("listening");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setState("error");
      wantRef.current = false;
    }
  }, []);

  const stop = useCallback(() => {
    wantRef.current = false;
    try {
      recRef.current?.stop();
    } catch {
      // ignore
    }
    setState("idle");
  }, []);

  return { state, error, start, stop, supported: state !== "unsupported" };
}
