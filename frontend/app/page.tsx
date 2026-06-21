"use client";

import { motion } from "framer-motion";
import Image from "next/image";
import {
  ArrowUpRight,
  Camera,
  Check,
  Copy,
  Hand,
  RotateCcw,
  Sparkles,
  Trash2,
  Undo2,
  Volume2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Hands as HandsType, Results as HandsResults } from "@mediapipe/hands";
import { AppShell, type View } from "@/components/app-shell";
import {
  apiUrl,
  clearHistory,
  deleteHistory,
  fetchHistory,
  fetchLearnAsl,
  fetchLearnedPhrases,
  getSuggestions,
  saveHistory,
  type HistoryItem,
  type LearnAslItem,
  type PhraseItem,
  type Suggestion,
} from "@/lib/api";

type RecognitionMode = "alphabet" | "numbers" | "words";

type RecognitionState =
  | "Camera Off"
  | "Starting Camera"
  | "Waiting For Camera"
  | "Waiting For Hand"
  | "Hand Detected"
  | "Confirming"
  | "Committed"
  | "Waiting For Gesture Change";

interface Landmark {
  x: number;
  y: number;
  z: number;
}

type HandsConstructor = new (config: { locateFile: (file: string) => string }) => HandsType;

async function loadHandsConstructor(): Promise<HandsConstructor> {
  const packageModule = await import("@mediapipe/hands") as unknown as Record<string, unknown>;
  const candidates: unknown[] = [packageModule];
  for (const key of ["default", "module.exports"]) {
    const value = packageModule[key];
    if (value) candidates.push(value);
    if (value && typeof value === "object") {
      const nested = value as Record<string, unknown>;
      if (nested.default) candidates.push(nested.default);
      if (nested["module.exports"]) candidates.push(nested["module.exports"]);
    }
  }
  for (const candidate of candidates) {
    if (candidate && typeof candidate === "object") {
      const constructor = (candidate as { Hands?: unknown }).Hands;
      if (typeof constructor === "function") return constructor as HandsConstructor;
    }
  }

  const mediaPipeWindow = window as typeof window & { Hands?: HandsConstructor };
  if (mediaPipeWindow.Hands) return mediaPipeWindow.Hands;

  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>("script[data-mediapipe-hands]");
    const script = existing ?? document.createElement("script");
    const onLoad = () => mediaPipeWindow.Hands
      ? resolve(mediaPipeWindow.Hands)
      : reject(new Error("MediaPipe Hands constructor is unavailable."));
    script.addEventListener("load", onLoad, { once: true });
    script.addEventListener("error", () => reject(new Error("MediaPipe Hands script failed to load.")), { once: true });
    if (!existing) {
      script.src = "/mediapipe/hands/hands.js";
      script.async = true;
      script.dataset.mediapipeHands = "true";
      document.head.appendChild(script);
    }
  });
}

function getConfirmationDuration(confidence: number): number {
  if (confidence >= 95) return 800; // 0.8 seconds
  if (confidence >= 90) return 1200; // 1.2 seconds
  if (confidence >= 80) return 1800; // 1.8 seconds
  return 2500; // 2.5 seconds stability baseline for lower confidence
}

function getMajorityVote(buffer: string[]): string | null {
  if (buffer.length === 0) return null;
  const counts: Record<string, number> = {};
  let maxCount = 0;
  let majorityVal: string | null = null;
  for (const val of buffer) {
    counts[val] = (counts[val] || 0) + 1;
    if (counts[val] > maxCount) {
      maxCount = counts[val];
      majorityVal = val;
    }
  }
  // Require at least 5 matching frames out of 10 for noise filtering
  return maxCount >= 5 ? majorityVal : null;
}

export default function Home() {
  const [activeView, setActiveView] = useState<View>("translator");
  const [currentText, setCurrentText] = useState("");
  const [sentence, setSentence] = useState("");
  const [mode, setMode] = useState<RecognitionMode>("alphabet");
  const [detected, setDetected] = useState({ label: "", output: "", confidence: 0 });

  const insertText = useCallback((value: string) => {
    setSentence((previous) => {
      if (!previous) return value.trimStart();
      if (value === " ") return `${previous} `;
      return `${previous}${previous.endsWith(" ") ? "" : " "}${value}`.replace(/\s+/g, " ");
    });
  }, []);

  return (
    <AppShell activeView={activeView} setActiveView={setActiveView}>
      {activeView === "translator" && (
        <TranslatorView
          currentText={currentText}
          setCurrentText={setCurrentText}
          sentence={sentence}
          setSentence={setSentence}
          mode={mode}
          setMode={setMode}
          detected={detected}
          setDetected={setDetected}
          insertText={insertText}
        />
      )}
      {activeView === "history" && <HistoryView insertText={insertText} />}
      {activeView === "phrases" && <LearnedPhrasesView insertText={insertText} />}
      {activeView === "learn" && <LearnAslView />}
      {activeView === "help" && <HelpView />}
    </AppShell>
  );
}

