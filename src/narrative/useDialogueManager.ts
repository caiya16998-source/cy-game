import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlightTelemetry, GameMode } from '../types/game';
import { DIALOGUE_SEQUENCES } from './dialogueRegistry';
import { ActiveDialogueState, DialogueSequence } from './types';

interface DialogueManagerOptions {
  mode: GameMode;
  paused: boolean;
  sequences?: DialogueSequence[];
  onSequenceComplete?: (sequenceId: string) => void;
}

export interface DialogueManagerApi {
  activeDialogue: ActiveDialogueState | null;
  playSequence: (sequence: DialogueSequence, interrupt?: boolean) => void;
  dismissById: (sequenceId: string) => void;
  triggerCustomEvent: (eventId: string) => void;
  evaluateTelemetry: (mode: GameMode, telemetry: FlightTelemetry) => void;
  advance: () => void;
  skip: () => void;
  resetSession: () => void;
}

/**
 * Event-driven dialogue coordinator decoupled from the 3D render loop.
 * Evaluates registered trigger nodes against throttled telemetry (~15 Hz),
 * queues sequences by priority, supports selective dismissal by sequence ID,
 * and notifies completion hooks cleanly across pause/resume.
 */
export function useDialogueManager({
  mode,
  paused,
  sequences = DIALOGUE_SEQUENCES,
  onSequenceComplete,
}: DialogueManagerOptions): DialogueManagerApi {
  const [activeSeq, setActiveSeq] = useState<DialogueSequence | null>(null);
  const [lineIndex, setLineIndex] = useState(0);

  const activeSeqRef = useRef<DialogueSequence | null>(null);
  const lineIndexRef = useRef(0);
  const queueRef = useRef<DialogueSequence[]>([]);
  const firedIdsRef = useRef<Set<string>>(new Set());
  const modeEnteredAtRef = useRef<number>(performance.now());
  const prevSectorRef = useRef<string | null>(null);
  const prevModeRef = useRef<GameMode>('menu');
  const pausedRef = useRef(paused);
  const onSequenceCompleteRef = useRef(onSequenceComplete);

  activeSeqRef.current = activeSeq;
  lineIndexRef.current = lineIndex;
  pausedRef.current = paused;
  onSequenceCompleteRef.current = onSequenceComplete;

  const startNextFromQueue = useCallback((completedId?: string) => {
    const next = queueRef.current.shift() ?? null;
    if (next && next.lines.length > 0) {
      activeSeqRef.current = next;
      lineIndexRef.current = 0;
      setActiveSeq(next);
      setLineIndex(0);
    } else {
      activeSeqRef.current = null;
      lineIndexRef.current = 0;
      setActiveSeq(null);
      setLineIndex(0);
    }
    if (completedId) {
      onSequenceCompleteRef.current?.(completedId);
    }
  }, []);

  const playSequence = useCallback((sequence: DialogueSequence, interrupt = false) => {
    if (!sequence.lines.length) return;

    if (interrupt || !activeSeqRef.current) {
      activeSeqRef.current = sequence;
      lineIndexRef.current = 0;
      setActiveSeq(sequence);
      setLineIndex(0);
      return;
    }

    if (
      activeSeqRef.current.id === sequence.id ||
      queueRef.current.some((item) => item.id === sequence.id)
    ) {
      return;
    }

    const prio = sequence.priority ?? 0;
    const insertIdx = queueRef.current.findIndex((item) => (item.priority ?? 0) < prio);
    if (insertIdx === -1) {
      queueRef.current.push(sequence);
    } else {
      queueRef.current.splice(insertIdx, 0, sequence);
    }
  }, []);

  const dismissById = useCallback(
    (sequenceId: string) => {
      queueRef.current = queueRef.current.filter((item) => item.id !== sequenceId);
      if (activeSeqRef.current?.id === sequenceId) {
        startNextFromQueue(undefined);
      }
    },
    [startNextFromQueue],
  );

  const tryFireSequence = useCallback(
    (seq: DialogueSequence) => {
      const fireOnce = seq.once !== false;
      if (fireOnce && firedIdsRef.current.has(seq.id)) return;
      if (fireOnce) {
        firedIdsRef.current.add(seq.id);
      }
      playSequence(seq, false);
    },
    [playSequence],
  );

  const advance = useCallback(() => {
    const current = activeSeqRef.current;
    if (!current) return;

    const nextIdx = lineIndexRef.current + 1;
    if (nextIdx < current.lines.length) {
      lineIndexRef.current = nextIdx;
      setLineIndex(nextIdx);
    } else {
      startNextFromQueue(current.id);
    }
  }, [startNextFromQueue]);

  const skip = useCallback(() => {
    const currentId = activeSeqRef.current?.id;
    startNextFromQueue(currentId);
  }, [startNextFromQueue]);

  const resetSession = useCallback(() => {
    firedIdsRef.current.clear();
    queueRef.current = [];
    activeSeqRef.current = null;
    lineIndexRef.current = 0;
    prevSectorRef.current = null;
    modeEnteredAtRef.current = performance.now();
    setActiveSeq(null);
    setLineIndex(0);
  }, []);

  const triggerCustomEvent = useCallback(
    (eventId: string) => {
      for (const seq of sequences) {
        if (seq.trigger.type === 'custom' && seq.trigger.eventId === eventId) {
          tryFireSequence(seq);
        }
      }
    },
    [sequences, tryFireSequence],
  );

  useEffect(() => {
    const prevMode = prevModeRef.current;
    prevModeRef.current = mode;

    if (mode === 'menu') {
      queueRef.current = [];
      activeSeqRef.current = null;
      lineIndexRef.current = 0;
      prevSectorRef.current = null;
      setActiveSeq(null);
      setLineIndex(0);
      return;
    }

    if (prevMode !== mode) {
      modeEnteredAtRef.current = performance.now();
      for (const seq of sequences) {
        if (seq.trigger.type === 'mode_enter' && seq.trigger.mode === mode) {
          tryFireSequence(seq);
        }
      }
    }
  }, [mode, sequences, tryFireSequence]);

  const evaluateTelemetry = useCallback(
    (currentMode: GameMode, telemetry: FlightTelemetry) => {
      if (currentMode === 'menu' || pausedRef.current || sequences.length === 0) return;

      const elapsedSec = (performance.now() - modeEnteredAtRef.current) / 1000;
      const sectorChanged = prevSectorRef.current !== telemetry.sector.id;
      prevSectorRef.current = telemetry.sector.id;

      for (const seq of sequences) {
        const trigger = seq.trigger;
        switch (trigger.type) {
          case 'sector_enter':
            if (sectorChanged && telemetry.sector.id === trigger.sector) {
              tryFireSequence(seq);
            }
            break;
          case 'mothership_distance':
            if (telemetry.distanceToMothership <= trigger.maxDistance) {
              tryFireSequence(seq);
            }
            break;
          case 'flight_elapsed':
            if (elapsedSec >= trigger.seconds) {
              tryFireSequence(seq);
            }
            break;
          case 'speed_threshold':
            if (telemetry.speed >= trigger.minSpeed) {
              tryFireSequence(seq);
            }
            break;
          default:
            break;
        }
      }
    },
    [sequences, tryFireSequence],
  );

  const activeDialogue = useMemo<ActiveDialogueState | null>(
    () =>
      activeSeq && activeSeq.lines[lineIndex]
        ? {
            sequence: activeSeq,
            lineIndex,
            line: activeSeq.lines[lineIndex],
            totalLines: activeSeq.lines.length,
          }
        : null,
    [activeSeq, lineIndex],
  );

  return useMemo(
    () => ({
      activeDialogue,
      playSequence,
      dismissById,
      triggerCustomEvent,
      evaluateTelemetry,
      advance,
      skip,
      resetSession,
    }),
    [
      activeDialogue,
      playSequence,
      dismissById,
      triggerCustomEvent,
      evaluateTelemetry,
      advance,
      skip,
      resetSession,
    ],
  );
}
