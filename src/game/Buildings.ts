import { QUALITY, type Tier } from './Quality'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Building, BuildingType, Rotation, Tile } from '../types'
import { CATALOG, center, footprint } from './Catalog'
import { clay } from './Shaders'
import { overshoot } from './Juice'
import type { SynergyLink } from './Synergy'
import { Grid, islandAt, type Island } from './Grid'

export const PICK_LAYER = 3
const colors = {
  cream: '#f3e6d0', plaster: '#e6ceb1', roof: '#d45a3a', roofDark: '#9a4e3b', rose: '#db9680',
  dark: '#5d483a', timber: '#c48a5a', blond: '#e8b384', teal: '#3b736c', jade: '#79a399',
  green: '#4d794f', leaf: '#79a14d', stone: '#b9a789', ivory: '#fff1d5', blue: '#608187', berry: '#c9483e', gold: '#f0bf55', slate: '#537080', aqua: '#80cad8',
}
type Paint = keyof typeof colors
const materials = Object.fromEntries(Object.entries(colors).map(([name, color]) => [name, clay(color)])) as Record<Paint, T.MeshStandardMaterial>
const glass = new T.MeshPhysicalMaterial({ color: '#5f9b9c', roughness: .15, transmission: 0, emissive: '#ffc078' })
const greenhouse = clay('#8bd2b1', { transparent: true, opacity: .4, depthWrite: false, side: T.DoubleSide })
const gondola = clay('#fff1d5', { emissive: '#ffc27d', emissiveIntensity: 0 })
const windowLight = clay('#717f78', { emissive: '#ffc078' })
const lanternLight = clay('#e2b867', { emissive: '#ffc078' })
const ovenLight = clay('#9a4831', { emissive: '#ff700e' })
const bill = clay('#d3ae72', { emissive: '#e69a42' })
const leaves = clay('#6f974c', {}, .055)
const festivalCloth = clay('#b96245', { emissive: '#ff9b55' }, .04)
const glassRing = clay('#72625a', { metalness: .4 })
const geometries = new Map<string, T.BufferGeometry>()
const ballGeo = new T.SphereGeometry(1, 9, 6)
const stoneGeo = new T.DodecahedronGeometry(1, 0)
const hitGeo = new T.BoxGeometry(1, 1, 1)
const hitMat = new T.MeshBasicMaterial()
const shadowGeo = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
const shadowMat = new T.ShaderMaterial({
  transparent: true, depthWrite: false, uniforms: { opacity: { value: .32 } },
  vertexShader: `varying vec2 p; void main(){p=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform float opacity; varying vec2 p; void main(){float a=1.-smoothstep(.22,.51,length((p-.5)*vec2(1.,1.2)));gl_FragColor=vec4(.087,.124,.084,a*opacity);}`,
})

function geometry(key: string, make: () => T.BufferGeometry) {
  if (!geometries.has(key)) geometries.set(key, make())
  return geometries.get(key)!
}

function mesh(parent: T.Group, geo: T.BufferGeometry, mat: Paint | T.Material, x: number, y: number, z: number) {
  const part = new T.Mesh(geo, typeof mat === 'string' ? materials[mat] : mat)
  part.position.set(x, y, z)
  part.castShadow = part.receiveShadow = true
  parent.add(part)
  return part
}

function box(parent: T.Group, w: number, h: number, d: number, x: number, y: number, z: number, mat: Paint | T.Material, r = .045) {
  return mesh(parent, geometry(`b${w},${h},${d},${r}`, () => new RoundedBoxGeometry(w, h, d, 2, r)), mat, x, y, z)
}

function cyl(parent: T.Group, a: number, b: number, h: number, x: number, y: number, z: number, mat: Paint | T.Material, n = 10) {
  return mesh(parent, geometry(`c${a},${b},${h},${n}`, () => new T.CylinderGeometry(a, b, h, n)), mat, x, y, z)
}

function ball(parent: T.Group, x: number, y: number, z: number, sx: number, sy: number, sz: number, mat: Paint | T.Material, faceted = false) {
  const item = mesh(parent, faceted ? stoneGeo : ballGeo, mat, x, y, z)
  item.scale.set(sx, sy, sz)
  return item
}
function group(parent: T.Group, x = 0, y = 0, z = 0) {
  const child = new T.Group()
  child.position.set(x, y, z)
  parent.add(child)
  return child
}

function segment(parent: T.Group, a: T.Vector3, b: T.Vector3, radius: number, mat: Paint) {
  const middle = a.clone().lerp(b, .5)
  const item = cyl(parent, radius, radius, a.distanceTo(b), middle.x, middle.y, middle.z, mat, 6)
  item.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), b.clone().sub(a).normalize())
  return item
}

function windowPane(g: T.Group, x: number, y: number, z: number, w: number, h: number, angle: number, mat: T.Material) {
  const front = group(g, x, y, z)
  front.rotation.y = angle
  box(front, w + .105, h + .105, .08, 0, 0, 0, 'timber', .025)
  box(front, w, h, .055, 0, 0, .046, mat, .017)
  box(front, .032, h, .028, 0, 0, .081, 'ivory', .008)
  box(front, w, .028, .028, 0, 0, .081, 'ivory', .008)
  box(front, w + .135, .063, .15, 0, -h / 2 - .044, .036, 'blond', .018)
}

function roof(g: T.Group, wide: number, deep: number, height: number, paint: Paint) {
  const pitch = .52
  const half = deep / 2 + .12
  const length = half / Math.cos(pitch)
  const ends = new T.Shape()
  ends.moveTo(-deep / 2, 0)
  ends.lineTo(deep / 2, 0)
  ends.lineTo(0, Math.tan(pitch) * half)
  ends.closePath()
  const geo = geometry(`gable${wide},${deep}`, () => {
    const item = new T.ExtrudeGeometry(ends, { depth: wide, bevelEnabled: false })
    item.translate(0, 0, -wide / 2)
    item.rotateY(Math.PI / 2)
    return item
  })
  mesh(g, geo, 'plaster', 0, height - .035, 0)
  for (const side of [-1, 1]) {
    const slope = box(g, wide + .24, .115, length + .065, 0, height + Math.tan(pitch) * half / 2, side * half / 2, paint)
    slope.rotation.x = side * pitch
    for (let i = 0; i < 8; i++) {
      const seam = box(g, .018, .025, length - .03, (i - 3.5) * wide / 8, slope.position.y + .063, slope.position.z, paint, .008)
      seam.rotation.x = slope.rotation.x
    }
    box(g, wide + .27, .09, .08, 0, height + .005, side * half, 'roofDark')
  }
  box(g, wide + .22, .13, .12, 0, height + Math.tan(pitch) * half + .01, 0, 'roofDark')
}