function TranslatorView({
  currentText,
  setCurrentText,
  sentence,
  setSentence,
  mode,
  setMode,
  detected,
  setDetected,
  insertText,
}: {
  currentText: string;
  setCurrentText: (value: string | ((previous: string) => string)) => void;
  sentence: string;
  setSentence: (value: string | ((previous: string) => string)) => void;
  mode: RecognitionMode;
  setMode: (mode: RecognitionMode) => void;
  detected: { label: string; output: string; confidence: number };
  setDetected: (value: { label: string; output: string; confidence: number }) => void;
  insertText: (value: string) => void;
}) {
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);

  // Pipeline states
  const [cameraState, setCameraState] = useState<"OFF" | "STARTING" | "WAITING" | "READY">("STARTING");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [mediaPipeReady, setMediaPipeReady] = useState(false);
  const [hasHand, setHasHand] = useState(false);
  const [landmarks, setLandmarks] = useState<Landmark[] | null>(null);

  // Confirmation state machine
  const [, setRollingBuffer] = useState<string[]>([]);
  const [confirmingGesture, setConfirmingGesture] = useState<string | null>(null);
  const [confirmingOutput, setConfirmingOutput] = useState<string | null>(null);
  const [confirmingDuration, setConfirmingDuration] = useState<number>(1800);
  const [progress, setProgress] = useState(0);
  const [committedGesture, setCommittedGesture] = useState<string | null>(null);
  const [isCommittedFlashing, setIsCommittedFlashing] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastPredictionAt = useRef(0);
  const predictionInFlight = useRef(false);
  const [handsInstance, setHandsInstance] = useState<HandsType | null>(null);

  const stateRef = useRef({
    mode,
    confirmingGesture,
    committedGesture,
    isCommittedFlashing,
  });

  useEffect(() => {
    stateRef.current = {
      mode,
      confirmingGesture,
      committedGesture,
      isCommittedFlashing,
    };
  }, [mode, confirmingGesture, committedGesture, isCommittedFlashing]);

  const startCamera = useCallback(async () => {
    setCameraState("STARTING");
    setCameraError(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("Camera access is not supported in this browser.");
      setCameraState("OFF");
      return;
    }

    try {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;

      if (!videoRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        throw new Error("Camera preview is not ready.");
      }

      videoRef.current.srcObject = stream;
      setCameraState("WAITING");
      await videoRef.current.play();
    } catch (err) {
      const error = err as DOMException;
      if (error.name === "AbortError") return;
      console.error("Camera access error:", error);
      setCameraError(
        error.name === "NotAllowedError"
          ? "Camera permission was blocked. Allow camera access, then click Retry Camera."
          : error.message || "Unable to start the camera.",
      );
      setCameraState("OFF");
    }
  }, []);

  // Request Camera Stream
  useEffect(() => {
    startCamera();

    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, [startCamera]);

  // Initialize MediaPipe Hands Once
  useEffect(() => {
    let cancelled = false;
    let hands: HandsType | null = null;

    async function init() {
      try {
        const Hands = await loadHandsConstructor();
        hands = new Hands({
          locateFile: (file: string) => `/mediapipe/hands/${file}`,
        });
        hands.setOptions({
          maxNumHands: 1,
          modelComplexity: 1,
          minDetectionConfidence: 0.7,
          minTrackingConfidence: 0.7,
        });

        if (!cancelled) {
          setHandsInstance(hands);
          setMediaPipeReady(true);
        }
      } catch (err) {
        console.error("MediaPipe initialization error:", err);
      }
    }

    init();

    return () => {
      cancelled = true;
      hands?.close?.();
    };
  }, []);

  // Transition to READY when stream actually plays
  useEffect(() => {
    if (mediaPipeReady && cameraState === "WAITING" && videoRef.current && videoRef.current.readyState >= 2) {
      setCameraState("READY");
    }
  }, [mediaPipeReady, cameraState]);

  // Frame processing and prediction loop
  useEffect(() => {
    if (!handsInstance || cameraState !== "READY" || !videoRef.current) {
      setHasHand(false);
      setLandmarks(null);
      return;
    }

    let cancelled = false;
    let frameId = 0;

    handsInstance.onResults((results: HandsResults) => {
      if (cancelled) return;

      const hand = results.multiHandLandmarks?.[0];
      if (!hand) {
        // Strict requirement: Clear prediction, confidence, landmarks and progress if hand is lost
        setHasHand(false);
        setLandmarks(null);
        setDetected({ label: "", output: "", confidence: 0 });
        setRollingBuffer([]);
        setConfirmingGesture(null);
        setConfirmingOutput(null);
        setProgress(0);
        setCommittedGesture(null);
        setIsCommittedFlashing(false);
        return;
      }

      setHasHand(true);
      setLandmarks(hand);

      // Rate limit backend requests to avoid network flooding
      const now = performance.now();
      if (now - lastPredictionAt.current < 120) return;
      lastPredictionAt.current = now;

      const landmarksArray = hand.flatMap((point) => [point.x, point.y, point.z]);
      const currentMode = stateRef.current.mode;
      if (predictionInFlight.current) return;
      predictionInFlight.current = true;

      void (async () => {
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 5000);
        try {
          const response = await fetch(apiUrl("/predict"), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ landmarks: landmarksArray, mode: currentMode }),
            signal: controller.signal,
          });
          if (!response.ok) throw new Error("Backend prediction error");

          const data = await response.json();
          if (cancelled || currentMode !== stateRef.current.mode) return;
          const output = data.normalized_output || "";
          const prediction = data.prediction || "";
          const confidence = Number(data.confidence ?? 0);

        // Strict mode verification: predictions not matching active mode must be ignored completely
        let isValidForMode = false;
        if (currentMode === "alphabet") {
          const isLetter = /^[A-Z]$/.test(output);
          const isSpace = output === " ";
          isValidForMode = isLetter || isSpace;
        } else if (currentMode === "numbers") {
          isValidForMode = /^[0-9]$/.test(output);
        } else if (currentMode === "words") {
          const wordPhrases = new Set([
            "HELLO", "GOOD", "GOOD MORNING", "PLEASE", "YES", "NO", "BYE", "PROJECT", "PARDON", "WHATS UP", "LITTLE BIT"
          ]);
          isValidForMode = wordPhrases.has(output.toUpperCase());
        }

          if (isValidForMode) {
            setDetected({
              label: output || String(prediction).toUpperCase(),
              output,
              confidence,
            });

            setRollingBuffer((prev) => {
              const next = [...prev, output];
              if (next.length > 10) next.shift();

              const stable = getMajorityVote(next);
              const currentCommitted = stateRef.current.committedGesture;
              const currentConfirming = stateRef.current.confirmingGesture;

              if (stable) {
                if (currentCommitted !== null) {
                  if (stable !== currentCommitted) {
                    setCommittedGesture(null);
                  }
                } else if (stable !== currentConfirming) {
                  setConfirmingGesture(stable);
                  setConfirmingOutput(output);
                  setConfirmingDuration(getConfirmationDuration(confidence));
                  setProgress(0);
                }
              } else {
                setConfirmingGesture(null);
                setConfirmingOutput(null);
                setProgress(0);
              }

              return next;
            });
          } else {
            setDetected({ label: "", output: "", confidence: 0 });
            setRollingBuffer((prev) => {
              const next = [...prev, ""];
              if (next.length > 10) next.shift();
              setConfirmingGesture(null);
              setConfirmingOutput(null);
              setProgress(0);
              return next;
            });
          }
        } catch (err) {
          if (!(err instanceof DOMException && err.name === "AbortError")) {
            console.error("Prediction failed:", err);
          }
        } finally {
          window.clearTimeout(timeoutId);
          predictionInFlight.current = false;
        }
      })();
    });

    const loop = async () => {
      if (cancelled || !videoRef.current) return;
      if (videoRef.current.readyState >= 2 && videoRef.current.currentTime > 0) {
        try {
          await handsInstance.send({ image: videoRef.current });
        } catch (err) {
          console.error("MediaPipe frame send error:", err);
        }
      }
      frameId = requestAnimationFrame(loop);
    };

    frameId = requestAnimationFrame(loop);

    return () => {
      cancelled = true;
      predictionInFlight.current = false;
      cancelAnimationFrame(frameId);
    };
  }, [handsInstance, cameraState, setDetected]);

  // Confirmation Progress Timer
  useEffect(() => {
    if (!confirmingGesture || committedGesture !== null) {
      setProgress(0);
      return;
    }

    let animFrameId: number;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const currentProgress = Math.min(elapsed / confirmingDuration, 1);
      setProgress(currentProgress);

      if (currentProgress >= 1) {
        const outputToCommit = confirmingOutput ?? "";

        // Append to current word or direct sentence
        if (mode === "words") {
          insertText(outputToCommit);
        } else if (outputToCommit === " ") {
          // If Space is committed, push current word to sentence first, then add space
          setCurrentText((prev) => {
            if (prev.trim()) {
              insertText(prev.trim());
            }
            return "";
          });
          insertText(" ");
        } else {
          setCurrentText((prev) => `${prev}${outputToCommit}`.slice(-16));
        }

        setCommittedGesture(confirmingGesture);
        setIsCommittedFlashing(true);
        setConfirmingGesture(null);
        setConfirmingOutput(null);
        setProgress(0);

        setTimeout(() => {
          setIsCommittedFlashing(false);
        }, 750);
      } else {
        animFrameId = requestAnimationFrame(tick);
      }
    };

    animFrameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animFrameId);
  }, [confirmingGesture, confirmingDuration, confirmingOutput, committedGesture, mode, insertText, setCurrentText]);

  // Handle word suggestions
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      getSuggestions(currentText, sentence, 8)
        .then((next) => { if (active) setSuggestions(next); })
        .catch(() => { if (active) setSuggestions([]); });
    }, 120);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [currentText, sentence]);

  const addSuggestion = async (value: string) => {
    const completed = [sentence.trim(), value].filter(Boolean).join(" ").replace(/\s+/g, " ");
    setSentence(completed);
    setCurrentText("");
    await saveHistory(completed);
  };

  const speak = () => {
    const utterance = new SpeechSynthesisUtterance(sentence || currentText);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  };

  // Determine dynamic UI status label
  const recognitionState = useMemo<RecognitionState>(() => {
    if (cameraState === "OFF") return "Camera Off";
    if (cameraState === "STARTING") return "Starting Camera";
    if (cameraState === "WAITING") return "Waiting For Camera";
    if (mediaPipeReady && cameraState === "READY") {
      if (!hasHand) return "Waiting For Hand";
      if (committedGesture !== null) return "Waiting For Gesture Change";
      if (isCommittedFlashing) return "Committed";
      if (confirmingGesture !== null) return "Confirming";
      return "Hand Detected";
    }
    return "Waiting For Camera";
  }, [cameraState, mediaPipeReady, hasHand, committedGesture, isCommittedFlashing, confirmingGesture]);

  return (
    <div className="min-w-0">
      <header className="mb-3">
        <h1 className="text-2xl font-bold tracking-normal sm:text-3xl">
          <span className="text-brand-600">ASL</span> Translator
        </h1>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">Real-time ASL to Text</p>
      </header>

      <div className="grid min-w-0 gap-4 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2">
          <CameraPanel
            videoRef={videoRef}
            cameraState={cameraState}
            cameraError={cameraError}
            recognitionState={recognitionState}
            hasHand={hasHand}
            detected={detected}
            progress={progress}
            landmarks={landmarks}
            onVideoPlaying={() => {
              if (mediaPipeReady) {
                setCameraState("READY");
              }
            }}
            onStartCamera={startCamera}
          />
        </div>

        <div className="min-w-0">
          <DetectedCard
            hasHand={hasHand}
            detected={detected}
            recognitionState={recognitionState}
            progress={progress}
          />
        </div>

        <div className="min-w-0">
          <CurrentWordCard
            currentText={currentText}
            setCurrentText={setCurrentText}
            mode={mode}
            setMode={setMode}
            insertText={insertText}
          />
        </div>

        <div className="min-w-0">
          <ConversationCard sentence={sentence} setSentence={setSentence} speak={speak} />
        </div>

        <div className="min-w-0">
          <SuggestionsCard suggestions={suggestions} onSelect={addSuggestion} />
        </div>

        <div className="min-w-0 lg:col-span-3">
          <QuickPhrasesCard onSelect={(value) => { setSentence(value); saveHistory(value); }} />
        </div>
      </div>
    </div>
  );
}

