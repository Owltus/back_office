import { PAS, simulerDrapeau, tailleDrapeau } from './gwennhaduPhysique.ts'
import type { EffectDefinition, EffectRunner, SvgEffectEnv } from './types.ts'

/*
 * Gwenn-ha-du — le drapeau breton tombe du ciel, son mât se plante dans le bas
 * de l'écran, vibre sous le choc, puis le drapeau flotte au vent avant de
 * s'effacer.
 *
 * Portage fidèle du prototype fourni par l'utilisateur (2026-12-10) : drapeau
 * dessiné en 2D (9 bandes, canton d'hermine 4-3-4, proportions 2:3) et posé
 * comme texture sur un TISSU simulé (grille de particules, intégration de
 * Verlet, contraintes de longueur, forces aérodynamiques par triangle, vent en
 * rafales avec une turbulence qui voyage le long de la toile ; physique dans
 * `gwennhaduPhysique.ts`, toile assouplie le 2026-12-10), rendu en WebGL
 * brut ; le mât (corps rigide qui tombe, se plante, oscille et fléchit) et son
 * fourreau sont peints sur un canvas 2D AU-DESSUS du tissu.
 *
 * Mode « svg » : l'effet reçoit le calque plein écran et y pose SES DEUX
 * canvas (le WebGL du tissu, puis le 2D du mât), ce qu'un seul canvas de
 * l'overlay ne permettrait pas. La simulation avance à pas fixes (1/480 s),
 * indépendamment de la cadence d'affichage. Fondu de sortie sur le calque,
 * comme le prototype.
 */

const DUREE_AU_VENT_S = 8
const FONDU_S = 0.9
// Chute (~1 s) + vent + fondu, avec de la marge : l'overlay coupe au-delà.
const DURATION = 11000

// ---------- Drapeau ----------
const FLAG_W = 1.5
const FLAG_H = 1.0
const CANTON_W = 0.475
const CANTON_H = 4 / 9
const NOIR = '#121212'
const BLANC = '#f6f5f0'

function moucheture(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  h: number,
) {
  g.save()
  g.translate(cx, cy)
  g.scale(h, h)
  g.beginPath()
  // les trois points de tête, en losange
  const pts: [number, number][] = [
    [0, -0.405],
    [-0.155, -0.275],
    [0.155, -0.275],
  ]
  for (const [x, y] of pts) {
    const rx = 0.07
    const ry = 0.095
    g.moveTo(x, y - ry)
    g.lineTo(x + rx, y)
    g.lineTo(x, y + ry)
    g.lineTo(x - rx, y)
    g.closePath()
  }
  // le corps, terminé par trois pointes
  g.moveTo(0, -0.3)
  g.bezierCurveTo(0.035, -0.02, 0.1, 0.27, 0.28, 0.5)
  g.lineTo(0.105, 0.36)
  g.lineTo(0, 0.5)
  g.lineTo(-0.105, 0.36)
  g.lineTo(-0.28, 0.5)
  g.bezierCurveTo(-0.1, 0.27, -0.035, -0.02, 0, -0.3)
  g.closePath()
  g.fill()
  g.restore()
}

function flagTexture(): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = 2048 // puissance de 2 pour les mipmaps
  c.height = 1024
  const g = c.getContext('2d')
  if (!g) return c
  g.scale(c.width / FLAG_W, c.height / FLAG_H) // on dessine en « mètres »
  g.fillStyle = BLANC
  g.fillRect(0, 0, FLAG_W, FLAG_H)
  g.fillStyle = NOIR
  const b = FLAG_H / 9
  for (let k = 0; k < 9; k += 2) g.fillRect(0, k * b, FLAG_W, b)
  g.fillStyle = BLANC
  g.fillRect(0, 0, CANTON_W, CANTON_H)
  g.fillStyle = NOIR
  const rows = [4, 3, 4]
  const ys = [0.185, 0.5, 0.815]
  const mh = CANTON_H * 0.235
  for (let r = 0; r < 3; r++) {
    const nb = rows[r]
    for (let n = 0; n < nb; n++) {
      const fx = nb === 4 ? (n + 0.5) / 4 : (n + 1) / 4
      moucheture(g, fx * CANTON_W, ys[r] * CANTON_H, mh)
    }
  }
  return c
}