function cup(g: T.Group, x: number, y: number, z: number, color: Paint = 'ivory') {
  cyl(g, .091, .091, .018, x, y, z, 'ivory')
  cyl(g, .056, .038, .062, x, y + .042, z, color)
  cyl(g, .047, .047, .008, x, y + .075, z, 'dark')
  const handle = mesh(g, geometry('handle', () => new T.TorusGeometry(.025, .009, 5, 9)), color, x + .055, y + .041, z)
  handle.rotation.y = .09
}

function pot(g: T.Group, x: number, z: number, flower: Paint = 'rose') {
  cyl(g, .105, .077, .16, x, .08, z, 'roof', 8)
  cyl(g, .113, .113, .027, x, .154, z, 'blond')
  ball(g, x, .22, z, .13, .09, .12, leaves)
  for (let i = 0; i < 3; i++) ball(g, x + Math.cos(i * 2.1) * .06, .283 + .025 * i, z + Math.sin(i * 2.1) * .06, .036, .028, .036, flower, true)
}

const signMaterials = new Map<string, T.MeshBasicMaterial>()
function sign(g: T.Group, word: string, face: T.Group, width: number, y: number) {
  let material = signMaterials.get(word)
  if (!material) {
    const canvas = document.createElement('canvas')
    canvas.width = 384
    canvas.height = 112
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#254d45'
    ctx.fillRect(0, 0, 384, 112)
    ctx.strokeStyle = '#e1c79b'
    ctx.lineWidth = 3
    ctx.strokeRect(9, 9, 366, 94)
    ctx.font = 'bold 47px Georgia, serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#f9e8c8'
    ctx.fillText(word, 192, 57)
    const map = new T.CanvasTexture(canvas)
    map.colorSpace = T.SRGBColorSpace
    material = new T.MeshBasicMaterial({ map })
    signMaterials.set(word, material)
  }
  box(face, width + .045, .255, .06, 0, y, .016, 'dark')
  mesh(face, geometry(`sign${width}`, () => new T.PlaneGeometry(width, .229)), material, 0, y, .052).castShadow = false
  g.userData.sign = true
}

function shop(root: T.Group, type: 'cafe' | 'kitchen' | 'bakery') {
  const g = group(root)
  const cafe = type === 'cafe', bakery = type === 'bakery'
  box(g, 1.82, .16, 1.71, 0, .08, 0, 'stone')
  box(g, 1.56, 1.21, 1.44, 0, .72, 0, cafe ? 'cream' : bakery ? 'plaster' : 'jade', .07)
  roof(g, 1.58, 1.45, 1.38, cafe ? 'roof' : bakery ? 'rose' : 'teal')
  for (const side of [-1, 1]) {
    box(g, .11, 1.13, .1, .75, .76, side * .65, 'timber')
    box(g, .11, 1.13, .1, -.75, .76, side * .65, 'timber')
    windowPane(g, -.29, .79, side * .733, .49, .4, side === 1 ? 0 : Math.PI, windowLight)
    if (cafe) windowPane(g, .37, .79, side * .733, .34, .38, side === 1 ? 0 : Math.PI, windowLight)
  }
  const face = group(g, .794, 0, 0)
  face.rotation.y = Math.PI / 2
  windowPane(face, .17, .73, .035, .79, .5, 0, cafe ? glass : windowLight)
  box(face, .31, .63, .075, -.47, .45, .024, 'dark')
  box(face, .21, .51, .092, -.47, .44, .047, 'teal')
  ball(face, -.413, .41, .104, .026, .026, .017, 'blond')
  box(face, .95, .078, .18, .16, .45, .095, 'timber')
  if (cafe) {
    for (let i = 0; i < 9; i++) {
      const section = box(face, .14, .072, .365, (i - 4) * .137, 1.043, .188, i % 2 ? 'ivory' : 'roof', .023)
      section.rotation.x = .22
      box(face, .14, .106, .06, (i - 4) * .137, .985, .365, i % 2 ? 'ivory' : 'roof', .027)
    }
    cup(face, .33, .5, .152)
    cup(face, .51, .5, .136, 'rose')
    pot(g, .59, .78)
    pot(g, -.64, .76, 'ivory')
  }
  sign(g, cafe ? 'CAFÉ' : bakery ? 'BAKERY' : 'CUISINE', face, cafe ? .78 : .94, 1.27)
  box(g, .31, .62, .3, -.49, 1.53, -.33, 'roofDark')
  box(g, .39, .115, .37, -.49, 1.88, -.33, 'stone')
  box(g, .215, .021, .193, -.49, 1.943, -.33, 'dark')
  if (bakery) {
    box(face, .43, .32, .092, .22, .227, .10, 'dark')
    box(face, .34, .22, .076, .22, .236, .14, ovenLight)
  }
  if (!cafe) {
    for (const side of [-1, 1]) {
      cyl(g, .12, .135, .24, .58, .12, side * .75, 'timber')
      cyl(g, .126, .126, .03, .58, .22, side * .75, 'dark')
    }
  }
  const lights = group(root)
  lights.userData.animated = true
  lights.position.set(.82, 1.16, -.61)
  box(lights, .087, .23, .095, 0, -.04, 0, 'dark')
  box(lights, .094, .127, .10, .019, -.045, 0, lanternLight)
  root.userData.lightOffset = new T.Vector3(1.18, .96, -.25)
}

function field(root: T.Group, dairy: boolean) {
  box(root, 1.84, .14, 1.84, 0, .07, 0, dairy ? 'leaf' : 'timber')
  for (const edge of [-1, 1]) {
    box(root, 1.87, .09, .09, 0, .13, edge * .88, 'blond')
    box(root, .09, .09, 1.87, edge * .88, .13, 0, 'blond')
  }
  if (!dairy) {
    for (let row = -1; row <= 1; row++) {
      box(root, .43, .09, 1.58, row * .52, .15, 0, 'dark')
      for (let i = -1; i <= 1; i++) {
        const x = row * .52, z = .5 * i
        ball(root, x, .33, z, .22, .22, .24, leaves, true)
        ball(root, x + .09, .39, z - .05, .13, .15, .16, leaves, true)
        for (let j = 0; j < 3; j++) ball(root, x + .14 * Math.cos(j * 2.1), .43 + j * .011, z + .15 * Math.sin(j * 2.1), .036, .036, .034, 'berry')
      }
    }
    return
  }
  for (const edge of [-1, 1]) for (const y of [.25, .39]) {
    box(root, 1.62, .055, .058, 0, y, edge * .88, 'timber')
    box(root, .058, .055, 1.62, edge * .88, y, 0, 'timber')
  }
  for (const x of [-.86, 0, .86]) for (const z of [-.86, 0, .86]) if (Math.abs(x) + Math.abs(z) > 0) {
    box(root, .10, .42, .10, x, .29, z, 'blond')
  }
  const sheep = []
  for (const side of [-1, 1]) {
    const animal = group(root, side * .38, .12, 0)
    animal.userData.animated = true
    ball(animal, 0, .24, 0, .175, .15, .23, 'ivory')
    ball(animal, 0, .28, -.205, .09, .095, .09, 'dark')
    for (const x of [-.1, .1]) {
      ball(animal, x, .303, -.222, .049, .025, .039, 'dark')
      for (const z of [-.10, .10]) cyl(animal, .023, .027, .14, x, .095, z, 'dark')
    }
    sheep.push(animal)
  }
  root.userData.sheep = sheep
}

