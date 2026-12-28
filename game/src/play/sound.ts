/** All sound is made here, from noise and tones. There are no recordings, so there is nothing to license. */
import { clamp, luck } from '../sim/core';

export interface Scene { traffic: number; crowd: number; rain: number; park: number; hour: number; indoors: string; tunnel: boolean; train: number; bus: number; car: number; /** Jet engines: 1 in the cabin, less the further away a plane is. */ jet: number; speed: number; roof: boolean; night: number }

export class Sound {
  volume = { all: 0.7, city: 0.8, voices: 0.8, music: 0.4 };
  captions: (text: string) => void = () => {};
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private readonly beds = new Map<string, { gain: GainNode; filter: BiquadFilterNode; osc?: OscillatorNode }>();
  private next = 0;
  private musicAt = 0;
  private song = -1;
  private bar = 0;

  /** Browsers allow sound only after a click or a key. */
  start(): void {
    if (this.ctx) return void this.ctx.resume();
    try {
      this.ctx = new AudioContext();
    } catch {
      return;
    }
    const c = this.ctx;
    this.master = c.createGain();
    const limit = c.createDynamicsCompressor();
    this.master.connect(limit).connect(c.destination);
    const noise = (brown: boolean) => {
      const b = c.createBuffer(1, c.sampleRate * 3, c.sampleRate);
      const d = b.getChannelData(0);
      let last = 0;
      for (let i = 0; i < d.length; i++) {
        const w = Math.random() * 2 - 1;
        last = brown ? (last + 0.02 * w) / 1.02 : w;
        d[i] = brown ? last * 3.5 : w * 0.6;
      }
      return b;
    };
    const [brown, white] = [noise(true), noise(false)];
    const bed = (name: string, buffer: AudioBuffer | null, type: BiquadFilterType, freq: number, q = 0.7, wave: OscillatorType = 'sawtooth') => {
      const gain = c.createGain();
      gain.gain.value = 0;
      const filter = c.createBiquadFilter();
      [filter.type, filter.frequency.value, filter.Q.value] = [type, freq, q];
      let osc: OscillatorNode | undefined;
      if (buffer) {
        const s = c.createBufferSource();
        s.buffer = buffer;
        s.loop = true;
        s.connect(filter);
        s.start(0, Math.random() * 2);
      } else {
        osc = c.createOscillator();
        osc.type = wave;
        osc.connect(filter);
        osc.start();
      }
      filter.connect(gain).connect(this.master);
      this.beds.set(name, { gain, filter, osc });
    };
    bed('traffic', brown, 'lowpass', 420);
    bed('rain', white, 'bandpass', 2600, 0.35);
    bed('drum', brown, 'bandpass', 900, 0.8);
    bed('crowd', white, 'bandpass', 520, 1.6);
    bed('air', brown, 'lowpass', 240);
    bed('wind', brown, 'bandpass', 480, 0.5);
    bed('insects', white, 'bandpass', 5200, 14);
    bed('motor', null, 'lowpass', 900, 0.7, 'sawtooth');
    bed('motor2', null, 'lowpass', 700, 0.7, 'triangle');
    bed('engine', null, 'lowpass', 320, 0.8, 'sawtooth');
    bed('jet', brown, 'lowpass', 520, 0.6);
    bed('whine', null, 'bandpass', 1400, 6, 'sawtooth');
  }
  private set(name: string, v: number, freq?: number, cut?: number): void {
    const b = this.beds.get(name);
    if (!b) return;
    const t = this.ctx!.currentTime;
    b.gain.gain.setTargetAtTime(v * this.volume.city, t, 0.25);
    if (freq && b.osc) b.osc.frequency.setTargetAtTime(freq, t, 0.08);
    if (cut) b.filter.frequency.setTargetAtTime(cut, t, 0.2);
  }

