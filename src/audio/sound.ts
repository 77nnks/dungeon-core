import type { GameEvent } from '../game/simulation';
import type { Settings } from '../game/storage';

type Sound = 'ui' | 'mine' | 'build' | 'summon' | 'hit' | 'bolt' | 'magic' | 'heal' | 'fall' | 'warning' | 'clear' | 'lost';

export class Soundscape {
  private context: AudioContext | undefined;
  private main: GainNode | undefined;
  private ambience: GainNode | undefined;
  private visible = !document.hidden;
  private noise: AudioBuffer | undefined;
  private recent = new Map<Sound, number>();

  constructor(private settings: Settings) {}

  unlock() {
    if (!this.context) {
      if (typeof AudioContext === 'undefined') return;
      try {
        const context = new AudioContext();
        const main = context.createGain();
        main.gain.value = this.settings.muted ? 0 : this.settings.volume * 0.56;
        main.connect(context.destination);
        const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * 0.42), context.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
        this.context = context;
        this.main = main;
        this.noise = buffer;
      } catch {
        return;
      }
    }
    this.syncAmbience();
    if (this.context.state === 'suspended') void this.context.resume().catch(() => undefined);
  }

  apply(settings: Settings) {
    this.settings = settings;
    if (this.context && this.main) {
      this.main.gain.setTargetAtTime(settings.muted ? 0 : settings.volume * 0.56, this.context.currentTime, 0.025);
    }
    this.syncAmbience();
  }

  setVisible(visible: boolean) {
    this.visible = visible;
    this.syncAmbience();
  }

  handle(event: GameEvent) {
    switch (event.type) {
      case 'mine': this.play('mine'); break;
      case 'build':
      case 'upgrade': this.play('build'); break;
      case 'summon': this.play('summon'); break;
      case 'hit': this.play(event.amount < 0 ? 'heal' : event.style === 'bolt' ? 'bolt' : 'hit'); break;
      case 'area': this.play('magic'); break;
      case 'fall': this.play('fall'); break;
      case 'wave-start': this.play('warning'); break;
      case 'wave-clear': this.play('clear'); break;
      case 'boon': this.play('summon'); break;
      case 'endless': this.play('warning'); break;
      case 'result': if (!event.victory) this.play('lost'); break;
      case 'guard': this.play('ui'); break;
    }
  }

  play(sound: Sound) {
    const now = this.context?.currentTime;
    if (now === undefined || this.settings.muted || this.settings.volume === 0) return;
    const last = this.recent.get(sound) ?? -1;
    if (now - last < (sound === 'heal' ? 0.4 : sound === 'hit' || sound === 'bolt' || sound === 'fall' ? 0.125 : 0.055)) return;
    this.recent.set(sound, now);

    switch (sound) {
      case 'ui':
        this.tone(480, 370, 0.075, 0.11, 'sine');
        break;
      case 'mine':
        this.grit(0.21, 480, 0.38);
        this.tone(85, 38, 0.23, 0.30, 'triangle');
        this.tone(182, 112, 0.15, 0.13, 'triangle', 0.018);
        break;
      case 'build':
        this.grit(0.12, 300, 0.16);
        this.tone(135, 73, 0.18, 0.20, 'triangle');
        this.chime([260, 390, 587], 0.034, 0.24, 0.104);
        break;
      case 'summon':
        this.tone(102, 208, 0.45, 0.23, 'triangle');
        this.chime([196, 294, 392, 622], 0.056, 0.31, 0.093);
        break;
      case 'hit':
        this.grit(0.095, 760, 0.205);
        this.tone(149, 69, 0.11, 0.17, 'triangle');
        break;
      case 'bolt':
        this.tone(585, 173, 0.19, 0.142, 'sine');
        break;
      case 'magic':
        this.grit(0.28, 790, 0.33);
        this.tone(89, 41, 0.43, 0.26, 'triangle');
        this.tone(365, 540, 0.37, 0.10, 'sine', 0.03);
        break;
      case 'heal':
        this.tone(320, 480, 0.17, 0.06, 'sine');
        break;
      case 'fall':
        this.tone(740, 435, 0.17, 0.09, 'sine');
        break;
      case 'warning':
        this.tone(115, 70, 0.76, 0.26, 'triangle');
        this.tone(167, 101, 0.64, 0.17, 'triangle', 0.24);
        this.grit(0.31, 176, 0.2);
        break;
      case 'clear':
        this.chime([196, 293, 392, 494, 587], 0.078, 0.58, 0.18);
        break;
      case 'lost':
        this.chime([196, 165, 110, 82], 0.15, 0.68, 0.17);
        break;
    }
  }

  async dispose() {
    if (this.context && this.context.state !== 'closed') await this.context.close().catch(() => undefined);
  }

  private syncAmbience() {
    const context = this.context;
    if (!context || !this.main) return;
    if (!this.ambience && this.settings.ambience) {
      const level = context.createGain();
      level.gain.value = 0;
      const filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 180;
      const pulse = context.createGain();
      pulse.gain.value = 0.63;
      filter.connect(pulse).connect(level).connect(this.main);
      for (const hz of [42, 62.8, 84.2]) {
        const tone = context.createOscillator();
        tone.type = hz === 62.8 ? 'triangle' : 'sine';
        tone.frequency.value = hz;
        tone.connect(filter);
        tone.start();
      }
      const modulation = context.createOscillator();
      modulation.frequency.value = 0.17;
      const variation = context.createGain();
      variation.gain.value = 0.19;
      modulation.connect(variation).connect(pulse.gain);
      modulation.start();
      this.ambience = level;
    }
    this.ambience?.gain.setTargetAtTime(this.settings.ambience && this.visible ? 0.07 : 0, context.currentTime, 0.28);
  }

  private chime(pitches: number[], interval: number, life: number, gain: number) {
    pitches.forEach((pitch, i) => this.tone(pitch, pitch * 0.982, life, gain, i === 0 ? 'triangle' : 'sine', i * interval));
  }

  private tone(from: number, to: number, time: number, amplitude: number, type: OscillatorType, delay = 0) {
    const context = this.context!;
    const start = context.currentTime + delay;
    const oscillator = context.createOscillator();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, start);
    oscillator.frequency.exponentialRampToValueAtTime(to, start + time);
    oscillator.connect(this.envelope(start, time, amplitude));
    oscillator.start(start);
    oscillator.stop(start + time + 0.01);
  }

  private grit(time: number, frequency: number, amplitude: number) {
    const context = this.context!;
    const start = context.currentTime;
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(frequency * 3.1, start);
    filter.frequency.exponentialRampToValueAtTime(frequency, start + time);
    const source = context.createBufferSource();
    source.buffer = this.noise!;
    source.connect(filter);
    filter.connect(this.envelope(start, time, amplitude));
    source.start(start);
    source.stop(start + time);
  }

  private envelope(start: number, time: number, amplitude: number) {
    const gain = this.context!.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(amplitude, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + time);
    gain.connect(this.main!);
    return gain;
  }
}
