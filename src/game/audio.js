/**
 * Lightweight Web Audio synthesizer for GTA: Kuchinda — Shri Annapurna Edition.
 * Zero external audio assets / zero 404s — unlocks safely on first user gesture.
 */
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.radioGain = null;
    this.engineOsc = null;
    this.engineGain = null;
    this.engineFilter = null;
    this.sirenOsc = null;
    this.sirenGain = null;
    this.radioMode = 'mute';
    this.radioTimer = null;
    this.radioStep = 0;
    this.muted = false;
    this.unlocked = false;
    this._lastScreech = 0;
    this._lastCrash = 0;
    this._lastImpact = 0;
    this._screechBuffer = null;
    this._crunchBuffer = null;
  }

  unlock() {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.28;
    this.master.connect(this.ctx.destination);

    this.radioGain = this.ctx.createGain();
    this.radioGain.gain.value = 0.22;
    this.radioGain.connect(this.master);

    this.engineOsc = this.ctx.createOscillator();
    this.engineGain = this.ctx.createGain();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 60;
    this.engineGain.gain.value = 0;
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 280;
    this.engineOsc.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.engineOsc.start();

    this.sirenOsc = this.ctx.createOscillator();
    this.sirenGain = this.ctx.createGain();
    this.sirenOsc.type = 'triangle';
    this.sirenOsc.frequency.value = 620;
    this.sirenGain.gain.value = 0;
    this.sirenOsc.connect(this.sirenGain);
    this.sirenGain.connect(this.master);
    this.sirenOsc.start();

    // Pre-generate one reusable brake-screech noise buffer (zero allocation during braking!)
    const screechLen = Math.floor(this.ctx.sampleRate * 0.16);
    const screechBuf = this.ctx.createBuffer(1, screechLen, this.ctx.sampleRate);
    const screechData = screechBuf.getChannelData(0);
    for (let i = 0; i < screechLen; i += 1) {
      screechData[i] = (Math.random() * 2 - 1) * (1 - i / screechLen);
    }
    this._screechBuffer = screechBuf;

    // Pre-generate reusable metallic crunch buffer for vehicle/heavy collisions (zero runtime allocation!)
    const crunchLen = Math.floor(this.ctx.sampleRate * 0.28);
    const crunchBuf = this.ctx.createBuffer(1, crunchLen, this.ctx.sampleRate);
    const crunchData = crunchBuf.getChannelData(0);
    for (let i = 0; i < crunchLen; i += 1) {
      const env = Math.pow(1 - i / crunchLen, 1.35);
      const rattle = Math.sin(i * 0.11) * 0.35 + (Math.random() * 2 - 1) * 0.85;
      crunchData[i] = rattle * env;
    }
    this._crunchBuffer = crunchBuf;

    this.unlocked = true;
    this.setRadioMode(this.radioMode);
  }

  setMuted(flag) {
    this.muted = Boolean(flag);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.28, this.ctx.currentTime, 0.04);
    }
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  updateEngine(inVehicle, speedRatio, category = 'car', isEv = false) {
    if (!this.ctx || !this.engineGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (!inVehicle || category === 'cycle' || this.muted) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }
    const clamped = Math.min(1.35, Math.max(0, Math.abs(speedRatio)));
    if (isEv) {
      this.engineOsc.type = 'sine';
      this.engineFilter.frequency.setTargetAtTime(900 + clamped * 600, now, 0.08);
      this.engineOsc.frequency.setTargetAtTime(140 + clamped * 220, now, 0.06);
      this.engineGain.gain.setTargetAtTime(0.015 + clamped * 0.04, now, 0.08);
    } else if (category === 'heavy') {
      this.engineOsc.type = 'sawtooth';
      this.engineFilter.frequency.setTargetAtTime(210, now, 0.08);
      this.engineOsc.frequency.setTargetAtTime(42 + clamped * 62, now, 0.06);
      this.engineGain.gain.setTargetAtTime(0.06 + clamped * 0.1, now, 0.08);
    } else if (category === 'bike' || category === 'scooter') {
      this.engineOsc.type = 'sawtooth';
      this.engineFilter.frequency.setTargetAtTime(520, now, 0.08);
      this.engineOsc.frequency.setTargetAtTime(84 + clamped * 165, now, 0.05);
      this.engineGain.gain.setTargetAtTime(0.035 + clamped * 0.065, now, 0.06);
    } else {
      this.engineOsc.type = 'sawtooth';
      this.engineFilter.frequency.setTargetAtTime(300, now, 0.08);
      this.engineOsc.frequency.setTargetAtTime(56 + clamped * 108, now, 0.06);
      this.engineGain.gain.setTargetAtTime(0.045 + clamped * 0.085, now, 0.08);
    }
  }

  updateSiren(active, time, mode = 'police') {
    if (!this.ctx || !this.sirenGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (!active || this.muted) {
      this.sirenGain.gain.setTargetAtTime(0, now, 0.1);
      return;
    }
    let freq = 640;
    if (mode === 'ambulance') {
      freq = Math.floor(time * 2.2) % 2 === 0 ? 780 : 590;
    } else if (mode === 'fire') {
      freq = 440 + Math.sin(time * 2.6) * 210;
    } else {
      freq = 620 + Math.sin(time * 5.8) * 240;
    }
    this.sirenOsc.frequency.setTargetAtTime(freq, now, 0.04);
    this.sirenGain.gain.setTargetAtTime(0.085, now, 0.06);
  }

  playBrakeScreech() {
    if (!this.ctx || this.muted || this.ctx.state !== 'running' || !this._screechBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this._lastScreech < 0.55) return;
    this._lastScreech = now;
    const src = this.ctx.createBufferSource();
    src.buffer = this._screechBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1650, now);
    bp.Q.value = 6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.master);
    src.onended = () => {
      src.disconnect();
      bp.disconnect();
      g.disconnect();
    };
    src.start(now);
    src.stop(now + 0.17);
  }

  playHorn(baseFreq = 360) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc1.type = baseFreq > 900 ? 'sine' : 'sawtooth';
    osc2.type = baseFreq > 900 ? 'triangle' : 'square';
    osc1.frequency.setValueAtTime(baseFreq, now);
    osc2.frequency.setValueAtTime(baseFreq * (baseFreq > 900 ? 1.5 : 1.25), now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.02);
    gain.gain.setValueAtTime(0.16, now + 0.22);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = baseFreq > 900 ? 3600 : 1200;
    osc1.connect(lp);
    osc2.connect(lp);
    lp.connect(gain);
    gain.connect(this.master);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.36);
    osc2.stop(now + 0.36);
  }

  playImpact(speedMs = 8, category = 'car', vehicleId = '') {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    // Throttled ~200ms cooldown prevents audio spam & lag during scrapes/pileups
    if (now - this._lastImpact < 0.2) return;
    this._lastImpact = now;

    const intensity = Math.min(1.0, Math.max(0.28, speedMs / 16));
    const isFire = vehicleId === 'fire_truck';
    const isHeavy = category === 'heavy' || isFire;
    const isTwoWheeler = category === 'bike' || category === 'scooter' || category === 'cycle';

    // 1. Sub-bass body slam / thud (deeper & heavier for bus/truck/fire truck!)
    const slam = this.ctx.createOscillator();
    const slamG = this.ctx.createGain();
    slam.type = isHeavy ? 'triangle' : 'sawtooth';
    const startHz = isHeavy ? 96 : isTwoWheeler ? 165 : 132;
    const endHz = isHeavy ? 26 : isTwoWheeler ? 58 : 38;
    const slamDur = isHeavy ? 0.34 : isTwoWheeler ? 0.16 : 0.24;
    slam.frequency.setValueAtTime(startHz, now);
    slam.frequency.exponentialRampToValueAtTime(endHz, now + slamDur);
    slamG.gain.setValueAtTime((isHeavy ? 0.42 : isTwoWheeler ? 0.18 : 0.28) * intensity, now);
    slamG.gain.exponentialRampToValueAtTime(0.001, now + slamDur + 0.02);
    slam.connect(slamG);
    slamG.connect(this.master);
    slam.onended = () => {
      slam.disconnect();
      slamG.disconnect();
    };
    slam.start(now);
    slam.stop(now + slamDur + 0.03);

    // 2. Metallic crunch / rattle burst using pre-allocated buffer
    if (this._crunchBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this._crunchBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(isHeavy ? 620 : isTwoWheeler ? 1480 : 980, now);
      bp.Q.value = isHeavy ? 2.2 : 3.4;
      const cg = this.ctx.createGain();
      cg.gain.setValueAtTime((isHeavy ? 0.3 : isTwoWheeler ? 0.14 : 0.22) * intensity, now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + (isHeavy ? 0.28 : 0.2));
      src.connect(bp);
      bp.connect(cg);
      cg.connect(this.master);
      src.onended = () => {
        src.disconnect();
        bp.disconnect();
        cg.disconnect();
      };
      src.start(now);
      src.stop(now + 0.29);
    }

    // 3. Fire truck brief air-horn / siren chirp on hard impact!
    if (isFire && intensity > 0.45) {
      const h1 = this.ctx.createOscillator();
      const hg = this.ctx.createGain();
      h1.type = 'sawtooth';
      h1.frequency.setValueAtTime(420, now + 0.05);
      h1.frequency.exponentialRampToValueAtTime(340, now + 0.26);
      hg.gain.setValueAtTime(0.001, now + 0.05);
      hg.gain.linearRampToValueAtTime(0.16 * intensity, now + 0.08);
      hg.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      h1.connect(hg);
      hg.connect(this.master);
      h1.onended = () => {
        h1.disconnect();
        hg.disconnect();
      };
      h1.start(now + 0.05);
      h1.stop(now + 0.29);
    }
  }

  playCrash() {
    this.playImpact(10, 'car', '');
  }

  playDeliveryChime() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.08;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.2, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  playCash() {
    this.playDeliveryChime();
  }

  setRadioMode(mode) {
    this.radioMode = mode;
    if (this.radioTimer) {
      clearInterval(this.radioTimer);
      this.radioTimer = null;
    }
    if (!this.ctx || mode === 'mute') return;

    const scale =
      mode === 'chill'
        ? [261.63, 293.66, 329.63, 392.0, 440.0, 392.0, 329.63, 293.66]
        : [329.63, 392.0, 440.0, 523.25, 587.33, 523.25, 440.0, 392.0];
    const bass =
      mode === 'chill'
        ? [130.81, 130.81, 110.0, 110.0]
        : [130.81, 146.83, 164.81, 196.0];
    const tempoMs = mode === 'chill' ? 420 : 210;

    this.radioTimer = setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
      const now = this.ctx.currentTime;
      const note = scale[this.radioStep % scale.length];
      const lead = this.ctx.createOscillator();
      const lg = this.ctx.createGain();
      lead.type = mode === 'chill' ? 'sine' : 'triangle';
      lead.frequency.setValueAtTime(note, now);
      lg.gain.setValueAtTime(0.001, now);
      lg.gain.linearRampToValueAtTime(mode === 'chill' ? 0.14 : 0.18, now + 0.02);
      lg.gain.exponentialRampToValueAtTime(0.001, now + tempoMs / 1100);
      lead.connect(lg);
      lg.connect(this.radioGain);
      lead.start(now);
      lead.stop(now + tempoMs / 1000);

      if (this.radioStep % 2 === 0) {
        const b = this.ctx.createOscillator();
        const bg = this.ctx.createGain();
        b.type = 'sine';
        b.frequency.setValueAtTime(bass[(this.radioStep >> 1) % bass.length], now);
        bg.gain.setValueAtTime(0.14, now);
        bg.gain.exponentialRampToValueAtTime(0.001, now + (tempoMs * 1.9) / 1000);
        b.connect(bg);
        bg.connect(this.radioGain);
        b.start(now);
        b.stop(now + (tempoMs * 1.95) / 1000);
      }
      this.radioStep += 1;
    }, tempoMs);
  }

  dispose() {
    if (this.radioTimer) {
      clearInterval(this.radioTimer);
      this.radioTimer = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