function create({ layer, width: W, height: H }: SvgEffectEnv): EffectRunner {
  const dpr = Math.min(window.devicePixelRatio || 1, 2)

  const taille = tailleDrapeau(W, H)
  const margin = taille.flagH * 0.2
  const span = Math.max(0, W - taille.flagW * 1.08 - margin * 2)
  const sim = simulerDrapeau({
    W,
    H,
    // point de chute tiré au hasard, drapeau toujours entier à l'écran
    poleX: margin + Math.random() * span,
    theta0: (Math.random() < 0.5 ? -1 : 1) * (0.05 + Math.random() * 0.08),
    thetaRest: (Math.random() - 0.5) * 0.07,
  })
  const { flagW, flagH, poleLen, poleW, sTop, NX, NY, CX, CY, NV, id } = sim
  const { px, py, pz, P, polePoint } = sim
  const h = PAS

  // ---------- DOM : tissu (WebGL) dessous, mât (2D) dessus ----------
  const box = document.createElement('div')
  box.style.cssText = `position:absolute;inset:0;overflow:hidden;transition:opacity ${FONDU_S}s ease;opacity:1`
  function mk(): HTMLCanvasElement {
    const c = document.createElement('canvas')
    c.width = Math.round(W * dpr)
    c.height = Math.round(H * dpr)
    c.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%'
    box.appendChild(c)
    return c
  }
  const c3 = mk()
  const c2 = mk()
  const g2 = c2.getContext('2d')
  const gl = c3.getContext('webgl', {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
  })
  if (!gl || !g2) return { frame: () => false }
  layer.appendChild(box)

  // ---------- Rendu WebGL du tissu ----------
  const glc: WebGLRenderingContext = gl
  function sh(type: number, src: string): WebGLShader {
    const s = glc.createShader(type) as WebGLShader
    glc.shaderSource(s, src)
    glc.compileShader(s)
    return s
  }
  const prog = glc.createProgram() as WebGLProgram
  const vs = sh(
    glc.VERTEX_SHADER,
    'attribute vec3 aP;attribute vec3 aN;attribute vec2 aU;varying vec3 vN;varying vec2 vU;' +
      'void main(){vN=aN;vU=aU;gl_Position=vec4(aP,1.0);}',
  )
  const fs = sh(
    glc.FRAGMENT_SHADER,
    'precision mediump float;uniform sampler2D uT;varying vec3 vN;varying vec2 vU;' +
      'void main(){vec3 n=normalize(vN);float d=abs(dot(n,normalize(vec3(-0.38,-0.5,0.78))));' +
      'vec3 c=texture2D(uT,vU).rgb;' +
      'gl_FragColor=vec4(c*(0.30+0.78*d)+vec3(0.075)*pow(d,5.0),1.0);}',
  )
  glc.attachShader(prog, vs)
  glc.attachShader(prog, fs)
  glc.linkProgram(prog)
  glc.useProgram(prog)

  const vbuf = new Float32Array(NV * 6)
  const uvs = new Float32Array(NV * 2)
  const idx = new Uint16Array(NX * NY * 6)
  let n = 0
  for (let j = 0; j < CY; j++)
    for (let i = 0; i < CX; i++) {
      uvs[id(i, j) * 2] = i / NX
      uvs[id(i, j) * 2 + 1] = j / NY
    }
  for (let j = 0; j < NY; j++)
    for (let i = 0; i < NX; i++) {
      const qa = id(i, j)
      const qb = qa + 1
      const qc = qa + CX
      const qd = qc + 1
      idx[n++] = qa
      idx[n++] = qb
      idx[n++] = qc
      idx[n++] = qb
      idx[n++] = qd
      idx[n++] = qc
    }
  const bufV = glc.createBuffer()
  const bufU = glc.createBuffer()
  const bufI = glc.createBuffer()
  glc.bindBuffer(glc.ARRAY_BUFFER, bufU)
  glc.bufferData(glc.ARRAY_BUFFER, uvs, glc.STATIC_DRAW)
  const lU = glc.getAttribLocation(prog, 'aU')
  glc.enableVertexAttribArray(lU)
  glc.vertexAttribPointer(lU, 2, glc.FLOAT, false, 0, 0)
  glc.bindBuffer(glc.ARRAY_BUFFER, bufV)
  glc.bufferData(glc.ARRAY_BUFFER, vbuf, glc.DYNAMIC_DRAW)
  const lP = glc.getAttribLocation(prog, 'aP')
  const lN = glc.getAttribLocation(prog, 'aN')
  glc.enableVertexAttribArray(lP)
  glc.vertexAttribPointer(lP, 3, glc.FLOAT, false, 24, 0)
  glc.enableVertexAttribArray(lN)
  glc.vertexAttribPointer(lN, 3, glc.FLOAT, false, 24, 12)
  glc.bindBuffer(glc.ELEMENT_ARRAY_BUFFER, bufI)
  glc.bufferData(glc.ELEMENT_ARRAY_BUFFER, idx, glc.STATIC_DRAW)

  const tex = glc.createTexture()
  glc.bindTexture(glc.TEXTURE_2D, tex)
  glc.texImage2D(
    glc.TEXTURE_2D,
    0,
    glc.RGBA,
    glc.RGBA,
    glc.UNSIGNED_BYTE,
    flagTexture(),
  )
  glc.generateMipmap(glc.TEXTURE_2D)
  glc.texParameteri(
    glc.TEXTURE_2D,
    glc.TEXTURE_MIN_FILTER,
    glc.LINEAR_MIPMAP_LINEAR,
  )
  glc.texParameteri(glc.TEXTURE_2D, glc.TEXTURE_MAG_FILTER, glc.LINEAR)
  glc.texParameteri(glc.TEXTURE_2D, glc.TEXTURE_WRAP_S, glc.CLAMP_TO_EDGE)
  glc.texParameteri(glc.TEXTURE_2D, glc.TEXTURE_WRAP_T, glc.CLAMP_TO_EDGE)
  const aniso = glc.getExtension('EXT_texture_filter_anisotropic')
  if (aniso)
    glc.texParameterf(glc.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8)
  glc.viewport(0, 0, c3.width, c3.height)
  glc.enable(glc.DEPTH_TEST)
  glc.clearColor(0, 0, 0, 0)

  const persp = flagW * 6
  const vcx = W / 2
  const vcy = H * 0.55
  function drawCloth() {
    for (let j = 0; j < CY; j++)
      for (let i = 0; i < CX; i++) {
        const v = id(i, j)
        const o = v * 6
        const k = persp / (persp - pz[v])
        vbuf[o] = ((vcx + (px[v] - vcx) * k) / W) * 2 - 1
        vbuf[o + 1] = 1 - ((vcy + (py[v] - vcy) * k) / H) * 2
        vbuf[o + 2] = Math.max(-0.99, Math.min(0.99, -pz[v] / (flagW * 3)))
        const l = id(Math.max(i - 1, 0), j)
        const r = id(Math.min(i + 1, NX), j)
        const u = id(i, Math.max(j - 1, 0))
        const d = id(i, Math.min(j + 1, NY))
        const tx = px[r] - px[l]
        const ty = py[r] - py[l]
        const tz = pz[r] - pz[l]
        const sx = px[d] - px[u]
        const sy = py[d] - py[u]
        const sz = pz[d] - pz[u]
        vbuf[o + 3] = ty * sz - tz * sy
        vbuf[o + 4] = tz * sx - tx * sz
        vbuf[o + 5] = tx * sy - ty * sx
      }
    glc.clear(glc.COLOR_BUFFER_BIT | glc.DEPTH_BUFFER_BIT)
    glc.bindBuffer(glc.ARRAY_BUFFER, bufV)
    glc.bufferSubData(glc.ARRAY_BUFFER, 0, vbuf)
    glc.drawElements(glc.TRIANGLES, idx.length, glc.UNSIGNED_SHORT, 0)
  }

  // ---------- Rendu 2D : mât et fourreau ----------
  const g: CanvasRenderingContext2D = g2
  function polePath(s0: number, s1: number) {
    g.beginPath()
    for (let q = 0; q <= 14; q++) {
      polePoint(s0 + ((s1 - s0) * q) / 14)
      if (q) g.lineTo(P[0], P[1])
      else g.moveTo(P[0], P[1])
    }
  }
  function tube(
    s0: number,
    s1: number,
    w: number,
    dark: string,
    mid: string,
    light: string,
  ) {
    polePath(s0, s1)
    g.strokeStyle = dark
    g.lineWidth = w
    g.stroke()
    g.strokeStyle = mid
    g.lineWidth = w * 0.6
    g.stroke()
    g.strokeStyle = light
    g.lineWidth = w * 0.18
    g.stroke()
  }
  function draw2D() {
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, W, H)
    // pointe ferrée
    polePoint(0)
    const tx = P[0]
    const ty = P[1]
    polePoint(poleW * 4)
    const ux = P[0]
    const uy = P[1]
    let nx = uy - ty
    let ny = -(ux - tx)
    const nl = Math.hypot(nx, ny) || 1
    nx = ((nx / nl) * poleW) / 2
    ny = ((ny / nl) * poleW) / 2
    g.fillStyle = '#8e9499'
    g.beginPath()
    g.moveTo(tx, ty)
    g.lineTo(ux + nx, uy + ny)
    g.lineTo(ux - nx, uy - ny)
    g.closePath()
    g.fill()
    // fût
    g.lineCap = 'round'
    tube(poleW * 3.6, poleLen, poleW, '#2b1f16', '#80603f', '#c8a678')
    // fourreau : la toile enroulée autour du mât, d'où sort le drapeau
    g.lineCap = 'butt'
    const sw = poleW * 1.55
    const m = flagH * 0.012
    tube(sTop - flagH - m, sTop + m, sw, '#a9a8a2', '#e6e5df', '#fbfaf6')
    // coutures haut et bas du fourreau
    g.strokeStyle = 'rgba(0,0,0,.28)'
    g.lineWidth = Math.max(1, poleW * 0.14)
    for (const s of [sTop + m, sTop - flagH - m]) {
      const sn = Math.sin(sim.theta)
      const cs = Math.cos(sim.theta)
      polePoint(s)
      g.beginPath()
      g.moveTo(P[0] - (cs * sw) / 2, P[1] - (sn * sw) / 2)
      g.lineTo(P[0] + (cs * sw) / 2, P[1] + (sn * sw) / 2)
      g.stroke()
    }
  }

  // ---------- Boucle (pilotée par l'overlay) ----------
  let acc = 0
  let fading = false
  let fadeStart = 0

  return {
    frame(_elapsed, dtMs) {
      const dt = Math.min(0.034, dtMs / 1000)
      acc += dt
      let guard = 0
      while (acc >= h && guard++ < 20) {
        sim.step()
        acc -= h
      }
      if (acc > h) acc = 0
      draw2D()
      drawCloth()
      if (sim.planted && !fading && sim.time - sim.tPlant > DUREE_AU_VENT_S) {
        fading = true
        fadeStart = sim.time
        box.style.opacity = '0'
      }
      return !(fading && sim.time - fadeStart > FONDU_S + 0.05)
    },
    destroy() {
      glc.getExtension('WEBGL_lose_context')?.loseContext()
      box.remove()
    },
  }
}

export const gwennHaDuEffect: EffectDefinition = {
  id: 'gwennhadu',
  label: 'Gwenn-ha-du',
  hint: 'Le drapeau breton tombe du ciel, se plante et flotte au vent',
  durationMs: DURATION,
  mode: 'svg',
  create,
}
