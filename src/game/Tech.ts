import type { BuildingType, SaveV2, TechId } from '../types'

interface Technology {
  name: string
  tier: 1 | 2 | 3
  coins: number
  rep: number
  detail: string
  buildings?: BuildingType[]
  requires?: TechId
}
export const TECH: Record<TechId, Technology> = {
  pourover: { name: '精品手冲', tier: 1, coins: 55, rep: 2, detail: '咖啡馆可供应精品手冲' },
  wheat_farming: { name: '梯田麦作', tier: 1, coins: 65, rep: 2, detail: '解锁麦田', buildings: ['farm'] },
  seaview_terrace: { name: '海景露台', tier: 1, coins: 60, rep: 3, detail: '解锁海景露台', buildings: ['terrace'] },
  culture_shops: { name: '书香花艺', tier: 1, coins: 75, rep: 4, detail: '解锁书店与花房', buildings: ['bookstore', 'florist'] },
  roasting: { name: '深烘工坊', tier: 2, coins: 115, rep: 5, detail: '解锁焙烧坊', buildings: ['roastery'], requires: 'pourover' },
  gelato_craft: { name: '海港冰饮', tier: 2, coins: 120, rep: 6, detail: '解锁冰淇淋屋与冰窖', buildings: ['parlor', 'icehouse'], requires: 'culture_shops' },
  logistics: { name: '港口仓储', tier: 2, coins: 110, rep: 5, detail: '解锁仓库，总仓每种商品 +15', buildings: ['warehouse'], requires: 'wheat_farming' },
  chain_ops: { name: '连锁运营', tier: 2, coins: 145, rep: 7, detail: '咖啡馆出餐速度 +20%', requires: 'seaview_terrace' },
  cargo_trade: { name: '远洋贸易', tier: 3, coins: 185, rep: 10, detail: '解锁贸易商行与远洋码头', buildings: ['trader', 'harbor'], requires: 'logistics' },
  ferry_net: { name: '群岛渡轮', tier: 3, coins: 175, rep: 9, detail: '解锁渡轮码头，渡轮航速 +30%', buildings: ['ferry'], requires: 'chain_ops' },
  plaza_art: { name: '海港广场', tier: 3, coins: 165, rep: 9, detail: '解锁喷泉广场与音乐亭', buildings: ['fountain', 'bandstand'], requires: 'gelato_craft' },
  grand_harbor: { name: '盛港地标', tier: 3, coins: 225, rep: 12, detail: '解锁摩天轮，精品定价升至 1.35 倍', buildings: ['wheel'], requires: 'plaza_art' },
}
export const TECH_IDS = Object.keys(TECH) as TechId[]
const buildingTech = new Map<BuildingType, TechId>()
for (const id of TECH_IDS) for (const type of TECH[id].buildings ?? []) buildingTech.set(type, id)
export const requiredTech = (type: BuildingType) => buildingTech.get(type)
export function canResearch(state: SaveV2, id: TechId) {
  const { coins, rep, requires } = TECH[id]
  return !state.tech[id] && state.coins >= coins && state.rep >= rep && (!requires || state.tech[requires] === true)
}