function windmill(root: T.Group) {
  cyl(root, .54, .60, .13, 0, .065, 0, 'stone', 12)
  cyl(root, .36, .56, 1.48, 0, .8, 0, 'cream', 10)
  cyl(root, 0, .48, .63, 0, 1.8, 0, 'roof', 10)
  box(root, .32, .55, .081, .21, .35, .47, 'teal')
  windowPane(root, -.25, .86, .425, .25, .24, 0, windowLight)
  const blades = group(root, 0, 1.36, .47)
  blades.userData.animated = true
  for (let n = 0; n < 4; n++) {
    const blade = group(blades)
    blade.rotation.z = n * Math.PI / 2
    box(blade, .073, .95, .086, 0, .48, 0, 'dark')
    for (let i = 0; i < 6; i++) box(blade, .27, .071, .054, -.10, .34 + i * .111, .01, i % 3 ? 'blond' : 'timber')
    box(blade, .035, .64, .047, -.22, .612, .019, 'timber')
  }
  ball(blades, 0, 0, .037, .12, .12, .096, 'blond')
  root.userData.blades = blades
}

function lighthouse(root: T.Group) {
  cyl(root, .69, .76, .17, 0, .085, 0, 'stone', 14)
  for (let i = 0; i < 6; i++) cyl(root, .49 - i * .042, .53 - i * .042, .37, 0, .32 + i * .36, 0, i % 2 ? 'roof' : 'cream', 16)
  cyl(root, .47, .36, .16, 0, 2.32, 0, 'teal', 14)
  cyl(root, .3, .3, .39, 0, 2.58, 0, lanternLight, 12)
  for (let i = 0; i < 8; i++) {
    const t = i / 8 * Math.PI * 2
    cyl(root, .025, .025, .42, Math.cos(t) * .302, 2.59, Math.sin(t) * .302, 'dark', 6)
  }
  cyl(root, .045, .43, .34, 0, 2.94, 0, 'roof', 14)
  ball(root, 0, 3.14, 0, .06, .087, .06, 'blond')
  box(root, .31, .66, .13, 0, .45, .48, 'dark')
  box(root, .225, .52, .14, 0, .43, .50, 'teal')
  windowPane(root, 0, 1.35, .40, .17, .22, 0, windowLight)
  const pivot = group(root, 0, 2.59, 0)
  pivot.userData.animated = true
  const mat = new T.ShaderMaterial({
    transparent: true, blending: T.AdditiveBlending, side: T.DoubleSide, depthWrite: false,
    uniforms: { power: { value: 0 } },
    vertexShader: `varying vec3 v; void main(){v=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec3 v; uniform float power; void main(){float a=(1.-smoothstep(.05,7.6,v.y))*power;gl_FragColor=vec4(1.,.77,.43,a);}`,
  })
  const beamGeo = new T.CylinderGeometry(1.11, .08, 8, 20, 1, true).translate(0, 4, 0)
  const beam = new T.Mesh(beamGeo, mat)
  beam.rotation.z = -Math.PI / 2 - .11
  beam.position.x = .28
  pivot.add(beam)
  root.userData.lightOffset = new T.Vector3(0, 2.67, 0)
  root.userData.beam = beam
  root.userData.pivot = pivot
}

function dock(root: T.Group, starter: boolean) {
  const g = group(root, starter ? -.93 : 0)
  const span = starter ? 4.12 : 1.93
  const steps = starter ? 21 : 10
  for (let i = 0; i < steps; i++) {
    box(g, span / steps - .016, .112, .88, (i + .5) / steps * span - span * .5, .029, 0, i % 4 === 0 ? 'timber' : 'blond', .023)
  }
  for (const x of [-span * .42, span * .42, 0]) for (const z of [-.38, .38]) {
    cyl(g, .065, .075, .91, x, -.23, z, 'dark', 8)
    cyl(g, .078, .078, .055, x, .251, z, 'blond', 8)
  }
  const rope = group(root)
  rope.userData.animated = true
  rope.position.copy(g.position)
  for (const side of [-1, 1]) for (let j = 0; j < 6; j++) {
    const a = j / 6, b = (j + 1) / 6
    segment(rope, new T.Vector3((a - .5) * span * .83, .218 - .095 * Math.sin(Math.PI * a), side * .386),
      new T.Vector3((b - .5) * span * .83, .218 - .095 * Math.sin(Math.PI * b), side * .386), .016, 'ivory')
  }
  root.userData.rope = rope
  cyl(g, .125, .11, .235, span * .32, .185, -.29, 'timber')
  for (const y of [.115, .245]) cyl(g, .13, .13, .032, span * .32, y, -.29, 'dark')
}

function cargo(g: T.Group, x: number, z: number, y = .16) {
  box(g, .36, .26, .35, x, y + .13, z, 'timber', .027)
  box(g, .39, .06, .39, x, y + .26, z, 'blond', .02)
  cyl(g, .125, .112, .30, x + .31, y + .15, z, 'roofDark')
  for (const dy of [.06, .24]) cyl(g, .135, .135, .033, x + .31, y + dy, z, 'dark')
}

function parasol(g: T.Group, x: number, z: number, paint: Paint) {
  cyl(g, .024, .028, .9, x, .66, z, 'timber', 6)
  cyl(g, .03, .42, .22, x, 1.13, z, paint, 10)
  cyl(g, .42, .40, .075, x, 1.011, z, 'ivory', 10)
  ball(g, x, 1.26, z, .055, .058, .055, paint)
}

