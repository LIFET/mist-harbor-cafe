import './style.css'
import { Engine } from './game/Engine'

const canvas = document.querySelector<HTMLCanvasElement>('#harbor')!
const hud = document.querySelector<HTMLElement>('#hud')!
const context = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' })
if (context) {
  new Engine(canvas, hud, context)
} else {
  hud.innerHTML = '<section class="unsupported"><h1>雾港浮岛咖啡馆</h1><p>此浏览器未开启 WebGL 2。启用图形加速后可进入港口。</p></section>'
}
