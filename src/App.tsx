import { useCallback, useEffect, useRef, useState } from 'react';
import { SpaceAudioManager } from './audio/audioManager';
import { DialogueBox } from './components/DialogueBox';
import { FlightHud } from './components/FlightHud';
import { ControlsModal, PauseModal, WebGLFallback } from './components/Overlays';
import { TitleOverlay } from './components/TitleOverlay';
import { TouchControls } from './components/TouchControls';
import { SpaceEngine } from './engine/spaceEngine';
import {
  COMMS_PREVIEW_SEQUENCE,
  INTRO_DEPARTURE_SEQUENCE,
  RED_ANOMALY_STORY_SEQUENCE,
  WRONG_DIRECTION_SEQUENCE,
} from './narrative/dialogueRegistry';
import { useDialogueManager } from './narrative/useDialogueManager';
import { ControlState, FlightTelemetry, GameMode, QualityLevel, SECTORS } from './types/game';

function detectDefaultQuality(): QualityLevel {
  if (typeof window === 'undefined') return 'high';
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  const lowCores = (navigator.hardwareConcurrency || 8) <= 4;
  if (isMobile) return 'medium';
  if (lowCores) return 'medium';
  return 'high';
}

function detectTouchSupport(): boolean {
  if (typeof window === 'undefined') return false;
  return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
}

