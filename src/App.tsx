import { useCallback, useEffect, useRef, useState } from 'react';
import { SpaceAudioManager } from './audio/audioManager';
import { CombatHud } from './components/CombatHud';
import { DialogueBox } from './components/DialogueBox';
import { FlightHud } from './components/FlightHud';
import { ControlsModal, PauseModal, WebGLFallback } from './components/Overlays';
import { TitleOverlay } from './components/TitleOverlay';
import { TouchControls } from './components/TouchControls';
import { EncounterDialogueKey } from './engine/encounterManager';
import { SpaceEngine } from './engine/spaceEngine';
import { useMobileLandscape } from './hooks/useMobileLandscape';
import {
  COMMS_PREVIEW_SEQUENCE,
  ENCOUNTER_COMBAT_2_SEQUENCE,
  ENCOUNTER_COMBAT_15_SEQUENCE,
  ENCOUNTER_COMMS_1_SEQUENCE,
  ENCOUNTER_COMMS_2_SEQUENCE,
  ENCOUNTER_DOCK_SEQUENCE,
  ENCOUNTER_ENDING_SEQUENCE,
  ENCOUNTER_RETREAT_ORDER_SEQUENCE,
  ENCOUNTER_WORMHOLE_ARMADA_SEQUENCE,
  INTRO_DEPARTURE_SEQUENCE,
  RED_ANOMALY_STORY_SEQUENCE,
  WRONG_DIRECTION_SEQUENCE,
} from './narrative/dialogueRegistry';
import { DialogueSequence } from './narrative/types';
import { useDialogueManager } from './narrative/useDialogueManager';
import { ControlState, FlightTelemetry, GameMode, QualityLevel, SECTORS } from './types/game';