function annex(root: T.Group, type: 'roastery' | 'warehouse' | 'parlor' | 'bookstore' | 'trader') {
  const [wall, shade, title] = {
    roastery: ['roofDark', 'dark', 'ROAST'], warehouse: ['timber', 'teal', 'CARGO'],
    parlor: ['cream', 'rose', 'GELATO'], bookstore: ['timber', 'teal', 'BOOKS'],
    trader: ['stone', 'blue', 'TRADE'],
  }[type] as [Paint, Paint, string]
  box(root, 1.85, .14, 1.79, 0, .07, 0, 'stone')
  box(root, 1.58, 1.07, 1.36, 0, .665, -.04, wall, .075)
  roof(root, 1.56, 1.40, 1.2, shade)
  const face = group(root, .8, 0, -.04)
  face.rotation.y = Math.PI / 2
  for (const x of [-.63, .63]) box(face, .085, 1.04, .13, x, .67, .015, 'dark')
  if (type === 'warehouse' || type === 'trader') {
    box(face, .64, .77, .10, 0, .51, .01, 'dark', .09)
    if (type === 'trader') {
      const arch = cyl(face, .32, .32, .08, 0, .88, .03, 'dark', 14)
      arch.rotation.x = Math.PI / 2
      box(face, .46, .56, .10, 0, .43, .085, 'teal')
    } else {
      for (let j = -2; j <= 2; j++) box(face, .10, .72, .10, j * .12, .51, .08, 'blond', .02)
      box(face, .61, .065, .11, 0, .63, .12, 'roofDark')
    }
    cargo(root, -.5, .70, .14)
  } else {
    windowPane(face, .14, .67, .038, .7, .47, 0, windowLight)
    box(face, .26, .62, .10, -.46, .45, .01, shade)
  }
  sign(root, title, face, .91, 1.12)
  windowPane(root, -.34, .68, .65, .42, .4, 0, windowLight)
  if (type === 'roastery') {
    box(root, .32, .92, .34, -.46, 1.28, -.33, 'roof')
    box(root, .43, .12, .45, -.46, 1.78, -.33, 'stone')
    box(root, .22, .015, .20, -.46, 1.847, -.33, 'dark')
    for (let i = 0; i < 5; i++) box(root, .28, .031, .014, -.46, .97 + i * .16, -.15, 'plaster', .005)
    const drum = new T.Group()
    const barrel = cyl(drum, .21, .21, .49, 0, 0, 0, 'dark')
    barrel.rotation.x = Math.PI / 2
    for (let j = 0; j < 4; j++) {
      const a = j * Math.PI / 2
      box(drum, .055, .055, .44, Math.cos(a) * .2, Math.sin(a) * .2, 0, 'timber')
    }
    root.userData.drum = movingPart(root, drum, -.53, .47, .67)
  }
  if (type === 'parlor') {
    for (let i = 0; i < 9; i++) {
      const stripe = box(face, .143, .065, .32, (i - 4) * .142, .89, .19, i % 2 ? 'rose' : 'ivory', .02)
      stripe.rotation.x = .21
    }
    cyl(root, .22, .035, .43, .31, 1.63, .05, 'timber')
    ball(root, .31, 1.91, .05, .25, .22, .24, 'rose')
    ball(root, .30, 2.08, .02, .14, .13, .14, 'jade')
  }
  if (type === 'bookstore') {
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < 7; i++) box(face, .058, .104 + i % 3 * .022, .05, i * .079 - .1, .55 + row * .21, .12,
        (['teal', 'roof', 'ivory', 'berry'] as const)[(i + row) % 4], .006)
      box(face, .66, .026, .072, .15, .48 + row * .21, .13, 'dark', .007)
    }
  }
  root.userData.lightOffset = new T.Vector3(.94, .78, .03)
}

function movingPart(root: T.Group, part: T.Group, x = 0, y = 0, z = 0) {
  compact(part)
  part.userData.animated = true
  part.position.set(x, y, z)
  root.add(part)
  return part
}

