import type { Building, SaveV2 } from '../types'
import { CATALOG, STARTER } from './Catalog'
import { Grid, ISLANDS, MAX_BUILDINGS, SAVE_MASK } from './Grid'
import { CONTRACTS, EVENTS } from './Events'
import { PRODUCTION, STOCK_IDS } from './Industry'
import { roleFor } from './Staff'
import { TECH_IDS } from './Tech'
import { PRICE_TIERS, RECIPE_IDS, QUESTS } from './Economy'

export const SAVE_KEY = 'mist-harbor-cafe-v2'
const LEGACY_KEY = 'mist-harbor-cafe-v1'
const MAX_SAVE = 400_000
export const newSave = (): SaveV2 => ({
  version: 2, seed: 317, coins: 80, beans: 8, milk: 4, roast: 0, wheat: 0, flour: 0, cheese: 0, ice: 0, rep: 0,
  simTime: 40, speed: 1, islets: 0, buildings: STARTER.map(b => ({ ...b })),
  lastSettledAt: Date.now(), lastIncomePerSec: 0, quests: [],
  dayServed: 0, dayLattes: 0, production: {}, islandStock: {}, starterCafe: 0, staff: {}, tech: {}, prices: {},
  event: null, eventCooldown: 32, eventDay: 0, eventsToday: 0, exports: 0, processed: 0, wageDue: 0, wageDay: 0, tutorial: 0, weatherOverride: null,
})

function migrate(data: unknown): Record<string, unknown> {
  if (!data || typeof data !== 'object' || !('version' in data) || (data.version !== 1 && data.version !== 2)) throw new Error('无法识别存档版本')
  return data as Record<string, unknown>
}
const numeric = (value: unknown, fallback: number, max = Number.MAX_SAFE_INTEGER) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(max, value)) : fallback

