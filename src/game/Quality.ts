import type { Quality } from '../types'

export type Tier = Exclude<Quality, 'Auto'>

const shared = { msaa: 0, tiltShift: false, contactShadows: false } as const
export const BLOOM = { scale: 0.5, threshold: 1.05, strength: 0.32, radius: 0.18 }
export const QUALITY = {
  High: {
    ...shared, maxDpr: 1.25, bloom: true, shadowMapSize: 1024, shadowMaxHz: 2,
    oceanSegments: 40, ripples: true, maxPointLights: 2, maxGuests: 32, maxBoats: 5, maxWorkers: 16,
  },
  Medium: {
    ...shared, maxDpr: 1, bloom: false, shadowMapSize: 512, shadowMaxHz: 1,
    oceanSegments: 24, ripples: false, maxPointLights: 0, maxGuests: 20, maxBoats: 3, maxWorkers: 8,
  },
  Low: {
    ...shared, maxDpr: 1, bloom: false, shadowMapSize: 0, shadowMaxHz: 0,
    oceanSegments: 16, ripples: false, maxPointLights: 0, maxGuests: 12, maxBoats: 2, maxWorkers: 4,
  },
} as const

export const FRAME_BUDGET_MS = 14
export const AUTO_QUALITY = { slowMs: 22, slowFrames: 12, fastFrames: 90 } as const