function expansion(root: T.Group, type: BuildingType) {
  switch (type) {
    case 'roastery': case 'warehouse': case 'parlor': case 'bookstore': case 'trader':
      annex(root, type); break
    case 'farm': {
      box(root, 1.86, .14, 1.86, 0, .07, 0, 'roofDark')
      const wheat = new T.Group()
      for (let row = 0; row < 5; row++) {
        const z = (row - 2) * .32
        box(root, 1.64, .08, .21, 0, .16, z, 'dark')
        for (let i = 0; i < 7; i++) {
          const x = (i - 3) * .229, h = .33 + .08 * Math.sin(i * 2 + row)
          cyl(wheat, .013, .022, h, x, h / 2, z, 'blond', 5)
          ball(wheat, x, h, z, .052, .105, .045, i % 3 ? 'gold' : 'ivory', true)
        }
      }
      root.userData.wheat = movingPart(root, wheat, 0, .16, 0)
      break
    }
    case 'icehouse': {
      box(root, 1.86, .16, 1.83, 0, .08, 0, 'stone')
      const vault = cyl(root, .71, .71, 1.44, 0, .47, 0, 'blue', 12)
      vault.rotation.x = Math.PI / 2
      box(root, 1.47, .34, 1.45, 0, .25, 0, 'slate')
      for (const z of [-.62, .2, .65]) {
        const lip = cyl(root, .75, .75, .08, 0, .48, z, 'slate', 12)
        lip.rotation.x = Math.PI / 2
      }
      box(root, .53, .7, .1, 0, .47, .74, 'dark', .10)
      box(root, .39, .56, .11, 0, .42, .81, 'jade', .06)
      for (let i = 0; i < 3; i++) box(root, .22, .21, .22, .57, .24 + i * .105, .78 - i * .11, 'aqua', .033).rotation.y = i * .43
      break
    }
    case 'terrace': {
      for (let n = 0; n < 12; n++) box(root, .15, .16, .91, (n - 5.5) * .157, .16, 0, n % 3 ? 'blond' : 'timber', .02)
      for (const x of [-.84, 0, .84]) {
        box(root, .065, .42, .065, x, .34, -.41, 'timber', .012)
        box(root, .13, .19, .12, x, .085, .33, 'dark')
      }
      box(root, 1.86, .062, .062, 0, .53, -.41, 'timber', .011)
      for (const x of [-.51, .51]) {
        parasol(root, x, .03, x < 0 ? 'teal' : 'rose')
        cyl(root, .20, .20, .053, x + .06, .49, .02, 'cream')
        cup(root, x + .13, .52, .04)
      }
      break
    }
    case 'florist': {
      box(root, 1.82, .13, 1.8, 0, .065, 0, 'stone')
      for (const x of [-.7, 0, .7]) for (const z of [-.68, .68]) {
        box(root, .067, 1.15, .069, x, .69, z, 'blond')
        pot(root, x * .73, z * .53, x < 0 ? 'gold' : z < 0 ? 'berry' : 'rose')
      }
      box(root, 1.39, .65, .028, 0, .79, -.685, greenhouse)
      for (const x of [-.7, .7]) box(root, .028, .62, 1.35, x, .79, 0, greenhouse)
      for (const z of [-1, 1]) {
        box(root, 1.47, .055, .85, 0, 1.37, z * .365, greenhouse).rotation.x = z * .39
        box(root, 1.51, .07, .073, 0, 1.19, z * .72, 'timber')
      }
      box(root, 1.5, .065, .075, 0, 1.54, 0, 'blond')
      break
    }
    case 'harbor': case 'ferry': {
      dock(root, false)
      if (type === 'harbor') {
        box(root, .47, .20, .62, -.53, .23, 0, 'stone')
        box(root, .15, 1.23, .16, -.52, .88, -.09, 'dark')
        box(root, 1.3, .12, .15, -.05, 1.46, -.09, 'timber').rotation.z = .19
        const a = new T.Vector3(-.52, 1.02, -.09), b = new T.Vector3(.24, 1.53, -.09)
        segment(root, a, b, .047, 'timber')
        cyl(root, .018, .018, .64, .53, 1.19, -.09, 'dark', 5)
        box(root, .23, .17, .24, .53, .81, -.09, 'blond')
        cargo(root, -.02, .24)
      } else {
        box(root, .67, .66, .63, -.43, .47, 0, 'ivory')
        windowPane(root, -.43, .55, .327, .4, .24, 0, windowLight)
        for (let i = 0; i < 7; i++) box(root, .13, .10, .81, -.83 + i * .13, .84, .03, i % 2 ? 'blue' : 'ivory', .018)
        sign(root, 'FERRY', group(root, -.43, 0, .36), .56, .78)
      }
      break
    }
    case 'fountain': {
      cyl(root, .94, .98, .13, 0, .065, 0, 'stone', 12)
      cyl(root, .67, .74, .22, 0, .23, 0, 'ivory', 12)
      cyl(root, .59, .59, .028, 0, .349, 0, 'aqua', 16)
      cyl(root, .16, .25, .51, 0, .55, 0, 'stone')
      cyl(root, .41, .26, .14, 0, .79, 0, 'ivory', 12)
      cyl(root, .35, .35, .022, 0, .87, 0, 'aqua', 12)
      cyl(root, .08, .12, .21, 0, .94, 0, 'stone')
      const droplets = new T.Group()
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4
        ball(droplets, Math.cos(a) * .29, .59 + i % 2 * .11, Math.sin(a) * .29, .034, .075, .034, 'aqua')
      }
      ball(droplets, 0, 1.17, 0, .036, .13, .036, 'aqua')
      root.userData.droplets = movingPart(root, droplets)
      break
    }
    case 'bandstand': {
      cyl(root, .82, .91, .19, 0, .095, 0, 'stone', 8)
      cyl(root, .77, .80, .09, 0, .223, 0, 'blond', 8)
      cyl(root, .10, .88, .42, 0, 1.49, 0, 'teal', 8)
      cyl(root, .87, .85, .067, 0, 1.275, 0, 'timber', 8)
      for (let i = 0; i < 8; i++) {
        const a = (i + .5) * Math.PI / 4, x = Math.cos(a) * .69, z = Math.sin(a) * .69
        cyl(root, .032, .042, 1.02, x, .77, z, 'timber', 6)
        ball(root, x * .78, 1.159, z * .78, .078, .10, .077, lanternLight)
      }
      ball(root, 0, 1.73, 0, .076, .09, .074, 'gold')
      break
    }
    case 'wheel': {
      box(root, 1.8, .17, 1.8, 0, .085, 0, 'stone')
      for (const z of [-.31, .31]) for (const x of [-.69, .69]) {
        segment(root, new T.Vector3(x, .17, z), new T.Vector3(0, 1.41, z * .4), .057, 'timber')
      }
      const rim = new T.Group()
      mesh(rim, geometry('wheel-rim', () => new T.TorusGeometry(.91, .045, 6, 32)), 'ivory', 0, 0, 0)
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4
        segment(rim, new T.Vector3(), new T.Vector3(Math.cos(a) * .89, Math.sin(a) * .89, 0), .028, 'timber')
      }
      ball(rim, 0, 0, .04, .14, .14, .10, lanternLight)
      root.userData.wheel = movingPart(root, rim, 0, 1.43, .12)
      const seats = new T.InstancedMesh(geometry('wheel-seat', () => new RoundedBoxGeometry(.26, .21, .31, 1, .065)), gondola, 8)
      for (let i = 0; i < 8; i++) seats.setColorAt(i, new T.Color(['#d96d57', '#7faea2', '#f0c16e', '#e19a9c'][i % 4]))
      seats.instanceMatrix.setUsage(T.DynamicDrawUsage)
      seats.boundingSphere = new T.Sphere(new T.Vector3(0, 1.43, .12), 1.3)
      root.userData.gondolas = seats
      root.add(seats)
      positionGondolas(seats, 0)
      break
    }
  }
}

const gondolaMatrix = new T.Matrix4()
function positionGondolas(seats: T.InstancedMesh, angle: number) {
  for (let i = 0; i < 8; i++) {
    const a = angle + i * Math.PI / 4
    seats.setMatrixAt(i, gondolaMatrix.makeTranslation(Math.cos(a) * .91, 1.36 + Math.sin(a) * .91, .15))
  }
  seats.instanceMatrix.needsUpdate = true
}

function model(type: BuildingType, starter: boolean) {
  const root = new T.Group()
  switch (type) {
    case 'cafe': case 'kitchen': case 'bakery': shop(root, type); break
    case 'garden': case 'dairy': field(root, type === 'dairy'); break
    case 'mill': windmill(root); break
    case 'lighthouse': lighthouse(root); break
    case 'pier': dock(root, starter); break
    case 'path':
      for (let i = 0; i < 6; i++) box(root, .86 - i % 2 * .05, .09, .145, 0, .035, (i - 2.5) * .16, i % 3 ? 'blond' : 'timber', .028)
      break
    case 'flower': {
      box(root, .76, .235, .44, 0, .122, 0, 'roofDark')
      box(root, .81, .07, .48, 0, .226, 0, 'timber')
      box(root, .705, .028, .38, 0, .267, 0, 'dark')
      const buds = new T.InstancedMesh(ballGeo, clay('#ffffff', {}, .035), 12)
      const marker = new T.Object3D()
      for (let i = 0; i < 12; i++) {
        const x = (i % 4 - 1.5) * .16, z = (Math.floor(i / 4) - 1) * .115
        ball(root, x, .301, z, .09, .065, .079, leaves)
        marker.position.set(x, .36 + Math.sin(i * 2) * .03, z)
        marker.scale.set(.055, .036, .055)
        marker.updateMatrix()
        buds.setMatrixAt(i, marker.matrix)
        buds.setColorAt(i, new T.Color(['#e69496', '#fdd488', '#e7c8dc'][i % 3]))
      }
      buds.instanceMatrix.needsUpdate = true
      if (buds.instanceColor) buds.instanceColor.needsUpdate = true
      root.add(buds)
      break
    }
    case 'lamp': {
      cyl(root, .15, .18, .075, 0, .04, 0, glassRing)
      cyl(root, .034, .05, 1.13, 0, .57, 0, glassRing)
      cyl(root, .135, .115, .2, 0, 1.185, 0, lanternLight, 7)
      cyl(root, .025, .175, .12, 0, 1.34, 0, glassRing, 7)
      for (let i = 0; i < 4; i++) {
        const a = Math.PI * i / 2
        cyl(root, .014, .014, .24, Math.cos(a) * .113, 1.17, Math.sin(a) * .113, glassRing, 5)
      }
      root.userData.lightOffset = new T.Vector3(0, 1.16, 0)
      break
    }
    case 'table': {
      cyl(root, .33, .34, .052, -.065, .46, 0, 'cream')
      cyl(root, .049, .062, .44, -.065, .23, 0, 'timber')
      cyl(root, .162, .18, .064, -.065, .048, 0, 'dark')
      cyl(root, .022, .032, 1.03, -.14, .56, 0, 'timber')
      const canopy = new T.CylinderGeometry(.043, .48, .225, 12, 1, true)
      const awning = mesh(root, canopy, clay('#c76653', { side: T.DoubleSide }, .033), -.14, 1.16, 0)
      awning.geometry.clearGroups()
      const order: T.Material[] = [awning.material, clay('#f2dab1', { side: T.DoubleSide }, .033)]
      for (let i = 0; i < 12; i++) awning.geometry.addGroup(i * 6, 6, i % 2)
      ;(awning as T.Mesh<T.BufferGeometry, T.Material | T.Material[]>).material = order
      ball(root, -.14, 1.294, 0, .048, .049, .047, 'blond')
      cup(root, -.16, .495, .137)
      cup(root, .025, .495, -.10, 'rose')
      for (const z of [-.35, .35]) {
        box(root, .22, .06, .18, .29, .235, z, 'jade')
        box(root, .22, .23, .043, .29, .335, z + Math.sign(z) * .078, 'teal')
        for (const x of [.212, .367]) cyl(root, .018, .025, .22, x, .115, z, 'timber', 6)
      }
      break
    }
    default: expansion(root, type)
  }
  return root
}

