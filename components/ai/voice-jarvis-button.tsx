"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, MicOff, Power, Volume2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type VoiceJarvisButtonProps = {
  userId?: string;
  companyId?: string;
  sessionId?: string;
  onConversationUpdated?: (conversationId: string | null) => void;
};

type JarvisVisualMode = "idle" | "listening" | "thinking" | "speaking";

type SpeechRecognitionAlternativeLike = {
  transcript?: string;
  confidence?: number;
};

type SpeechRecognitionResultLike = {
  readonly [index: number]: SpeechRecognitionAlternativeLike | undefined;
  length?: number;
  isFinal?: boolean;
};

type SpeechRecognitionResultListLike = {
  readonly [index: number]: SpeechRecognitionResultLike | undefined;
  length: number;
};

type SpeechRecognitionEventLike = {
  resultIndex?: number;
  results?: SpeechRecognitionResultListLike;
};

type SpeechRecognitionErrorLike = {
  error?: string;
  message?: string;
};

type BrowserSpeechRecognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: SpeechRecognitionErrorLike) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
};

declare global {
  interface Window {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitAudioContext?: typeof AudioContext;
  }
}

const WAKE_WORDS = [
  "jarvis",
  "jarbas",
  "jervis",
  "javis",
  "jarves",
  "jarvi",
  "jairvis",
];
const WAKE_STATUS = 'Aguardando "Jarvis"';
const READY_STATUS = "Pronto para nova pergunta por alguns segundos.";
const WAKE_ACKNOWLEDGEMENT = "Sim, sir?";
const FOLLOW_UP_TIMEOUT_MS = 8_000;
const CLAP_COMMAND_WINDOW_MS = 7_000;
const CLAP_COOLDOWN_MS = 650;
const CLAP_MIN_PEAK = 0.62;
const CLAP_MIN_RMS = 0.1;
const CLAP_TRANSIENT_GAIN = 1.8;
const MIN_COMMAND_CHARS = 4;
const MIN_COMMAND_WORDS = 1;
const MIN_SPEECH_CONFIDENCE = 0.28;
const DUPLICATE_TRANSCRIPT_WINDOW_MS = 700;
const RECOGNITION_RESTART_DELAY_MS = 80;
const VOICE_PLAYBACK_RATE = 0.85;
const WAKE_MUSIC_EMBED_URL =
  "https://www.youtube.com/embed/wjZMcWaniA4?autoplay=1&playsinline=1&rel=0&list=PLR5Cmjo90BNguiSb2wDShPdKoa-Xiw5x1&index=9";

const PLAY_MUSIC_COMMANDS = [
  "acorda crianca papai chegou",
  "acorda criança papai chegou",
];

const STOP_MUSIC_COMMANDS = [
  "parar musica",
  "para musica",
  "parar a musica",
  "para a musica",
  "desligar musica",
  "desliga musica",
];

const SHUTDOWN_COMMANDS = [
  "desligar",
  "desliga",
  "desligar mic",
  "desliga mic",
  "desligar o mic",
  "desliga o mic",
  "desligar microfone",
  "desliga microfone",
  "desligar o microfone",
  "desliga o microfone",
  "desligar jarvis",
  "desliga jarvis",
  "desligar o jarvis",
  "desliga o jarvis",
  "parar de ouvir",
];

const END_CONVERSATION_COMMANDS = [
  "finalizar",
  "finaliza",
  "finalizar conversa",
  "finaliza conversa",
  "encerrar",
  "encerra",
  "encerrar conversa",
  "encerra conversa",
];

const ENABLE_COMMANDS = [
  "ligar",
  "liga",
  "ligar mic",
  "liga mic",
  "ligar o mic",
  "liga o mic",
  "ligar microfone",
  "liga microfone",
  "ligar o microfone",
  "liga o microfone",
];

const NOISE_ONLY_PHRASES = new Set([
  "ah",
  "a",
  "e",
  "eh",
  "hum",
  "hmm",
  "uh",
  "ta",
  "ok",
  "opa",
]);

