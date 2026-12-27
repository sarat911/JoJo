// Runs on the audio thread. Passes the mic's sound to the page in small blocks,
// each stamped with its exact position on the audio clock.
class MicTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = 512;
    this.block = new Float32Array(this.size);
    this.fill = 0;
    this.start = 0;
  }
  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const a = input[0], b = input[1];
    if (this.fill === 0) this.start = currentFrame;
    for (let i = 0; i < a.length; i++) {
      this.block[this.fill++] = b ? (a[i] + b[i]) / 2 : a[i];
      if (this.fill === this.size) {
        this.port.postMessage({ frame: this.start, samples: this.block }, [this.block.buffer]);
        this.block = new Float32Array(this.size);
        this.fill = 0;
        this.start = currentFrame + i + 1;
      }
    }
    return true;
  }
}
registerProcessor('mic-tap', MicTap);
