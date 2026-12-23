/**
 * One deck. Playback normally runs through an <audio> element: it gives key lock (preservesPitch)
 * natively and streams large files. Once a loop starts, the deck hands over to the decoded track
 * (AudioBufferSourceNode): sample-exact, gap-free loops and jumps. It stays there until pause;
 * with key lock on and pitch ≠ 0 it hands back, because buffer playback cannot keep the key.
 *
 * Source → Gain → Low-Shelf 250 Hz → Peaking 1 kHz → High-Shelf 4 kHz → Filter
 *        → Channel fader → Crossfader gain → Master
 * Echo (delay + feedback) runs in parallel after the filter; PFL taps before the channel fader.
 *
 * `precise` keeps the deck on buffer playback all the time (beats and auto mix need its exact clock).
 */
import { ctx, cueBus, master, resume } from "./engine";
import type { BeatMap } from "@/beats/beatmap";
import { cleanBuffer, isBroken } from "./clean";
import { clamp, echoDelay, faderGain, filterSetting, snapToBeat } from "./math";

export interface DeckTrack {
  name: string;
  /** The audio: a local address streamed while playing, or the file's data. */
  src: string | Blob;
  id?: number;
  bpm: number;
  key?: string;
  grid?: number;
  /** Missing until the track has been analysed. */
  peaks?: Float32Array;
  detail?: Float32Array;
  cue?: number;
  hot?: (number | null)[];
  duration: number;
}

export interface DeckLoop {
  s: number;
  e: number;
  beats: number;
}

type PitchAudio = HTMLAudioElement & {
  mozPreservesPitch?: boolean;
  webkitPreservesPitch?: boolean;
};

/** Buffer playback is scheduled this far ahead (seconds). */
const LEAD = 0.02;

const levelBuf = new Float32Array(1024);

export class Deck {
  readonly audio: PitchAudio = new Audio();
  rate = 1;
  pitchPct = 0;
  bpm = 0;
  /** Camelot key, "" = unknown. */
  key = "";
  /** Seconds to the first beat. */
  grid = 0;
  cuePt = 0;
  hot: (number | null)[] = [null, null, null, null];
  loop: DeckLoop | null = null;
  hcDel = false;
  keylock = false;
  pfl = false;
  duration = 0;
  peaks: Float32Array | null = null;
  detail: Float32Array | null = null;
  /** Exact beats of the loaded track; made when beats or the auto mix need them. */
  map: BeatMap | null = null;
  /** Measuring the exact beats failed: do not try again and again. */
  mapFailed = false;
  /** Library id of the loaded track (to save cues). */
  trackId: number | null = null;
  /** Snap cue points, hot cues and loops to the beat grid. */
  static quantize = true;
  /** Called when cue point or hot cues change (saved with the track). */
  onCues: (() => void) | null = null;
  title = "";
  /** Relative jog ticks collected since the last frame (encoder / platter). */
  jogDelta = 0;
  /** Continuous jog value −1…1 (absolute controller axis). */
  jogV = 0;
  /** Platter touched in vinyl mode: jog movement scrubs even while playing. */
  scratch = false;
  /** Called when track data (title, BPM, duration) changes. */
  onChange: (() => void) | null = null;

  private cueHeld = false;
  private url: string | null = null;
  private nudgeTimer: ReturnType<typeof setTimeout> | undefined;
  private jogTimer: ReturnType<typeof setTimeout> | undefined;

