type SoundKind =
  | 'pickup'
  | 'pier'
  | 'stolen'
  | 'grapple'
  | 'draft'
  | 'hit'
  | 'warn'
  | 'finish';

export class SoundEffects {
  private ctx: AudioContext | null = null;
  private enabled = false;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(next: boolean): void {
    this.enabled = next;
    if (next && !this.ctx && typeof window !== 'undefined') {
      const AudioCtor = window.AudioContext;
      if (AudioCtor) {
        this.ctx = new AudioCtor();
      }
    }
    if (next && this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public play(kind: SoundKind): void {
    if (!this.enabled || !this.ctx) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    const now = this.ctx.currentTime;
    const tone = (
      freq: number,
      endFreq: number,
      dur: number,
      type: OscillatorType,
      gainVal: number,
      delay: number = 0
    ) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + delay);
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + delay + dur);
      gain.gain.setValueAtTime(gainVal, now + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + dur);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + dur);
    };

    switch (kind) {
      case 'pickup':
        tone(440, 660, 0.11, 'triangle', 0.08);
        break;
      case 'pier':
        tone(523, 659, 0.12, 'triangle', 0.11, 0);
        tone(659, 784, 0.16, 'triangle', 0.11, 0.09);
        break;
      case 'stolen':
        tone(310, 210, 0.18, 'sawtooth', 0.05);
        break;
      case 'grapple':
        tone(280, 560, 0.14, 'sine', 0.09);
        break;
      case 'draft':
        tone(350, 440, 0.09, 'sine', 0.04);
        break;
      case 'hit':
        tone(170, 90, 0.15, 'square', 0.06);
        break;
      case 'warn':
        tone(480, 480, 0.1, 'triangle', 0.05, 0);
        tone(480, 480, 0.1, 'triangle', 0.05, 0.14);
        break;
      case 'finish':
        tone(523, 523, 0.12, 'triangle', 0.1, 0);
        tone(659, 659, 0.12, 'triangle', 0.1, 0.11);
        tone(784, 1046, 0.25, 'triangle', 0.11, 0.22);
        break;
    }
  }
}