export function decodeSave(raw: string): SaveV2 {
  if (raw.length > MAX_SAVE) throw new Error('存档超过 400 KB')
  const data = migrate(JSON.parse(raw))
  const defaults = newSave()
  const state = { ...defaults }
  for (const key of ['coins', ...STOCK_IDS, 'rep', 'eventCooldown', 'eventDay', 'eventsToday', 'exports', 'processed', 'wageDue', 'wageDay', 'simTime', 'lastSettledAt', 'lastIncomePerSec', 'dayServed', 'dayLattes', 'tutorial', 'seed'] as const) {
    state[key] = numeric(data[key], defaults[key])
  }
  const legacy = data.version === 1
  const mask = Math.floor(numeric(data.islets, 0, legacy ? 7 : SAVE_MASK))
  state.islets = legacy
    ? (mask & 1) | (mask & 2 ? 1 | 2 | 4 | 8 : 0) | (mask & 4 ? 1 | 2 | 4 : 0)
    : mask
  state.speed = data.speed === 2 || data.speed === 4 ? data.speed : 1
  state.weatherOverride = data.weatherOverride === 'rain' || data.weatherOverride === 'sunny' ? data.weatherOverride : null
  if (data.buildings !== undefined) {
    if (!Array.isArray(data.buildings) || data.buildings.length > MAX_BUILDINGS) throw new Error('建筑数据无效')
    const grid = new Grid(state.islets)
    for (const item of data.buildings) {
      if (!item || typeof item !== 'object') throw new Error('建筑数据无效')
      const type = Object.hasOwn(CATALOG, item.type) ? item.type : item.id
      if (!Object.hasOwn(CATALOG, type) || !Number.isInteger(item.x) || !Number.isInteger(item.z)) throw new Error('建筑类型或坐标无效')
      const id = typeof item.id === 'string' ? grid.buildings.size + 1 : item.id
      if (!Number.isInteger(id) || id < 1 || id > 32767) throw new Error('建筑编号无效')
      const b: Building = {
        id, type, x: item.x, z: item.z,
        rot: [0, 90, 180, 270].includes(item.rot) ? item.rot : 0,
        level: Math.max(1, Math.floor(numeric(item.level, 1, 3))), spentCoins: 0,
      }
      if (legacy && b.x >= 12 && b.x <= 18 && b.z >= -3 && b.z <= 3) {
        b.x += 5
        b.z += 3
      } else if (legacy && b.x >= -3 && b.x <= 3 && b.z >= -18 && b.z <= -12) {
        b.x -= 22
        b.z += 16
      }
      let invested = CATALOG[b.type].cost
      for (let level = 1; level < b.level; level++) invested += CATALOG[b.type].cost * 1.18 ** level
      b.spentCoins = numeric(item.spentCoins, invested, invested)
      if (!grid.add(b)) throw new Error('建筑重叠或位于未开垦地块')
    }
    state.buildings = [...grid.buildings.values()]
  }
  if (Array.isArray(data.quests)) {
    state.quests = data.quests.filter(q => q && Object.hasOwn(QUESTS, q.id)).slice(0, 2)
      .map(q => ({ id: q.id, progress: numeric(q.progress, 0), done: q.done === true }))
  }
  if (data.production && typeof data.production === 'object') {
    const production = data.production as Record<string, unknown>
    for (const b of state.buildings) if (PRODUCTION[b.type]) {
      state.production[b.id] = numeric(production[b.id], 0, PRODUCTION[b.type]!.seconds)
    }
  }
  const staff = data.staff as Record<number, unknown> | undefined
  for (const b of state.buildings) {
    const levels = staff?.[b.id]
    if (!roleFor(b.type) || !Array.isArray(levels)) continue
    const valid = levels.filter(level => Number.isInteger(level) && level >= 1 && level <= 3).slice(0, 2)
    if (valid.length) state.staff[b.id] = valid
  }
  const tech = data.tech as SaveV2['tech'] | undefined
  for (const id of TECH_IDS) if (tech?.[id] === true) state.tech[id] = true
  const prices = data.prices as SaveV2['prices'] | undefined
  for (const id of RECIPE_IDS) {
    const price = prices?.[id]
    if (price && PRICE_TIERS.includes(price)) state.prices[id] = price
  }
  const unallocated = Object.fromEntries(STOCK_IDS.map(key => [key, state[key]]))
  const bins = data.islandStock as SaveV2['islandStock'] | undefined
  for (const island of ISLANDS) {
    const saved = bins?.[island.id]
    if (!saved) continue
    const bin = state.islandStock[island.id] = {} as SaveV2['islandStock'][string]
    for (const key of STOCK_IDS) {
      const quantity = Math.floor(numeric(saved[key], 0, unallocated[key]))
      if (quantity) bin[key] = quantity
      unallocated[key] -= quantity
    }
  }
  const event = data.event as SaveV2['event']
  if (event && Object.hasOwn(EVENTS, event.id)) {
    const duration = numeric(event.duration, 60, 90)
    const remaining = numeric(event.remaining, 0, duration)
    const contract = event.contract
    if (remaining > 0 && (event.id !== 'export' || Number.isInteger(contract) && CONTRACTS[contract!])) {
      state.event = { id: event.id, duration, remaining, contract, berth: numeric(event.berth, 0, 32767) }
    }
  }
  const starter = state.buildings.find(b => b.type === 'cafe' && (!Object.hasOwn(data, 'starterCafe') || b.id === data.starterCafe))
  state.starterCafe = starter?.id ?? 0
  if (state.buildings.some(b => b.type === 'cafe')) state.tutorial = Math.max(1, state.tutorial)
  return state
}

export function readSave() {
  try {
    const text = localStorage.getItem(SAVE_KEY) ?? localStorage.getItem(LEGACY_KEY)
    return text ? decodeSave(text) : null
  } catch {
    return null
  }
}
export function writeSave(state: SaveV2) {
  try {
    const json = JSON.stringify(state)
    if (json.length > MAX_SAVE) return false
    localStorage.setItem(SAVE_KEY, json)
    return true
  } catch {
    return false
  }
}