  private readonly trim = ctx.createGain();
  private readonly elG = ctx.createGain();
  /** Decoded track for buffer playback (null until decoded). */
  private buf: AudioBuffer | null = null;
  private bsrc: AudioBufferSourceNode | null = null;
  private bsrcG: GainNode | null = null;
  private bT0 = 0;
  private bOff0 = 0;
  private curRate = 1;
  private loadSeq = 0;
  private decoding: Promise<AudioBuffer> | null = null;
  /** Called when the file can no longer be read (moved, deleted, drive unplugged). */
  onLost: (() => void) | null = null;
  private handing = false;
  private lo = this.eq("lowshelf", 250);
  private mid = this.eq("peaking", 1000);
  private hi = this.eq("highshelf", 4000);
  private filt = ctx.createBiquadFilter();
  private readonly dry = ctx.createGain();
  private readonly send = ctx.createGain();
  private delay = ctx.createDelay(2);
  private readonly fb = ctx.createGain();
  private readonly wet = ctx.createGain();
  private readonly vol = ctx.createGain();
  private readonly xf = ctx.createGain();
  private readonly pflG = ctx.createGain();
  private readonly an = ctx.createAnalyser();

  constructor(readonly id: "A" | "B") {
    this.audio.preservesPitch = false;
    this.audio.crossOrigin = "anonymous";
    const src = ctx.createMediaElementSource(this.audio);
    this.filt.type = "allpass";
    this.wet.gain.value = 0.8;
    this.send.gain.value = 0;
    this.fb.gain.value = 0.45;
    this.vol.gain.value = 0.81;
    this.pflG.gain.value = 0;
    this.an.fftSize = 1024;

    src.connect(this.elG).connect(this.trim);
    this.wire();
    this.dry.connect(this.vol);
    this.wet.connect(this.vol);
    this.pflG.connect(cueBus); // pre-fader listen
    this.vol.connect(this.an);
    this.vol.connect(this.xf).connect(master);

    this.audio.onloadedmetadata = () => {
      if (this.duration || !Number.isFinite(this.audio.duration)) return;
      this.duration = this.audio.duration; // not analysed yet: playable right away
      this.onChange?.();
    };
    this.audio.onerror = () => {
      if (this.audio.error && this.url) this.onLost?.();
    };
    this.audio.onended = () => {
      this.audio.currentTime = 0;
    };
  }

  /** The part with a memory (filters, echo); `heal` replaces it. */
  private wire() {
    this.trim.connect(this.lo).connect(this.mid).connect(this.hi).connect(this.filt);
    this.filt.connect(this.dry);
    this.filt.connect(this.pflG);
    this.filt.connect(this.send).connect(this.delay); // echo send: off → the tail rings out
    this.delay.connect(this.fb).connect(this.delay);
    this.delay.connect(this.wet);
  }
  /** True when a filter has got stuck on a broken value: this deck then silences the whole output. */
  broken() {
    this.an.getFloatTimeDomainData(levelBuf);
    return isBroken(levelBuf);
  }
  /** New filters and echo with the same settings. */
  heal() {
    const old = [this.lo, this.mid, this.hi, this.filt] as const;
    const delay = this.delay.delayTime.value;
    for (const n of [this.trim, ...old, this.send, this.delay, this.fb]) n.disconnect();
    this.lo = this.eq("lowshelf", 250);
    this.mid = this.eq("peaking", 1000);
    this.hi = this.eq("highshelf", 4000);
    this.lo.gain.value = old[0].gain.value;
    this.mid.gain.value = old[1].gain.value;
    this.hi.gain.value = old[2].gain.value;
    this.filt = ctx.createBiquadFilter();
    this.filt.type = old[3].type;
    this.filt.frequency.value = old[3].frequency.value;
    this.filt.Q.value = old[3].Q.value;
    this.delay = ctx.createDelay(2);
    this.delay.delayTime.value = delay;
    this.wire();
  }

  private eq(type: BiquadFilterType, f: number) {
    const b = ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    if (type === "peaking") b.Q.value = 0.8;
    return b;
  }