function compact(root: T.Group) {
  root.updateMatrixWorld(true)
  const buckets = new Map<string, { material: T.Material; pieces: T.BufferGeometry[]; cast: boolean }>()
  const add = (node: T.Object3D) => {
    if (node.userData.animated) return
    if (node instanceof T.Mesh && !(node instanceof T.InstancedMesh) && !Array.isArray(node.material)) {
      const key = node.material.uuid + String(node.castShadow)
      const bucket: { material: T.Material; pieces: T.BufferGeometry[]; cast: boolean } = buckets.get(key) ?? { material: node.material, pieces: [], cast: node.castShadow }
      const geo = node.geometry.index ? node.geometry.toNonIndexed() : node.geometry.clone()
      geo.applyMatrix4(node.matrixWorld)
      bucket.pieces.push(geo)
      buckets.set(key, bucket)
      node.removeFromParent()
      return
    }
    for (const child of [...node.children]) add(child)
  }
  add(root)
  for (const { pieces, material, cast } of buckets.values()) {
    const merged = pieces.length === 1 ? pieces[0] : mergeGeometries(pieces)!
    if (pieces.length > 1) pieces.forEach(geo => geo.dispose())
    const part = new T.Mesh(merged, material)
    part.castShadow = cast
    part.receiveShadow = true
    part.userData.merged = true
    root.add(part)
  }
}

interface View {
  root: T.Group; box: T.Mesh; age: number; birth: boolean; upgrade: number; remove: number
  elevation: number; island: Island | undefined; casters: T.Mesh[];
  shadow: T.Mesh; pillar: T.Mesh<T.CylinderGeometry, T.MeshBasicMaterial>; b: Building
}
const plinth = new T.CylinderGeometry(.21, .52, 2.5, 18, 1, true)
const focusGeo = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
function tileMark(color: string) {
  return new T.Mesh(focusGeo, new T.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { tint: { value: new T.Color(color) }, opacity: { value: .6 } },
    vertexShader: `varying vec2 p;void main(){p=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform vec3 tint; uniform float opacity; varying vec2 p;void main(){vec2 q=abs(p-.5);float line=max(q.x,q.y);float edge=smoothstep(.43,.48,line)*(1.-smoothstep(.488,.5,line));float cross=(1.-smoothstep(.017,.024,min(q.x,q.y)))*(1.-smoothstep(.05,.085,max(q.x,q.y)));gl_FragColor=vec4(tint,opacity*(.13+edge*.86+cross*.38));}`,
  }))
}

const LINK_STEPS = 12
const LINK_STROKES = 3
const LINK_VERTICES = LINK_STEPS * LINK_STROKES * 2

export class Buildings {
  readonly views = new Map<number, View>()
  readonly picks = new T.Group()
  readonly group = new T.Group()
  private ghost = new T.Group()
  private outline = tileMark('#ffe082')
  private ghostBody: T.Group | null = null
  private ghostKey = ''
  private mark = tileMark('#3ddc84')
  private linkGeometry = new T.BufferGeometry()
  private linkPosition = new T.BufferAttribute(new Float32Array(16 * LINK_VERTICES * 3), 3).setUsage(T.DynamicDrawUsage)
  private linkLines = new T.LineSegments(this.linkGeometry, new T.LineBasicMaterial({
    vertexColors: true, transparent: true, opacity: .96, depthTest: false, depthWrite: false, toneMapped: false,
  }))
  private lanterns = new T.Group()
  private ghostMaterial = new T.MeshStandardMaterial({
    color: '#8bd9a5', emissive: '#3ddc84', emissiveIntensity: .33, transparent: true,
    opacity: .55, depthWrite: false, roughness: .75,
  })
  private focusIsland: Island | undefined
  private invalidTime = 0
  private valid = true
  private ghostX = 0
  private ghostZ = 0
  private lights = Array.from({ length: QUALITY.High.maxPointLights }, () => new T.PointLight('#ffc078', 0, 4, 2))
  private spot = new T.SpotLight('#ffcf92', 0, 11, .19, .75, 1.3)
  private spotOffset = new T.Vector3()
  private nearest: (View | undefined)[] = [undefined, undefined]

