// Reproducción. Todos los horarios usan el reloj de audio, no el de la pantalla.
import { PARTS, renderCountIn } from './sound.js';

const MARGIN = 0.06; // segundos de anticipación para programar un cambio

// Deja igual todo lo que está por debajo de 0.7 y aplasta lo que pasa.
export const soften = (x) => {
  const a = Math.abs(x);
  return a <= 0.7 ? x : Math.sign(x) * (0.7 + 0.28 * Math.tanh((a - 0.7) / 0.28));
};

export class Transport {
  constructor(ctx, kit) {
    this.ctx = ctx;
    this.kit = kit;
    this.master = ctx.createGain();
    this.master.gain.value = 0.55; // margen para que no sature
    // Limitador suave: redondea los picos para que no sature.
    const limiter = ctx.createWaveShaper();
    limiter.curve = Float32Array.from({ length: 2049 }, (_, i) => soften(i / 1024 - 1));
    this.master.connect(limiter);
    limiter.connect(ctx.destination);
    this.gains = {};
    for (const p of PARTS) {
      this.gains[p] = ctx.createGain();
      this.gains[p].connect(this.master);
    }
    this.segments = []; // en orden de arranque
    this.countIn = null;
  }

  get playing() { return this.segments.length > 0; }

  setMute(part, muted) { this.gains[part].gain.value = muted ? 0 : 1; }

  // Escuchar un solo golpe al pintar.
  preview(data, gain = 1) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer(data);
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(g);
    g.connect(this.master);
    src.start();
  }

  get countingIn() { return !!this.countIn && this.ctx.currentTime < this.countIn.end; }

  buffer(data) {
    const b = this.ctx.createBuffer(1, data.length, this.ctx.sampleRate);
    b.getChannelData(0).set(data);
    return b;
  }

  start(render, when, offset) {
    const sources = PARTS.map((p) => {
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffer(render.stems[p]);
      src.loop = true;
      src.loopStart = 0;
      src.loopEnd = render.duration;
      src.connect(this.gains[p]);
      src.start(when, offset);
      return src;
    });
    return { render, start: when, offset, sources };
  }

  end(segment, when) { for (const s of segment.sources) s.stop(when); }

  play(render) {
    this.stop();
    const t0 = this.ctx.currentTime + 0.1;
    const data = renderCountIn(render.bpm, this.kit, this.ctx.sampleRate);
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer(data);
    src.connect(this.master);
    src.start(t0);
    const loopStart = t0 + data.length / this.ctx.sampleRate;
    this.countIn = { source: src, start: t0, end: loopStart, quarter: 60 / render.bpm };
    this.segments = [this.start(render, loopStart, 0)];
  }

  stop() {
    for (const s of this.segments) this.end(s, 0);
    this.segments = [];
    if (this.countIn) this.countIn.source.stop(0);
    this.countIn = null;
  }

  // Índice del tramo que está sonando en el momento t.
  indexAt(t) {
    let i = this.segments.length - 1;
    while (i > 0 && this.segments[i].start > t) i--;
    return i;
  }

  offsetAt(segment, t) {
    const d = segment.render.duration;
    return (((segment.offset + t - segment.start) % d) + d) % d;
  }

  // Lo último que se pidió, suene ya o esté esperando su turno.
  get latest() { return this.playing ? this.segments[this.segments.length - 1].render : null; }

  prune() {
    const i = this.indexAt(this.ctx.currentTime - 1); // guardo 1 s para la pantalla
    this.segments.splice(0, i);
  }

  // Cambiar de ritmo: entra cuando termina la vuelta, sin cortar el pulso.
  queue(render) {
    if (!this.playing) return;
    this.prune();
    const limit = this.ctx.currentTime + MARGIN;
    const last = this.segments[this.segments.length - 1];
    let when;
    if (last.start > limit) {
      // Había algo esperando (o la cuenta de entrada): se reemplaza.
      when = last.start;
      this.end(last, 0);
      this.segments.pop();
    } else {
      const { duration, eighths, cycle } = last.render;
      // Con las negras sonando espero a que vuelvan a caer en el 1,
      // así su pulso no pega un salto.
      const quartersOn = this.gains.quarters.gain.value > 0;
      const period = quartersOn && cycle % 2 ? cycle * 2 : cycle;
      const step = (duration * period) / eighths;
      const done = last.offset + (limit - last.start);
      when = last.start + Math.ceil(done / step) * step - last.offset;
    }
    const prev = this.segments[this.segments.length - 1];
    if (prev) this.end(prev, when);
    this.segments.push(this.start(render, when, 0));
  }

  // Cambio de velocidad: se aplica ya, sin perder el lugar de la frase.
  retime(make) {
    if (!this.playing) return;
    this.prune();
    const now = this.ctx.currentTime;
    if (this.countIn && now + MARGIN < this.countIn.end) {
      this.play(make(this.latest));
      return;
    }
    const when = now + MARGIN;
    const i = this.indexAt(when);
    const current = this.segments[i];
    const waiting = this.segments[i + 1];
    const next = make(current.render);
    const fraction = this.offsetAt(current, when) / current.render.duration;
    this.end(current, when);
    if (waiting) this.end(waiting, 0);
    this.segments.length = i + 1;
    this.segments.push(this.start(next, when, fraction * next.duration));
    if (waiting) this.queue(make(waiting.render));
  }

  // Qué se está escuchando en el momento t (para dibujar).
  position(t) {
    if (!this.playing) return null;
    if (this.countIn && t < this.countIn.end) {
      const left = Math.ceil((this.countIn.end - t) / this.countIn.quarter);
      return { count: Math.min(4, Math.max(1, left)), render: this.segments[0].render };
    }
    const s = this.segments[this.indexAt(t)];
    const eighth = (this.offsetAt(s, t) / s.render.duration) * s.render.eighths;
    return { render: s.render, eighth };
  }
}