function CameraPanel({
  videoRef,
  cameraState,
  cameraError,
  recognitionState,
  hasHand,
  detected,
  progress,
  landmarks,
  onVideoPlaying,
  onStartCamera,
}: {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  cameraState: "OFF" | "STARTING" | "WAITING" | "READY";
  cameraError: string | null;
  recognitionState: RecognitionState;
  hasHand: boolean;
  detected: { label: string; output: string; confidence: number };
  progress: number;
  landmarks: Landmark[] | null;
  onVideoPlaying: () => void;
  onStartCamera: () => void;
}) {
  return (
    <section className="relative aspect-video w-full max-w-full overflow-hidden rounded-[8px] bg-slate-300 shadow-sm dark:bg-slate-900 lg:h-[240px] 2xl:h-[300px]">
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        className="h-full w-full scale-x-[-1] object-cover"
        onLoadedMetadata={onVideoPlaying}
        onPlay={onVideoPlaying}
      />
      {cameraState !== "READY" && (
        <div className="absolute inset-0 grid place-items-center bg-gradient-to-br from-slate-200 to-slate-400 text-slate-700 dark:from-slate-900 dark:to-slate-800 dark:text-slate-200">
          <div className="text-center">
            <Camera className="mx-auto mb-3 animate-pulse" size={38} />
            <div className="font-semibold text-lg">
              {cameraState === "OFF"
                ? "Camera Off"
                : cameraState === "STARTING"
                ? "Starting Camera"
                : "Waiting For Camera"}
            </div>
            <p className="text-xs text-slate-500 mt-1 px-4">
              {cameraState === "OFF"
                ? cameraError || "Please enable camera permissions in your browser settings"
                : "Initializing video capture stream..."}
            </p>
            {cameraState === "OFF" && (
              <button
                type="button"
                onClick={onStartCamera}
                className="mx-auto mt-4 flex items-center gap-2 rounded-[8px] bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
              >
                <RotateCcw size={16} />
                Retry Camera
              </button>
            )}
          </div>
        </div>
      )}

      <div className="absolute left-5 top-5 flex items-center gap-2 rounded-[8px] bg-white/86 px-4 py-3 text-sm shadow-sm backdrop-blur dark:bg-slate-950/78">
        <span className={`h-3 w-3 rounded-full ${cameraState === "READY" ? "bg-green-500 animate-pulse" : "bg-red-500"}`} />
        {recognitionState}
      </div>

      <SkeletonOverlay landmarks={landmarks} />
      <CornerGuides />

      {hasHand && detected.label && (
        <div className="absolute right-5 top-5 rounded-[8px] bg-slate-950/45 px-3 py-2 text-sm text-white backdrop-blur">
          {detected.label} · {detected.confidence.toFixed(1)}%
        </div>
      )}

      {recognitionState === "Confirming" && (
        <div className="absolute bottom-5 right-5 h-12 w-12 rounded-full bg-white/82 p-1 shadow-sm dark:bg-slate-950/80">
          <div
            className="grid h-full w-full place-items-center rounded-full text-xs font-bold text-brand-700 dark:text-brand-200"
            style={{ background: `conic-gradient(#7657e8 ${progress * 360}deg, rgba(148,163,184,.25) 0deg)` }}
          >
            <div className="grid h-8 w-8 place-items-center rounded-full bg-white dark:bg-slate-950">
              {Math.round(progress * 100)}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function SkeletonOverlay({ landmarks }: { landmarks: Landmark[] | null }) {
  if (!landmarks || landmarks.length === 0) return null;

  const connections = [
    // Thumb
    [0, 1], [1, 2], [2, 3], [3, 4],
    // Index finger
    [0, 5], [5, 6], [6, 7], [7, 8],
    // Middle finger
    [9, 10], [10, 11], [11, 12],
    // Ring finger
    [13, 14], [14, 15], [15, 16],
    // Pinky finger
    [0, 17], [17, 18], [18, 19], [19, 20],
    // Palm connections
    [5, 9], [9, 13], [13, 17]
  ];

  return (
    <svg
      className="pointer-events-none absolute inset-0 h-full w-full scale-x-[-1]"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
    >
      <defs>
        <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="1.2" result="blur" />
          <feComposite in="SourceGraphic" in2="blur" operator="over" />
        </filter>
      </defs>

      {/* Connection lines */}
      {connections.map(([start, end], index) => {
        const p1 = landmarks[start];
        const p2 = landmarks[end];
        if (!p1 || !p2) return null;
        return (
          <line
            key={`line-${index}`}
            x1={`${p1.x * 100}%`}
            y1={`${p1.y * 100}%`}
            x2={`${p2.x * 100}%`}
            y2={`${p2.y * 100}%`}
            stroke="#7657e8"
            strokeWidth="0.8"
            strokeLinecap="round"
            filter="url(#glow)"
          />
        );
      })}

      {/* Joints and fingertips dots */}
      {landmarks.map((point, index) => {
        const isTip = [4, 8, 12, 16, 20].includes(index);
        return (
          <circle
            key={`dot-${index}`}
            cx={`${point.x * 100}%`}
            cy={`${point.y * 100}%`}
            r={isTip ? "1.5" : "1"}
            fill={isTip ? "#10b981" : "#a78bfa"}
            stroke="#ffffff"
            strokeWidth="0.3"
            filter="url(#glow)"
          />
        );
      })}
    </svg>
  );
}

function CornerGuides() {
  return (
    <>
      <span className="camera-corner left-8 top-24 rounded-tl-[8px] border-l-2 border-t-2" />
      <span className="camera-corner right-8 top-24 rounded-tr-[8px] border-r-2 border-t-2" />
      <span className="camera-corner bottom-16 left-8 rounded-bl-[8px] border-b-2 border-l-2" />
      <span className="camera-corner bottom-16 right-8 rounded-br-[8px] border-b-2 border-r-2" />
    </>
  );
}

function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <section className={`rounded-[8px] border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-950 ${className}`}>{children}</section>;
}

function DetectedCard({
  hasHand,
  detected,
  recognitionState,
  progress,
}: {
  hasHand: boolean;
  detected: { label: string; output: string; confidence: number };
  recognitionState: RecognitionState;
  progress: number;
}) {
  if (!hasHand) {
    return (
      <Card className="flex min-h-[200px] flex-col items-center justify-center border-2 border-dashed border-slate-200 bg-slate-50/50 text-center dark:border-slate-800 dark:bg-slate-900/10 lg:h-[240px] 2xl:h-[300px]">
        <div className="text-lg font-semibold text-slate-400 dark:text-slate-500 animate-pulse">
          Waiting for hand...
        </div>
        <p className="text-xs text-slate-400/80 dark:text-slate-500/70 mt-1.5 max-w-[200px] leading-relaxed">
          Position your hand in front of the camera stream to start predicting
        </p>
      </Card>
    );
  }

  return (
    <Card className="flex min-h-[200px] flex-col justify-between lg:h-[240px] 2xl:h-[300px]">
      <div>
        <h2 className="font-semibold text-sm text-slate-500 dark:text-slate-400">Detected Letter</h2>
        <div className="mt-2 flex items-center justify-between gap-4">
          <div className="text-6xl font-extrabold text-brand-600 leading-none">
            {detected.label}
          </div>
          <div className="flex h-12 items-center gap-1 text-brand-600">
            {Array.from({ length: 24 }).map((_, index) => (
              <span
                key={index}
                className="w-0.5 rounded-full bg-current transition-all"
                style={{ height: `${12 + Math.sin(index + progress * 10) * 8 + (index % 5) * 3}px` }}
              />
            ))}
          </div>
        </div>
      </div>
      <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300 border-t pt-3 border-slate-100 dark:border-slate-800">
        <span>
          Confidence: <b className="text-green-600 dark:text-green-400">{detected.confidence.toFixed(1)}%</b>
        </span>
        <span className="font-semibold text-brand-600 dark:text-brand-400">
          {recognitionState}
        </span>
      </div>
    </Card>
  );
}

function CurrentWordCard({
  currentText,
  setCurrentText,
  mode,
  setMode,
  insertText,
}: {
  currentText: string;
  setCurrentText: (value: string | ((previous: string) => string)) => void;
  mode: RecognitionMode;
  setMode: (mode: RecognitionMode) => void;
  insertText: (value: string) => void;
}) {
  const handleBackspace = () => {
    setCurrentText((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    setCurrentText("");
  };

  const handleCommit = () => {
    if (currentText.trim()) {
      insertText(currentText.trim());
      setCurrentText("");
    }
  };

  return (
    <Card className="flex flex-col justify-between lg:h-[220px]">
      <div>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-semibold text-sm text-slate-500 dark:text-slate-400">Current Word</h2>
        </div>
        <div className="text-3xl font-bold tracking-normal h-12 flex items-center border-b pb-2 border-slate-100 dark:border-slate-800">
          {currentText ? (
            currentText
          ) : (
            <span className="text-slate-300 dark:text-slate-700 font-normal text-lg italic">
              Spell here...
            </span>
          )}
          <span className="ml-1 inline-block h-6 w-0.5 bg-brand-600 animate-pulse" />
        </div>
      </div>

      <div className="mt-3 flex gap-2">
        <button
          onClick={handleBackspace}
          disabled={!currentText}
          title="Delete last letter"
          className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-[6px] border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-900 disabled:opacity-40 disabled:cursor-not-allowed transition"
        >
          <Undo2 size={13} />
          Backspace
        </button>
        <button
          onClick={handleClear}
          disabled={!currentText}
          title="Clear current word spelling"
          className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-[6px] border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-900 disabled:opacity-40 disabled:cursor-not-allowed transition"
        >
          <Trash2 size={13} />
          Clear
        </button>
        <button
          onClick={handleCommit}
          disabled={!currentText.trim()}
          title="Commit word to conversation"
          className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-[6px] bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700 disabled:opacity-40 disabled:cursor-not-allowed transition"
        >
          <Check size={13} />
          Commit
        </button>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2 text-xs font-semibold">
        {(["alphabet", "numbers", "words"] as RecognitionMode[]).map((item) => (
          <button
            key={item}
            onClick={() => setMode(item)}
            className={`rounded-[8px] border px-2 py-2 capitalize transition ${
              mode === item
                ? "border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-100"
                : "border-slate-200 text-slate-600 dark:border-slate-800 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-900"
            }`}
          >
            {item}
          </button>
        ))}
      </div>
    </Card>
  );
}

function SuggestionsCard({ suggestions, onSelect }: { suggestions: Suggestion[]; onSelect: (value: string) => void }) {
  return (
    <Card className="lg:h-[220px]">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="font-semibold text-sm text-slate-500 dark:text-slate-400">Smart Suggestions</h2>
      </div>
      <div className="grid max-h-36 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-1 2xl:max-h-64">
        {suggestions.length === 0 ? (
          <div className="text-xs text-slate-400 dark:text-slate-600 italic py-4 text-center">
            No suggestions available. Start signing...
          </div>
        ) : (
          suggestions.map((suggestion) => (
            <button
              key={suggestion.value}
              onClick={() => onSelect(suggestion.value)}
              className="flex h-10 w-full items-center justify-between rounded-[8px] border border-slate-100 bg-slate-50 px-3 text-left text-sm transition hover:border-brand-200 hover:bg-brand-50 dark:border-slate-900 dark:bg-slate-900 dark:hover:bg-brand-500/15"
            >
              <span className="flex items-center gap-3">
                <ArrowUpRight size={18} className="text-brand-600" />
                {suggestion.value}
              </span>
              <span className="font-semibold text-green-600">{Math.round(suggestion.score)}%</span>
            </button>
          ))
        )}
      </div>
    </Card>
  );
}

function ConversationCard({
  sentence,
  setSentence,
  speak,
}: {
  sentence: string;
  setSentence: (value: string | ((previous: string) => string)) => void;
  speak: () => void;
}) {
  const copy = () => navigator.clipboard?.writeText(sentence);
  const save = () => saveHistory(sentence);

  return (
    <Card className="lg:h-[220px] lg:overflow-y-auto">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold text-slate-500 dark:text-slate-400">Conversation / Sentence</h2>
        <button onClick={() => setSentence("")} className="text-sm text-slate-500 hover:text-brand-600 transition">Clear All</button>
      </div>
      <div className="min-h-10 break-words text-2xl font-bold tracking-normal sm:text-3xl h-auto">
        {sentence ? (
          sentence.split(" ").map((word, index) => (
            <span key={`${word}-${index}`} className={index === sentence.split(" ").length - 1 ? "text-brand-600" : ""}>
              {word}{" "}
            </span>
          ))
        ) : (
          <span className="text-slate-300 dark:text-slate-700 font-normal text-xl italic">
            Silence...
          </span>
        )}
        <span className="inline-block h-8 w-0.5 translate-y-1 bg-slate-900 dark:bg-slate-100 animate-pulse" />
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <ActionButton icon={Trash2} label="Clear" onClick={() => setSentence("")} />
        <ActionButton icon={Undo2} label="Backspace" onClick={() => setSentence((value) => value.slice(0, -1))} />
        <ActionButton icon={Copy} label="Copy" onClick={copy} />
        <ActionButton icon={Volume2} label="Speak" onClick={speak} />
        <ActionButton icon={Check} label="Save" onClick={save} />
      </div>
    </Card>
  );
}

function ActionButton({ icon: Icon, label, onClick }: { icon: React.ElementType; label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="flex h-10 min-w-24 flex-1 items-center justify-center gap-2 rounded-[8px] border border-brand-400 px-3 text-sm font-medium text-slate-800 transition hover:bg-brand-50 dark:text-slate-100 dark:hover:bg-brand-500/15"
    >
      <Icon size={18} />
      {label}
    </button>
  );
}

function QuickPhrasesCard({ onSelect }: { onSelect: (value: string) => void }) {
  const phrases = ["Good Morning", "Thank You", "I Need Help", "How Are You?", "Where Is The Bathroom?", "I Don't Understand"];
  return (
    <Card className="lg:min-h-[92px]">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="font-semibold text-sm text-slate-500 dark:text-slate-400">Quick Phrases</h2>
      </div>
      <div className="flex flex-wrap gap-2.5">
        {phrases.map((phrase) => (
          <button
            key={phrase}
            onClick={() => onSelect(phrase.toUpperCase())}
            className="rounded-[8px] bg-slate-100 dark:bg-slate-900 px-4 py-2.5 text-sm hover:bg-brand-50 dark:hover:bg-brand-500/15 border border-slate-200/50 dark:border-slate-800 transition font-medium"
          >
            {phrase}
          </button>
        ))}
      </div>
    </Card>
  );
}

function HistoryView({ insertText }: { insertText: (value: string) => void }) {
  const [items, setItems] = useState<HistoryItem[]>([]);
  const load = useCallback(() => fetchHistory().then(setItems), []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <SimpleView title="History" subtitle="Generated text stored locally on this machine.">
      <div className="mb-4 flex justify-end">
        <button onClick={() => clearHistory().then(load)} className="rounded-[8px] border border-slate-200 dark:border-slate-800 px-4 py-2 text-sm">Clear All</button>
      </div>
      <div className="grid gap-3">
        {items.length === 0 ? (
          <div className="text-center py-12 text-slate-400 dark:text-slate-600 italic">
            No history saved yet.
          </div>
        ) : (
          items.map((item) => (
            <Card key={item.id}>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="text-lg font-semibold">{item.text}</div>
                  <div className="mt-1 text-sm text-slate-500">{new Date(item.created_at).toLocaleString()}</div>
                </div>
                <div className="flex gap-2">
                  <IconButton icon={Copy} onClick={() => navigator.clipboard?.writeText(item.text)} />
                  <IconButton icon={RotateCcw} onClick={() => insertText(item.text)} />
                  <IconButton icon={Trash2} onClick={() => deleteHistory(item.id).then(load)} />
                </div>
              </div>
            </Card>
          ))
        )}
      </div>
    </SimpleView>
  );
}

function LearnedPhrasesView({ insertText }: { insertText: (value: string) => void }) {
  const [phrases, setPhrases] = useState<PhraseItem[]>([]);
  useEffect(() => {
    fetchLearnedPhrases().then(setPhrases);
  }, []);

  return (
    <SimpleView title="Learned Phrases" subtitle="Most-used phrases adapt as suggestions are selected and sentences are saved.">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {phrases.length === 0 && ["GOOD MORNING", "THANK YOU", "HOW ARE YOU", "I NEED HELP"].map((phrase, index) => (
          <PhraseCard key={phrase} phrase={phrase} count={index + 1} onClick={() => insertText(phrase)} />
        ))}
        {phrases.map((phrase) => (
          <PhraseCard key={phrase.id} phrase={phrase.phrase} count={phrase.usage_count} onClick={() => insertText(phrase.phrase)} />
        ))}
      </div>
    </SimpleView>
  );
}

function PhraseCard({ phrase, count, onClick }: { phrase: string; count: number; onClick: () => void }) {
  return (
    <motion.button whileHover={{ y: -2 }} onClick={onClick} className="rounded-[8px] border border-slate-200 bg-white p-5 text-left shadow-sm dark:border-slate-800 dark:bg-slate-950 transition-colors hover:border-brand-300">
      <Sparkles className="mb-4 text-brand-600" />
      <div className="text-xl font-bold">{phrase}</div>
      <div className="mt-2 text-sm text-slate-500">Used {count} times</div>
    </motion.button>
  );
}

function LearnAslView() {
  const [items, setItems] = useState<LearnAslItem[]>([]);
  const [category, setCategory] = useState("Alphabet");

  useEffect(() => {
    fetchLearnAsl().then(setItems);
  }, []);

  const visible = useMemo(() => items.filter((item) => item.category === category), [items, category]);

  return (
    <SimpleView title="Learn ASL" subtitle="Browse high-resolution alphabet, number, and fingerspelling references.">
      <div className="mb-5 flex flex-wrap gap-2">
        {["Alphabet", "Numbers", "Phrases", "Words"].map((item) => (
          <button
            key={item}
            onClick={() => setCategory(item)}
            className={`rounded-[8px] border px-4 py-2 text-sm font-semibold transition ${
              category === item
                ? "border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-100"
                : "border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900"
            }`}
          >
            {item}
          </button>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {visible.map((item) => (
          <LearnAslCard key={item.id} item={item} />
        ))}
      </div>
      <p className="mt-5 text-xs leading-relaxed text-slate-400 dark:text-slate-600">
        Open glyph media derived from the public-domain Gallaudet chart via the MIT-licensed dxiv/gloss project. Word and phrase cards show fingerspelling sequences, not lexical-sign motion.
      </p>
    </SimpleView>
  );
}

function LearnAslCard({ item }: { item: LearnAslItem }) {
  const [imageFailed, setImageFailed] = useState(false);
  const imageSrc = item.image_path;

  return (
    <Card className="flex flex-col h-full justify-between">
      <div className="relative mb-4 grid aspect-video place-items-center overflow-hidden rounded-[8px] border border-slate-200/60 bg-gradient-to-br from-slate-50 to-slate-100 dark:border-slate-800 dark:from-slate-900 dark:to-slate-950">
        {imageSrc && !imageFailed ? (
          <Image
            src={imageSrc}
            alt={`${item.category} ${item.label} ASL gesture`}
            fill
            sizes="(min-width: 1280px) 20vw, (min-width: 640px) 45vw, 90vw"
            className="object-contain p-2"
            onError={() => setImageFailed(true)}
          />
        ) : (
          <div className="flex flex-col items-center justify-center p-4 text-center">
            <Hand className="mb-2 text-slate-300 dark:text-slate-700" size={30} />
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-600">Image unavailable</span>
          </div>
        )}
      </div>
      <div className="flex-1 flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between gap-2">
            <div className="text-xl font-bold">{item.label}</div>
            <span className="rounded-full bg-brand-50 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-brand-700 dark:bg-brand-500/15 dark:text-brand-200">{item.category}</span>
          </div>
          <div className="mt-1 text-sm font-medium text-brand-600 dark:text-brand-400">{item.meaning}</div>
        </div>
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400 line-clamp-3 leading-relaxed">{item.description}</p>
      </div>
    </Card>
  );
}

function HelpView() {
  const sections = [
    ["How to use camera", "Allow camera access in your browser, keep one hand in frame, and hold each gesture until the confirmation progress circle completes."],
    ["How to position hand", "Face your palm toward the camera, keep fingers visible, and avoid covering joints or moving too fast."],
    ["Lighting recommendations", "Use even front lighting and avoid bright windows or lights directly behind your hand."],
    ["Supported gestures", "Alphabet (A-Z), numbers (0-9), SPACE, and trained words (hello, good morning, please, yes, no, bye, project, pardon, whats up, little bit) are supported."],
    ["Troubleshooting", "If detection is unstable, move closer to the camera, pause between gestures, and use the gesture change lock deliberately."],
  ];

  return (
    <SimpleView title="Help & Support" subtitle="Demo-ready guidance for reliable offline use.">
      <div className="grid gap-4 lg:grid-cols-2">
        {sections.map(([title, body]) => (
          <Card key={title}>
            <div className="text-lg font-bold">{title}</div>
            <p className="mt-2 text-slate-500 dark:text-slate-400 leading-relaxed text-sm">{body}</p>
          </Card>
        ))}
      </div>
    </SimpleView>
  );
}

function SimpleView({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div>
      <header className="mb-6">
        <h1 className="text-3xl font-bold">{title}</h1>
        <p className="mt-1 text-slate-500 dark:text-slate-400">{subtitle}</p>
      </header>
      {children}
    </div>
  );
}

function IconButton({ icon: Icon, onClick }: { icon: React.ElementType; onClick: () => void }) {
  return (
    <button onClick={onClick} className="grid h-10 w-10 place-items-center rounded-[8px] border border-slate-200 text-slate-600 hover:text-brand-600 dark:border-slate-800 dark:text-slate-300 transition-colors">
      <Icon size={18} />
    </button>
  );
}