  update(s: Scene, t: number): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.master.gain.setTargetAtTime(this.volume.all, this.ctx.currentTime, 0.1);
    const inside = s.indoors || s.tunnel || s.train > 0 || s.bus > 0 || s.car > 0;
    const muffle = s.indoors ? 0.12 : s.tunnel ? 0 : s.train || s.bus ? 0.3 : 1;
    this.set('traffic', (0.05 + s.traffic * 0.4) * muffle, undefined, inside ? 180 : 460);
    this.set('rain', s.rain * 0.24 * (inside ? 0.25 : 1), undefined, inside ? 900 : 2800);
    this.set('drum', s.rain * (s.roof || s.bus || s.car ? 0.35 : 0) * (s.tunnel ? 0 : 1));
    this.set('crowd', clamp(s.crowd, 0, 1) * (s.indoors ? 0.11 : 0.05));
    this.set('air', s.indoors || s.train || s.bus ? 0.16 : 0.02);
    this.set('insects', !inside && s.rain < 0.1 ? s.park * (s.night > 0.5 ? 0.05 : s.hour > 9 ? 0.028 : 0.01) : 0, undefined, s.night > 0.5 ? 4300 : 5600);
    const v = s.speed;
    this.set('motor', s.train ? 0.018 + Math.min(0.03, v * 0.002) : 0, 60 + ((v * 34) % 320) + v * 9, 300 + v * 40);
    this.set('motor2', s.train ? 0.05 : 0, 48 + v * 5.2);
    this.set('wind', (s.train ? 0.02 + v * (s.tunnel ? 0.02 : 0.007) : 0) + (s.car || s.bus ? v * 0.006 : 0), undefined, 320 + v * 22);
    this.set('engine', s.bus ? 0.07 + v * 0.002 : s.car ? 0.05 + v * 0.0015 : 0, s.bus ? 34 + ((v * 8) % 46) : 48 + ((v * 11) % 90), 220 + v * 14);
    this.set('jet', s.jet * (0.12 + Math.min(0.3, v * 0.0035)), undefined, 300 + Math.min(900, v * 9));
    this.set('whine', s.jet * (v < 45 ? 0.012 : 0.006), 700 + Math.min(1500, v * 26), 900 + Math.min(1600, v * 24));
    if (t < this.next) return;
    this.next = t + 0.35 + Math.random() * 0.9;
    const k = Math.random();
    if (!inside && s.rain < 0.2) {
      if (s.hour > 5.6 && s.hour < 19 && k < 0.16 + s.park * 0.35) this.chirp(1900 + Math.random() * 1700, 2 + Math.floor(Math.random() * 4), 0.02 + s.park * 0.02);
      if ((s.hour < 7.5 && s.hour > 5) || (s.hour > 18 && s.hour < 19.5)) if (k > 0.965) this.koel();
    }
    if (s.train && v > 4 && k < 0.8) for (const d of [0, 0.09]) this.thump(90, 0.05, d);
    if (/hawker|kopitiam|food/.test(s.indoors) && k < 0.5) this.ping(1500 + Math.random() * 1800, 0.05, 0.012);
    if (this.volume.music > 0 && this.song >= 0) this.music();
  }

  private tone(f: number, at: number, long: number, v: number, type: OscillatorType = 'sine', to = f): void {
    if (!this.ctx) return;
    const c = this.ctx;
    const [o, g] = [c.createOscillator(), c.createGain()];
    o.type = type;
    const t = c.currentTime + at;
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + long);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + Math.min(0.015, long / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, t + long);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + long + 0.05);
  }
  private chirp(f: number, n: number, v: number): void {
    for (let i = 0; i < n; i++) this.tone(f * (1 + Math.random() * 0.15), i * 0.11, 0.08, v, 'sine', f * (0.8 + Math.random() * 0.6));
  }
  /** The rising call of the koel at dawn. */
  private koel(): void {
    for (let i = 0; i < 5; i++) {
      this.tone(620 + i * 45, i * 0.75, 0.22, 0.03, 'sine', 700 + i * 50);
      this.tone(820 + i * 55, i * 0.75 + 0.24, 0.3, 0.035, 'sine', 1150 + i * 60);
    }
  }
  private thump(f: number, v: number, at = 0): void {
    this.tone(f, at, 0.09, v, 'triangle', 40);
  }
  private ping(f: number, long: number, v: number): void {
    this.tone(f, 0, long, v, 'triangle', f * 0.9);
  }
  step(hard: boolean): void {
    this.tone(hard ? 170 : 120, 0, 0.05, 0.03, 'triangle', 60);
  }
  play(name: 'tap' | 'deny' | 'doors' | 'close' | 'bell' | 'horn' | 'coin' | 'ring' | 'message' | 'thunder' | 'shutter' | 'good' | 'bad' | 'click' | 'engine' | 'crash'): void {
    const T = (f: number, at: number, l: number, v = 0.08, w: OscillatorType = 'sine', to?: number) => this.tone(f, at, l, v, w, to);
    switch (name) {
      case 'tap': T(1320, 0, 0.09); T(1760, 0.09, 0.14); break;
      case 'deny': T(330, 0, 0.16, 0.08, 'square'); T(262, 0.18, 0.28, 0.08, 'square'); break;
      case 'doors': T(784, 0, 0.3, 0.07); T(988, 0.22, 0.3, 0.07); T(1175, 0.44, 0.5, 0.07); break;
      case 'close': for (let i = 0; i < 5; i++) T(1046, i * 0.22, 0.12, 0.05, 'triangle'); break;
      case 'bell': T(2093, 0, 0.7, 0.07, 'triangle'); break;
      case 'horn': T(392, 0, 0.45, 0.09, 'sawtooth'); T(494, 0, 0.45, 0.07, 'sawtooth'); break;
      case 'coin': T(1568, 0, 0.08); T(2093, 0.07, 0.25); break;
      case 'ring': for (let i = 0; i < 6; i++) T([659, 784, 988][i % 3], i * 0.16, 0.16, 0.06, 'triangle'); break;
      case 'message': T(880, 0, 0.1, 0.05); T(1318, 0.1, 0.2, 0.05); break;
      case 'thunder': T(70, 0, 2.4, 0.4, 'sawtooth', 24); T(46, 0.25, 3, 0.35, 'square', 22); break;
      case 'shutter': T(1400, 0, 0.03, 0.08, 'square'); T(900, 0.06, 0.04, 0.06, 'square'); break;
      case 'good': T(523, 0, 0.14); T(659, 0.12, 0.14); T(784, 0.24, 0.3); break;
      case 'bad': T(294, 0, 0.3, 0.07, 'triangle', 220); break;
      case 'click': T(900, 0, 0.03, 0.03, 'triangle'); break;
      case 'engine': T(60, 0, 0.7, 0.1, 'sawtooth', 130); break;
      case 'crash': T(180, 0, 0.35, 0.25, 'square', 40); T(90, 0, 0.5, 0.25, 'sawtooth', 30); break;
    }
  }
  /** Spoken by the voices built into the browser, where it has them; always shown as text too. */
  say(lines: [string, string][], caption: string): void {
    this.captions(caption);
    if (this.volume.voices <= 0 || this.volume.all <= 0 || !('speechSynthesis' in globalThis)) return;
    const voices = speechSynthesis.getVoices();
    speechSynthesis.cancel();
    for (const [lang, text] of lines) {
      const v = voices.find((v) => v.lang.replace('_', '-').startsWith(lang)) ?? voices.find((v) => v.lang.startsWith(lang.slice(0, 2)));
      if (!v) continue;
      const u = new SpeechSynthesisUtterance(text);
      [u.voice, u.lang, u.volume, u.rate] = [v, v.lang, this.volume.voices * this.volume.all, 0.95];
      speechSynthesis.speak(u);
    }
  }
  /** Simple tunes for the music app, made up as they go. */
  get playing(): number {
    return this.song;
  }
  tune(n: number): void {
    this.song = n;
    this.bar = 0;
    this.musicAt = this.ctx?.currentTime ?? 0;
  }
  private music(): void {
    const c = this.ctx!;
    const scale = [[0, 2, 4, 7, 9], [0, 3, 5, 7, 10], [0, 2, 5, 7, 9], [0, 2, 3, 7, 8]][this.song % 4];
    const root = [262, 220, 294, 196][this.song % 4];
    const beat = [0.42, 0.5, 0.36, 0.6][this.song % 4];
    while (this.musicAt < c.currentTime + 1.6) {
      const at = Math.max(0, this.musicAt - c.currentTime);
      const b = this.bar++;
      const v = this.volume.music * 0.09;
      const chord = [0, 3, 1, 4][Math.floor(b / 8) % 4];
      const note = (k: number) => root * 2 ** ((scale[((k % 5) + 5) % 5] + 12 * Math.floor(k / 5)) / 12);
      if (b % 8 === 0) for (const k of [0, 2, 4]) this.tone(note(chord + k) / 2, at, beat * 7, v * 0.55, 'triangle');
      if (b % 4 === 0) this.tone(note(chord) / 4, at, beat * 2, v * 1.2, 'sine');
      if (luck(this.song, b % 64, 1) < 0.62) this.tone(note(chord + Math.floor(luck(this.song, b % 64, 2) * 6)), at, beat * 1.6, v, 'triangle');
      this.musicAt = Math.max(this.musicAt, c.currentTime) + beat;
    }
  }
}
