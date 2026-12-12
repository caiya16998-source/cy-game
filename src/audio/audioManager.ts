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
export class SpaceAudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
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

      if (!this.bgmChecked) {
        this.bgmChecked = true;
        this.tryLoadOptionalTheme();
      } else if (this.bgmAudio && !this.paused) {
        this.bgmAudio.play().catch(() => {});
        this.startTrimMonitor();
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

    if (!this.bgmChecked) {
      this.bgmChecked = true;
      this.tryLoadOptionalTheme();
    } else if (this.bgmAudio && !this.paused && this.bgmAudio.paused) {
      this.bgmAudio.play().catch(() => {});
      this.startTrimMonitor();
    }
  }

  public setMode(mode: GameMode) {
    const prev = this.currentMode;
    this.currentMode = mode;

    // When beginning the grand Cinematic Auto-Cruise from Menu, align custom track to 0:00
    // so the 0:27 orchestral swell hits during nebula/planet entry and 1:22 climax hits near Mothership
    if (mode === 'cruise' && prev !== 'cruise' && this.bgmAudio && this.enabled && !this.paused) {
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
    if (this.bgmAudio) {
      if (paused) {
        this.bgmAudio.pause();
      } else {
        this.bgmAudio.play().catch(() => {});
      }
    }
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

    // Subtle procedural cosmic string-pad swell when no custom MP3 is playing
    if (this.padGain && this.padFilter && !this.bgmAudio) {
      const prox = Math.min(1, Math.max(0, mothershipProximity));
      const targetPadGain = this.currentMode === 'menu' ? 0.13 : 0.16 + prox * 0.11;
      const targetPadCutoff = this.currentMode === 'menu' ? 280 : 340 + prox * 260;
      this.padGain.gain.setTargetAtTime(targetPadGain, now, 0.6);
      this.padFilter.frequency.setTargetAtTime(targetPadCutoff, now, 0.6);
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
    droneGain.connect(master);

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
    padGain.connect(master);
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
    noiseGain.connect(master);
    noiseSrc.start();

    // 4. Dynamic Sub-Ship Engine Propulsion Hum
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
        if (!this.enabled) return;

        const audio = new Audio(url);
        audio.preload = 'auto';
        audio.volume = this.trackBaseVolume;
        this.bgmAudio = audio;

        // Gently lower procedural harmonic pad so the user's orchestral score takes center stage
        if (this.padGain && this.ctx) {
          this.padGain.gain.setTargetAtTime(0.025, this.ctx.currentTime, 0.8);
        }

        if (!this.paused && this.enabled) {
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
      if (!this.bgmAudio || !this.enabled || this.paused) return;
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
  }

  public dispose() {
    this.enabled = false;
    if (this.bgmLoopTimer !== null) {
      window.clearInterval(this.bgmLoopTimer);
      this.bgmLoopTimer = null;
    }
    if (this.bgmAudio) {
      this.bgmAudio.pause();
      this.bgmAudio.src = '';
      this.bgmAudio = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