function normalizeSpeech(text: string) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function getEditDistance(a: string, b: string) {
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);

  for (let row = 1; row <= a.length; row += 1) {
    let diagonal = previous[0];
    previous[0] = row;

    for (let col = 1; col <= b.length; col += 1) {
      const above = previous[col] ?? 0;
      const cost = a[row - 1] === b[col - 1] ? 0 : 1;
      previous[col] = Math.min(
        previous[col] + 1,
        previous[col - 1] + 1,
        diagonal + cost,
      );
      diagonal = above;
    }
  }

  return previous[b.length] ?? Math.max(a.length, b.length);
}

function isWakeWordLike(word: string) {
  if (WAKE_WORDS.includes(word)) return true;
  if (word.length < 4 || word.length > 7) return false;

  return ["jarvis", "jarbas", "jervis", "javis"].some(
    (candidate) => getEditDistance(word, candidate) <= 1,
  );
}

function extractCommandAfterWakeWord(transcript: string) {
  const rawWords = transcript.trim().split(/\s+/);
  const normalizedWords = rawWords.map(normalizeSpeech);
  const wakeIndex = normalizedWords.findIndex(isWakeWordLike);

  if (wakeIndex === -1) return null;

  return rawWords
    .slice(wakeIndex + 1)
    .join(" ")
    .replace(/^[\s,.:;-]+/, "")
    .trim();
}

function matchesCommand(command: string, commands: string[]) {
  const normalized = normalizeSpeech(command);

  return commands.some((candidate) => normalized === candidate);
}

function isLikelyNoise(transcript: string) {
  const normalized = normalizeSpeech(transcript);
  if (!normalized) return true;
  if (NOISE_ONLY_PHRASES.has(normalized)) return true;
  if (isWakeWordLike(normalized)) return false;
  if (normalized.split(" ").some(isWakeWordLike)) {
    return false;
  }

  const words = normalized.split(" ").filter(Boolean);

  return (
    normalized.length < MIN_COMMAND_CHARS ||
    words.length < MIN_COMMAND_WORDS
  );
}

function getBestAlternative(result: SpeechRecognitionResultLike) {
  const alternatives = result.length ?? 1;
  let best: SpeechRecognitionAlternativeLike | undefined;

  for (let index = 0; index < alternatives; index += 1) {
    const candidate = result[index];
    if (!candidate?.transcript?.trim()) continue;
    if (!best || (candidate.confidence ?? 0) > (best.confidence ?? 0)) {
      best = candidate;
    }
  }

  return best;
}

function getRecognizedSpeech(event: SpeechRecognitionEventLike) {
  const results = event.results;
  if (!results?.length) {
    return { transcript: "", confidence: undefined, isFinal: false };
  }

  const start = event.resultIndex ?? results.length - 1;
  const chunks: string[] = [];
  let confidence: number | undefined;
  let isFinal = true;

  for (let index = start; index < results.length; index += 1) {
    const result = results[index];
    if (!result) continue;

    if (result.isFinal === false) isFinal = false;

    const alternative = getBestAlternative(result);
    const transcript = alternative?.transcript?.trim();
    if (typeof alternative?.confidence === "number") {
      confidence = Math.max(confidence ?? 0, alternative.confidence);
    }
    if (transcript) chunks.push(transcript);
  }

  return { transcript: chunks.join(" ").trim(), confidence, isFinal };
}

function isRecentClap(timestamp: number) {
  return Date.now() - timestamp <= CLAP_COMMAND_WINDOW_MS;
}