const INITIAL_TELEMETRY: FlightTelemetry = {
  speed: 0,
  throttle: 0.14,
  boosting: false,
  braking: false,
  headingDeg: 0,
  pitchDeg: 0,
  rollDeg: 0,
  sector: SECTORS.earth,
  distanceToMothership: 16060,
  navigation: {
    realm: 'origin',
    waypointId: 'earth_departure',
    waypointNameZh: '地球出发点',
    waypointIndex: 0,
    totalWaypoints: 8,
    distanceToWaypoint: 280,
    bearingDeltaDeg: 0,
    pitchDeltaDeg: 0,
    offCourse: false,
    wrongDirectionWarningActive: false,
    routeCompleted: false,
    spacetimeIntensity: 0,
  },
  redAnomaly: {
    inside: false,
    holding: false,
    holdProgress: 0,
    triggered: false,
  },
  portalFlash: 0,
  fps: 60,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<SpaceEngine | null>(null);
  const audioRef = useRef<SpaceAudioManager | null>(null);

  const [mode, setMode] = useState<GameMode>('menu');
  const [paused, setPaused] = useState(false);
  const [flightLocked, setFlightLocked] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [quality, setQuality] = useState<QualityLevel>(() => detectDefaultQuality());
  const [isTouchDevice, setIsTouchDevice] = useState<boolean>(() => detectTouchSupport());
  const [webglError, setWebglError] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<FlightTelemetry>(INITIAL_TELEMETRY);

  const handleSequenceComplete = useCallback((sequenceId: string) => {
    if (sequenceId === INTRO_DEPARTURE_SEQUENCE.id) {
      setFlightLocked(false);
      engineRef.current?.setFlightLocked(false);
    }
  }, []);

  const dialogue = useDialogueManager({
    mode,
    paused,
    onSequenceComplete: handleSequenceComplete,
  });

  // Refs synced for event listeners so WebGL never re-mounts on React state changes
  const modeRef = useRef(mode);
  const pausedRef = useRef(paused);
  const flightLockedRef = useRef(flightLocked);
  const controlsOpenRef = useRef(controlsOpen);
  const evaluateDialogueRef = useRef(dialogue.evaluateTelemetry);
  const advanceDialogueRef = useRef(dialogue.advance);
  const playSequenceRef = useRef(dialogue.playSequence);
  const dismissByIdRef = useRef(dialogue.dismissById);
  const activeSequenceIdRef = useRef<string | null>(dialogue.activeDialogue?.sequence.id ?? null);

  modeRef.current = mode;
  pausedRef.current = paused;
  flightLockedRef.current = flightLocked;
  controlsOpenRef.current = controlsOpen;
  evaluateDialogueRef.current = dialogue.evaluateTelemetry;
  advanceDialogueRef.current = dialogue.advance;
  playSequenceRef.current = dialogue.playSequence;
  dismissByIdRef.current = dialogue.dismissById;
  activeSequenceIdRef.current = dialogue.activeDialogue?.sequence.id ?? null;

  // Mount isolated 3D SpaceEngine once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const audio = new SpaceAudioManager();
    audioRef.current = audio;

    const engine = new SpaceEngine(container, quality, {
      onTelemetry: (next) => {
        setTelemetry(next);
        const proximity = Math.max(0, Math.min(1, 1 - next.distanceToMothership / 3400));
        audio.updateEngineResponse(next.throttle, next.boosting, proximity);
        evaluateDialogueRef.current(modeRef.current, next);
      },
      onWebGLUnsupported: (reason) => {
        setWebglError(reason);
      },
      onWrongDirectionChange: (active) => {
        if (active) {
          // Do not interrupt higher-priority story sequences (intro departure or red anomaly story)
          const curId = activeSequenceIdRef.current;
          if (
            curId === INTRO_DEPARTURE_SEQUENCE.id ||
            curId === RED_ANOMALY_STORY_SEQUENCE.id
          ) {
            return;
          }
          playSequenceRef.current(WRONG_DIRECTION_SEQUENCE, true);
        } else {
          dismissByIdRef.current(WRONG_DIRECTION_SEQUENCE.id);
        }
      },
      onRedAnomalyStoryTrigger: () => {
        dismissByIdRef.current(WRONG_DIRECTION_SEQUENCE.id);
        playSequenceRef.current(RED_ANOMALY_STORY_SEQUENCE, true);
      },
    });

    engineRef.current = engine;
    engine.init();

    // Default audio ON: start immediately if autoplay is permitted, and unlock on first gesture otherwise
    void audio.setEnabled(true);

    const handleAudioUnlock = () => {
      audio.unlockIfEnabled();
    };
    const handleTouchFirst = () => setIsTouchDevice(true);
    window.addEventListener('pointerdown', handleAudioUnlock, { passive: true });
    window.addEventListener('keydown', handleAudioUnlock, { passive: true });
    window.addEventListener('touchstart', handleAudioUnlock, { passive: true });
    window.addEventListener('touchstart', handleTouchFirst, { passive: true, once: true });

    return () => {
      window.removeEventListener('pointerdown', handleAudioUnlock);
      window.removeEventListener('keydown', handleAudioUnlock);
      window.removeEventListener('touchstart', handleAudioUnlock);
      window.removeEventListener('touchstart', handleTouchFirst);
      engine.dispose();
      engineRef.current = null;
      audio.dispose();
      audioRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSetMode = useCallback(
    (nextMode: GameMode) => {
      dialogue.resetSession();
      setMode(nextMode);
      setPaused(false);
      setControlsOpen(false);

      if (nextMode === 'menu') {
        setFlightLocked(false);
        engineRef.current?.setMode('menu', false);
      } else {
        // Start docked & stationary beside Earth while playing the 4-line opening guided dialogue
        setFlightLocked(true);
        engineRef.current?.setMode('free', true);
        dialogue.playSequence(INTRO_DEPARTURE_SEQUENCE, true);
      }

      engineRef.current?.setPaused(false);
      audioRef.current?.unlockIfEnabled();
      audioRef.current?.setMode(nextMode);
      audioRef.current?.setPaused(false);
    },
    [dialogue],
  );

  const handleToggleComms = useCallback(() => {
    if (dialogue.activeDialogue) {
      dialogue.skip();
    } else {
      dialogue.playSequence(COMMS_PREVIEW_SEQUENCE, true);
    }
  }, [dialogue]);

  const handleTogglePause = useCallback(() => {
    if (modeRef.current === 'menu') return;
    setPaused((prev) => {
      const next = !prev;
      engineRef.current?.setPaused(next);
      engineRef.current?.clearControls();
      audioRef.current?.setPaused(next);
      return next;
    });
  }, []);

  const handleResetShip = useCallback(() => {
    setFlightLocked(false);
    dialogue.dismissById(WRONG_DIRECTION_SEQUENCE.id);
    engineRef.current?.resetShip();
  }, [dialogue]);

  const handleToggleAudio = useCallback(async () => {
    if (!audioRef.current) return;
    const next = !audioEnabled;
    const active = await audioRef.current.setEnabled(next);
    setAudioEnabled(active);
  }, [audioEnabled]);

  const handleChangeQuality = useCallback((q: QualityLevel) => {
    setQuality(q);
    engineRef.current?.setQuality(q);
  }, []);

  const handleControlPatch = useCallback((patch: Partial<ControlState>) => {
    if (flightLockedRef.current) return;
    engineRef.current?.setControlPatch(patch);
  }, []);

  // Desktop keyboard flight & shell controls
  useEffect(() => {
    const mapKeyToPatch = (code: string, pressed: boolean): Partial<ControlState> | null => {
      switch (code) {
        case 'KeyW':
          return { throttleUp: pressed };
        case 'KeyS':
          return { throttleDown: pressed };
        case 'KeyA':
          return { yawLeft: pressed };
        case 'KeyD':
          return { yawRight: pressed };
        case 'ArrowUp':
          return { pitchUp: pressed };
        case 'ArrowDown':
          return { pitchDown: pressed };
        case 'KeyQ':
          return { rollLeft: pressed };
        case 'KeyE':
          return { rollRight: pressed };
        case 'ShiftLeft':
        case 'ShiftRight':
          return { boost: pressed };
        case 'Space':
          return { brake: pressed };
        default:
          return null;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        if (controlsOpenRef.current) {
          setControlsOpen(false);
          return;
        }
        if (modeRef.current !== 'menu') {
          handleTogglePause();
        }
        return;
      }

      if (
        e.code === 'KeyF' &&
        !e.repeat &&
        modeRef.current !== 'menu' &&
        !pausedRef.current &&
        !controlsOpenRef.current
      ) {
        if (activeSequenceIdRef.current !== null) {
          e.preventDefault();
          advanceDialogueRef.current();
          return;
        }
      }

      if (modeRef.current === 'menu' && (e.code === 'Enter' || e.code === 'Space') && !controlsOpenRef.current) {
        e.preventDefault();
        handleSetMode('free');
        return;
      }

      // While docked during the opening dialogue, block flight & reset keys until dialogue completes
      if (
        modeRef.current !== 'free' ||
        pausedRef.current ||
        controlsOpenRef.current ||
        flightLockedRef.current
      ) {
        return;
      }

      if (e.code === 'KeyR' && !e.repeat) {
        e.preventDefault();
        handleResetShip();
        return;
      }

      const patch = mapKeyToPatch(e.code, true);
      if (patch) {
        if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'ArrowDown') {
          e.preventDefault();
        }
        engineRef.current?.setControlPatch(patch);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const patch = mapKeyToPatch(e.code, false);
      if (patch) {
        engineRef.current?.setControlPatch(patch);
      }
    };

    const onBlur = () => {
      engineRef.current?.clearControls();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [handleResetShip, handleSetMode, handleTogglePause]);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#04060b]">
      {/* Isolated WebGL Canvas Mount Container */}
      <div ref={mountRef} className="fixed inset-0 w-full h-full" />

      {/* Brief Cinema Spacetime Wormhole Portal Flash Overlay */}
      {telemetry.portalFlash > 0.01 && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-30 pointer-events-none bg-gradient-radial from-[#e8f4ff] via-[#8bb8ff] to-[#1a1848]"
          style={{
            backgroundColor: '#cde4ff',
            opacity: Math.min(0.82, telemetry.portalFlash * 0.82),
          }}
        />
      )}

      {webglError && <WebGLFallback reason={webglError} />}

      {!webglError && mode === 'menu' && (
        <TitleOverlay
          audioEnabled={audioEnabled}
          quality={quality}
          onStartFreeFlight={() => handleSetMode('free')}
          onOpenControls={() => setControlsOpen(true)}
          onToggleAudio={handleToggleAudio}
          onChangeQuality={handleChangeQuality}
        />
      )}

      {!webglError && mode !== 'menu' && (
        <>
          <FlightHud
            mode={mode}
            telemetry={telemetry}
            flightLocked={flightLocked}
            audioEnabled={audioEnabled}
            dialogueActive={Boolean(dialogue.activeDialogue)}
            quality={quality}
            isTouchDevice={isTouchDevice}
            onTogglePause={handleTogglePause}
            onToggleAudio={handleToggleAudio}
            onToggleComms={handleToggleComms}
            onResetShip={handleResetShip}
            onChangeQuality={handleChangeQuality}
          />

          <DialogueBox
            dialogue={dialogue.activeDialogue}
            mode={mode}
            paused={paused}
            isTouchDevice={isTouchDevice}
            onAdvance={dialogue.advance}
            onSkip={dialogue.skip}
          />

          {isTouchDevice && !paused && !flightLocked && (
            <TouchControls
              mode={mode}
              onControlPatch={handleControlPatch}
              onTogglePause={handleTogglePause}
            />
          )}
        </>
      )}

      {!webglError && paused && mode !== 'menu' && !controlsOpen && (
        <PauseModal
          audioEnabled={audioEnabled}
          quality={quality}
          onResume={handleTogglePause}
          onResetShip={handleResetShip}
          onToggleAudio={handleToggleAudio}
          onChangeQuality={handleChangeQuality}
          onOpenControls={() => setControlsOpen(true)}
          onReturnMenu={() => handleSetMode('menu')}
        />
      )}

      {controlsOpen && <ControlsModal onClose={() => setControlsOpen(false)} />}
    </div>
  );
}
