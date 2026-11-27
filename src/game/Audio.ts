import type { Sfx } from '../types'

const cues: Record<Sfx, [number[], number, OscillatorType, number]> = {
  place: [[92, 568, 783], .26, 'sine', .123], invalid: [[88], .13, 'triangle', .09],
  demolish: [[128, 83], .145, 'triangle', .09], coin: [[1046, 1318, 1568], .13, 'sine', .033],
  order: [[493], .11, 'sine', .035], cup: [[730, 1140], .15, 'sine', .045],
  upgrade: [[392, 523, 659, 784, 1046], .41, 'sine', .055], quest: [[523, 659, 784], .55, 'triangle', .041],
  expand: [[110, 147, 196], .25, 'triangle', .065], splash: [[173, 93], .23, 'sine', .032],
  mill: [[69], .13, 'triangle', .01],
}
export class HarborAudio {
  muted = false
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private waves: GainNode | null = null
  private rain: GainNode | null = null
  private beat = 0
  private note = 0

  unlock() {
    try {
      if (!this.ctx) {
        const nav = navigator as Navigator & { audioSession?: { type: string } }
        if (nav.audioSession) nav.audioSession.type = 'playback'
        this.ctx = new AudioContext()
        this.master = this.ctx.createGain()
        this.master.gain.value = this.muted ? 0 : .65
        this.master.connect(this.ctx.destination)
        this.waves = this.noise(240, 'lowpass')
        this.rain = this.noise(1220, 'highpass')
        this.rain.gain.value = 0
      }
      if (this.ctx.state !== 'running') this.resume()
    } catch {
      // The simulation remains usable when a browser denies audio.
    }
  }

  suspend() {
    void this.ctx?.suspend().catch(() => {})
  }

  resume() {
    void this.ctx?.resume().catch(() => {})
  }

  private noise(hz: number, type: BiquadFilterType) {
    const ctx = this.ctx!
    const length = ctx.sampleRate * 3
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * .6
    const node = ctx.createBufferSource()
    node.buffer = buffer
    node.loop = true
    const filter = ctx.createBiquadFilter()
    filter.type = type
    filter.frequency.value = hz
    const gain = ctx.createGain()
    node.connect(filter).connect(gain).connect(this.master!)
    node.start()
    return gain
  }

  toggle() {
    this.muted = !this.muted
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : .65, this.ctx.currentTime, .06)
    return this.muted
  }

  private tone(hz: number, duration: number, type: OscillatorType, volume: number, offset: number) {
    const ctx = this.ctx
    if (!ctx || !this.master || this.muted || ctx.state !== 'running') return
    const start = ctx.currentTime + offset
    const note = ctx.createOscillator()
    const gain = ctx.createGain()
    note.type = type
    note.frequency.value = hz
    gain.gain.setValueAtTime(.0001, start)
    gain.gain.exponentialRampToValueAtTime(volume, start + .014)
    gain.gain.exponentialRampToValueAtTime(.0001, start + duration)
    note.connect(gain).connect(this.master)
    note.onended = () => { note.disconnect(); gain.disconnect() }
    note.start(start)
    note.stop(start + duration + .01)
  }

  play(sound: Sfx) {
    const [notes, length, type, volume] = cues[sound]
    notes.forEach((hz, i) => this.tone(hz, length * (sound === 'place' && i === 0 ? .42 : 1), type, volume / (1 + i * .29), sound === 'quest' ? i * .022 : i * .053))
  }

  update(dt: number, t: number, wet: number, night: number, millDistance: number) {
    if (!this.ctx || !this.waves || !this.rain || this.ctx.state !== 'running') return
    this.waves.gain.setTargetAtTime(.15 + .075 * Math.sin(t * 1.25), this.ctx.currentTime, .20)
    this.rain.gain.setTargetAtTime(wet * .043, this.ctx.currentTime, .25)
    this.beat -= dt
    if (this.beat > 0) return
    const melody = [261.6, 329.6, 392, 440, 329.6, 293.7, 349.2, 523.25, 392, 329.6, 293.7, 349.2]
    const hz = melody[this.note++ % melody.length]
    this.tone(hz, .68, 'sine', .031, 0)
    this.tone(hz * 2.005, .18, 'sine', .009, 0)
    if (millDistance < 6) this.tone(71, .19, 'triangle', .015 / Math.max(1, millDistance), .22)
    this.beat = (this.note % 4 === 0 ? 2.4 : .78) + night * .16
  }
}
