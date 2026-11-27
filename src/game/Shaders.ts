import * as T from 'three'
import { ISLANDS } from './Grid'

export const windClock = { value: 0 }
export function clay(color: T.ColorRepresentation, options: T.MeshStandardMaterialParameters = {}, sway = 0) {
  const material = new T.MeshStandardMaterial({ color, roughness: 0.73, metalness: 0, ...options })
  material.onBeforeCompile = shader => {
    shader.uniforms.harborTime = windClock
    shader.vertexShader = 'uniform float harborTime; varying vec3 vHarborWorld;\n' + shader.vertexShader
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vec4 harborOrigin = vec4(0.,0.,0.,1.);
      #ifdef USE_INSTANCING
        harborOrigin = instanceMatrix * harborOrigin;
      #endif
      harborOrigin = modelMatrix * harborOrigin;
      transformed.x += sin(harborTime * 1.4 + harborOrigin.x + harborOrigin.z * .3) * ${sway.toFixed(4)} * max(0.,position.y + .3);
      vec4 harborP = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        harborP = instanceMatrix * harborP;
      #endif
      vHarborWorld = (modelMatrix * harborP).xyz;
    `)
    shader.fragmentShader = 'varying vec3 vHarborWorld;\n' + shader.fragmentShader
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec3 grainCell = fract(floor(vHarborWorld * 96.) * vec3(.1031, .11369, .13787));
      grainCell += dot(grainCell, grainCell.yzx + 19.19);
      float grain = fract((grainCell.x + grainCell.y) * grainCell.z);
      diffuseColor.rgb *= .97 + .03 * grain;
    `)
  }
  material.customProgramCacheKey = () => `harbor-clay-v1-${sway}`
  return material
}

