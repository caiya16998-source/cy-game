import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight, X } from 'lucide-react';
import { CHARACTERS } from '../narrative/characters';
import { ActiveDialogueState } from '../narrative/types';
import { GameMode } from '../types/game';

interface DialogueBoxProps {
  dialogue: ActiveDialogueState | null;
  mode: GameMode;
  paused: boolean;
  isTouchDevice: boolean;
  onAdvance: () => void;
  onSkip: () => void;
}

const DEFAULT_LINE_DURATION_MS = 6000;
const CHAR_INTERVAL_MS = 28;

/**
 * Minimalist in-flight comms overlay: Character Portrait + Dialogue Box.
 * - Supports 陆墨 (real pilot portrait) and 念舟 (3D holographic projection styling).
 * - Keeps center 3D sightline, top HUD, bottom telemetry strip, and mobile touch controls unobstructed.
 */
export const DialogueBox: React.FC<DialogueBoxProps> = React.memo(({
  dialogue,
  mode,
  paused,
  isTouchDevice,
  onAdvance,
  onSkip,
}) => {
  const [revealedCount, setRevealedCount] = useState(0);
  const [imgFailed, setImgFailed] = useState<Record<string, boolean>>({});
  const [progressRatio, setProgressRatio] = useState(0);

  const hasDialogue = Boolean(dialogue);
  const lineKey = dialogue
    ? `${dialogue.sequence.id}:${dialogue.lineIndex}:${dialogue.line.id ?? ''}`
    : '';
  const fullText = dialogue?.line.text ?? '';
  const autoAdvance = dialogue?.sequence.autoAdvance !== false;
  const durationMs = dialogue?.line.durationMs ?? DEFAULT_LINE_DURATION_MS;

  const prefersReducedMotionRef = useRef(false);
  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia) {
      prefersReducedMotionRef.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
  }, []);

  // Reset typewriter and progress ONLY when lineKey actually changes
  useEffect(() => {
    if (!hasDialogue) {
      setRevealedCount(0);
      setProgressRatio(0);
      return;
    }
    setRevealedCount(prefersReducedMotionRef.current ? fullText.length : 0);
    setProgressRatio(0);
  }, [lineKey, hasDialogue, fullText.length]);

  // Typewriter progression (pauses cleanly when game is paused; never interrupted by telemetry ticks)
  useEffect(() => {
    if (!hasDialogue || paused || revealedCount >= fullText.length) return;
    const timer = window.setTimeout(() => {
      setRevealedCount((prev) => Math.min(fullText.length, prev + 1));
    }, CHAR_INTERVAL_MS);
    return () => window.clearTimeout(timer);
  }, [hasDialogue, lineKey, paused, revealedCount, fullText.length]);

  // Auto-advance timer once typing completes (pauses cleanly when game is paused)
  useEffect(() => {
    if (!hasDialogue || paused || !autoAdvance || revealedCount < fullText.length) return;

    const holdMs = Math.max(1800, durationMs - fullText.length * CHAR_INTERVAL_MS);
    const startRatio = progressRatio;
    const remainingMs = Math.max(120, holdMs * (1 - startRatio));
    const startedAt = performance.now();

    const interval = window.setInterval(() => {
      const elapsed = performance.now() - startedAt;
      const ratio = Math.min(1, startRatio + elapsed / holdMs);
      setProgressRatio(ratio);
      if (elapsed >= remainingMs) {
        window.clearInterval(interval);
        onAdvance();
      }
    }, 60);

    return () => window.clearInterval(interval);
    // Intentionally omit progressRatio from deps so timer does not restart every tick
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasDialogue, paused, autoAdvance, revealedCount, fullText.length, durationMs, lineKey, onAdvance]);

  if (!dialogue || mode === 'menu') {
    return null;
  }

  const character = CHARACTERS[dialogue.line.speaker];
  const isTyping = revealedCount < fullText.length;
  const visibleText = fullText.slice(0, revealedCount);
  const isLastLine = dialogue.lineIndex >= dialogue.totalLines - 1;
  const showFallback = Boolean(imgFailed[character.id]);

  const handleBoxAction = () => {
    if (isTyping) {
      setRevealedCount(fullText.length);
      return;
    }
    onAdvance();
  };

  // On touch devices in free-flight mode, sit cleanly in the upper band to avoid joystick overlap
  const positionClass =
    isTouchDevice && mode === 'free'
      ? 'top-[4.75rem] sm:top-20'
      : 'bottom-16 sm:bottom-[4.5rem]';

  return (
    <div
      className={`fixed inset-x-0 ${positionClass} z-20 flex justify-center px-4 sm:px-6 pointer-events-none`}
      role="region"
      aria-live="polite"
      aria-label="角色通讯对话"
    >
      <div
        onClick={handleBoxAction}
        className={`pointer-events-auto relative w-full max-w-2xl border bg-[#070b14]/88 transition-opacity duration-200 cursor-pointer select-none ${
          character.isAlien
            ? 'border-purple-400/45'
            : character.isHologram
              ? 'border-cyan-200/30'
              : 'border-slate-200/22'
        }`}
      >
        <div className="flex items-stretch gap-3.5 sm:gap-4 p-3 sm:p-4">
          {/* Character Portrait Frame */}
          <div
            className={`relative w-16 h-20 sm:w-20 sm:h-24 shrink-0 overflow-hidden border bg-[#0b1220] ${
              character.isAlien
                ? 'border-purple-400/50 bg-[#10091c]'
                : character.isHologram
                  ? 'border-cyan-300/45'
                  : 'border-slate-200/25'
            }`}
          >
            {character.isAlien ? (
              <div className="w-full h-full flex flex-col items-center justify-center bg-[#0d0718] text-purple-300">
                <svg width="46" height="46" viewBox="0 0 46 46" fill="none" aria-hidden="true">
                  <polygon
                    points="23,4 40,23 23,42 6,23"
                    stroke="#c084fc"
                    strokeWidth="1.2"
                    fill="#3b0764"
                    fillOpacity="0.45"
                  />
                  <circle cx="23" cy="23" r="6" stroke="#e879f9" strokeWidth="1.2" />
                  <line x1="11" y1="23" x2="35" y2="23" stroke="#a855f7" strokeWidth="1" strokeOpacity="0.7" />
                  <circle cx="23" cy="23" r="2" fill="#f5d0fe" />
                </svg>
                <span className="mt-1 font-telemetry text-[9px] tracking-[0.2em] text-purple-300/80">
                  SIGNAL
                </span>
              </div>
            ) : !showFallback ? (
              <img
                src={character.avatarSrc}
                alt={`${character.nameZh} — ${character.roleZh}`}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed((prev) => ({ ...prev, [character.id]: true }))}
                className={`w-full h-full ${character.avatarClassName}`}
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-[#0d1628] text-slate-200 text-xl font-light tracking-widest">
                {character.fallbackInitial}
              </div>
            )}

            {/* Subtle 3D Hologram Optical Layer for 念舟 */}
            {character.isHologram && (
              <>
                <div className="absolute inset-0 pointer-events-none bg-gradient-to-b from-cyan-300/10 via-transparent to-cyan-400/18 mix-blend-screen" />
                <div className="absolute inset-0 pointer-events-none hologram-scanlines" />
              </>
            )}

            {/* Measured bottom contrast edge so portrait blends crisply into frame */}
            <div className="absolute inset-x-0 bottom-0 h-5 pointer-events-none bg-gradient-to-t from-[#050811]/75 to-transparent" />
          </div>

          {/* Dialogue Header & Body */}
          <div className="flex-1 min-w-0 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200/12">
              <div className="flex items-baseline gap-2 min-w-0">
                <span
                  className={`text-sm sm:text-base font-medium tracking-[0.14em] whitespace-nowrap ${
                    character.isAlien
                      ? 'text-purple-200'
                      : character.isHologram
                        ? 'text-cyan-100'
                        : 'text-slate-100'
                  }`}
                >
                  {character.nameZh}
                </span>
                <span aria-hidden="true" className="text-slate-500 text-xs">
                  ·
                </span>
                <span className="text-xs text-slate-400 tracking-wider truncate">
                  {character.roleZh}
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="font-telemetry text-[11px] text-slate-400">
                  {dialogue.lineIndex + 1}/{dialogue.totalLines}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSkip();
                  }}
                  aria-label="关闭对话"
                  className="p-1 text-slate-400 hover:text-slate-100 transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <p className="mt-2 text-sm sm:text-[15px] leading-relaxed text-slate-100/95 min-h-[2.75rem] font-light tracking-[0.02em]">
              {visibleText}
            </p>

            <div className="mt-2 flex items-center justify-between gap-3 text-[11px] text-slate-400">
              <span className="truncate">
                {isTouchDevice ? '轻触对话框继续' : '点击或按 F 键继续'}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleBoxAction();
                }}
                className="inline-flex items-center gap-0.5 text-slate-300 hover:text-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>{isTyping ? '显示全文' : isLastLine ? '结束' : '下一句'}</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Subtle Auto-Advance Hairline Progress */}
        {autoAdvance && !isTyping && (
          <div className="h-[2px] w-full bg-slate-200/10 overflow-hidden">
            <div
              className={`h-full origin-left transition-transform duration-75 ${
                character.isAlien
                  ? 'bg-purple-400/75'
                  : character.isHologram
                    ? 'bg-cyan-300/65'
                    : 'bg-slate-200/55'
              }`}
              style={{ transform: `scaleX(${Math.max(0.02, 1 - progressRatio)})` }}
            />
          </div>
        )}
      </div>
    </div>
  );
});

DialogueBox.displayName = 'DialogueBox';
