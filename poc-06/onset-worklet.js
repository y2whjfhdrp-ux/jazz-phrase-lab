// POC-06 stage C (spec §6): runs on the audio thread and watches the same signal that goes to the speakers.
// Reports the sample frame of every attack (threshold crossing after a quiet gap) and, on request, block peaks.
class OnsetDetector extends AudioWorkletProcessor {
  constructor() {
    super();
    this.thr = 0.3; this.low = 0.02; this.quietNeed = Math.round(sampleRate * 0.004);
    this.armed = true; this.quiet = 0; this.peaks = null; this.buf = [];
    this.port.onmessage = e => {
      const d = e.data;
      if (d.cmd === 'peaks') this.peaks = d.on ? [] : null;
      if (d.cmd === 'flush') { this.port.postMessage({ type: 'onsets', frames: this.buf, peaks: this.peaks, now: currentFrame }); this.buf = []; if (this.peaks) this.peaks = []; }
      if (d.thr) this.thr = d.thr;
    };
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    let peak = 0;
    for (let i = 0; i < ch.length; i++) {
      const v = Math.abs(ch[i]);
      if (v > peak) peak = v;
      if (this.armed) {
        if (v > this.thr) { this.buf.push(currentFrame + i); this.armed = false; this.quiet = 0; }
      } else if (v < this.low) { if (++this.quiet >= this.quietNeed) this.armed = true; } else this.quiet = 0;
    }
    if (this.peaks) this.peaks.push([currentFrame, peak]);
    if (this.buf.length > 64) { this.port.postMessage({ type: 'onsets', frames: this.buf }); this.buf = []; }
    return true;
  }
}
registerProcessor('onset-detector', OnsetDetector);