const ENCOUNTER_DIALOGUE_MAP: Record<EncounterDialogueKey, DialogueSequence> = {
  encounter_dock_trigger: ENCOUNTER_DOCK_SEQUENCE,
  encounter_comms_1: ENCOUNTER_COMMS_1_SEQUENCE,
  encounter_comms_2: ENCOUNTER_COMMS_2_SEQUENCE,
  encounter_combat_15: ENCOUNTER_COMBAT_15_SEQUENCE,
  encounter_combat_2: ENCOUNTER_COMBAT_2_SEQUENCE,
  encounter_ending: ENCOUNTER_ENDING_SEQUENCE,
  encounter_wormhole_armada: ENCOUNTER_WORMHOLE_ARMADA_SEQUENCE,
  encounter_retreat_order: ENCOUNTER_RETREAT_ORDER_SEQUENCE,
};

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
  encounter: {
    phase: 'idle',
    dockInsideBubble: false,
    dockHolding: false,
    dockHoldProgress: 0,
    yellowBubbleActive: false,
    yellowInsideBubble: false,
    yellowHolding: false,
    yellowHoldProgress: 0,
    yellowBubbleDistance: 0,
    retreatBubbleActive: false,
    retreatInsideBubble: false,
    retreatHolding: false,
    retreatHoldProgress: 0,
    retreatBubbleDistance: 0,
    demoCompleted: false,
    armadaActive: false,
    armadaEmergenceProgress: 0,
    armadaShipCount: 68,
    autopilotActive: false,
    combatActive: false,
    enemyHp: 30,
    enemyMaxHp: 30,
    arkAliveCount: 30,
    friendlyAliveCount: 29,
    enemyAimed: false,
    enemyLockable: false,
    redLaserCooldownRatio: 0,
    missileCooldownRatio: 0,
    enemyDistance: 0,
    lastEnemyWeapon: null,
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
  const {
    isMobileOrTablet,
    isForcedLandscape,
    viewportWidth,
    viewportHeight,
    requestLandscapeExperience,
  } = useMobileLandscape();
  const [isTouchDevice, setIsTouchDevice] = useState<boolean>(
    () => detectTouchSupport() || isMobileOrTablet,
  );
  const [webglError, setWebglError] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<FlightTelemetry>(INITIAL_TELEMETRY);

  useEffect(() => {
    if (isMobileOrTablet) {
      setIsTouchDevice(true);
    }
  }, [isMobileOrTablet]);

  // Immediately re-sync Three.js renderer aspect ratio whenever auto-landscape toggles or viewport changes
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      engineRef.current?.resize();
    });
    return () => cancelAnimationFrame(id);
  }, [isForcedLandscape, viewportWidth, viewportHeight]);

  const handleSequenceComplete = useCallback((sequenceId: string) => {
    if (sequenceId === INTRO_DEPARTURE_SEQUENCE.id) {
      setFlightLocked(false);
      engineRef.current?.setFlightLocked(false);
    }
    engineRef.current?.notifyEncounterDialogueComplete(sequenceId);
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
          // Do not interrupt higher-priority story sequences (intro departure, red anomaly, or Dravok encounter)
          const curId = activeSequenceIdRef.current;
          if (
            curId === INTRO_DEPARTURE_SEQUENCE.id ||
            curId === RED_ANOMALY_STORY_SEQUENCE.id ||
            (curId && curId.startsWith('encounter_'))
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
      onEncounterDialogue: (key) => {
        dismissByIdRef.current(WRONG_DIRECTION_SEQUENCE.id);
        const seq = ENCOUNTER_DIALOGUE_MAP[key];
        if (seq) {
          playSequenceRef.current(seq, true);
        }
      },
      onCombatSfx: (event) => {
        if (event.type === 'red_laser') {
          audio.playRedLaser();
        } else if (event.type === 'missile_launch') {
          audio.playMissileLaunch();
        } else if (event.type === 'friendly_laser' || event.type === 'friendly_missile') {
          audio.playFriendlyBarrage(event.type);
        } else if (event.type === 'enemy_weapon') {
          audio.playEnemyWeapon(event.weapon);
        } else if (event.type === 'explosion') {
          audio.playExplosion(event.heavy);
        }
      },
      onMusicCue: (cue) => {
        if (cue === 'preload_armada_theme') {
          audio.preloadArmadaTheme();
        } else if (cue === 'fade_out_bgm') {
          audio.fadeOutAmbientBgm(2.4);
        } else if (cue === 'play_armada_theme') {
          audio.playArmadaTheme(1.15);
        } else if (cue === 'fade_out_armada_theme') {
          audio.fadeOutArmadaTheme(3.5);
        } else if (cue === 'restore_ambient_bgm') {
          audio.stopArmadaThemeAndRestoreAmbient(1.4);
        }
      },
    });

    engineRef.current = engine;
    engine.init();

    // Default audio ON: start immediately if autoplay is permitted, and unlock on first gesture otherwise
    void audio.setEnabled(true);

    const handleAudioUnlock = () => {
      audio.unlockIfEnabled();
    };
      const handleTouchFirst = () => {
        setIsTouchDevice(true);
        requestLandscapeExperience();
      };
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
        requestLandscapeExperience();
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
    [dialogue, requestLandscapeExperience],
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

  const handleFireRedLaser = useCallback(() => {
    engineRef.current?.firePlayerRedLaser();
  }, []);

  const handleFireMissile = useCallback(() => {
    engineRef.current?.firePlayerMissile();
  }, []);

  const handleStartFreeFlight = useCallback(() => handleSetMode('free'), [handleSetMode]);
  const handleReturnMenu = useCallback(() => handleSetMode('menu'), [handleSetMode]);
  const handleOpenControls = useCallback(() => setControlsOpen(true), []);
  const handleCloseControls = useCallback(() => setControlsOpen(false), []);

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

      if (e.code === 'KeyJ') {
        e.preventDefault();
        engineRef.current?.firePlayerRedLaser();
        return;
      }

      if (e.code === 'KeyK' && !e.repeat) {
        e.preventDefault();
        engineRef.current?.firePlayerMissile();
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

  const stageStyle = isForcedLandscape
    ? ({
        position: 'fixed',
        top: '50%',
        left: '50%',
        width: `${viewportHeight}px`,
        height: `${viewportWidth}px`,
        transform: 'translate(-50%, -50%) rotate(90deg)',
        transformOrigin: 'center center',
      } as const)
    : undefined;

  return (
    <div
      style={stageStyle}
      className="relative w-full h-full overflow-hidden bg-[#04060b]"
    >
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
          onStartFreeFlight={handleStartFreeFlight}
          onOpenControls={handleOpenControls}
          onToggleAudio={handleToggleAudio}
          onChangeQuality={handleChangeQuality}
        />
      )}

      {!webglError && mode !== 'menu' && !telemetry.encounter.demoCompleted && (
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

          <CombatHud
            mode={mode}
            encounter={telemetry.encounter}
            flightLocked={flightLocked}
            isTouchDevice={isTouchDevice}
            onFireRedLaser={handleFireRedLaser}
            onFireMissile={handleFireMissile}
          />

          <DialogueBox
            dialogue={dialogue.activeDialogue}
            mode={mode}
            paused={paused}
            isTouchDevice={isTouchDevice}
            onAdvance={dialogue.advance}
            onSkip={dialogue.skip}
          />

          {isTouchDevice && !paused && !flightLocked && !telemetry.encounter.autopilotActive && (
            <TouchControls
              mode={mode}
              rotatedLandscape={isForcedLandscape}
              onControlPatch={handleControlPatch}
              onTogglePause={handleTogglePause}
            />
          )}
        </>
      )}

      {/* Final Story Ending Screen: 感谢试玩 */}
      {!webglError && mode !== 'menu' && telemetry.encounter.demoCompleted && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#04060d]/88 px-6 text-center">
          <div className="w-full max-w-md border border-slate-200/20 bg-[#070b14]/95 px-8 py-10">
            <div className="mx-auto w-12 h-px bg-amber-300/60 mb-6" />
            <p className="font-display-en text-xs tracking-[0.34em] text-slate-400">
              THE ARK: PROLOGUE
            </p>
            <h1 className="mt-4 text-3xl sm:text-4xl font-light tracking-[0.28em] text-slate-50">
              感谢试玩
            </h1>
            <p className="mt-3 text-xs sm:text-sm tracking-[0.18em] text-slate-400">
              末日方舟：序章 · 完
            </p>
            <div className="mt-9 flex flex-col sm:flex-row items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleReturnMenu}
                className="w-full sm:w-auto px-6 py-2.5 text-sm tracking-[0.18em] font-medium bg-slate-100 text-[#05080f] hover:bg-white transition-colors cursor-pointer"
              >
                返回主菜单
              </button>
              <button
                type="button"
                onClick={handleStartFreeFlight}
                className="w-full sm:w-auto px-6 py-2.5 text-sm tracking-[0.18em] border border-slate-200/25 bg-[#0b101d] text-slate-200 hover:text-white hover:border-slate-200/55 transition-colors cursor-pointer"
              >
                重新开始
              </button>
            </div>
          </div>
        </div>
      )}

      {!webglError && paused && mode !== 'menu' && !controlsOpen && !telemetry.encounter.demoCompleted && (
        <PauseModal
          audioEnabled={audioEnabled}
          quality={quality}
          onResume={handleTogglePause}
          onResetShip={handleResetShip}
          onToggleAudio={handleToggleAudio}
          onChangeQuality={handleChangeQuality}
          onOpenControls={handleOpenControls}
          onReturnMenu={handleReturnMenu}
        />
      )}

      {controlsOpen && <ControlsModal onClose={handleCloseControls} />}
    </div>
  );
}