  loadTrack(t: DeckTrack) {
    this.stop();
    this.buf = null;
    this.map = null;
    this.mapFailed = false;
    this.loadSeq++;
    this.decoding = null;
    if (this.url?.startsWith("blob:")) URL.revokeObjectURL(this.url);
    this.url = typeof t.src === "string" ? t.src : URL.createObjectURL(t.src);
    this.audio.src = this.url;
    this.trackId = t.id ?? null;
    this.cuePt = t.cue ?? 0;
    this.hot = [0, 1, 2, 3].map((i) => t.hot?.[i] ?? null);
    this.loop = null;
    this.bpm = t.bpm;
    this.key = t.key ?? "";
    this.grid = t.grid ?? 0;
    this.peaks = t.peaks ?? null;
    this.detail = t.detail ?? null;
    this.duration = t.duration;
    this.title = t.name;
    this.applyRate();
    this.onChange?.();
  }

  /** Tempo or beat grid corrected by hand. */
  setBeat(bpm: number, grid: number) {
    this.mapFailed = false;
    this.bpm = bpm;
    this.grid = grid;
    this.applyRate(); // echo time follows the tempo
    this.onChange?.();
  }

  /** Exact beats found: the grid on screen and SYNC use them, too. */
  setMap(m: BeatMap) {
    this.map = m;
    this.bpm = Math.round(m.bpm * 100) / 100;
    this.grid = m.grid;
    this.applyRate();
    this.onChange?.();
  }

  /** Analysis of the loaded track has finished (it may already be playing). */
  setAnalysis(a: {
    bpm: number;
    key: string;
    grid: number;
    peaks: Float32Array;
    detail: Float32Array;
    duration: number;
  }) {
    Object.assign(this, {
      bpm: a.bpm,
      key: a.key,
      grid: a.grid,
      peaks: a.peaks,
      detail: a.detail,
      duration: a.duration,
    });
    this.applyRate(); // echo time follows the tempo
    this.onChange?.();
  }