const WAVE_DATA = [
  { x: 0.894427, z: 0.447214, s: 0.14, wavelength: 4.6 },
  { x: -0.447214, z: 0.894427, s: 0.085, wavelength: 2.55 },
]
export const SEA_Y = -0.69
export function surface(x: number, z: number, time: number, rain: number) {
  // Invert the horizontal Gerstner displacement before sampling at the hull's world position.
  let startX = x, startZ = z
  for (let i = 0; i < 2; i++) {
    let offsetX = 0, offsetZ = 0
    for (const wave of WAVE_DATA) {
      const k = 2 * Math.PI / wave.wavelength
      const f = k * (wave.x * startX + wave.z * startZ - Math.sqrt(9.81 / k) * 0.15 * time)
      const offset = wave.s * (1 + .6 * rain) / k * Math.cos(f)
      offsetX += wave.x * offset
      offsetZ += wave.z * offset
    }
    startX = x - offsetX
    startZ = z - offsetZ
  }
  let y = SEA_Y, dx = 0, dz = 0
  for (const wave of WAVE_DATA) {
    const k = 2 * Math.PI / wave.wavelength
    const f = k * (wave.x * startX + wave.z * startZ - Math.sqrt(9.81 / k) * 0.15 * time)
    const steep = wave.s * (1 + 0.6 * rain)
    y += steep / k * Math.sin(f)
    dx += steep * Math.cos(f) * wave.x
    dz += steep * Math.cos(f) * wave.z
  }
  return { y, dx, dz }
}
const hash = `
float hash21(vec2 p) {
  p = fract(p*vec2(123.34,456.21));
  p += dot(p,p+45.32);
  return fract(p.x*p.y);
}
`
export function oceanMaterial() {
  const uniforms = {
    t: { value: 0 }, rain: { value: 0 }, night: { value: 0 }, dusk: { value: 0 },
    focusXZ: { value: new T.Vector2() },
    uIslands: { value: ISLANDS.map(i => new T.Vector4(i.cx, i.cz, i.radius, i.square)) },
    uOpen: { value: ISLANDS.map(i => Number(i.bit === 0)) }, sunDir: { value: new T.Vector3(0.4, 0.7, 0.4) },
    viewDir: { value: new T.Vector3(0.5, 0.5, 0.5) },
    deep: { value: new T.Color('#4d9ba0') }, shallow: { value: new T.Color('#8bd4bd') },
  }
  return new T.ShaderMaterial({
    uniforms,
    vertexShader: `
      #include <common>
      uniform float t, rain;
      varying vec3 pWorld, normalWave;
      vec3 wave(vec2 p, vec2 dir, float steep, float lambda, inout vec2 slope) {
        float k = 6.2831853 / lambda;
        float c = sqrt(9.81 / k) * .15;
        float f = k * (dot(dir, p) - c*t);
        steep *= (1. + .6*rain);
        float a = steep / k;
        slope += steep * cos(f) * dir;
        return vec3(dir.x*a*cos(f), a*sin(f), dir.y*a*cos(f));
      }
      void main() {
        vec3 p = (modelMatrix * vec4(position,1.)).xyz;
        vec2 slope = vec2(0.);
        #ifndef FLAT_OCEAN
        vec2 origin = p.xz;
        ${WAVE_DATA.map(w => `p += wave(origin, vec2(${w.x},${w.z}), ${w.s}, ${w.wavelength}, slope);`).join('\n')}
        #endif
        pWorld = p;
        normalWave = normalize(vec3(-slope.x, 1., -slope.y));
        vec4 worldPosition = vec4(p,1.);
        vec4 mvPosition = viewMatrix * worldPosition;
          gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      #include <common>
      uniform float t, rain, night, dusk;
      uniform vec2 focusXZ;
      uniform vec4 uIslands[5];
      uniform float uOpen[5];
      uniform vec3 sunDir, viewDir, deep, shallow;
      varying vec3 pWorld, normalWave;
      ${hash}
      float coast(vec2 p, float radius, float square) {
        if (max(abs(p.x), abs(p.y)) > radius + 5.) return 8.;
        float radial = length(p);
        vec2 q = p*p;
        float norm = mix(radial, sqrt(sqrt(dot(q,q))), square);
        float edge = norm - radius;
        if (edge < -1.4 || edge > 4.7) return edge;
        float s = p.y / max(radial, .001), c = p.x / max(radial, .001);
        float ss = s*s;
        float sin3 = s * (3. - 4.*ss);
        float sin5 = s * (5. + ss * (-20. + 16.*ss));
        float sin9 = sin3 * (3. - 4.*sin3*sin3);
        float cos3 = c * (4.*c*c - 3.);
        float contour = radius * (1.+(1.-square*.58)*(.045*sin5+.045*cos3+.027*sin9));
        return norm - contour;
      }
      #ifdef RIPPLES
      float ripple(vec2 p, float phase) {
        vec2 tile = floor(p);
        float n = hash21(tile + phase);
        float life = fract(t*.86+n);
        vec2 center = vec2(hash21(tile+2.1),hash21(tile+10.2))*.46+.27;
        float ring = 1. - smoothstep(.018, .072, abs(length(fract(p)-center)-life*.32));
        return ring * sin(life*3.14159) * smoothstep(.53, .9, n) * .75;
      }
      #endif
      void main() {
        vec2 p = pWorld.xz;
        float shore = 8.;
        for (int i = 0; i < 5; i++) {
          if (uOpen[i] > .5) {
            vec4 island = uIslands[i];
            shore = min(shore, coast(p - island.xy, island.z, island.w));
          }
        }
        float sand = 1.-smoothstep(.0,3.5,shore);
        vec3 color = mix(deep, shallow, sand*.88);
        vec3 n = normalize(normalWave + vec3(.025*sin(p.y*5.+p.x*3.-t),0.,.025*cos(p.x*4.-p.y-t)));
        float fresnel = pow(max(1.-max(dot(n, viewDir),0.), 1e-5), 4.);
        float sheen = pow(max(dot(n,normalize(sunDir+viewDir)),1e-5), 22.);
        color = mix(color, vec3(.56,.78,.78), fresnel*.55);
        color += sheen * mix(vec3(.12,.095,.052), vec3(.52,.35,.18), night);
        float crest = sin((p.x+p.y)*3.8+t*.82+.5*sin(p.x*.67-p.y*.9));
        float harborVeil = sin((p.x-p.y)*.9+sin((p.x+p.y)*.65)+t*.18);
        color += smoothstep(.955,1.,crest)*smoothstep(.2,.91,harborVeil)*vec3(.041,.077,.072);
        color += .013*sin(p.x*.45+p.y*.35+t*.26) + .004*hash21(floor(p*105.));
        float edge = abs(shore-.04 + .12*sin(t*1.6+p.x*2.+p.y*3.));
        float foam = (1. - smoothstep(.05, .42, edge)) * (.16 + .14 * sin(p.x*9. + p.y*5. + t));
        float lace = (1.-smoothstep(.0,.10,abs(shore-.45+.09*sin(p.y*7.+p.x*5.-t))));
        lace *= .08;
        color = mix(color,vec3(.74, .88, .84), clamp(foam+lace,0.,.32));
        color = mix(color, color*vec3(.56,.59,.91) + vec3(.037,.022,.018), dusk*.36);
        color = mix(color, color*vec3(.35,.39,.64)+vec3(.011,.023,.052), night*.94);
        color += sand * night * vec3(.055, .034, .016);
        color = mix(color,color*vec3(.69,.83,.92),rain*.48);
        #ifdef RIPPLES
        if (rain > .15) {
          float distanceToFocus = length(p - focusXZ);
          if (distanceToFocus <= 14.) {
            float rings = ripple(p*1.47,1.) + ripple(p*1.2+vec2(.32,.89),5.) + ripple(p*1.8+vec2(.67,.38),9.);
            color += rain * rings * (1. - smoothstep(4.,14.,distanceToFocus)) * vec3(.024,.042,.052);
          }
        }
        #endif
        gl_FragColor = vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
}

export function skyMaterial() {
  return new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false,
    uniforms: { night: { value: 0 }, dusk: { value: 0 }, rain: { value: 0 } },
    vertexShader: `
      varying vec3 direction;
      void main(){ direction = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }
    `,
    fragmentShader: `
      varying vec3 direction;
      uniform float night,dusk,rain;
      ${hash}
      void main() {
        vec3 d = normalize(direction);
        vec3 color = mix(vec3(.78,.83,.71),vec3(.22,.53,.68),smoothstep(-.07,.65,d.y));
        color = mix(color,mix(vec3(.87,.50,.44),vec3(.26,.32,.62),smoothstep(-.1,.8,d.y)),dusk*.72);
        color = mix(color,mix(vec3(.095,.14,.27),vec3(.015,.025,.078),smoothstep(-.15,.8,d.y)),night);
        color = mix(color,vec3(.25,.39,.46),rain*.48);
        vec2 p = vec2(atan(d.z,d.x),asin(d.y))*95.;
        float star = step(.992,hash21(floor(p))) * (1.-smoothstep(.018,.17,length(fract(p)-.5)));
        gl_FragColor = vec4(color + star*night*smoothstep(.01,.2,d.y),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
}

export const tiltShift = {
  uniforms: { tDiffuse: { value: null }, resolution: { value: new T.Vector2(1, 1) } },
  vertexShader: `varying vec2 uvScreen; void main(){ uvScreen=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 resolution;
    varying vec2 uvScreen;
    void main(){
      float blur = smoothstep(.275,.55,abs(uvScreen.y-.47))*3.8;
      vec2 d=vec2(.28,1.)*blur/resolution;
      gl_FragColor=texture2D(tDiffuse,uvScreen)*.4
       +(texture2D(tDiffuse,uvScreen+d)+texture2D(tDiffuse,uvScreen-d))*.24
       +(texture2D(tDiffuse,uvScreen+2.*d)+texture2D(tDiffuse,uvScreen-2.*d))*.06;
    }
  `,
}
