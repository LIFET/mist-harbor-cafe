import type { Building, BuildingType, Rotation } from '../types'

interface Item {
  name: string
  cost: number
  size: readonly [number, number]
  group: '经营' | '生产' | '港区' | '地标'
  description: string
}
export const CATALOG: Record<BuildingType, Item> = {
  path: { name: '小路', cost: 4, size: [1, 1], group: '港区', description: '让客人从码头走到咖啡馆。' },
  cafe: { name: '咖啡馆', cost: 40, size: [2, 2], group: '经营', description: '接待船客，用 1 份豆制作美式。' },
  kitchen: { name: '厨房', cost: 80, size: [2, 2], group: '经营', description: '解锁拿铁，制作时间缩短 30%。' },
  bakery: { name: '烘焙坊', cost: 70, size: [2, 2], group: '经营', description: '接待船客，供应可颂和海盐芝士蛋糕。' },
  garden: { name: '咖啡豆田', cost: 50, size: [2, 2], group: '生产', description: '每 12 秒产 1 份咖啡豆，可由仓库扩容。' },
  dairy: { name: '奶源牧场', cost: 55, size: [2, 2], group: '生产', description: '每 14 秒产 1 份牛奶，可由仓库扩容。' },
  mill: { name: '风车', cost: 90, size: [2, 2], group: '生产', description: '研磨小麦，邻接烘焙坊时加快出餐。' },
  table: { name: '露天咖啡桌', cost: 18, size: [1, 1], group: '经营', description: '入座的客人客单价 ×1.4。' },
  lamp: { name: '路灯', cost: 12, size: [1, 1], group: '港区', description: '夜间亮灯，提高附近客人的满意度。' },
  flower: { name: '花箱', cost: 8, size: [1, 1], group: '港区', description: '提高邻接店铺的客单价。' },
  lighthouse: { name: '灯塔', cost: 140, size: [2, 2], group: '港区', description: '缩短十格内码头的船只间隔，并驱散夜海袭扰。' },
  pier: { name: '木码头', cost: 30, size: [2, 1], group: '港区', description: '每座码头可同时停靠一艘船。' },
  farm: { name: '麦田', cost: 45, size: [2, 2], group: '生产', description: '种植小麦，供风车研磨。' },
  roastery: { name: '焙烧坊', cost: 85, size: [2, 2], group: '生产', description: '把原豆烘成烘焙豆，邻接豆田时加速。' },
  icehouse: { name: '冰窖', cost: 75, size: [2, 2], group: '生产', description: '制冰，供应海港冰淇淋。' },
  warehouse: { name: '港口仓库', cost: 95, size: [2, 2], group: '生产', description: '每种商品的总仓增加 15 格，邻接产线再扩容。' },
  parlor: { name: '冰淇淋屋', cost: 105, size: [2, 2], group: '经营', description: '邻接牧场或冰窖可供应冰淇淋，缺冰时供应奶昔。' },
  terrace: { name: '海景露台', cost: 42, size: [2, 1], group: '经营', description: '为邻接咖啡馆和冰淇淋屋增加两席和 18% 客单价。' },
  bookstore: { name: '海风书店', cost: 90, size: [2, 2], group: '经营', description: '让附近店铺的客人多等一会儿，每单额外获得声望。' },
  florist: { name: '玻璃花房', cost: 80, size: [2, 2], group: '经营', description: '提高邻接咖啡馆、烘焙坊和冰淇淋屋的售价和声望。' },
  trader: { name: '贸易商行', cost: 120, size: [2, 2], group: '港区', description: '邻接远洋码头或港口仓库时可接远洋出口单。' },
  harbor: { name: '远洋码头', cost: 110, size: [2, 1], group: '港区', description: '为远洋货轮提供装货泊位。' },
  ferry: { name: '渡轮码头', cost: 75, size: [2, 1], group: '港区', description: '增加附近航线的载客量和航速。' },
  fountain: { name: '喷泉广场', cost: 85, size: [2, 2], group: '港区', description: '提高四格内店铺的声望。' },
  wheel: { name: '观景摩天轮', cost: 220, size: [2, 2], group: '地标', description: '提高附近店铺的声望，灯火节时加倍。' },
  bandstand: { name: '音乐亭', cost: 135, size: [2, 2], group: '地标', description: '为附近店铺增加声望，市集活动期间加倍。' },
}
export const BUILD_ORDER = Object.keys(CATALOG) as BuildingType[]
export const footprint = (type: BuildingType, rot: Rotation): readonly [number, number] => {
  const [w, h] = CATALOG[type].size
  return rot % 180 === 0 ? [w, h] : [h, w]
}
export function center(b: Pick<Building, 'type' | 'rot' | 'x' | 'z'>) {
  const [w, h] = footprint(b.type, b.rot)
  return { x: b.x + w / 2, z: b.z + h / 2 }
}
export const upgradeCost = (building: Building) => CATALOG[building.type].cost * 1.18 ** building.level
export const refund = (building: Building) => Math.floor(building.spentCoins * 0.7)
export const STARTER: Building[] = [
  ...[0, 1, 2].map((z, i): Building => ({ id: i + 1, type: 'path', x: 0, z, rot: 0, level: 1, spentCoins: 4 })),
  { id: 4, type: 'pier', x: 0, z: 3, rot: 90, level: 1, spentCoins: 30 },
]
export const GUIDE = { x: -2, z: 0 }
