import { GameMode } from '../types/game';

/**
 * Deep Space Audio Manager
 * - Zero-404 safe: never loads audio files while muted.
 * - Synthesizes deep cosmic ambience, dynamic engine thruster rumble, and subtle slow-evolving
 *   D-minor cosmic harmonic pads inspired by "Beneath the Sleeping Sun".
 * - Automatically loads and trims user soundtrack placed at `/public/audio/ark-theme.mp3`
 *   (or `.mp4` / `.m4a` / `.wav`) cleanly between 0:00 and 2:55 (skipping any trailing outro)
 *   with smooth fade-in/out and cruise-phase pacing sync.
 */
export const ARMADA_THEME_URL = '/assets/aistudio/The_Iron_Monolith_58426433.mp3';

export class SpaceAudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientMusicGain: GainNode | null = null;
  private combatBus: GainNode | null = null;
  private whiteNoiseBuffer: AudioBuffer | null = null;
  private crackleNoiseBuffer: AudioBuffer | null = null;
  private softSaturationCurve: Float32Array<ArrayBuffer> | null = null;
  private heavyDistortionCurve: Float32Array<ArrayBuffer> | null = null;
  private lastFriendlySfxTime = 0;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private noiseFilter: BiquadFilterNode | null = null;
  private padGain: GainNode | null = null;
  private padFilter: BiquadFilterNode | null = null;

  private bgmAudio: HTMLAudioElement | null = null;
  private bgmLoopTimer: number | null = null;
  private bgmChecked = false;
  private bgmFadeTimer: number | null = null;
  private ambientSuppressed = false;

  // Uploaded Imperial Armada cinematic theme ("The Iron Monolith")
  private armadaAudio: HTMLAudioElement | null = null;
  private armadaFadeTimer: number | null = null;
  private armadaMonitorTimer: number | null = null;
  private armadaActive = false;
  private armadaLoopDuringRetreat = false;
  private armadaTargetVolume = 0.78;
  private readonly armadaBaseVolume = 0.78;

  private enabled = false;
  private paused = false;
  private currentMode: GameMode = 'menu';

  // Clean trim points matched to "Beneath the Sleeping Sun" (0:00 - 2:55, omitting 2:57+ ending)
  private readonly trackTrimStart = 0.0;
  private readonly trackTrimEnd = 175.0;
  private readonly trackBaseVolume = 0.52;

  public async setEnabled(enable: boolean): Promise<boolean> {
    this.enabled = enable;

    if (!enable) {
      this.suspendAll();
      return false;
    }

    try {
      this.initProceduralSynth();
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
        this.masterGain.gain.setTargetAtTime(this.paused ? 0.0 : 0.44, this.ctx.currentTime, 0.35);
      }

      if (this.armadaActive && this.armadaAudio && !this.paused) {
        this.armadaAudio.volume = this.armadaTargetVolume;
        this.armadaAudio.play().catch(() => {});
        this.startArmadaMonitor();
      } else if (!this.ambientSuppressed) {
        if (!this.bgmChecked) {
          this.bgmChecked = true;
          this.tryLoadOptionalTheme();
        } else if (this.bgmAudio && !this.paused) {
          this.bgmAudio.play().catch(() => {});
          this.startTrimMonitor();
        }
      }
      return true;
    } catch {
      this.enabled = false;
      return false;
    }
  }

  /**
   * Unlocks Web Audio and HTMLAudio playback on the first user interaction when audio is enabled by default.
   */
  public unlockIfEnabled() {
    if (!this.enabled) return;

    this.initProceduralSynth();
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.masterGain.gain.setTargetAtTime(this.paused ? 0.0 : 0.44, this.ctx.currentTime, 0.3);
    }

    if (this.armadaActive && this.armadaAudio && !this.paused && this.armadaAudio.paused) {
      this.armadaAudio.play().catch(() => {});
      this.startArmadaMonitor();
    } else if (!this.ambientSuppressed) {
      if (!this.bgmChecked) {
        this.bgmChecked = true;
        this.tryLoadOptionalTheme();
      } else if (this.bgmAudio && !this.paused && this.bgmAudio.paused) {
        this.bgmAudio.play().catch(() => {});
        this.startTrimMonitor();
      }
    }
  }

  public setMode(mode: GameMode) {
    const prev = this.currentMode;
    this.currentMode = mode;

    // Reset any active armada soundtrack whenever returning to menu or starting a fresh voyage
    this.stopArmadaThemeAndRestoreAmbient(1.2);

    // Align soundtrack cleanly when launching from menu into active flight
    if (mode === 'free' && prev === 'menu' && this.bgmAudio && this.enabled && !this.paused) {
      try {
        this.bgmAudio.currentTime = this.trackTrimStart;
        this.bgmAudio.volume = this.trackBaseVolume;
        this.bgmAudio.play().catch(() => {});
      } catch {
        // Ignore seek errors before metadata load
      }
    }
  }

  public setPaused(paused: boolean) {
    this.paused = paused;
    if (!this.enabled) return;

    if (this.masterGain && this.ctx) {
      this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.masterGain.gain.setTargetAtTime(paused ? 0.0 : 0.44, this.ctx.currentTime, 0.2);
    }
    if (this.armadaActive && this.armadaAudio) {
      if (paused) {
        this.armadaAudio.pause();
      } else {
        this.armadaAudio.play().catch(() => {});
      }
    } else if (this.bgmAudio && !this.ambientSuppressed) {
      if (paused) {
        this.bgmAudio.pause();
      } else {
        this.bgmAudio.play().catch(() => {});
      }
    }
  }

  /**
   * Preloads `/assets/aistudio/The_Iron_Monolith_58426433.mp3` cleanly ahead of emergence
   * so playback starts instantaneously on frame 0 of the armada reveal.
   */
  public preloadArmadaTheme() {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
    if (this.armadaAudio) return;
    try {
      const audio = new Audio(ARMADA_THEME_URL);
      audio.preload = 'auto';
      audio.volume = 0;
      audio.load();
      this.armadaAudio = audio;
    } catch {
      // Ignore in headless test environments
    }
  }

  /**
   * Smoothly fades out existing ambient BGM (both procedural cosmic pads/drone and optional ark-theme)
   * while keeping engine rumble and SFX intact, preparing for the Dark Nebula Imperial Armada arrival.
   */
  public fadeOutAmbientBgm(durationSec = 2.4) {
    this.ambientSuppressed = true;
    this.preloadArmadaTheme();

    if (this.ambientMusicGain && this.ctx) {
      const now = this.ctx.currentTime;
      const dur = Math.max(0.15, durationSec);
      this.ambientMusicGain.gain.cancelScheduledValues(now);
      this.ambientMusicGain.gain.setValueAtTime(
        Math.max(0.0001, this.ambientMusicGain.gain.value),
        now,
      );
      this.ambientMusicGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    }

    if (this.bgmFadeTimer !== null) {
      window.clearInterval(this.bgmFadeTimer);
      this.bgmFadeTimer = null;
    }

    if (this.bgmAudio && !this.bgmAudio.paused) {
      const startVol = this.bgmAudio.volume;
      const startMs = performance.now();
      const durMs = Math.max(150, durationSec * 1000);
      this.bgmFadeTimer = window.setInterval(() => {
        if (!this.bgmAudio) {
          if (this.bgmFadeTimer !== null) {
            window.clearInterval(this.bgmFadeTimer);
            this.bgmFadeTimer = null;
          }
          return;
        }
        const u = Math.min(1, (performance.now() - startMs) / durMs);
        this.bgmAudio.volume = Math.max(0, startVol * (1 - u));
        if (u >= 1) {
          this.bgmAudio.pause();
          if (this.bgmFadeTimer !== null) {
            window.clearInterval(this.bgmFadeTimer);
            this.bgmFadeTimer = null;
          }
        }
      }, 45);
    }
  }

  /**
   * Plays the uploaded "The Iron Monolith" track tightly synced to the 56-second Imperial Armada emergence:
   *   00:00 - 00:15.5: Ominous sub-bass drone as the Dark Nebula churns & vanguard silhouettes stir
   *   00:16.0:         Massive percussion BOOM — 16 Veyra + 16 Kharzun pierce out of the Dark Nebula
   *   00:16.5 - 00:31: Slow imperial marching war drums — 16 Dravok + 16 Xal'Tor advance
   *   00:32.0:         Grand brass & choir swell — Twin Vael'Thar Flagships & Twin N'Zhar Motherships emerge
   *   00:56.0:         Ultimate climax impact — all 68 colossal warships lock into full formation
   */
  public playArmadaTheme(fadeInSec = 1.15) {
    this.ambientSuppressed = true;
    this.armadaActive = true;
    this.armadaLoopDuringRetreat = true;
    this.armadaTargetVolume = this.armadaBaseVolume;

    this.preloadArmadaTheme();
    if (!this.armadaAudio) return;

    if (this.armadaFadeTimer !== null) {
      window.clearInterval(this.armadaFadeTimer);
      this.armadaFadeTimer = null;
    }

    try {
      this.armadaAudio.currentTime = 0;
    } catch {
      // Ignore if metadata not loaded yet
    }
    this.armadaAudio.volume = 0.02;

    if (this.enabled && !this.paused) {
      this.armadaAudio.play().catch(() => {});
      this.startArmadaMonitor();
    }

    const startMs = performance.now();
    const durMs = Math.max(150, fadeInSec * 1000);
    this.armadaFadeTimer = window.setInterval(() => {
      if (!this.armadaAudio || !this.armadaActive) {
        if (this.armadaFadeTimer !== null) {
          window.clearInterval(this.armadaFadeTimer);
          this.armadaFadeTimer = null;
        }
        return;
      }
      const u = Math.min(1, (performance.now() - startMs) / durMs);
      this.armadaAudio.volume = this.armadaTargetVolume * (0.04 + 0.96 * u);
      if (u >= 1 && this.armadaFadeTimer !== null) {
        window.clearInterval(this.armadaFadeTimer);
        this.armadaFadeTimer = null;
      }
    }, 45);
  }

  /**
   * Gently resolves and fades out the armada soundtrack on the final "感谢试玩" ending screen.
   */
  public fadeOutArmadaTheme(durationSec = 3.5) {
    this.armadaLoopDuringRetreat = false;
    if (!this.armadaAudio || !this.armadaActive) return;

    if (this.armadaFadeTimer !== null) {
      window.clearInterval(this.armadaFadeTimer);
      this.armadaFadeTimer = null;
    }

    const startVol = this.armadaAudio.volume;
    const startMs = performance.now();
    const durMs = Math.max(200, durationSec * 1000);
    this.armadaFadeTimer = window.setInterval(() => {
      if (!this.armadaAudio) {
        if (this.armadaFadeTimer !== null) {
          window.clearInterval(this.armadaFadeTimer);
          this.armadaFadeTimer = null;
        }
        return;
      }
      const u = Math.min(1, (performance.now() - startMs) / durMs);
      this.armadaAudio.volume = Math.max(0, startVol * (1 - u));
      if (u >= 1) {
        this.armadaAudio.pause();
        this.armadaActive = false;
        if (this.armadaMonitorTimer !== null) {
          window.clearInterval(this.armadaMonitorTimer);
          this.armadaMonitorTimer = null;
        }
        if (this.armadaFadeTimer !== null) {
          window.clearInterval(this.armadaFadeTimer);
          this.armadaFadeTimer = null;
        }
      }
    }, 50);
  }

  /**
   * Stops the armada soundtrack immediately and restores normal ambient BGM (e.g. on reset/menu).
   */
  public stopArmadaThemeAndRestoreAmbient(fadeInSec = 1.4) {
    this.armadaActive = false;
    this.armadaLoopDuringRetreat = false;
    this.ambientSuppressed = false;

    if (this.armadaFadeTimer !== null) {
      window.clearInterval(this.armadaFadeTimer);
      this.armadaFadeTimer = null;
    }
    if (this.armadaMonitorTimer !== null) {
      window.clearInterval(this.armadaMonitorTimer);
      this.armadaMonitorTimer = null;
    }
    if (this.bgmFadeTimer !== null) {
      window.clearInterval(this.bgmFadeTimer);
      this.bgmFadeTimer = null;
    }
    if (this.armadaAudio) {
      this.armadaAudio.pause();
      try {
        this.armadaAudio.currentTime = 0;
      } catch {
        // ignore
      }
      this.armadaAudio.volume = 0;
    }

    if (this.ambientMusicGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.ambientMusicGain.gain.cancelScheduledValues(now);
      this.ambientMusicGain.gain.setTargetAtTime(1.0, now, Math.max(0.2, fadeInSec * 0.45));
    }

    if (this.bgmAudio && this.enabled && !this.paused) {
      this.bgmAudio.volume = this.trackBaseVolume;
      this.bgmAudio.play().catch(() => {});
      this.startTrimMonitor();
    }
  }

  /**
   * Keeps the armada score seamless during the retreat phase: once the full 61.5s cut completes,
   * smoothly wraps back to the heavy war-drum drop at 00:16.0 (at a slightly underscored tension level)
   * until the player docks back at the Ark Mothership.
   */
  private startArmadaMonitor() {
    if (this.armadaMonitorTimer !== null) {
      window.clearInterval(this.armadaMonitorTimer);
    }
    this.armadaMonitorTimer = window.setInterval(() => {
      if (!this.armadaAudio || !this.armadaActive || !this.enabled || this.paused) return;
      const dur = this.armadaAudio.duration;
      const endCut = Number.isFinite(dur) && dur > 20 ? dur - 0.6 : 61.4;
      const t = this.armadaAudio.currentTime;

      if (t >= endCut) {
        if (this.armadaLoopDuringRetreat) {
          this.armadaTargetVolume = this.armadaBaseVolume * 0.72;
          this.armadaAudio.currentTime = 15.8;
          this.armadaAudio.volume = this.armadaTargetVolume * 0.45;
          this.armadaAudio.play().catch(() => {});
        } else {
          this.armadaAudio.pause();
          this.armadaActive = false;
        }
      } else if (this.armadaFadeTimer === null && t > endCut - 2.4 && this.armadaLoopDuringRetreat) {
        const remain = Math.max(0.12, (endCut - t) / 2.4);
        this.armadaAudio.volume = this.armadaTargetVolume * remain;
      } else if (
        this.armadaFadeTimer === null &&
        t >= 15.8 &&
        t < 17.5 &&
        this.armadaTargetVolume < this.armadaBaseVolume
      ) {
        const ramp = Math.min(1, (t - 15.8) / 1.7);
        this.armadaAudio.volume = this.armadaTargetVolume * (0.45 + 0.55 * ramp);
      }
    }, 120);
  }

  /**
   * Modulates engine propulsion rumble and swells cosmic harmonic pad softly as the ship nears the Ark Mothership.
   */
  public updateEngineResponse(throttle: number, boosting: boolean, mothershipProximity = 0) {
    if (
      !this.enabled ||
      this.paused ||
      !this.ctx ||
      !this.engineOsc ||
      !this.engineSubOsc ||
      !this.engineFilter ||
      !this.engineGain
    ) {
      return;
    }
    const now = this.ctx.currentTime;
    const t = Math.min(1, Math.max(0, throttle));
    const boostAdd = boosting ? 0.35 : 0;

    const baseFreq = 42 + t * 26 + boostAdd * 22;
    this.engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.16);
    this.engineSubOsc.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.16);
    this.engineFilter.frequency.setTargetAtTime(105 + t * 175 + boostAdd * 155, now, 0.16);
    this.engineGain.gain.setTargetAtTime(0.07 + t * 0.13 + boostAdd * 0.06, now, 0.18);

    if (this.noiseFilter) {
      this.noiseFilter.frequency.setTargetAtTime(155 + t * 130 + boostAdd * 115, now, 0.25);
    }

    // Subtle procedural cosmic string-pad swell when no custom MP3 is playing and ambient BGM is active
    if (this.padGain && this.padFilter && !this.bgmAudio && !this.ambientSuppressed) {
      const prox = Math.min(1, Math.max(0, mothershipProximity));
      const targetPadGain = this.currentMode === 'menu' ? 0.13 : 0.16 + prox * 0.11;
      const targetPadCutoff = this.currentMode === 'menu' ? 280 : 340 + prox * 260;
      this.padGain.gain.setTargetAtTime(targetPadGain, now, 0.6);
      this.padFilter.frequency.setTargetAtTime(targetPadCutoff, now, 0.6);
    }
  }

  private createDistortionCurve(drive: number): Float32Array<ArrayBuffer> {
    const samples = 2048;
    const curve = new Float32Array(new ArrayBuffer(samples * 4));
    const norm = Math.tanh(drive);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / (samples - 1) - 1;
      curve[i] = Math.tanh(x * drive) / norm;
    }
    return curve;
  }

  private createNoiseSource(buffer: AudioBuffer, startTime: number, duration: number): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const maxOffset = Math.max(0.01, buffer.duration - 0.15);
    src.start(startTime, Math.random() * maxOffset);
    src.stop(startTime + duration);
    return src;
  }

  private createWaveshaper(heavy: boolean): WaveShaperNode {
    const shaper = this.ctx!.createWaveShaper();
    shaper.curve = heavy ? this.heavyDistortionCurve : this.softSaturationCurve;
    shaper.oversample = '2x';
    return shaper;
  }

  /**
   * 陆墨·双联重型红光粒子炮 (Twin Heavy Crimson Particle Cannon)
   * Multi-layered: muzzle breach crack + twin detuned saturated plasma beams + kinetic recoil kick + armor sear impact.
   */
  public playRedLaser() {
    if (!this.enabled || this.paused || !this.ctx || !this.combatBus || !this.whiteNoiseBuffer) return;
    const ctx = this.ctx;
    const out = this.combatBus;
    const now = ctx.currentTime;
    const pitch = 0.95 + Math.random() * 0.1;

    // 1. Explosive muzzle breach transient crack (0 - 45ms)
    const crackSrc = this.createNoiseSource(this.whiteNoiseBuffer, now, 0.055);
    const crackFilter = ctx.createBiquadFilter();
    crackFilter.type = 'highpass';
    crackFilter.frequency.setValueAtTime(1700 * pitch, now);
    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(0.42, now);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.048);
    crackSrc.connect(crackFilter);
    crackFilter.connect(crackGain);
    crackGain.connect(out);

    // 2. Twin detuned saturated sawtooth plasma-tear beams (0 - 0.27s)
    const beamFilter = ctx.createBiquadFilter();
    beamFilter.type = 'bandpass';
    beamFilter.frequency.setValueAtTime(2800 * pitch, now);
    beamFilter.frequency.exponentialRampToValueAtTime(380 * pitch, now + 0.24);
    beamFilter.Q.value = 2.3;

    const beamShaper = this.createWaveshaper(false);
    const beamGain = ctx.createGain();
    beamGain.gain.setValueAtTime(0.001, now);
    beamGain.gain.linearRampToValueAtTime(0.36, now + 0.006);
    beamGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.setValueAtTime(1520 * pitch, now);
    oscA.frequency.exponentialRampToValueAtTime(215 * pitch, now + 0.24);

    const oscB = ctx.createOscillator();
    oscB.type = 'sawtooth';
    oscB.frequency.setValueAtTime(1010 * pitch, now);
    oscB.frequency.exponentialRampToValueAtTime(142 * pitch, now + 0.24);
    oscB.detune.value = 14;

    oscA.connect(beamFilter);
    oscB.connect(beamFilter);
    beamFilter.connect(beamShaper);
    beamShaper.connect(beamGain);
    beamGain.connect(out);
    oscA.start(now);
    oscB.start(now);
    oscA.stop(now + 0.27);
    oscB.stop(now + 0.27);

    // 3. Heavy kinetic cannon recoil sub-thump (0 - 0.16s)
    const kickOsc = ctx.createOscillator();
    kickOsc.type = 'sine';
    kickOsc.frequency.setValueAtTime(188 * pitch, now);
    kickOsc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
    const kickGain = ctx.createGain();
    kickGain.gain.setValueAtTime(0.46, now);
    kickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    kickOsc.connect(kickGain);
    kickGain.connect(out);
    kickOsc.start(now);
    kickOsc.stop(now + 0.17);

    // 4. Delayed hull-armor plasma sear impact crunch (+0.045s)
    const hitT = now + 0.045;
    const searSrc = this.createNoiseSource(this.whiteNoiseBuffer, hitT, 0.13);
    const searFilter = ctx.createBiquadFilter();
    searFilter.type = 'bandpass';
    searFilter.frequency.setValueAtTime(2200, hitT);
    searFilter.frequency.exponentialRampToValueAtTime(640, hitT + 0.12);
    searFilter.Q.value = 1.6;
    const searGain = ctx.createGain();
    searGain.gain.setValueAtTime(0.24, hitT);
    searGain.gain.exponentialRampToValueAtTime(0.001, hitT + 0.125);
    searSrc.connect(searFilter);
    searFilter.connect(searGain);
    searGain.connect(out);
  }

  /**
   * 陆墨·双发制导穿甲导弹齐射 (Twin Armor-Piercing Homing Salvo)
   * Multi-layered: pneumatic tube ejection kick + twin staggered solid-fuel booster roars + supersonic turbine whine.
   */
  public playMissileLaunch() {
    if (!this.enabled || this.paused || !this.ctx || !this.combatBus || !this.whiteNoiseBuffer) return;
    const ctx = this.ctx;
    const out = this.combatBus;
    const now = ctx.currentTime;
    const pitch = 0.96 + Math.random() * 0.08;

    // 1. Silo ejection sub-bass thump + mechanical latch clack
    const thumpOsc = ctx.createOscillator();
    thumpOsc.type = 'triangle';
    thumpOsc.frequency.setValueAtTime(142 * pitch, now);
    thumpOsc.frequency.exponentialRampToValueAtTime(34, now + 0.14);
    const thumpGain = ctx.createGain();
    thumpGain.gain.setValueAtTime(0.44, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    thumpOsc.connect(thumpGain);
    thumpGain.connect(out);
    thumpOsc.start(now);
    thumpOsc.stop(now + 0.16);

    // 2. Twin staggered rocket booster ignition roars (left pod @ 0ms, right pod @ 75ms)
    const offsets = [0, 0.075];
    for (let i = 0; i < offsets.length; i++) {
      const t0 = now + offsets[i];
      const dur = 0.56;
      const roarSrc = this.createNoiseSource(this.whiteNoiseBuffer, t0, dur + 0.03);
      const roarFilter = ctx.createBiquadFilter();
      roarFilter.type = 'bandpass';
      roarFilter.frequency.setValueAtTime((820 + i * 160) * pitch, t0);
      roarFilter.frequency.exponentialRampToValueAtTime(2650 * pitch, t0 + 0.11);
      roarFilter.frequency.exponentialRampToValueAtTime(420 * pitch, t0 + dur);
      roarFilter.Q.value = 1.45;

      const roarShaper = this.createWaveshaper(false);
      const roarGain = ctx.createGain();
      roarGain.gain.setValueAtTime(0.001, t0);
      roarGain.gain.linearRampToValueAtTime(i === 0 ? 0.38 : 0.31, t0 + 0.035);
      roarGain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);

      roarSrc.connect(roarFilter);
      roarFilter.connect(roarShaper);
      roarShaper.connect(roarGain);
      roarGain.connect(out);
    }

    // 3. Supersonic warhead booster turbine shriek
    const whineOsc = ctx.createOscillator();
    whineOsc.type = 'sawtooth';
    whineOsc.frequency.setValueAtTime(290 * pitch, now + 0.02);
    whineOsc.frequency.exponentialRampToValueAtTime(980 * pitch, now + 0.19);
    whineOsc.frequency.exponentialRampToValueAtTime(320 * pitch, now + 0.52);

    const whineFilter = ctx.createBiquadFilter();
    whineFilter.type = 'bandpass';
    whineFilter.frequency.setValueAtTime(1100 * pitch, now + 0.02);
    whineFilter.Q.value = 3.2;

    const whineGain = ctx.createGain();
    whineGain.gain.setValueAtTime(0.001, now + 0.02);
    whineGain.gain.linearRampToValueAtTime(0.18, now + 0.09);
    whineGain.gain.exponentialRampToValueAtTime(0.001, now + 0.53);

    whineOsc.connect(whineFilter);
    whineFilter.connect(whineGain);
    whineGain.connect(out);
    whineOsc.start(now + 0.02);
    whineOsc.stop(now + 0.55);
  }

  /**
   * Distant allied Ark escort fire (blue twin lasers & escort missiles), throttled to keep the mix spacious.
   */
  public playFriendlyBarrage(kind: 'friendly_laser' | 'friendly_missile') {
    if (!this.enabled || this.paused || !this.ctx || !this.combatBus || !this.whiteNoiseBuffer) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    if (now - this.lastFriendlySfxTime < 0.21) return;
    this.lastFriendlySfxTime = now;

    const out = this.combatBus;
    const pitch = 0.9 + Math.random() * 0.2;

    if (kind === 'friendly_laser') {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(1920 * pitch, now);
      osc.frequency.exponentialRampToValueAtTime(420 * pitch, now + 0.14);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1650 * pitch, now);
      bp.Q.value = 2.0;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.14, now + 0.005);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

      osc.connect(bp);
      bp.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + 0.16);
    } else {
      const src = this.createNoiseSource(this.whiteNoiseBuffer, now, 0.34);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1350 * pitch, now);
      bp.frequency.exponentialRampToValueAtTime(480 * pitch, now + 0.32);
      bp.Q.value = 1.9;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.15, now + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.33);

      src.connect(bp);
      bp.connect(g);
      g.connect(out);
    }
  }

  /**
   * Dravok 级·黑曜石驱逐舰外星重型武器群 (Alien Capital Superweapons)
   */
  public playEnemyWeapon(kind: 'purple_laser' | 'enemy_missile' | 'purple_lightning' | 'micro_blackhole') {
    if (
      !this.enabled ||
      this.paused ||
      !this.ctx ||
      !this.combatBus ||
      !this.whiteNoiseBuffer ||
      !this.crackleNoiseBuffer
    ) {
      return;
    }
    const ctx = this.ctx;
    const out = this.combatBus;
    const now = ctx.currentTime;
    const pitch = 0.96 + Math.random() * 0.08;

    if (kind === 'purple_laser') {
      // Phase A (0 - 0.36s): Ominous FM capacitor charge howl timed to combatVfx beam firing
      const chargeEnd = now + 0.36;
      const chargeCarrier = ctx.createOscillator();
      chargeCarrier.type = 'sawtooth';
      chargeCarrier.frequency.setValueAtTime(74 * pitch, now);
      chargeCarrier.frequency.exponentialRampToValueAtTime(510 * pitch, chargeEnd);

      const chargeMod = ctx.createOscillator();
      chargeMod.type = 'sine';
      chargeMod.frequency.setValueAtTime(148 * pitch, now);
      chargeMod.frequency.exponentialRampToValueAtTime(920 * pitch, chargeEnd);
      const chargeModDepth = ctx.createGain();
      chargeModDepth.gain.setValueAtTime(45, now);
      chargeModDepth.gain.linearRampToValueAtTime(240, chargeEnd);
      chargeMod.connect(chargeModDepth);
      chargeModDepth.connect(chargeCarrier.frequency);

      const chargeFilter = ctx.createBiquadFilter();
      chargeFilter.type = 'bandpass';
      chargeFilter.frequency.setValueAtTime(520 * pitch, now);
      chargeFilter.frequency.exponentialRampToValueAtTime(2900 * pitch, chargeEnd);
      chargeFilter.Q.value = 4.6;

      const chargeGain = ctx.createGain();
      chargeGain.gain.setValueAtTime(0.015, now);
      chargeGain.gain.exponentialRampToValueAtTime(0.38, chargeEnd);
      chargeGain.gain.exponentialRampToValueAtTime(0.001, chargeEnd + 0.06);

      chargeCarrier.connect(chargeFilter);
      chargeFilter.connect(chargeGain);
      chargeGain.connect(out);
      chargeCarrier.start(now);
      chargeMod.start(now);
      chargeCarrier.stop(chargeEnd + 0.07);
      chargeMod.stop(chargeEnd + 0.07);

      // Phase B (0.36s - 1.24s): Catastrophic distorted annihilation beam blast + seismic sub-bass
      const beamDur = 0.88;
      const shaper = this.createWaveshaper(true);
      const beamLp = ctx.createBiquadFilter();
      beamLp.type = 'lowpass';
      beamLp.frequency.setValueAtTime(3400, chargeEnd);
      beamLp.frequency.exponentialRampToValueAtTime(360, chargeEnd + beamDur);
      beamLp.Q.value = 1.8;

      const beamGain = ctx.createGain();
      beamGain.gain.setValueAtTime(0.001, chargeEnd);
      beamGain.gain.linearRampToValueAtTime(0.46, chargeEnd + 0.018);
      beamGain.gain.setValueAtTime(0.4, chargeEnd + 0.28);
      beamGain.gain.exponentialRampToValueAtTime(0.001, chargeEnd + beamDur);

      const bOsc1 = ctx.createOscillator();
      bOsc1.type = 'sawtooth';
      bOsc1.frequency.setValueAtTime(245 * pitch, chargeEnd);
      bOsc1.frequency.exponentialRampToValueAtTime(62 * pitch, chargeEnd + beamDur);

      const bOsc2 = ctx.createOscillator();
      bOsc2.type = 'sawtooth';
      bOsc2.frequency.setValueAtTime(164 * pitch, chargeEnd);
      bOsc2.frequency.exponentialRampToValueAtTime(44 * pitch, chargeEnd + beamDur);
      bOsc2.detune.value = -19;

      bOsc1.connect(shaper);
      bOsc2.connect(shaper);
      shaper.connect(beamLp);
      beamLp.connect(beamGain);
      beamGain.connect(out);
      bOsc1.start(chargeEnd);
      bOsc2.start(chargeEnd);
      bOsc1.stop(chargeEnd + beamDur + 0.03);
      bOsc2.stop(chargeEnd + beamDur + 0.03);

      // Beam sub-bass floor + plasma roar crack
      const subOsc = ctx.createOscillator();
      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(68, chargeEnd);
      subOsc.frequency.exponentialRampToValueAtTime(26, chargeEnd + beamDur);
      const subGain = ctx.createGain();
      subGain.gain.setValueAtTime(0.55, chargeEnd);
      subGain.gain.exponentialRampToValueAtTime(0.001, chargeEnd + beamDur);
      subOsc.connect(subGain);
      subGain.connect(out);
      subOsc.start(chargeEnd);
      subOsc.stop(chargeEnd + beamDur + 0.03);

      const blastNoise = this.createNoiseSource(this.whiteNoiseBuffer, chargeEnd, 0.72);
      const noiseBp = ctx.createBiquadFilter();
      noiseBp.type = 'bandpass';
      noiseBp.frequency.setValueAtTime(2400, chargeEnd);
      noiseBp.frequency.exponentialRampToValueAtTime(340, chargeEnd + 0.68);
      noiseBp.Q.value = 1.1;
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.42, chargeEnd);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, chargeEnd + 0.7);
      blastNoise.connect(noiseBp);
      noiseBp.connect(noiseGain);
      noiseGain.connect(out);
    } else if (kind === 'purple_lightning') {
      // 1. Razor thunderclap whip crack (0 - 95ms)
      const whipSrc = this.createNoiseSource(this.whiteNoiseBuffer, now, 0.11);
      const whipShaper = this.createWaveshaper(true);
      const whipHp = ctx.createBiquadFilter();
      whipHp.type = 'highpass';
      whipHp.frequency.setValueAtTime(1100, now);
      const whipGain = ctx.createGain();
      whipGain.gain.setValueAtTime(0.5, now);
      whipGain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      whipSrc.connect(whipShaper);
      whipShaper.connect(whipHp);
      whipHp.connect(whipGain);
      whipGain.connect(out);

      // 2. Sustained high-voltage electrical arc crackle cage (0.02 - 1.18s)
      const arcSrc = this.createNoiseSource(this.crackleNoiseBuffer, now + 0.015, 1.18);
      const arcShaper = this.createWaveshaper(true);
      const arcBp = ctx.createBiquadFilter();
      arcBp.type = 'bandpass';
      arcBp.frequency.setValueAtTime(3400 * pitch, now + 0.015);
      arcBp.frequency.linearRampToValueAtTime(860 * pitch, now + 0.28);
      arcBp.frequency.linearRampToValueAtTime(2950 * pitch, now + 0.56);
      arcBp.frequency.linearRampToValueAtTime(640 * pitch, now + 0.88);
      arcBp.frequency.exponentialRampToValueAtTime(380 * pitch, now + 1.15);
      arcBp.Q.value = 3.8;

      const arcGain = ctx.createGain();
      arcGain.gain.setValueAtTime(0.46, now + 0.015);
      arcGain.gain.setValueAtTime(0.34, now + 0.65);
      arcGain.gain.exponentialRampToValueAtTime(0.001, now + 1.17);
      arcSrc.connect(arcShaper);
      arcShaper.connect(arcBp);
      arcBp.connect(arcGain);
      arcGain.connect(out);

      // 3. Harsh FM-modulated EMP plasma buzz + 60Hz high-voltage hum
      const buzzCarrier = ctx.createOscillator();
      buzzCarrier.type = 'sawtooth';
      buzzCarrier.frequency.setValueAtTime(145 * pitch, now);
      buzzCarrier.frequency.linearRampToValueAtTime(92 * pitch, now + 0.98);
      const buzzMod = ctx.createOscillator();
      buzzMod.type = 'square';
      buzzMod.frequency.setValueAtTime(62, now);
      const buzzModDepth = ctx.createGain();
      buzzModDepth.gain.setValueAtTime(280, now);
      buzzModDepth.gain.exponentialRampToValueAtTime(40, now + 0.98);
      buzzMod.connect(buzzModDepth);
      buzzModDepth.connect(buzzCarrier.frequency);

      const buzzGain = ctx.createGain();
      buzzGain.gain.setValueAtTime(0.24, now);
      buzzGain.gain.exponentialRampToValueAtTime(0.001, now + 1.02);
      buzzCarrier.connect(buzzGain);
      buzzGain.connect(out);
      buzzCarrier.start(now);
      buzzMod.start(now);
      buzzCarrier.stop(now + 1.04);
      buzzMod.stop(now + 1.04);
    } else if (kind === 'micro_blackhole') {
      // 1. Tectonic gravity well sub-bass drop with accelerating spatial wobble (0 - 1.42s)
      const gravOsc = ctx.createOscillator();
      gravOsc.type = 'sine';
      gravOsc.frequency.setValueAtTime(146 * pitch, now);
      gravOsc.frequency.exponentialRampToValueAtTime(21, now + 1.38);

      const gravHarm = ctx.createOscillator();
      gravHarm.type = 'triangle';
      gravHarm.frequency.setValueAtTime(73 * pitch, now);
      gravHarm.frequency.exponentialRampToValueAtTime(28, now + 1.32);

      const gravShaper = this.createWaveshaper(false);
      const gravGain = ctx.createGain();
      gravGain.gain.setValueAtTime(0.04, now);
      gravGain.gain.linearRampToValueAtTime(0.56, now + 0.25);
      gravGain.gain.setValueAtTime(0.52, now + 1.02);
      gravGain.gain.exponentialRampToValueAtTime(0.001, now + 1.42);

      // Accelerating gravity-lens wobble LFO
      const wobbleLfo = ctx.createOscillator();
      wobbleLfo.type = 'sine';
      wobbleLfo.frequency.setValueAtTime(5.5, now);
      wobbleLfo.frequency.exponentialRampToValueAtTime(24, now + 1.06);
      const wobbleDepth = ctx.createGain();
      wobbleDepth.gain.setValueAtTime(0.18, now);
      wobbleLfo.connect(wobbleDepth);
      wobbleDepth.connect(gravGain.gain);

      gravOsc.connect(gravGain);
      gravHarm.connect(gravShaper);
      gravShaper.connect(gravGain);
      gravGain.connect(out);
      gravOsc.start(now);
      gravHarm.start(now);
      wobbleLfo.start(now);
      gravOsc.stop(now + 1.45);
      gravHarm.stop(now + 1.45);
      wobbleLfo.stop(now + 1.45);

      // 2. Inward-swelling reverse vacuum suction roar (0.04 - 1.08s)
      const suckEnd = now + 1.06;
      const vacSrc = this.createNoiseSource(this.whiteNoiseBuffer, now + 0.04, 1.04);
      const vacBp = ctx.createBiquadFilter();
      vacBp.type = 'bandpass';
      vacBp.frequency.setValueAtTime(210, now + 0.04);
      vacBp.frequency.exponentialRampToValueAtTime(1650, suckEnd);
      vacBp.Q.value = 2.4;
      const vacGain = ctx.createGain();
      vacGain.gain.setValueAtTime(0.015, now + 0.04);
      vacGain.gain.exponentialRampToValueAtTime(0.46, suckEnd);
      vacGain.gain.exponentialRampToValueAtTime(0.001, suckEnd + 0.03);
      vacSrc.connect(vacBp);
      vacBp.connect(vacGain);
      vacGain.connect(out);

      // 3. Crushing singularity implosion snap at +1.05s
      const crushT = now + 1.05;
      const crushOsc = ctx.createOscillator();
      crushOsc.type = 'sine';
      crushOsc.frequency.setValueAtTime(118, crushT);
      crushOsc.frequency.exponentialRampToValueAtTime(19, crushT + 0.36);
      const crushGain = ctx.createGain();
      crushGain.gain.setValueAtTime(0.62, crushT);
      crushGain.gain.exponentialRampToValueAtTime(0.001, crushT + 0.38);
      crushOsc.connect(crushGain);
      crushGain.connect(out);
      crushOsc.start(crushT);
      crushOsc.stop(crushT + 0.4);
    } else {
      // Dravok dark-matter heavy seeker missile (darker, heavier & more aggressive than player salvo)
      const launchOsc = ctx.createOscillator();
      launchOsc.type = 'sawtooth';
      launchOsc.frequency.setValueAtTime(108 * pitch, now);
      launchOsc.frequency.exponentialRampToValueAtTime(26, now + 0.22);
      const launchShaper = this.createWaveshaper(true);
      const launchLp = ctx.createBiquadFilter();
      launchLp.type = 'lowpass';
      launchLp.frequency.setValueAtTime(420, now);
      const launchGain = ctx.createGain();
      launchGain.gain.setValueAtTime(0.48, now);
      launchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      launchOsc.connect(launchShaper);
      launchShaper.connect(launchLp);
      launchLp.connect(launchGain);
      launchGain.connect(out);
      launchOsc.start(now);
      launchOsc.stop(now + 0.25);

      // Alien seeker shriek
      const shriekOsc = ctx.createOscillator();
      shriekOsc.type = 'sawtooth';
      shriekOsc.frequency.setValueAtTime(380 * pitch, now + 0.03);
      shriekOsc.frequency.exponentialRampToValueAtTime(1120 * pitch, now + 0.2);
      shriekOsc.frequency.exponentialRampToValueAtTime(190 * pitch, now + 0.65);
      const shriekBp = ctx.createBiquadFilter();
      shriekBp.type = 'bandpass';
      shriekBp.frequency.setValueAtTime(980 * pitch, now + 0.03);
      shriekBp.Q.value = 3.0;
      const shriekShaper = this.createWaveshaper(true);
      const shriekGain = ctx.createGain();
      shriekGain.gain.setValueAtTime(0.001, now + 0.03);
      shriekGain.gain.linearRampToValueAtTime(0.24, now + 0.09);
      shriekGain.gain.exponentialRampToValueAtTime(0.001, now + 0.66);
      shriekOsc.connect(shriekBp);
      shriekBp.connect(shriekShaper);
      shriekShaper.connect(shriekGain);
      shriekGain.connect(out);
      shriekOsc.start(now + 0.03);
      shriekOsc.stop(now + 0.68);

      // Heavy dark-plasma booster roar
      const roarSrc = this.createNoiseSource(this.whiteNoiseBuffer, now + 0.02, 0.7);
      const roarBp = ctx.createBiquadFilter();
      roarBp.type = 'bandpass';
      roarBp.frequency.setValueAtTime(640 * pitch, now + 0.02);
      roarBp.frequency.exponentialRampToValueAtTime(1850 * pitch, now + 0.16);
      roarBp.frequency.exponentialRampToValueAtTime(250 * pitch, now + 0.7);
      roarBp.Q.value = 1.2;
      const roarGain = ctx.createGain();
      roarGain.gain.setValueAtTime(0.001, now + 0.02);
      roarGain.gain.linearRampToValueAtTime(0.42, now + 0.06);
      roarGain.gain.exponentialRampToValueAtTime(0.001, now + 0.71);
      roarSrc.connect(roarBp);
      roarBp.connect(roarGain);
      roarGain.connect(out);
    }
  }

  /**
   * 战舰殉爆 & Dravok 核心超级连锁大爆炸 (Ship Detonations & Supernova Core Breach)
   */
  public playExplosion(heavy = false) {
    if (!this.enabled || this.paused || !this.ctx || !this.combatBus || !this.whiteNoiseBuffer) return;
    const ctx = this.ctx;
    const out = this.combatBus;
    const now = ctx.currentTime;
    const pitch = 0.92 + Math.random() * 0.16;

    const triggerBlastLayer = (startT: number, intensity: number, dur: number, useHeavyDist: boolean) => {
      // A. Instant shrapnel / shock-crack transient
      const snapSrc = this.createNoiseSource(this.whiteNoiseBuffer!, startT, 0.085);
      const snapHp = ctx.createBiquadFilter();
      snapHp.type = 'highpass';
      snapHp.frequency.setValueAtTime(880 * pitch, startT);
      const snapGain = ctx.createGain();
      snapGain.gain.setValueAtTime(0.55 * intensity, startT);
      snapGain.gain.exponentialRampToValueAtTime(0.001, startT + 0.075);
      snapSrc.connect(snapHp);
      snapHp.connect(snapGain);
      snapGain.connect(out);

      // B. Saturated seismic sub-bass shockwave punch
      const subOsc = ctx.createOscillator();
      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime((useHeavyDist ? 102 : 126) * pitch, startT);
      subOsc.frequency.exponentialRampToValueAtTime(useHeavyDist ? 17 : 23, startT + dur * 0.78);
      const subShaper = this.createWaveshaper(useHeavyDist);
      const subGain = ctx.createGain();
      subGain.gain.setValueAtTime(0.68 * intensity, startT);
      subGain.gain.exponentialRampToValueAtTime(0.001, startT + dur * 0.85);
      subOsc.connect(subShaper);
      subShaper.connect(subGain);
      subGain.connect(out);
      subOsc.start(startT);
      subOsc.stop(startT + dur * 0.88);

      // C. Roaring lowpass-sweeping fireball & hull-breach debris wall
      const fireSrc = this.createNoiseSource(this.whiteNoiseBuffer!, startT, dur + 0.04);
      const fireShaper = this.createWaveshaper(useHeavyDist);
      const fireLp = ctx.createBiquadFilter();
      fireLp.type = 'lowpass';
      fireLp.frequency.setValueAtTime(useHeavyDist ? 4200 : 3100, startT);
      fireLp.frequency.exponentialRampToValueAtTime(useHeavyDist ? 95 : 145, startT + dur);
      fireLp.Q.value = 1.25;
      const fireGain = ctx.createGain();
      fireGain.gain.setValueAtTime(0.001, startT);
      fireGain.gain.linearRampToValueAtTime(0.56 * intensity, startT + 0.015);
      fireGain.gain.exponentialRampToValueAtTime(0.001, startT + dur);
      fireSrc.connect(fireShaper);
      fireShaper.connect(fireLp);
      fireLp.connect(fireGain);
      fireGain.connect(out);

      // D. Metallic hull-shred ring
      const clangOsc = ctx.createOscillator();
      clangOsc.type = 'sawtooth';
      clangOsc.frequency.setValueAtTime(440 * pitch, startT);
      clangOsc.frequency.exponentialRampToValueAtTime(115 * pitch, startT + 0.22);
      const clangBp = ctx.createBiquadFilter();
      clangBp.type = 'bandpass';
      clangBp.frequency.setValueAtTime(720 * pitch, startT);
      clangBp.Q.value = 3.6;
      const clangGain = ctx.createGain();
      clangGain.gain.setValueAtTime(0.22 * intensity, startT);
      clangGain.gain.exponentialRampToValueAtTime(0.001, startT + 0.24);
      clangOsc.connect(clangBp);
      clangBp.connect(clangGain);
      clangGain.connect(out);
      clangOsc.start(startT);
      clangOsc.stop(startT + 0.25);
    };

    if (heavy) {
      // Catastrophic Dravok core supernova: massive primary blast + staggered chain secondary detonations
      triggerBlastLayer(now, 1.15, 2.35, true);
      triggerBlastLayer(now + 0.26, 0.72, 1.35, true);
      triggerBlastLayer(now + 0.62, 0.58, 1.15, false);
    } else {
      // Crisp, punchy warship detonation / warhead impact
      triggerBlastLayer(now, 0.82, 0.96, false);
    }
  }

  private initProceduralSynth() {
    if (this.ctx) return;
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = 0.0001;
    master.connect(ctx.destination);
    this.masterGain = master;

    // Dedicated Ambient Music Sub-Bus (cleanly fadeable independently of engine & combat SFX)
    const ambientBus = ctx.createGain();
    ambientBus.gain.value = this.ambientSuppressed ? 0.0001 : 1.0;
    ambientBus.connect(master);
    this.ambientMusicGain = ambientBus;

    // Dedicated Combat SFX Bus with DynamicsCompressor limiter so overlapping superweapons hit hard without clipping
    const combatCompressor = ctx.createDynamicsCompressor();
    combatCompressor.threshold.value = -14;
    combatCompressor.knee.value = 12;
    combatCompressor.ratio.value = 8;
    combatCompressor.attack.value = 0.003;
    combatCompressor.release.value = 0.14;

    const combatBus = ctx.createGain();
    combatBus.gain.value = 1.25;
    combatBus.connect(combatCompressor);
    combatCompressor.connect(master);
    this.combatBus = combatBus;

    // Pre-bake reusable combat noise & electrical arc crackle buffers ONCE (zero per-shot allocation)
    const whiteLen = Math.floor(ctx.sampleRate * 2.2);
    const whiteBuf = ctx.createBuffer(1, whiteLen, ctx.sampleRate);
    const whiteData = whiteBuf.getChannelData(0);
    for (let i = 0; i < whiteLen; i++) {
      whiteData[i] = Math.random() * 2 - 1;
    }
    this.whiteNoiseBuffer = whiteBuf;

    const crackleLen = Math.floor(ctx.sampleRate * 1.6);
    const crackleBuf = ctx.createBuffer(1, crackleLen, ctx.sampleRate);
    const crackleData = crackleBuf.getChannelData(0);
    for (let i = 0; i < crackleLen; i++) {
      const r = Math.random();
      if (r < 0.045) {
        // High-voltage arc spike
        crackleData[i] = (Math.random() > 0.5 ? 1 : -1) * (0.75 + Math.random() * 0.25);
      } else {
        // Gritty ionized plasma fizz
        crackleData[i] = (Math.random() * 2 - 1) * 0.22;
      }
    }
    this.crackleNoiseBuffer = crackleBuf;

    this.softSaturationCurve = this.createDistortionCurve(3.2);
    this.heavyDistortionCurve = this.createDistortionCurve(9.5);

    // 1. Deep Interstellar Sub-Bass Drone (D1 + A1 fifth)
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.20;
    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 135;
    droneFilter.Q.value = 1.1;

    const droneA = ctx.createOscillator();
    droneA.type = 'sine';
    droneA.frequency.value = 36.71; // D1

    const droneB = ctx.createOscillator();
    droneB.type = 'triangle';
    droneB.frequency.value = 55.08; // A1 slightly detuned

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.065;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 38;
    lfo.connect(lfoDepth);
    lfoDepth.connect(droneFilter.frequency);

    droneA.connect(droneFilter);
    droneB.connect(droneFilter);
    droneFilter.connect(droneGain);
    droneGain.connect(ambientBus);

    droneA.start();
    droneB.start();
    lfo.start();

    // 2. Slow Ethereal D-minor Cosmic Pad (D2, A2, F3 — subdued when custom track loads)
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 320;
    padFilter.Q.value = 0.7;
    const padGain = ctx.createGain();
    padGain.gain.value = 0.14;
    padFilter.connect(padGain);
    padGain.connect(ambientBus);
    this.padFilter = padFilter;
    this.padGain = padGain;

    const padFreqs = [73.42, 110.0, 174.61, 220.4]; // D2, A2, F3, A3
    for (const f of padFreqs) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = 0.22;
      osc.connect(g);
      g.connect(padFilter);
      osc.start();
    }

    // 3. Filtered Cosmic Dust / Hull Mechanical Ambience
    const bufferSize = ctx.sampleRate * 3;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const output = noiseBuffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      output[i] = (b0 + b1 + b2 + white * 0.015) * 0.38;
    }

    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuffer;
    noiseSrc.loop = true;

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.value = 175;
    noiseFilter.Q.value = 0.9;
    this.noiseFilter = noiseFilter;

    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.12;

    noiseSrc.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(ambientBus);
    noiseSrc.start();

    // 4. Dynamic Sub-Ship Engine Propulsion Hum (connected directly to master, unaffected by BGM fade)
    const engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 52;

    const engineSubOsc = ctx.createOscillator();
    engineSubOsc.type = 'sine';
    engineSubOsc.frequency.value = 26;

    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 145;
    engineFilter.Q.value = 1.9;

    const engineGain = ctx.createGain();
    engineGain.gain.value = 0.09;

    engineOsc.connect(engineFilter);
    engineSubOsc.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(master);

    engineOsc.start();
    engineSubOsc.start();

    this.engineOsc = engineOsc;
    this.engineSubOsc = engineSubOsc;
    this.engineFilter = engineFilter;
    this.engineGain = engineGain;
  }

  /**
   * Probes `/audio/ark-theme.mp3` (and `.m4a` / `.mp4` / `.wav`) cleanly when sound is enabled.
   * Silently falls back to procedural cosmic soundscape if not provided yet.
   */
  private async tryLoadOptionalTheme() {
    const candidates = [
      '/audio/ark-theme.mp3',
      '/audio/ark-theme.m4a',
      '/audio/ark-theme.mp4',
      '/audio/ark-theme.wav',
    ];

    for (const url of candidates) {
      try {
        const res = await fetch(url, { method: 'HEAD' });
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (!res.ok || (!contentType.includes('audio') && !contentType.includes('video'))) {
          continue;
        }
        if (!this.enabled || this.ambientSuppressed) return;

        const audio = new Audio(url);
        audio.preload = 'metadata';
        audio.volume = this.trackBaseVolume;
        this.bgmAudio = audio;

        // Gently lower procedural harmonic pad so the user's orchestral score takes center stage
        if (this.padGain && this.ctx) {
          this.padGain.gain.setTargetAtTime(0.025, this.ctx.currentTime, 0.8);
        }

        if (!this.paused && this.enabled && !this.ambientSuppressed) {
          audio.currentTime = this.trackTrimStart;
          audio.play().catch(() => {});
          this.startTrimMonitor();
        }
        return;
      } catch {
        // Try next candidate
      }
    }
  }

  /**
   * Smoothly trims loop end at 2:55 (175s) with a 4-second fade-out & seamless restart at 0:00.
   */
  private startTrimMonitor() {
    if (this.bgmLoopTimer !== null) {
      window.clearInterval(this.bgmLoopTimer);
    }
    this.bgmLoopTimer = window.setInterval(() => {
      if (!this.bgmAudio || !this.enabled || this.paused || this.ambientSuppressed) return;
      const dur = this.bgmAudio.duration;
      const effectiveEnd = Number.isFinite(dur) && dur > 10 ? Math.min(dur - 0.5, this.trackTrimEnd) : this.trackTrimEnd;
      const fadeZone = 4.0;
      const t = this.bgmAudio.currentTime;

      if (t >= effectiveEnd) {
        this.bgmAudio.currentTime = this.trackTrimStart;
        this.bgmAudio.volume = 0.02;
        this.bgmAudio.play().catch(() => {});
      } else if (t > effectiveEnd - fadeZone) {
        const remain = Math.max(0, (effectiveEnd - t) / fadeZone);
        this.bgmAudio.volume = this.trackBaseVolume * remain;
      } else if (t < this.trackTrimStart + 2.5) {
        const intro = Math.min(1, (t - this.trackTrimStart) / 2.5);
        this.bgmAudio.volume = this.trackBaseVolume * Math.max(0.08, intro);
      } else {
        this.bgmAudio.volume = this.trackBaseVolume;
      }
    }, 150);
  }

  private suspendAll() {
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.masterGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.15);
    }
    if (this.bgmAudio) {
      this.bgmAudio.pause();
    }
    if (this.armadaAudio) {
      this.armadaAudio.pause();
    }
  }

  public dispose() {
    this.enabled = false;
    if (this.bgmLoopTimer !== null) {
      window.clearInterval(this.bgmLoopTimer);
      this.bgmLoopTimer = null;
    }
    if (this.bgmFadeTimer !== null) {
      window.clearInterval(this.bgmFadeTimer);
      this.bgmFadeTimer = null;
    }
    if (this.armadaFadeTimer !== null) {
      window.clearInterval(this.armadaFadeTimer);
      this.armadaFadeTimer = null;
    }
    if (this.armadaMonitorTimer !== null) {
      window.clearInterval(this.armadaMonitorTimer);
      this.armadaMonitorTimer = null;
    }
    if (this.bgmAudio) {
      this.bgmAudio.pause();
      this.bgmAudio.src = '';
      this.bgmAudio = null;
    }
    if (this.armadaAudio) {
      this.armadaAudio.pause();
      this.armadaAudio.src = '';
      this.armadaAudio = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
