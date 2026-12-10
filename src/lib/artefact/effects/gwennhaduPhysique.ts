/*
 * Physique de l'effet Gwenn-ha-du (`gwennhadu.ts`), sans DOM ni WebGL : le mât
 * (corps rigide qui tombe, se plante, oscille et fléchit) et le tissu (grille de
 * particules, intégration de Verlet, contraintes de longueur, forces
 * aérodynamiques par triangle). À part pour être mesurée hors navigateur.
 *
 * RÉGLAGES DU TISSU (2026-12-10, retour utilisateur : « le tissu a tendance à
 * s'emmêler sur lui-même ») : le prototype d'origine (`REGLAGES_ORIGINE`) avait
 * une toile presque sans raideur de flexion (liens à deux mailles à 0,06), une
 * turbulence de travers forte : la toile se repliait
 * sur elle-même et claquait. `REGLAGES` garde le même vent et la même allure,
 * avec une toile qui se courbe en grandes ondes au lieu de se froisser : raideur
 * de flexion 0,06 → 0,6, turbulence de travers × 0,8. Mesuré sur 12 chutes
 * (8 s au vent, hors navigateur) : plis de plus de 60° entre mailles voisines
 * 0,32 % → 0, toile repliée sur elle-même (plus de 90°) 0,13 % → 0, faces
 * vues à l'envers 2,7 % → 0,7 %, agitation − 9 %, drapeau toujours étendu
 * (96-97 %). Une flexion de 0,3 avec la turbulence à 0,6 laissait encore des
 * replis ; l'amortissement et la poussée n'aidaient pas. Garde-fou :
 * `gwennhaduPhysique.test.ts`.
 */

export interface ReglagesTissu {
  /** Raideur des liens à deux mailles (résistance à la flexion). */
  flexion: number
  /** Passes de contraintes de longueur par pas. */
  iterations: number
  /** Facteur de conservation de la vitesse par pas (1 = aucun frottement). */
  amortissement: number
  /** Amplitude de la turbulence de travers (vent qui voyage le long du tissu). */
  turbulence: number
  /** Amplitude du balancement lent de la direction du vent. */
  balancement: number
  /** Coefficient de poussée normale du vent. */
  poussee: number
  /** Coefficient de frottement tangentiel du vent. */
  frottement: number
}

export const REGLAGES_ORIGINE: ReglagesTissu = {
  flexion: 0.06,
  iterations: 4,
  amortissement: 0.9985,
  turbulence: 1,
  balancement: 1,
  poussee: 5,
  frottement: 2.3,
}

export const REGLAGES: ReglagesTissu = {
  flexion: 0.6,
  iterations: 4,
  amortissement: 0.9985,
  turbulence: 0.8,
  balancement: 1,
  poussee: 5,
  frottement: 2.3,
}

export interface OptionsSimulation {
  W: number
  H: number
  /** Position du mât (pixels CSS). */
  poleX: number
  /** Inclinaison du mât pendant la chute (radians). */
  theta0: number
  /** Inclinaison du mât au repos, une fois planté. */
  thetaRest: number
  reglages?: ReglagesTissu
}

/** Pas fixe de la simulation (secondes). */
export const PAS = 1 / 480

/** Taille du drapeau à l'écran (pixels CSS), proportions 2:3. */
export function tailleDrapeau(W: number, H: number) {
  const flagH = Math.max(55, Math.min(H * 0.18, (W * 0.55) / 1.5, 215))
  return { flagW: flagH * 1.5, flagH }
}

export function simulerDrapeau(o: OptionsSimulation) {
  const { W, H, poleX } = o
  const R = o.reglages ?? REGLAGES
  const { flagW, flagH } = tailleDrapeau(W, H)
  const S = flagH / 200 // échelle de la physique
  const poleLen = flagH * 2.55
  const poleW = Math.max(3, flagH * 0.034)
  const groundY = H
  const embed = poleLen * 0.13
  const h = PAS

  // ---------- Tissu : grille de particules ----------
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
      if (i < NX - 1) link(id(i, j), id(i + 2, j), R.flexion)
      if (j < NY - 1) link(id(i, j), id(i, j + 2), R.flexion)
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

  // ---------- Mât ----------
  const G = 1.8 * H
  let tipY = -0.9 * H
  let tipV = 0.2 * H
  let theta = o.theta0
  let thetaV = 0
  const thetaRest = o.thetaRest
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
      R.balancement *
      (0.3 * Math.sin(time * 0.55 + 0.4) + 0.16 * Math.sin(time * 1.37))
    const turb =
      R.turbulence *
      (0.34 * Math.sin(time * 6.3 - (x * 0.021) / S) +
        0.2 * Math.sin(time * 9.7 - (x * 0.034) / S + (y * 0.027) / S))
    wx = W0 * Math.cos(swing)
    wy = W0 * 0.06 * Math.sin(time * 1.9 + (x * 0.01) / S)
    wz = W0 * (Math.sin(swing) + turb)
  }

  const CN = R.poussee
  const CT = R.frottement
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
    const damp = R.amortissement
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
    for (let it = 0; it < R.iterations; it++) {
      for (let k = 0; k < NC; k++) {
        const o4 = k * 4
        const p = cons[o4]
        const q = cons[o4 + 1]
        const ex = px[q] - px[p]
        const ey = py[q] - py[p]
        const ez = pz[q] - pz[p]
        const l = Math.sqrt(ex * ex + ey * ey + ez * ez) || 1e-6
        const wp = p % CX === 0 ? 0 : 1
        const wq = q % CX === 0 ? 0 : 1
        if (wp + wq === 0) continue
        const f = (cons[o4 + 3] * (l - cons[o4 + 2])) / l / (wp + wq)
        px[p] += ex * f * wp
        py[p] += ey * f * wp
        pz[p] += ez * f * wp
        px[q] -= ex * f * wq
        py[q] -= ey * f * wq
        pz[q] -= ez * f * wq
      }
    }
  }

  return {
    flagW,
    flagH,
    poleLen,
    poleW,
    sTop,
    NX,
    NY,
    CX,
    CY,
    NV,
    id,
    px,
    py,
    pz,
    P,
    polePoint,
    step,
    get theta() {
      return theta
    },
    get planted() {
      return planted
    },
    get time() {
      return time
    },
    get tPlant() {
      return tPlant
    },
  }
}

export type SimulationDrapeau = ReturnType<typeof simulerDrapeau>