  /**
   * Decode the whole track (about 20 MB of memory per minute). Only done when a loop is set
   * or a track still has to be analysed; plain playback just streams the file.
   */
  decode(): Promise<AudioBuffer> {
    const url = this.url;
    if (!url) return Promise.reject(new Error("Kein Track geladen"));
    if (this.decoding) return this.decoding;
    const seq = this.loadSeq;
    const job = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`Datei nicht lesbar (${r.status})`);
        return r.arrayBuffer();
      })
      .then((a) => ctx.decodeAudioData(a))
      .then((b) => {
        const n = cleanBuffer(b);
        if (n) console.warn(`${n} broken samples removed from the decoded track`);
        return b;
      });
    this.decoding = job;
    job
      .then((b) => {
        if (seq !== this.loadSeq) return;
        this.buf = b;
        // A loop is already running the simple way: carry on gap-free.
        if ((this.loop || this.precise) && !this.bsrc && this.playing && this.canBuffer())
          this.takeOver();
      })
      .catch(() => {
        if (seq === this.loadSeq) this.decoding = null; // try again with the next loop
      });
    return job;
  }

  private precise = false;
  /** Exact playback from memory from now on (as soon as the track is decoded). */
  setPrecise(on: boolean) {
    this.precise = on;
    if (on && !this.bsrc && this.playing && this.canBuffer()) this.takeOver();
  }
  /** Current playback speed including nudges. */
  get speed() {
    return this.curRate;
  }

  get playing() {
    return this.bsrc !== null || !this.audio.paused;
  }
  pos() {
    return this.bsrc ? this.bufPos() : this.audio.currentTime || 0;
  }

  // ---- buffer playback (gap-free loops) -------------------------------
  private bufPos() {
    const p = this.bOff0 + (ctx.currentTime - this.bT0) * this.curRate;
    const l = this.loop;
    if (this.bsrc?.loop && l && p >= l.e) return l.s + ((p - l.s) % (l.e - l.s));
    return Math.min(p, this.duration);
  }
  /** Re-anchor the position clock (before rate or loop changes). */
  private anchor() {
    this.bOff0 = this.bufPos();
    this.bT0 = ctx.currentTime;
  }
  private canBuffer() {
    return !!this.buf && !(this.keylock && Math.abs(this.curRate - 1) > 1e-3);
  }
  /** Seamless change from the <audio> element to the buffer while playing. */
  private takeOver() {
    this.startBuffer(this.audio.currentTime + LEAD * this.curRate);
  }
  /** Start exactly at a point in audio time (auto mix). Needs the decoded track. */
  startAt(when: number, at: number) {
    this.loop = null;
    return this.startBuffer(at, when, 0.001);
  }
  /**
   * Start (or restart) buffer playback at `at` seconds, with a tiny crossfade. It is scheduled
   * slightly ahead: a source started "now" would begin late by an unknown part of the audio buffer.
   */
  private startBuffer(at: number, now = ctx.currentTime + LEAD, attack = 0.008) {
    if (!this.buf) return false;
    const s = ctx.createBufferSource();
    const g = ctx.createGain();
    s.buffer = this.buf;
    s.playbackRate.value = this.curRate;
    if (this.loop) {
      s.loop = true;
      s.loopStart = this.loop.s;
      s.loopEnd = this.loop.e;
    }
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(1, now + attack);
    s.connect(g).connect(this.trim);
    this.fadeOutBuffer(now);
    if (!this.audio.paused) {
      this.elG.gain.setTargetAtTime(0, now, 0.003);
      setTimeout(() => {
        if (this.bsrc) this.audio.pause();
      }, 80);
    }
    s.onended = () => {
      if (this.bsrc !== s) return; // replaced or stopped on purpose
      this.bsrc = null; // end of track
      this.elG.gain.setValueAtTime(1, ctx.currentTime);
      this.audio.currentTime = 0;
      this.onChange?.();
    };
    s.start(now, clamp(at, 0, this.duration - 0.01));
    this.bsrc = s;
    this.bsrcG = g;
    this.bT0 = now;
    this.bOff0 = at;
    return true;
  }
  private fadeOutBuffer(now: number) {
    const s = this.bsrc;
    const g = this.bsrcG;
    this.bsrc = null;
    this.bsrcG = null;
    if (!s || !g) return;
    g.gain.setTargetAtTime(0, now, 0.003);
    s.stop(now + 0.03);
  }
  /** Leave buffer playback and pause the <audio> element at the same position. */
  private stopBuffer() {
    const p = this.bufPos();
    this.fadeOutBuffer(ctx.currentTime);
    this.audio.currentTime = p;
    this.elG.gain.setValueAtTime(1, ctx.currentTime);
  }
  /** Hand playback back to the <audio> element while playing (key lock needs it). */
  private toElement() {
    if (!this.bsrc || this.handing) return;
    this.handing = true;
    this.audio.currentTime = this.bufPos() + 0.05;
    this.elG.gain.setValueAtTime(0, ctx.currentTime);
    void this.audio
      .play()
      .then(() => {
        const now = ctx.currentTime;
        this.audio.currentTime = this.bufPos();
        this.elG.gain.setTargetAtTime(1, now, 0.004);
        this.fadeOutBuffer(now);
      })
      .catch(() => {})
      .finally(() => {
        this.handing = false;
      });
  }
  /** Position snapped to the beat grid when quantize is on. */
  snap(t: number) {
    return Deck.quantize && this.bpm
      ? Math.min(snapToBeat(t, this.beatLen(), this.grid), this.duration - 0.01)
      : t;
  }
  start() {
    if (!this.duration || this.playing) return;
    resume();
    if ((this.loop || this.precise) && this.canBuffer() && this.startBuffer(this.audio.currentTime))
      return;
    this.elG.gain.setValueAtTime(1, ctx.currentTime);
    void this.audio.play().catch(() => {});
  }
  stop() {
    if (this.bsrc) this.stopBuffer();
    this.audio.pause();
  }
  toggle() {
    if (this.playing) this.stop();
    else this.start();
  }
  seek(t: number) {
    if (!this.duration) return;
    const to = clamp(t, 0, this.duration - 0.01);
    if (this.loop && (to < this.loop.s - 0.005 || to >= this.loop.e)) this.loop = null; // jumped out of the loop
    if (this.bsrc)
      this.startBuffer(to); // sample-exact jump
    else this.audio.currentTime = to;
  }
  setRate(r: number) {
    const v = clamp(r, 0.25, 4);
    if (this.bsrc) this.anchor();
    this.curRate = v;
    this.audio.playbackRate = v;
    if (this.bsrc) {
      this.bsrc.playbackRate.setValueAtTime(v, ctx.currentTime);
      if (this.keylock && Math.abs(v - 1) > 1e-3) this.toElement();
    }
  }
  applyRate() {
    this.rate = 1 + this.pitchPct / 100;
    this.setRate(this.rate);
    this.delay.delayTime.setTargetAtTime(
      echoDelay(this.beatLen(), this.rate),
      ctx.currentTime,
      0.05,
    );
  }
  setPitch(pct: number) {
    this.pitchPct = pct;
    this.applyRate();
  }
  setKeylock(on: boolean) {
    this.keylock = on;
    this.audio.preservesPitch = on;
    this.audio.mozPreservesPitch = on;
    this.audio.webkitPreservesPitch = on;
    if (on && this.bsrc && Math.abs(this.curRate - 1) > 1e-3) this.toElement();
  }
  setPfl(on: boolean) {
    this.pfl = on;
    this.pflG.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.01);
  }

  /** CDJ cue: paused → set cue; hold at the cue point = preview; release → back to cue. */
  cue(down: boolean) {
    if (!down) {
      if (this.cueHeld) {
        this.stop();
        this.seek(this.cuePt);
        this.cueHeld = false;
      }
      return;
    }
    if (this.playing) {
      this.stop();
      this.seek(this.cuePt);
    } else if (Math.abs(this.pos() - this.cuePt) < 0.03) {
      this.cueHeld = true;
      this.start();
    } else {
      this.cuePt = this.snap(this.pos());
      this.seek(this.cuePt);
      this.onCues?.();
    }
  }

  hotcue(i: number) {
    if (this.hcDel) {
      this.hot[i] = null;
      this.hcDel = false;
      this.onCues?.();
      return;
    }
    const h = this.hot[i];
    if (h == null) {
      this.hot[i] = this.snap(this.pos());
      this.onCues?.();
    } else {
      this.seek(h);
      if (!this.playing) this.start();
    }
  }

  private echoLevel = 0;
  beatLen() {
    return this.bpm ? 60 / this.bpm : 0.5;
  }
  setLoop(beats: number) {
    if (!this.bpm) return;
    // Quantized: the loop starts on the last beat that has passed, so it stays in time.
    const p = this.pos();
    const b = this.beatLen();
    const s = Deck.quantize
      ? Math.max(0, this.grid + Math.floor((p - this.grid + 0.02) / b) * b)
      : p;
    this.loop = { s, e: s + beats * b, beats };
    if (!this.buf) this.decode().catch(() => {});
    if (!this.playing) return;
    if (this.bsrc) {
      this.anchor();
      this.bsrc.loopStart = this.loop.s;
      this.bsrc.loopEnd = this.loop.e;
      this.bsrc.loop = true;
    } else if (this.canBuffer()) this.takeOver();
  }
  /** End the loop: buffer playback simply runs on, without a jump. */
  exitLoop() {
    if (this.bsrc) {
      this.anchor();
      this.bsrc.loop = false;
    }
    this.loop = null;
  }

  /** Temporary tempo push/pull of ±4 % for 250 ms. */
  nudge(dir: 1 | -1) {
    this.setRate(this.rate * (dir > 0 ? 1.04 : 0.96));
    clearTimeout(this.nudgeTimer);
    this.nudgeTimer = setTimeout(() => this.applyRate(), 250);
  }

  // ---- mixer controls -------------------------------------------------
  setVolume(v: number) {
    this.vol.gain.setTargetAtTime(faderGain(v), ctx.currentTime, 0.01);
  }
  setGain(v: number) {
    this.trim.gain.setTargetAtTime(v, ctx.currentTime, 0.01);
  }
  setEq(band: "hi" | "mid" | "lo", db: number) {
    this[band].gain.setTargetAtTime(db, ctx.currentTime, 0.01);
  }
  setEcho(v: number) {
    this.echoLevel = v;
    // Only the send is switched, smoothly; what is already in the delay keeps echoing and fades away.
    this.send.gain.setTargetAtTime(v * 0.8, ctx.currentTime, 0.015);
    this.delay.delayTime.value = echoDelay(this.beatLen(), this.rate);
  }
  /**
   * Echo-out: the echo catches the music for one beat, then the dry signal stops
   * and only the echo tail keeps ringing until it has died away. Then the deck pauses
   * and everything is reset. Resolves when finished.
   */
  echoOut(fade = 8): Promise<void> {
    const t = ctx.currentTime;
    const beat = this.beatLen();
    this.delay.delayTime.setValueAtTime(echoDelay(beat, this.rate), t);
    this.fb.gain.setTargetAtTime(0.7, t, 0.01); // long tail to carry the slow fade
    this.send.gain.cancelScheduledValues(t);
    this.send.gain.setTargetAtTime(0.8, t, 0.01);
    this.send.gain.setTargetAtTime(0, t + beat, 0.02);
    this.dry.gain.setTargetAtTime(0, t + beat, 0.03);
    const tail = Math.max(fade, 3);
    return new Promise((done) =>
      setTimeout(
        () => {
          this.stop();
          const n = ctx.currentTime;
          this.dry.gain.setTargetAtTime(1, n, 0.01);
          this.fb.gain.setTargetAtTime(0.45, n, 0.01);
          this.send.gain.setTargetAtTime(this.echoLevel * 0.8, n, 0.01);
          done();
        },
        (beat + tail) * 1000,
      ),
    );
  }
  setFilter(v: number) {
    const f = filterSetting(v);
    const wasOff = this.filt.type !== f.type;
    this.filt.type = f.type;
    if (f.type !== "allpass") {
      const now = ctx.currentTime;
      // Jumping in from "off" starts at the target; moving inside the range glides.
      if (wasOff) {
        this.filt.frequency.setValueAtTime(f.frequency, now);
        this.filt.Q.setValueAtTime(f.q, now);
      } else {
        this.filt.frequency.setTargetAtTime(f.frequency, now, 0.015);
        this.filt.Q.setTargetAtTime(f.q, now, 0.015);
      }
    }
  }
  setCrossfadeGain(g: number) {
    this.xf.gain.setTargetAtTime(g, ctx.currentTime, 0.02); // no zipper steps from 7-bit MIDI
  }

  /** Post-fader peak level 0…1 for the VU meter. */
  level() {
    this.an.getFloatTimeDomainData(levelBuf);
    let m = 0;
    for (const s of levelBuf) if (Math.abs(s) > m) m = Math.abs(s);
    return Math.min(1, m);
  }

  /** Called once per animation frame. */
  frame() {
    if (this.duration) {
      // Jog: relative encoder / platter or absolute axis
      const delta = this.jogDelta * 0.01 + this.jogV * 0.05;
      this.jogDelta = 0;
      if (delta) {
        if (this.playing && !this.scratch) {
          this.setRate(Math.max(0.25, this.rate + delta * 2)); // tempo bend
          clearTimeout(this.jogTimer);
          this.jogTimer = setTimeout(() => this.applyRate(), 80);
        } else this.seek(this.pos() + delta); // scrub
      }
    } else this.jogDelta = 0;
    // Fallback (track not decoded yet / key lock): jump back by hand.
    if (this.loop && !this.bsrc && this.playing && this.pos() >= this.loop.e)
      this.seek(this.loop.s + (this.pos() - this.loop.e));
  }
}