export function VoiceJarvisButton({
  userId,
  companyId,
  sessionId = "dashboard-voice",
  onConversationUpdated,
}: VoiceJarvisButtonProps) {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [listening, setListening] = useState(false);
  const [loading, setLoading] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [lastText, setLastText] = useState("");
  const [lastAnswer, setLastAnswer] = useState("");
  const [statusText, setStatusText] = useState(WAKE_STATUS);
  const [error, setError] = useState("");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [musicUrl, setMusicUrl] = useState("");
  const [clapReady, setClapReady] = useState(false);
  const [awaitingCommand, setAwaitingCommand] = useState(false);
  const [visualLevel, setVisualLevel] = useState(0);

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const audioDoneRef = useRef<(() => void) | null>(null);
  const speechAudioContextRef = useRef<AudioContext | null>(null);
  const speechAnimationRef = useRef<number | null>(null);
  const clapAudioContextRef = useRef<AudioContext | null>(null);
  const clapStreamRef = useRef<MediaStream | null>(null);
  const clapAnimationRef = useRef<number | null>(null);
  const clapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const enabledRef = useRef(enabled);
  const listeningRef = useRef(false);
  const loadingRef = useRef(false);
  const speakingRef = useRef(false);
  const awaitingCommandRef = useRef(false);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const followUpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTranscriptRef = useRef("");
  const lastTranscriptAtRef = useRef(0);
  const lastClapAtRef = useRef(0);
  const lastClapDetectedAtRef = useRef(0);
  const musicUrlRef = useRef("");
  const previousClapRmsRef = useRef(0);
  const visualLevelRef = useRef(0);
  const processTranscriptRef = useRef<
    (transcript: string, confidence?: number) => Promise<void>
  >(async () => undefined);

  useEffect(() => {
    enabledRef.current = enabled;
    loadingRef.current = loading;
    speakingRef.current = speaking;
  }, [enabled, loading, speaking]);

  useEffect(() => {
    musicUrlRef.current = musicUrl;
  }, [musicUrl]);

  useEffect(() => {
    processTranscriptRef.current = processTranscript;
  });

  const clearRestartTimer = useCallback(() => {
    if (!restartTimerRef.current) return;

    clearTimeout(restartTimerRef.current);
    restartTimerRef.current = null;
  }, []);

  const clearFollowUpTimer = useCallback(() => {
    if (!followUpTimerRef.current) return;

    clearTimeout(followUpTimerRef.current);
    followUpTimerRef.current = null;
  }, []);

  const clearClapTimer = useCallback(() => {
    if (!clapTimerRef.current) return;

    clearTimeout(clapTimerRef.current);
    clapTimerRef.current = null;
  }, []);

  const markClapDetected = useCallback(() => {
    lastClapAtRef.current = Date.now();
    setClapReady(true);
    setError("");
    setStatusText("Palma detectada. Diga: acorda crianca papai chegou.");

    clearClapTimer();
    clapTimerRef.current = setTimeout(() => {
      setClapReady(false);
      if (enabledRef.current && !loadingRef.current && !speakingRef.current) {
        setStatusText(awaitingCommandRef.current ? READY_STATUS : WAKE_STATUS);
      }
    }, CLAP_COMMAND_WINDOW_MS);
  }, [clearClapTimer]);

  const closeConversationWindow = useCallback(() => {
    clearFollowUpTimer();
    awaitingCommandRef.current = false;
    setAwaitingCommand(false);
    setStatusText(WAKE_STATUS);
  }, [clearFollowUpTimer]);

  const openConversationWindow = useCallback(() => {
    clearFollowUpTimer();
    awaitingCommandRef.current = true;
    setAwaitingCommand(true);
    setStatusText(READY_STATUS);

    followUpTimerRef.current = setTimeout(() => {
      awaitingCommandRef.current = false;
      setAwaitingCommand(false);
      setStatusText(WAKE_STATUS);
    }, FOLLOW_UP_TIMEOUT_MS);
  }, [clearFollowUpTimer]);

  const startRecognition = useCallback(() => {
    const recognition = recognitionRef.current;
    if (
      !recognition ||
      !enabledRef.current ||
      listeningRef.current ||
      loadingRef.current ||
      speakingRef.current
    ) {
      return;
    }

    try {
      clearRestartTimer();
      recognition.start();
      setStatusText(awaitingCommandRef.current ? READY_STATUS : WAKE_STATUS);
    } catch {
      setError("O microfone ja esta ativo. Aguarde um instante.");
    }
  }, [clearRestartTimer]);

  const stopRecognition = useCallback(
    (abort = false) => {
      clearRestartTimer();

      const recognition = recognitionRef.current;
      if (!recognition) return;

      try {
        if (abort) recognition.abort();
        else recognition.stop();
      } catch {
        // O navegador pode encerrar o reconhecimento sozinho entre eventos.
      }
    },
    [clearRestartTimer],
  );

  const stopAudioPlayback = useCallback(
    (restart = true) => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = "";
        audioRef.current = null;
      }

      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
        audioUrlRef.current = null;
      }

      if (speechAnimationRef.current !== null) {
        cancelAnimationFrame(speechAnimationRef.current);
        speechAnimationRef.current = null;
      }

      void speechAudioContextRef.current?.close().catch(() => undefined);
      speechAudioContextRef.current = null;

      const finishAudio = audioDoneRef.current;
      audioDoneRef.current = null;
      finishAudio?.();

      speakingRef.current = false;
      setSpeaking(false);
      setVisualLevel(0);
      visualLevelRef.current = 0;

      if (restart && enabledRef.current) startRecognition();
    },
    [startRecognition],
  );

  const stopWakeMusic = useCallback(() => {
    setMusicUrl("");
    setStatusText(awaitingCommandRef.current ? READY_STATUS : WAKE_STATUS);
  }, []);

  const stopClapDetection = useCallback(() => {
    clearClapTimer();

    if (clapAnimationRef.current !== null) {
      cancelAnimationFrame(clapAnimationRef.current);
      clapAnimationRef.current = null;
    }

    clapStreamRef.current?.getTracks().forEach((track) => track.stop());
    clapStreamRef.current = null;

    void clapAudioContextRef.current?.close().catch(() => undefined);
    clapAudioContextRef.current = null;
    previousClapRmsRef.current = 0;
    visualLevelRef.current = 0;
    setVisualLevel(0);
    setClapReady(false);
  }, [clearClapTimer]);

  const startClapDetection = useCallback(async () => {
    if (clapStreamRef.current || !enabledRef.current) return;

    try {
      const AudioContextClass =
        window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          autoGainControl: true,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      const audioContext = new AudioContextClass();
      const analyser = audioContext.createAnalyser();
      const source = audioContext.createMediaStreamSource(stream);

      analyser.fftSize = 1024;
      const data = new Uint8Array(analyser.fftSize);
      source.connect(analyser);
      clapStreamRef.current = stream;
      clapAudioContextRef.current = audioContext;

      const detect = () => {
        analyser.getByteTimeDomainData(data);

        let peak = 0;
        let total = 0;
        for (let index = 0; index < data.length; index += 1) {
          const value = Math.abs((data[index] - 128) / 128);
          peak = Math.max(peak, value);
          total += value * value;
        }

        const rms = Math.sqrt(total / data.length);
        const now = Date.now();
        const isSharpTransient =
          rms > previousClapRmsRef.current * CLAP_TRANSIENT_GAIN;
        const nextVisualLevel = Math.min(1, Math.max(0, rms * 9 + peak * 0.35));
        visualLevelRef.current =
          visualLevelRef.current * 0.72 + nextVisualLevel * 0.28;
        setVisualLevel(visualLevelRef.current);

        if (
          enabledRef.current &&
          !loadingRef.current &&
          !speakingRef.current &&
          !musicUrlRef.current &&
          peak >= CLAP_MIN_PEAK &&
          rms >= CLAP_MIN_RMS &&
          isSharpTransient &&
          now - lastClapDetectedAtRef.current > CLAP_COOLDOWN_MS
        ) {
          lastClapDetectedAtRef.current = now;
          markClapDetected();
        }

        previousClapRmsRef.current = rms;
        clapAnimationRef.current = requestAnimationFrame(detect);
      };

      detect();
    } catch {
      // Se o navegador negar o microfone para audio bruto, o Jarvis por voz ainda funciona.
    }
  }, [markClapDetected]);

  useEffect(() => {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setSupported(false);
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = "pt-BR";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 3;

    recognition.onstart = () => {
      setError("");
      listeningRef.current = true;
      setListening(true);
      setStatusText(awaitingCommandRef.current ? READY_STATUS : WAKE_STATUS);
    };

    recognition.onend = () => {
      listeningRef.current = false;
      setListening(false);

      if (enabledRef.current && !loadingRef.current && !speakingRef.current) {
        restartTimerRef.current = setTimeout(
          startRecognition,
          RECOGNITION_RESTART_DELAY_MS,
        );
      }
    };

    recognition.onerror = (event) => {
      listeningRef.current = false;
      setListening(false);

      if (event.error === "not-allowed") {
        enabledRef.current = false;
        setEnabled(false);
        setError(
          "Permita o microfone no navegador para usar o Jarvis por voz.",
        );
        return;
      }

      if (event.error !== "no-speech" && event.error !== "aborted") {
        setError("Nao consegui ouvir com clareza. Vou tentar de novo.");
      }
    };

    recognition.onresult = async (event) => {
      const { transcript, confidence, isFinal } = getRecognizedSpeech(event);
      if (!transcript) return;

      if (!isFinal) {
        const commandAfterWakeWord = extractCommandAfterWakeWord(transcript);
        if (commandAfterWakeWord !== null && !awaitingCommandRef.current) {
          setError("");
          setStatusText("Jarvis chamado. Pode falar.");
          openConversationWindow();
        }
        return;
      }

      await processTranscriptRef.current(transcript, confidence);
    };

    recognitionRef.current = recognition;
    setSupported(true);

    return () => {
      clearRestartTimer();
      clearFollowUpTimer();
      clearClapTimer();
      recognition.abort();
      stopClapDetection();
      stopAudioPlayback(false);
    };
  }, [
    clearClapTimer,
    clearFollowUpTimer,
    clearRestartTimer,
    openConversationWindow,
    startRecognition,
    stopClapDetection,
    stopAudioPlayback,
  ]);

  useEffect(() => {
    if (supported !== true) return;

    if (enabled) {
      startRecognition();
      void startClapDetection();
    }
    else {
      closeConversationWindow();
      stopRecognition(true);
      stopClapDetection();
      stopAudioPlayback(false);
      setStatusText("Jarvis desligado");
    }
  }, [
    closeConversationWindow,
    enabled,
    startClapDetection,
    startRecognition,
    stopClapDetection,
    stopAudioPlayback,
    stopRecognition,
    supported,
  ]);

  async function processTranscript(transcript: string, confidence?: number) {
    if (!enabledRef.current || loadingRef.current || speakingRef.current) return;

    const normalizedTranscript = normalizeSpeech(transcript);
    const now = Date.now();

    if (
      normalizedTranscript === lastTranscriptRef.current &&
      now - lastTranscriptAtRef.current < DUPLICATE_TRANSCRIPT_WINDOW_MS
    ) {
      return;
    }

    lastTranscriptRef.current = normalizedTranscript;
    lastTranscriptAtRef.current = now;

    if (
      typeof confidence === "number" &&
      confidence > 0 &&
      confidence < MIN_SPEECH_CONFIDENCE
    ) {
      return;
    }

    if (matchesCommand(transcript, PLAY_MUSIC_COMMANDS)) {
      if (!isRecentClap(lastClapAtRef.current)) {
        setError("");
        setLastText(transcript);
        setLastAnswer("Bata uma palma antes do comando da musica.");
        setStatusText("Aguardando palma antes da musica.");
        return;
      }

      clearClapTimer();
      setClapReady(false);
      setError("");
      setLastText(transcript);
      setLastAnswer("Tocando musica.");
      setMusicUrl(WAKE_MUSIC_EMBED_URL);
      setStatusText("Tocando musica.");
      openConversationWindow();
      startRecognition();
      return;
    }

    if (matchesCommand(transcript, STOP_MUSIC_COMMANDS)) {
      setError("");
      setLastText(transcript);
      setLastAnswer("Musica parada.");
      stopWakeMusic();
      startRecognition();
      return;
    }

    const commandAfterWakeWord = extractCommandAfterWakeWord(transcript);
    const inConversation = awaitingCommandRef.current || enabledRef.current;

    if (commandAfterWakeWord === null && !inConversation) return;

    const commandText = commandAfterWakeWord ?? transcript;

    setError("");
    setLastText(transcript);

    if (matchesCommand(commandText, SHUTDOWN_COMMANDS)) {
      await shutdownJarvisByVoice();
      return;
    }

    if (matchesCommand(commandText, END_CONVERSATION_COMMANDS)) {
      closeConversationWindow();
      await speak("Conversa finalizada. Diga Jarvis para falar comigo de novo.");
      return;
    }

    if (matchesCommand(commandText, ENABLE_COMMANDS)) {
      await speak("Microfone ja esta ligado.");
      openConversationWindow();
      startRecognition();
      return;
    }

    if (commandAfterWakeWord === "") {
      setStatusText("Pode falar.");
      openConversationWindow();
      await speak(WAKE_ACKNOWLEDGEMENT);
      return;
    }

    if (isLikelyNoise(commandText)) return;

    await sendToJarvis(commandText);
    clearFollowUpTimer();
    return;
  }

  async function shutdownJarvisByVoice() {
    enabledRef.current = false;
    closeConversationWindow();
    stopRecognition(true);
    setStatusText("Jarvis desligando...");
    await speak("Jarvis desligado.");
    setEnabled(false);
    setStatusText("Jarvis desligado");
  }

  async function sendToJarvis(message: string) {
    try {
      loadingRef.current = true;
      setLoading(true);
      setError("");

      const response = await fetch("/api/agent/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message,
          userId,
          companyId,
          sessionId,
          conversationId,
        }),
      });

      const json = await response.json();

      if (!response.ok || !json.ok) {
        throw new Error(json?.error || "Erro ao chamar o Jarvis.");
      }

      const answer =
        json.data?.answer || json.data?.content || "Nao recebi resposta.";

      setConversationId(json.data?.conversationId ?? null);
      setLastAnswer(answer);
      setStatusText("Jarvis respondendo...");
      onConversationUpdated?.(json.data?.conversationId ?? null);
      await speak(answer);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Erro ao falar com o Jarvis.";
      setError(message);
      setLastAnswer(message);
      await speak(message);
    } finally {
      loadingRef.current = false;
      setLoading(false);

      if (enabledRef.current) {
        openConversationWindow();
        startRecognition();
      }
    }
  }

  function startSpeechAudioAnalysis(audio: HTMLAudioElement) {
    try {
      const AudioContextClass =
        window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;

      const audioContext = new AudioContextClass();
      const source = audioContext.createMediaElementSource(audio);
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      const data = new Uint8Array(analyser.fftSize);
      source.connect(analyser);
      analyser.connect(audioContext.destination);
      speechAudioContextRef.current = audioContext;

      const analyze = () => {
        analyser.getByteTimeDomainData(data);
        let total = 0;
        let peak = 0;

        for (let index = 0; index < data.length; index += 1) {
          const value = Math.abs((data[index] - 128) / 128);
          peak = Math.max(peak, value);
          total += value * value;
        }

        const rms = Math.sqrt(total / data.length);
        const nextVisualLevel = Math.min(1, Math.max(0, rms * 7 + peak * 0.45));
        visualLevelRef.current =
          visualLevelRef.current * 0.65 + nextVisualLevel * 0.35;
        setVisualLevel(visualLevelRef.current);
        speechAnimationRef.current = requestAnimationFrame(analyze);
      };

      analyze();
    } catch {
      setVisualLevel(0.55);
    }
  }

  async function speak(text: string) {
    stopRecognition();
    stopAudioPlayback(false);

    try {
      speakingRef.current = true;
      setSpeaking(true);

      const response = await fetch("/api/voice", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ text }),
      });

      if (!response.ok) {
        const error = await response.json().catch(() => null);
        throw new Error(error?.error || "Erro ao gerar voz.");
      }

      const blob = await response.blob();
      const audioUrl = URL.createObjectURL(blob);
      const audio = new Audio(audioUrl);
      audio.playbackRate = VOICE_PLAYBACK_RATE;

      audioUrlRef.current = audioUrl;
      audioRef.current = audio;
      startSpeechAudioAnalysis(audio);

      await new Promise<void>((resolve, reject) => {
        audioDoneRef.current = resolve;
        audio.onended = () => resolve();
        audio.onerror = () => reject(new Error("Erro ao tocar audio."));
        audio.play().catch(reject);
      });
    } catch (err) {
      console.error("Erro ao tocar voz ElevenLabs:", err);
      const fallbackSpoken = await speakWithBrowserVoice(text);

      if (!fallbackSpoken) {
        setError(
          err instanceof Error ? err.message : "Erro ao tocar voz ElevenLabs.",
        );
      }
    } finally {
      stopAudioPlayback(false);

      if (enabledRef.current) startRecognition();
    }
  }

  async function speakWithBrowserVoice(text: string) {
    if (!("speechSynthesis" in window)) return false;

    try {
      window.speechSynthesis.cancel();

      await new Promise<void>((resolve, reject) => {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = "pt-BR";
        utterance.rate = VOICE_PLAYBACK_RATE;
        utterance.onend = () => resolve();
        utterance.onerror = () => reject(new Error("Erro ao tocar voz nativa."));
        window.speechSynthesis.speak(utterance);
      });

      return true;
    } catch (error) {
      console.error("Erro ao tocar voz nativa:", error);
      return false;
    }
  }

  function stopSpeaking(restart = true) {
    stopAudioPlayback(restart);
  }

  function stopJarvis() {
    enabledRef.current = false;
    setEnabled(false);
    closeConversationWindow();
    stopRecognition(true);
    stopSpeaking(false);
    stopClapDetection();
    stopWakeMusic();
    setStatusText("Microfone desligado");
  }

  function toggleJarvis() {
    const nextEnabled = !enabledRef.current;

    enabledRef.current = nextEnabled;
    setEnabled(nextEnabled);
    setError("");

    if (nextEnabled) {
      openConversationWindow();
      setStatusText("Escutando...");
      startRecognition();
      void startClapDetection();
    } else {
      awaitingCommandRef.current = false;
      setAwaitingCommand(false);
      stopJarvis();
    }
  }

  if (supported === false) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#030712] p-6 text-center">
        <div className="max-w-sm rounded-lg border border-cyan-400/20 bg-white/[0.03] p-6 text-sm text-slate-300">
          Jarvis por voz indisponivel. Use Chrome ou Edge no desktop para liberar comandos de voz.
        </div>
      </div>
    );
  }

  const visualMode: JarvisVisualMode = speaking
    ? "speaking"
    : loading
      ? "thinking"
      : enabled && listening
        ? "listening"
        : "idle";
  const statusLabel = error
    ? error
    : !enabled
      ? "Microfone desligado"
      : speaking
        ? "Respondendo..."
        : loading
          ? "Pensando..."
          : listening || awaitingCommand
            ? "Escutando..."
            : statusText;

  return (
    <div className="relative flex min-h-screen overflow-hidden bg-[#030712] text-slate-100">
      <div className="pointer-events-none absolute inset-0 opacity-80">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(34,211,238,0.16),transparent_34%),radial-gradient(circle_at_20%_20%,rgba(168,85,247,0.12),transparent_30%),radial-gradient(circle_at_78%_72%,rgba(59,130,246,0.12),transparent_28%)]" />
        <div className="absolute inset-0 bg-[linear-gradient(rgba(148,163,184,0.04)_1px,transparent_1px),linear-gradient(90deg,rgba(148,163,184,0.04)_1px,transparent_1px)] bg-[size:48px_48px]" />
      </div>

      <div className="relative z-10 flex min-h-screen w-full flex-col items-center justify-between px-4 py-6 sm:px-8">
        <div className="flex w-full items-center justify-end gap-3">
          <div
            className={cn(
              "flex items-center gap-2 rounded-lg border px-3 py-2 text-xs",
              enabled
                ? "border-cyan-300/30 bg-cyan-300/10 text-cyan-100"
                : "border-white/10 bg-white/[0.03] text-slate-400",
            )}
          >
            {enabled ? <Mic size={14} /> : <MicOff size={14} />}
            {enabled ? "Escuta ativa" : "Privado"}
          </div>
        </div>

        <div className="flex w-full flex-1 flex-col items-center justify-center gap-8 py-8">
          <JarvisOrb mode={visualMode} level={visualLevel} />

          <div className="min-h-12 text-center">
            <p className="text-sm font-medium uppercase tracking-[0.24em] text-cyan-100/90">
              {statusLabel}
            </p>
            {clapReady && (
              <p className="mt-2 text-xs text-cyan-200/60">
                Palma identificada.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <Button
              type="button"
              variant={enabled ? "secondary" : "primary"}
              onClick={toggleJarvis}
              disabled={supported !== true}
              className="min-w-36"
            >
              <Power size={16} />
              {enabled ? "Parar" : "Iniciar Jarvis"}
            </Button>

            {speaking && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => stopSpeaking()}
              >
                <Volume2 size={16} />
                Silenciar
              </Button>
            )}
          </div>
        </div>

        <p className="text-center text-[11px] uppercase tracking-[0.22em] text-slate-600">
          O microfone desliga ao sair desta tela.
        </p>
      </div>
    </div>
  );
}

