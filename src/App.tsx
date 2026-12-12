import { useCallback, useEffect, useRef, useState } from 'react';
import { SpaceAudioManager } from './audio/audioManager';
import { FlightHud } from './components/FlightHud';
import { ControlsModal, PauseModal, WebGLFallback } from './components/Overlays';
import { TitleOverlay } from './components/TitleOverlay';
import { TouchControls } from './components/TouchControls';
import { SpaceEngine } from './engine/spaceEngine';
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
  throttle: 0.16,
  boosting: false,
  braking: false,
  headingDeg: 0,
  pitchDeg: 0,
  rollDeg: 0,
  sector: SECTORS.nebula,
  distanceToMothership: 4200,
  cruiseProgress: 0,
  cruisePhaseZh: '穿越深蓝星云',
  fps: 60,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<SpaceEngine | null>(null);
  const audioRef = useRef<SpaceAudioManager | null>(null);

  const [mode, setMode] = useState<GameMode>('menu');
  const [paused, setPaused] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [quality, setQuality] = useState<QualityLevel>(() => detectDefaultQuality());
  const [isTouchDevice, setIsTouchDevice] = useState<boolean>(() => detectTouchSupport());
  const [webglError, setWebglError] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<FlightTelemetry>(INITIAL_TELEMETRY);

  // Refs synced for event listeners so WebGL never re-mounts on React state changes
  const modeRef = useRef(mode);
  const pausedRef = useRef(paused);
  const controlsOpenRef = useRef(controlsOpen);
  modeRef.current = mode;
  pausedRef.current = paused;
  controlsOpenRef.current = controlsOpen;

  // Mount isolated 3D SpaceEngine once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const audio = new SpaceAudioManager();
    audioRef.current = audio;

    const engine = new SpaceEngine(container, quality, {
      onTelemetry: (next) => {
        setTelemetry(next);
        const proximity = Math.max(0, Math.min(1, 1 - next.distanceToMothership / 2800));
        audio.updateEngineResponse(next.throttle, next.boosting, proximity);
      },
      onWebGLUnsupported: (reason) => {
        setWebglError(reason);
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

  const handleSetMode = useCallback((nextMode: GameMode) => {
    setMode(nextMode);
    setPaused(false);
    setControlsOpen(false);
    engineRef.current?.setMode(nextMode);
    engineRef.current?.setPaused(false);
    audioRef.current?.unlockIfEnabled();
    audioRef.current?.setMode(nextMode);
    audioRef.current?.setPaused(false);
  }, []);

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
    engineRef.current?.resetShip();
  }, []);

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

      if (e.code === 'KeyR' && !e.repeat && modeRef.current !== 'menu' && !pausedRef.current) {
        e.preventDefault();
        handleResetShip();
        return;
      }

      if (modeRef.current === 'menu' && (e.code === 'Enter' || e.code === 'Space') && !controlsOpenRef.current) {
        e.preventDefault();
        handleSetMode('free');
        return;
      }

      if (modeRef.current !== 'free' || pausedRef.current || controlsOpenRef.current) {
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

      {webglError && <WebGLFallback reason={webglError} />}

      {!webglError && mode === 'menu' && (
        <TitleOverlay
          audioEnabled={audioEnabled}
          quality={quality}
          onStartCruise={() => handleSetMode('cruise')}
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
            audioEnabled={audioEnabled}
            quality={quality}
            isTouchDevice={isTouchDevice}
            onTogglePause={handleTogglePause}
            onToggleAudio={handleToggleAudio}
            onSwitchMode={(next) => handleSetMode(next)}
            onResetShip={handleResetShip}
            onChangeQuality={handleChangeQuality}
          />

          {isTouchDevice && !paused && (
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
          mode={mode}
          audioEnabled={audioEnabled}
          quality={quality}
          onResume={handleTogglePause}
          onSwitchMode={(next) => handleSetMode(next)}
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