  constructor(scene: T.Scene, private grid: Grid) {
    this.ghost.visible = this.outline.visible = this.linkLines.visible = false
    this.linkLines.frustumCulled = false
    this.linkLines.renderOrder = 7
    this.linkGeometry.setAttribute('position', this.linkPosition)
    const colors = new Float32Array(this.linkPosition.array.length)
    const mint = new T.Color('#2df393'), honey = new T.Color('#fff0a1'), paint = new T.Color()
    for (let i = 0; i < this.linkPosition.count; i++) {
      const lane = Math.floor((i % LINK_VERTICES) / (LINK_STEPS * 2))
      const along = i % (LINK_STEPS * 2) / (LINK_STEPS * 2 - 1)
      paint.copy(mint).lerp(honey, along * (lane === 1 ? .66 : .20))
        .multiplyScalar(lane === 1 ? 1.26 : .68).toArray(colors, i * 3)
    }
    this.linkGeometry.setAttribute('color', new T.BufferAttribute(colors, 3))
    scene.add(this.linkLines)
    this.mark.position.y = .085
    this.mark.renderOrder = 4
    this.ghost.add(this.mark)
    const wire = [new T.Vector3(-2.8, 1.7, -2.3), new T.Vector3(-1.9, .94, -2.3), new T.Vector3(-.85, .88, -2.3), new T.Vector3(.25, 1.68, -2.3)]
    const string = new T.CatmullRomCurve3(wire)
    mesh(this.lanterns, new T.TubeGeometry(string, 24, .012, 5), 'dark', 0, 0, 0)
    for (const i of [0, 3]) cyl(this.lanterns, .025, .038, 1.7, wire[i].x, .85, wire[i].z, 'timber')
    for (let i = 1; i < 8; i++) {
      const p = string.getPoint(i / 8)
      ball(this.lanterns, p.x, p.y - .102, p.z, .094, .10, .094, festivalCloth)
      cyl(this.lanterns, .036, .036, .047, p.x, p.y - .206, p.z, 'blond', 6)
    }
    this.spot.visible = false
    this.lights.forEach(light => { light.visible = false })
    scene.add(this.spot, this.spot.target, ...this.lights)
    scene.add(this.picks, this.group, this.ghost, this.outline, this.lanterns)
  }

  add(b: Building, animate: boolean) {
    const root = model(b.type, b.id === 4 && b.type === 'pier')
    compact(root)
    const casters: T.Mesh[] = []
    root.traverse(part => { if (part instanceof T.Mesh && part.castShadow) casters.push(part) })
    const island = islandAt(b.x, b.z)
    for (const part of casters) part.castShadow = island === this.focusIsland
    const pos = center(b)
    const [w, h] = footprint(b.type, b.rot)
    const elevation = this.grid.buildingElevation(b.type, b.x, b.z, b.rot)
    const foundation = new T.Group()
    for (let dz = 0; dz < h; dz++) for (let dx = 0; dx < w; dx++) {
      const depth = elevation - this.grid.elevation(b.x + dx, b.z + dz)
      if (depth > 0) box(foundation, .99, depth + .06, .99, dx + .5 - w / 2, -depth / 2, dz + .5 - h / 2, 'stone')
    }
    foundation.rotateY(-b.rot * Math.PI / 180)
    root.add(foundation)
    root.position.set(pos.x, elevation + (animate ? .8 : 0), pos.z)
    root.rotation.y = b.rot * Math.PI / 180
    const hit = new T.Mesh(hitGeo, hitMat)
    hit.visible = false
    hit.layers.set(PICK_LAYER)
    const height = b.type === 'path' ? .16 : b.type === 'lighthouse' ? 2.9 : b.type === 'wheel' || b.type === 'parlor' ? 2.25 : 1.2
    hit.position.set(pos.x, elevation + height * .5, pos.z)
    hit.scale.set(w * .95, height, h * .95)
    hit.updateMatrixWorld()
    hit.userData.id = b.id
    this.picks.add(hit)
    const shadow = new T.Mesh(shadowGeo, shadowMat)
    shadow.position.set(pos.x, elevation + .014, pos.z)
    shadow.scale.set(w * 1.17, 1, h * 1.25)
    shadow.visible = b.type !== 'path' && b.type !== 'pier'
    const pillar = new T.Mesh(plinth, new T.MeshBasicMaterial({
      color: '#ffdc83', transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide,
    }))
    pillar.position.set(pos.x, elevation + 1.25, pos.z)
    pillar.visible = false
    this.group.add(root, shadow, pillar)
    this.views.set(b.id, { root, box: hit, age: 0, birth: animate, upgrade: -1, remove: -1, shadow, pillar, b, elevation, island, casters })
  }

  setFocus(island: Island) {
    if (this.focusIsland === island) return
    this.focusIsland = island
    for (const view of this.views.values()) {
      for (const part of view.casters) part.castShadow = view.remove < 0 && view.island === island
    }
  }

  private dispose(root: T.Group) {
    root.traverse(child => {
      if (child instanceof T.Mesh && child.userData.merged) child.geometry.dispose()
    })
    root.removeFromParent()
  }

  remove(id: number) {
    const v = this.views.get(id)
    if (!v) return
    v.box.removeFromParent()
    for (const part of v.casters) part.castShadow = false
    v.remove = 0
  }

  upgrade(id: number) {
    const v = this.views.get(id)
    if (v) v.upgrade = 0
  }

  highlight(b: Building | undefined, selected: boolean) {
    this.outline.visible = Boolean(b)
    if (!b) return
    const p = center(b), [w, h] = footprint(b.type, b.rot)
    this.outline.position.set(p.x, this.grid.buildingElevation(b.type, b.x, b.z, b.rot) + .089, p.z)
    this.outline.scale.set(w, 1, h)
    this.outline.material.uniforms.tint.value.set(selected ? '#ffe082' : '#fff2bf')
    this.outline.material.uniforms.opacity.value = selected ? .95 : .45
  }

  showGhost(type: BuildingType | null, tile: Tile | null, rot: Rotation, valid: boolean) {
    this.ghost.visible = Boolean(type && tile)
    if (!type || !tile) return
    if (this.ghostKey !== type) {
      if (this.ghostBody) this.dispose(this.ghostBody)
      const item = model(type, false)
      // Ghosts share the construction model and footprint; lights and transparent special effects are excluded.
      item.traverse(child => {
        if (child instanceof T.Light) child.visible = false
        if (child instanceof T.Mesh) {
          if (child === item.userData.beam) child.visible = false
          child.material = this.ghostMaterial
          child.castShadow = child.receiveShadow = false
          child.renderOrder = 3
        }
      })
      compact(item)
      item.children.forEach(child => { child.renderOrder = 3 })
      this.ghost.add(item)
      this.ghostBody = item
      this.ghostKey = type
    }
    const [w, h] = footprint(type, rot)
    this.ghostX = tile.x + w * .5
    this.ghostZ = tile.z + h * .5
    this.ghost.position.set(this.ghostX, this.grid.buildingElevation(type, tile.x, tile.z, rot), this.ghostZ)
    this.mark.scale.set(w, 1, h)
    this.ghostBody!.rotation.y = rot * Math.PI / 180
    this.valid = valid
  }