function JarvisOrb({
  mode,
  level,
}: {
  mode: JarvisVisualMode;
  level: number;
}) {
  const intensity =
    mode === "idle" ? 0.18 : mode === "thinking" ? 0.62 : 0.35 + level * 0.65;
  const scale =
    mode === "idle" ? 1 : mode === "thinking" ? 1.08 : 1 + level * 0.24;
  const speed =
    mode === "thinking" ? "3.2s" : mode === "speaking" ? "4.8s" : "7.2s";
  const particles = Array.from({ length: 56 }, (_, index) => {
    const ring = index % 7;
    const angle = (index * 137.5) % 360;
    const radius = 36 + ring * 8 + intensity * 18;
    const size = 2 + (index % 4) * 0.7 + intensity * 1.6;
    const y = Math.sin((index / 56) * Math.PI * 2) * (16 + ring * 2);

    return { angle, radius, size, y };
  });

  return (
    <div
      className="relative grid aspect-square w-[min(68vw,380px)] place-items-center"
      style={{
        transform: `scale(${scale})`,
        transition: "transform 120ms ease-out",
      }}
    >
      <style jsx>{`
        @keyframes jarvis-breathe {
          0%,
          100% {
            transform: scale(0.98);
            opacity: 0.72;
          }
          50% {
            transform: scale(1.04);
            opacity: 1;
          }
        }

        @keyframes jarvis-spin {
          from {
            transform: rotate(0deg);
          }
          to {
            transform: rotate(360deg);
          }
        }

        @keyframes jarvis-particle {
          0%,
          100% {
            opacity: 0.35;
          }
          50% {
            opacity: 1;
          }
        }
      `}</style>

      <div
        className="absolute inset-0 rounded-full blur-3xl"
        style={{
          background: `radial-gradient(circle, rgba(34,211,238,${
            0.18 + intensity * 0.26
          }), rgba(168,85,247,${0.08 + intensity * 0.18}) 42%, transparent 72%)`,
        }}
      />
      <div
        className="absolute inset-[8%] rounded-full border border-cyan-200/20"
        style={{
          animation: `jarvis-spin ${speed} linear infinite`,
          boxShadow: `0 0 ${28 + intensity * 54}px rgba(34,211,238,${
            0.25 + intensity * 0.45
          })`,
        }}
      />
      <div
        className="absolute inset-[18%] rounded-full border border-fuchsia-300/20"
        style={{
          animation: `jarvis-spin ${speed} linear infinite reverse`,
        }}
      />
      <div
        className="absolute h-[58%] w-[58%] rounded-full"
        style={{
          animation: "jarvis-breathe 4.8s ease-in-out infinite",
          background:
            "radial-gradient(circle at 35% 30%, rgba(255,255,255,0.86), rgba(103,232,249,0.78) 18%, rgba(59,130,246,0.32) 42%, rgba(168,85,247,0.18) 62%, rgba(15,23,42,0.08) 78%)",
          boxShadow: `inset 0 0 42px rgba(255,255,255,0.18), 0 0 ${
            34 + intensity * 72
          }px rgba(34,211,238,${0.35 + intensity * 0.5})`,
        }}
      />
      <div
        className="absolute inset-[9%]"
        style={{
          animation: `jarvis-spin ${speed} linear infinite`,
        }}
      >
        {particles.map((particle, index) => (
          <span
            key={index}
            className="absolute left-1/2 top-1/2 rounded-full bg-cyan-100"
            style={{
              width: particle.size,
              height: particle.size,
              transform: `rotate(${particle.angle}deg) translate(${particle.radius}px, ${particle.y}px)`,
              transformOrigin: "0 0",
              opacity: 0.38 + intensity * 0.58,
              boxShadow: `0 0 ${8 + intensity * 16}px rgba(103,232,249,0.92)`,
              animation: `jarvis-particle ${1.6 + (index % 5) * 0.24}s ease-in-out infinite`,
              animationDelay: `${index * 35}ms`,
            }}
          />
        ))}
      </div>
    </div>
  );
}
