import type { Weather } from '../types'

export const DAY_SECONDS = 180
const PHASES = [
  { start: 0, name: '黎明', traffic: 0.4 },
  { start: 0.12, name: '早高峰', traffic: 1.4 },
  { start: 0.38, name: '午后', traffic: 0.8 },
  { start: 0.58, name: '黄金时刻', traffic: 1.2 },
  { start: 0.78, name: '夜晚', traffic: 0.7 },
]
const LIGHT = [
  { at: 0, glow: 0.9, sun: 0.22, dusk: 0.45 },
  { at: 0.12, glow: 0, sun: 0.95, dusk: 0.12 },
  { at: 0.38, glow: 0, sun: 1, dusk: 0 },
  { at: 0.58, glow: 0, sun: 0.85, dusk: 0.45 },
  { at: 0.73, glow: 0.12, sun: 0.55, dusk: 1 },
  { at: 0.83, glow: 1, sun: 0, dusk: 0 },
  { at: 0.94, glow: 1, sun: 0, dusk: 0 },
  { at: 1, glow: 0.9, sun: 0.22, dusk: 0.45 },
]
export function timeOfDay(simTime: number, seed: number, override: Weather | null) {
  const day = Math.floor(simTime / DAY_SECONDS) + 1
  const phase = (simTime % DAY_SECONDS) / DAY_SECONDS
  const period = [...PHASES].reverse().find(p => phase >= p.start)!
  const next = LIGHT.findIndex(l => l.at > phase)
  const a = LIGHT[next - 1], b = LIGHT[next]
  const between = (phase - a.at) / (b.at - a.at)
  const smooth = between * between * (3 - 2 * between)
  const blend = (from: number, to: number) => from + (to - from) * smooth
  const night = blend(a.glow, b.glow)
  const dusk = blend(a.dusk, b.dusk)
  const weather: Weather = override ?? (day > 1 && (day + seed % 5) % 4 === 0 ? 'rain' : 'sunny')
  const minutes = Math.floor((phase * 1440 + 330) % 1440)
  return {
    day, phase, period: period.name, traffic: period.traffic, night, dusk, sun: blend(a.sun, b.sun),
    weather, festival: day % 3 === 0 && phase >= 0.78,
    clock: `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`,
    exposure: (1.05 + 0.1 * dusk) * (1 - night) + 0.92 * night,
  }
}
export type HarborTime = ReturnType<typeof timeOfDay>