  showSynergy(site: Parameters<typeof center>[0] | null, links: readonly SynergyLink[]) {
    let vertex = 0
    if (site) {
      const origin = center(site)
      const startY = .52 + this.grid.buildingElevation(site.type, site.x, site.z, site.rot)
      for (const link of links) {
        const target = link.target
        if (!target || vertex >= this.linkPosition.count) continue
        const end = center(target)
        const endY = .55 + this.grid.buildingElevation(target.type, target.x, target.z, target.rot)
        const distance = Math.hypot(end.x - origin.x, end.z - origin.z) || 1
        const sideX = (end.z - origin.z) / distance, sideZ = (origin.x - end.x) / distance
        for (let lane = -1; lane <= 1; lane++) {
          const offset = lane * .035
          for (let step = 0; step < LINK_STEPS; step++) for (let k = 0; k < 2; k++) {
            const t = (step + k) / LINK_STEPS
            this.linkPosition.setXYZ(vertex++, T.MathUtils.lerp(origin.x, end.x, t) + sideX * offset,
              T.MathUtils.lerp(startY, endY, t) + Math.sin(t * Math.PI) * 1.10 + offset * .5,
              T.MathUtils.lerp(origin.z, end.z, t) + sideZ * offset)
          }
        }
      }
    }
    this.linkGeometry.setDrawRange(0, vertex)
    this.linkPosition.needsUpdate = vertex > 0
    this.linkLines.visible = vertex > 0
    return vertex / LINK_VERTICES
  }

  reject() { this.invalidTime = .36 }

  update(dt: number, t: number, night: number, festival: boolean, tier: Tier, focus: T.Vector3) {
    gondola.emissiveIntensity = night * (festival ? 1.9 : .72)
    glass.emissiveIntensity = 2.15 * night
    windowLight.emissiveIntensity = 2.8 * night
    lanternLight.emissiveIntensity = 3.2 * night
    bill.emissiveIntensity = 1.2 + .3 * Math.sin(t * 2)
    ovenLight.emissiveIntensity = .51 + .35 * Math.sin(t * 3.1)
    festivalCloth.emissiveIntensity = festival ? 1.45 + .4 * Math.sin(t * 2.4) : night * .42
    shadowMat.uniforms.opacity.value = tier === 'Low' ? .37 : .24
    this.invalidTime = Math.max(0, this.invalidTime - dt)
    if (this.ghost.visible) {
      const valid = this.valid && !this.invalidTime
      this.ghostMaterial.color.set(valid ? '#61cb8c' : '#dd725b')
      this.ghostMaterial.emissive.set(valid ? '#3ddc84' : '#ff5252')
      this.ghostMaterial.opacity = .47 + .08 * Math.sin(t * 4.5)
      this.mark.material.uniforms.tint.value.set(valid ? '#56eea7' : '#ff645e')
      this.mark.material.uniforms.opacity.value = .8 + .16 * Math.sin(t * 4.5)
      this.ghost.position.x = this.ghostX + (valid ? 0 : Math.sin(t * 52) * .027)
      this.ghost.position.z = this.ghostZ
    }
    const budget = QUALITY[tier]
    const activeLights = night > .05 ? budget.maxPointLights : 0
    this.nearest.fill(undefined)
    let firstDistance = Infinity, secondDistance = Infinity
    let beacon: View | undefined
    let beaconDistance = 18 ** 2
    for (const [id, v] of this.views) {
      v.age += dt
      const { root } = v
      if (v.remove >= 0) {
        v.remove += dt
        root.scale.setScalar(1 - Math.min(1, v.remove / .25) * .8)
        if (v.remove >= .25) {
          this.dispose(root)
          v.shadow.removeFromParent()
          v.pillar.removeFromParent()
          v.pillar.material.dispose()
          this.views.delete(id)
          continue
        }
      } else if (v.birth && v.age < .87) {
        const spring = overshoot(v.age)
        root.position.y = v.elevation + Math.max(0, (1 - spring) * .8)
        root.scale.setScalar(.88 + spring * .12)
      } else if (v.birth) {
        root.position.y = v.elevation
        root.scale.setScalar(1)
        v.birth = false
      }
      if (v.upgrade >= 0) {
        v.upgrade += dt
        v.pillar.visible = v.upgrade < .61
        v.pillar.material.opacity = .5 * (1 - Math.min(1, v.upgrade / .61))
        if (v.upgrade < .22 && v.remove < 0) root.scale.setScalar(1 + Math.sin(v.upgrade / .22 * Math.PI) * .06)
        else if (v.remove < 0) root.scale.setScalar(1)
        if (!v.pillar.visible) v.upgrade = -1
      }
      const distance = (root.position.x - focus.x) ** 2 + (root.position.z - focus.z) ** 2
      if (activeLights && root.userData.lightOffset && v.remove < 0) {
        if (distance < firstDistance) {
          secondDistance = firstDistance
          this.nearest[1] = this.nearest[0]
          firstDistance = distance
          this.nearest[0] = v
        } else if (distance < secondDistance) {
          secondDistance = distance
          this.nearest[1] = v
        }
      }
      if (root.userData.beam) {
        root.userData.beam.visible = night > .09 && distance <= 22 ** 2
        if (tier === 'High' && night > .1 && distance < beaconDistance && v.remove < 0) {
          beacon = v
          beaconDistance = distance
        }
      }
      if (distance > 22 ** 2) continue
      if (tier !== 'Low') {
        if (root.userData.wheat) root.userData.wheat.rotation.z = Math.sin(t * 1.77 + id) * .055
        if (root.userData.drum) root.userData.drum.rotation.z = t * 1.4
        if (root.userData.droplets) root.userData.droplets.position.y = Math.sin(t * 3.1) * .075
        if (root.userData.wheel) {
          const angle = root.userData.wheel.rotation.z + dt * .38
          root.userData.wheel.rotation.z = angle
          positionGondolas(root.userData.gondolas, angle)
        }
      }
      if (root.userData.blades) root.userData.blades.rotation.z = t * .8
      if (root.userData.rope) root.userData.rope.rotation.z = Math.sin(t * 1.2) * .035
      if (root.userData.sheep) {
        for (const [i, sheep] of (root.userData.sheep as T.Group[]).entries()) {
          sheep.position.z = Math.sin(t * .66 + i * 2.1) * .48
          sheep.position.y = .12 + Math.abs(Math.sin(t * 5 + i)) * .023
          sheep.rotation.y = Math.cos(t * .66 + i * 2.1) > 0 ? Math.PI : 0
        }
      }
      if (root.userData.beam) {
        root.userData.pivot.rotation.y = -t * .55 + 1.48
        root.userData.beam.material.uniforms.power.value = night * .29
      }
    }
    this.lights.forEach((light, index) => {
      const view = this.nearest[index]
      light.visible = Boolean(view)
      light.intensity = view ? night * (view.b.type === 'lighthouse' ? 16 : 8.2) : 0
      if (view) light.position.copy(view.root.localToWorld(this.spotOffset.copy(view.root.userData.lightOffset)))
    })
    this.spot.visible = Boolean(beacon)
    this.spot.intensity = beacon ? night * 22 : 0
    if (beacon) {
      const pivot = beacon.root.userData.pivot as T.Group
      this.spot.position.copy(pivot.localToWorld(this.spotOffset.set(.15, 0, 0)))
      this.spot.target.position.copy(pivot.localToWorld(this.spotOffset.set(8, -1.3, 0)))
    }
  }
}
