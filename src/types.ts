export type BuildingType = 'path' | 'cafe' | 'kitchen' | 'bakery' | 'garden' | 'dairy' | 'mill' | 'table' | 'lamp' | 'flower' | 'lighthouse' | 'pier'
  | 'farm' | 'roastery' | 'icehouse' | 'warehouse' | 'parlor' | 'terrace' | 'bookstore' | 'florist'
  | 'trader' | 'harbor' | 'ferry' | 'fountain' | 'wheel' | 'bandstand'
export type Rotation = 0 | 90 | 180 | 270
export type Speed = 1 | 2 | 4
export type Weather = 'sunny' | 'rain'
export type Quality = 'Auto' | 'High' | 'Medium' | 'Low'
export type Recipe = 'americano' | 'latte' | 'pourover' | 'croissant' | 'cake' | 'gelato' | 'combo'
export type Stock = 'beans' | 'roast' | 'wheat' | 'flour' | 'milk' | 'cheese' | 'ice'
export type Goods = Stock | 'coins' | 'rep'
export type Inventory = Partial<Record<Stock, number>>
export type PriceTier = 'friendly' | 'standard' | 'gourmet'
export type StaffRole = 'barista' | 'baker' | 'farmer' | 'dock'
export type TechId = 'pourover' | 'wheat_farming' | 'seaview_terrace' | 'culture_shops'
  | 'roasting' | 'gelato_craft' | 'logistics' | 'chain_ops'
  | 'cargo_trade' | 'ferry_net' | 'plaza_art' | 'grand_harbor'
export type EventId = 'cruise' | 'harvest' | 'fair' | 'export' | 'fog' | 'pirates'
export interface HarborEvent { id: EventId; remaining: number; duration: number; contract?: number; berth?: number }
export interface Tile { x: number; z: number }
export interface Building extends Tile { id: number; type: BuildingType; rot: Rotation; level: number; spentCoins: number }
export interface Quest { id: string; progress: number; done: boolean }
export interface SaveV2 extends Record<Stock, number> {
  version: 2
  seed: number
  coins: number
  rep: number
  simTime: number
  speed: Speed
  islets: number
  buildings: Building[]
  lastSettledAt: number
  lastIncomePerSec: number
  quests: Quest[]
  dayServed: number
  dayLattes: number
  production: Record<number, number>
  islandStock: Record<string, Inventory>
  starterCafe: number
  staff: Record<number, number[]>
  tech: Partial<Record<TechId, true>>
  prices: Partial<Record<Recipe, PriceTier>>
  event: HarborEvent | null
  eventCooldown: number
  eventDay: number
  eventsToday: number
  exports: number
  processed: number
  wageDue: number
  wageDay: number
  tutorial: number
  weatherOverride: Weather | null
}
export type Sfx = 'place' | 'invalid' | 'demolish' | 'coin' | 'order' | 'cup' | 'upgrade' | 'quest' | 'expand' | 'splash' | 'mill'
export type Command =
  | { kind: 'toast'; text: string }
  | { kind: 'spawnCoin'; at: Tile; amount: number }
  | { kind: 'bounce'; id: number }
  | { kind: 'playSfx'; sound: Sfx }
  | { kind: 'floatText'; at: Tile; text: string }
  | { kind: 'dust' | 'steam' | 'smoke' | 'firework' | 'spark' | 'splash' | 'debris'; at: Tile; count: number }
