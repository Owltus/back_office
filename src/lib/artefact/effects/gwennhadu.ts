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
 * rafales avec une turbulence qui voyage le long de la toile), rendu en WebGL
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

  const flagH = Math.max(55, Math.min(H * 0.18, (W * 0.55) / 1.5, 215))
  const flagW = flagH * 1.5
  const S = flagH / 200 // échelle de la physique
  const poleLen = flagH * 2.55
  const poleW = Math.max(3, flagH * 0.034)
  const margin = flagH * 0.2
  const span = Math.max(0, W - flagW * 1.08 - margin * 2)
  // point de chute tiré au hasard, drapeau toujours entier à l'écran
  const poleX = margin + Math.random() * span
  const groundY = H
  const embed = poleLen * 0.13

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

  // ---------- Tissu : grille de particules (Verlet) ----------
  const NX = 30
  const NY = 20
  const CX = NX + 1
  const CY = NY + 1
  const NV = CX * CY
  const dx = flagW / NX
  const dy = flagH / NY
  const px = new Float32Array(NV)
  const py = new Float32Array(NV)
  const pz = new Float32Array(NV)
  const ox = new Float32Array(NV)
  const oy = new Float32Array(NV)
  const oz = new Float32Array(NV)
  const ax = new Float32Array(NV)
  const ay = new Float32Array(NV)
  const az = new Float32Array(NV)
  const id = (i: number, j: number) => j * CX + i

  const consList: number[] = [] // [a, b, longueur au repos, raideur]
  const link = (a: number, b: number, k: number) => consList.push(a, b, 0, k)
  for (let j = 0; j < CY; j++)
    for (let i = 0; i < CX; i++) {
      if (i < NX) link(id(i, j), id(i + 1, j), 1)
      if (j < NY) link(id(i, j), id(i, j + 1), 1)
      if (i < NX && j < NY) {
        link(id(i, j), id(i + 1, j + 1), 0.55)
        link(id(i + 1, j), id(i, j + 1), 0.55)
      }
      if (i < NX - 1) link(id(i, j), id(i + 2, j), 0.06)
      if (j < NY - 1) link(id(i, j), id(i, j + 2), 0.06)
    }
  const cons = Float32Array.from(consList)
  const NC = cons.length / 4
  for (let c = 0; c < NC; c++) {
    const a = cons[c * 4]
    const b = cons[c * 4 + 1]
    const ia = a % CX
    const ja = (a / CX) | 0
    const ib = b % CX
    const jb = (b / CX) | 0
    cons[c * 4 + 2] = Math.hypot((ib - ia) * dx, (jb - ja) * dy)
  }

  // ---------- Mât : corps rigide qui tombe, se plante puis vibre ----------
  const G = 1.8 * H
  let tipY = -0.9 * H
  let tipV = 0.2 * H
  let theta = (Math.random() < 0.5 ? -1 : 1) * (0.05 + Math.random() * 0.08)
  let thetaV = 0
  const thetaRest = (Math.random() - 0.5) * 0.07
  let bend = 0
  let bendV = 0
  let planted = false
  let tPlant = 0
  let depth = 0
  const sTop = poleLen - flagH * 0.05
  const P = [0, 0]
  function polePoint(s: number) {
    const sn = Math.sin(theta)
    const cs = Math.cos(theta)
    const q = s / poleLen
    const ay0 = planted ? groundY : tipY
    const s0 = planted ? depth : 0
    const bb = bend * q * q
    P[0] = poleX + sn * (s - s0) + cs * bb
    P[1] = ay0 - cs * (s - s0) + sn * bb
    return P
  }

  // pose initiale : drapeau à plat le long du mât, avec la vitesse du mât
  const h = 1 / 480
  for (let j = 0; j < CY; j++) {
    polePoint(sTop - j * dy)
    for (let i = 0; i < CX; i++) {
      const v = id(i, j)
      px[v] = P[0] + Math.cos(theta) * i * dx
      py[v] = P[1] + Math.sin(theta) * i * dx
      pz[v] = Math.sin(i * 0.9 + j * 0.5) * 2 * S
      ox[v] = px[v]
      oy[v] = py[v] - tipV * h
      oz[v] = pz[v]
    }
  }

  // ---------- Vent : rafales + turbulence qui voyage le long du tissu ----------
  let time = 0
  let wx = 0
  let wy = 0
  let wz = 0
  function windAt(x: number, y: number) {
    const ramp = planted ? Math.min(1, 0.3 + (time - tPlant) / 1.3) : 0.3
    const gust =
      1 +
      0.32 * Math.sin(time * 0.9) +
      0.18 * Math.sin(time * 2.3 + 1.3) +
      0.08 * Math.sin(time * 5.1)
    const W0 = 900 * S * ramp * gust
    const swing =
      0.3 * Math.sin(time * 0.55 + 0.4) + 0.16 * Math.sin(time * 1.37)
    const turb =
      0.34 * Math.sin(time * 6.3 - (x * 0.021) / S) +
      0.2 * Math.sin(time * 9.7 - (x * 0.034) / S + (y * 0.027) / S)
    wx = W0 * Math.cos(swing)
    wy = W0 * 0.06 * Math.sin(time * 1.9 + (x * 0.01) / S)
    wz = W0 * (Math.sin(swing) + turb)
  }

  const CN = 5.0
  const CT = 2.3
  const GRAV = 1500 * S
  const restN = dx * dy
  function aero(a: number, b: number, c: number) {
    const e1x = px[b] - px[a]
    const e1y = py[b] - py[a]
    const e1z = pz[b] - pz[a]
    const e2x = px[c] - px[a]
    const e2y = py[c] - py[a]
    const e2z = pz[c] - pz[a]
    let nx = e1y * e2z - e1z * e2y
    let ny = e1z * e2x - e1x * e2z
    let nz = e1x * e2y - e1y * e2x
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz)
    if (len < 1e-6) return
    nx /= len
    ny /= len
    nz /= len
    windAt((px[a] + px[b] + px[c]) / 3, (py[a] + py[b] + py[c]) / 3)
    const k = 1 / (3 * h)
    const rx = wx - (px[a] - ox[a] + px[b] - ox[b] + px[c] - ox[c]) * k
    const ry = wy - (py[a] - oy[a] + py[b] - oy[b] + py[c] - oy[c]) * k
    const rz = wz - (pz[a] - oz[a] + pz[b] - oz[b] + pz[c] - oz[c]) * k
    const dn = rx * nx + ry * ny + rz * nz
    const ar = Math.min(1.5, len / restN) / 3
    const fx = (nx * dn * CN + (rx - nx * dn) * CT) * ar
    const fy = (ny * dn * CN + (ry - ny * dn) * CT) * ar
    const fz = (nz * dn * CN + (rz - nz * dn) * CT) * ar
    ax[a] += fx
    ay[a] += fy
    az[a] += fz
    ax[b] += fx
    ay[b] += fy
    az[b] += fz
    ax[c] += fx
    ay[c] += fy
    az[c] += fz
  }

  function impact() {
    planted = true
    tPlant = time
    thetaV = -26 * theta
    bendV = (theta > 0 ? 1 : -1) * 1000 * S
  }

  // ---------- Un pas de simulation ----------
  function step() {
    time += h
    // mât
    if (!planted) {
      tipV += G * h
      tipY += tipV * h
      if (tipY >= groundY) {
        tipY = groundY
        impact()
      }
    } else {
      depth = embed * (1 - Math.exp(-(time - tPlant) / 0.03))
      const w1 = 2 * Math.PI * 3.1
      const w2 = 2 * Math.PI * 6.2
      thetaV += (-w1 * w1 * (theta - thetaRest) - 2 * 0.085 * w1 * thetaV) * h
      theta += thetaV * h
      bendV += (-w2 * w2 * bend - 2 * 0.07 * w2 * bendV) * h
      bend += bendV * h
    }
    // forces
    for (let v = 0; v < NV; v++) {
      ax[v] = 0
      ay[v] = GRAV
      az[v] = 0
    }
    for (let j = 0; j < NY; j++)
      for (let i = 0; i < NX; i++) {
        const a = id(i, j)
        const b = a + 1
        const c = a + CX
        const d = c + 1
        aero(a, b, c)
        aero(b, d, c)
      }
    // intégration de Verlet
    const hh = h * h
    const damp = 0.9985
    for (let v = 0; v < NV; v++) {
      if (v % CX === 0) continue
      const vx = (px[v] - ox[v]) * damp
      const vy = (py[v] - oy[v]) * damp
      const vz = (pz[v] - oz[v]) * damp
      ox[v] = px[v]
      oy[v] = py[v]
      oz[v] = pz[v]
      px[v] += vx + ax[v] * hh
      py[v] += vy + ay[v] * hh
      pz[v] += vz + az[v] * hh
    }
    // guindant accroché au mât
    for (let j = 0; j < CY; j++) {
      const v = id(0, j)
      polePoint(sTop - j * dy)
      ox[v] = px[v]
      oy[v] = py[v]
      oz[v] = 0
      px[v] = P[0]
      py[v] = P[1]
      pz[v] = 0
    }
    // contraintes de longueur
    for (let it = 0; it < 4; it++) {
      for (let k = 0; k < NC; k++) {
        const o = k * 4
        const p = cons[o]
        const q = cons[o + 1]
        const ex = px[q] - px[p]
        const ey = py[q] - py[p]
        const ez = pz[q] - pz[p]
        const l = Math.sqrt(ex * ex + ey * ey + ez * ez) || 1e-6
        const wp = p % CX === 0 ? 0 : 1
        const wq = q % CX === 0 ? 0 : 1
        if (wp + wq === 0) continue
        const f = (cons[o + 3] * (l - cons[o + 2])) / l / (wp + wq)
        px[p] += ex * f * wp
        py[p] += ey * f * wp
        pz[p] += ez * f * wp
        px[q] -= ex * f * wq
        py[q] -= ey * f * wq
        pz[q] -= ez * f * wq
      }
    }
  }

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
      const sn = Math.sin(theta)
      const cs = Math.cos(theta)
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
        step()
        acc -= h
      }
      if (acc > h) acc = 0
      draw2D()
      drawCloth()
      if (planted && !fading && time - tPlant > DUREE_AU_VENT_S) {
        fading = true
        fadeStart = time
        box.style.opacity = '0'
      }
      return !(fading && time - fadeStart > FONDU_S + 0.05)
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
