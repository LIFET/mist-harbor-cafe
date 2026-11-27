import type { Building, BuildingType, SaveV2, StaffRole } from '../types'

const buildings: Record<StaffRole, BuildingType[]> = {
  barista: ['cafe', 'parlor', 'terrace', 'bookstore'],
  baker: ['kitchen', 'bakery', 'roastery'],
  farmer: ['garden', 'farm', 'dairy', 'mill', 'icehouse', 'florist'],
  dock: ['pier', 'harbor', 'ferry', 'trader', 'warehouse', 'lighthouse'],
}
const roles = new Map<BuildingType, StaffRole>()
for (const role of Object.keys(buildings) as StaffRole[]) {
  for (const type of buildings[role]) roles.set(type, role)
}
export const roleFor = (type: BuildingType) => roles.get(type)
export const ROLE_NAMES: Record<StaffRole, string> = { barista: '咖啡师', baker: '烘焙师', farmer: '庄园农夫', dock: '港口调度员' }
export const WAGES = [0, 2, 3, 5]
const EMPTY: readonly number[] = []
export const crew = (state: SaveV2, id: number): readonly number[] => state.staff[id] ?? EMPTY
export function staffCost(levels: readonly number[], slot: number) {
  const level = levels[slot]
  if (level === 3 || slot > levels.length || (slot !== 0 && slot !== 1)) return null
  return level === 1 ? 55 : level === 2 ? 95 : slot === 0 ? 40 : 75
}
const STANDARD = { speed: 1, quality: 1 }
const UNSTAFFED = { speed: .55, quality: 1 }
export function efficiency(state: SaveV2, b: Building, opening = false) {
  if (!roleFor(b.type) || opening && b.id === state.starterCafe) return STANDARD
  const levels = crew(state, b.id)
  if (!levels.length) return UNSTAFFED
  const skill = ((levels[0] - 1) + ((levels[1] ?? 1) - 1)) / levels.length
  return { speed: ((levels.length === 1 ? 100 : 135) + skill * 10) / 100, quality: 1 + .035 * levels.length + .035 * skill }
}
export function dailyWages(state: SaveV2) {
  let total = 0
  for (const levels of Object.values(state.staff)) for (const level of levels) total += WAGES[level]
  return total
}
