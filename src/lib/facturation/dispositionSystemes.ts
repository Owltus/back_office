/*
 * Disposition PURE des systèmes solaires de la galaxie des dépenses : où poser
 * chaque soleil (compte comptable), connaissant le rayon englobant de son
 * système (`etendue`). Aucun Math.random : mêmes entrées, même dessin.
 *
 * Deux outils :
 *  - `placerParDistances` : un groupe de systèmes dont on connaît les
 *    distances VOULUES deux à deux (affinité de vocabulaire, voir
 *    `affiniteDepenses.ts`) → MDS classique (départ stable), puis descente de
 *    la contrainte (« stress ») à nombre d'itérations FIXE, puis séparation ;
 *  - `disposerSystemes` : le groupe au centre (ou, sans groupe, le plus gros
 *    système), les autres en COURONNES autour, triés par montant ; puis
 *    étirement horizontal, recentrage et boîte englobante.
 *
 * Garantie : deux systèmes ne se recouvrent JAMAIS (centres distants d'au
 * moins la somme des étendues plus `ECART_SYSTEMES`, avant l'étirement, qui
 * ne fait qu'éloigner).
 */

/** Marge entre deux systèmes voisins (unités de scène). */
export const ECART_SYSTEMES = 4

export type Point = [number, number]

const TAU = Math.PI * 2

/** Distance minimale entre les centres de deux systèmes. */
export const separationMin = (ei: number, ej: number) =>
  ei + ej + ECART_SYSTEMES

/**
 * Deux premiers axes de la MDS classique sur la matrice des distances `t`
 * (n × n, à plat), écrits dans `x`, `y`. Itération de puissance à départ FIXE
 * (déterministe), nombre d'itérations fixe.
 */
function mdsClassique(
  t: Float64Array,
  n: number,
  x: Float64Array,
  y: Float64Array,
): void {
  if (n === 1) return
  // B = −½ J (T∘T) J (double centrage).
  const b = new Float64Array(n * n)
  const moyL = new Float64Array(n)
  let moy = 0
  for (let i = 0; i < n; i++) {
    let s = 0
    for (let j = 0; j < n; j++) s += t[i * n + j] * t[i * n + j]
    moyL[i] = s / n
    moy += s
  }
  moy /= n * n
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      b[i * n + j] =
        -0.5 * (t[i * n + j] * t[i * n + j] - moyL[i] - moyL[j] + moy)

  const premier = new Float64Array(n)
  const w = new Float64Array(n)
  for (let k = 0; k < 2; k++) {
    const v = new Float64Array(n)
    for (let i = 0; i < n; i++)
      v[i] = k === 0 ? Math.cos(i * 1.3) + 0.5 : Math.sin(i * 0.7 + 0.3)
    let lambda = 0
    for (let it = 0; it < 60; it++) {
      if (k === 1) {
        // Orthogonal au premier axe.
        let d = 0
        for (let i = 0; i < n; i++) d += v[i] * premier[i]
        for (let i = 0; i < n; i++) v[i] -= d * premier[i]
      }
      let norme = 0
      let rq = 0
      for (let i = 0; i < n; i++) {
        let s = 0
        const o = i * n
        for (let j = 0; j < n; j++) s += b[o + j] * v[j]
        w[i] = s
        norme += s * s
        rq += v[i] * s
      }
      norme = Math.sqrt(norme)
      if (!(norme > 1e-12)) {
        lambda = 0
        break
      }
      lambda = rq
      for (let i = 0; i < n; i++) v[i] = w[i] / norme
    }
    const e = lambda > 0 ? Math.sqrt(lambda) : 0
    for (let i = 0; i < n; i++) {
      if (k === 0) {
        premier[i] = v[i]
        x[i] = v[i] * e
      } else y[i] = v[i] * e
    }
  }
}

/** Direction stable (tirée des indices) pour deux systèmes confondus. */
const angleStable = (i: number, j: number) => (i * 2.399 + j * 0.731) % TAU

/** Écarte deux à deux les systèmes qui se recouvrent ; garantit le résultat. */
function separer(
  x: Float64Array,
  y: Float64Array,
  etendues: readonly number[],
): void {
  const n = x.length
  // 1. Passes de relaxation (douces, symétriques).
  for (let passe = 0; passe < 60; passe++) {
    let bouge = false
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const m = separationMin(etendues[i], etendues[j])
        let dx = x[j] - x[i]
        let dy = y[j] - y[i]
        const d2 = dx * dx + dy * dy
        if (d2 >= m * m) continue
        let d = Math.sqrt(d2)
        if (d < 1e-9) {
          const a = angleStable(i, j)
          dx = Math.cos(a)
          dy = Math.sin(a)
          d = 0
        } else {
          dx /= d
          dy /= d
        }
        const k = (m - d) / 2 + 1e-6
        x[i] -= dx * k
        y[i] -= dy * k
        x[j] += dx * k
        y[j] += dy * k
        bouge = true
      }
    if (!bouge) return
  }
  // 2. Garantie : dans l'ordre, chaque système recule (à partir du barycentre
  //    des précédents) jusqu'à ne plus toucher aucun d'eux.
  for (let k = 1; k < n; k++) {
    let gx = 0
    let gy = 0
    for (let j = 0; j < k; j++) {
      gx += x[j]
      gy += y[j]
    }
    gx /= k
    gy /= k
    for (let essai = 0; ; essai++) {
      let pire = 0
      for (let j = 0; j < k; j++) {
        const m = separationMin(etendues[k], etendues[j])
        pire = Math.max(pire, m - Math.hypot(x[k] - x[j], y[k] - y[j]))
      }
      if (pire <= 0) break
      let dx = x[k] - gx
      let dy = y[k] - gy
      let d = Math.hypot(dx, dy)
      if (d < 1e-9) {
        dx = Math.cos(k * 2.399)
        dy = Math.sin(k * 2.399)
        d = 1
      }
      if (essai > 200) {
        // Repli certain : au-delà de tout ce qui est posé.
        let r = 0
        for (let j = 0; j < k; j++)
          r = Math.max(r, Math.hypot(x[j] - gx, y[j] - gy) + etendues[j])
        const f = (r + etendues[k] + ECART_SYSTEMES) / d
        x[k] = gx + dx * f
        y[k] = gy + dy * f
        break
      }
      x[k] += (dx / d) * (pire + 1e-6)
      y[k] += (dy / d) * (pire + 1e-6)
    }
  }
}

/**
 * Place un groupe de systèmes au plus près des distances voulues `cibles`
 * (n × n à plat, symétrique, en unités de scène), sans recouvrement.
 * O(n²) par itération, nombre d'itérations FIXE.
 */
export function placerParDistances(
  etendues: readonly number[],
  cibles: Float64Array,
): Point[] {
  const n = etendues.length
  if (n === 0) return []
  const x = new Float64Array(n)
  const y = new Float64Array(n)
  mdsClassique(cibles, n, x, y)
  // Descente de la contrainte, poids locaux (1 / t²) : les voisins proches
  // comptent plus que les lointains (on garde les familles ensemble).
  const poids = new Float64Array(n * n)
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const t = cibles[i * n + j]
      const tmin = separationMin(etendues[i], etendues[j])
      poids[i * n + j] = t > 0 ? Math.min(1, (tmin / t) ** 2) : 0
    }
  const ITER = 90
  for (let it = 0; it < ITER; it++) {
    const pas = 0.4 * (1 - it / ITER) + 0.03
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const w = poids[i * n + j]
        if (w === 0) continue
        const t = cibles[i * n + j]
        let dx = x[j] - x[i]
        let dy = y[j] - y[i]
        let d = Math.sqrt(dx * dx + dy * dy)
        if (d < 1e-9) {
          const a = angleStable(i, j)
          dx = Math.cos(a)
          dy = Math.sin(a)
          d = 0
        } else {
          dx /= d
          dy /= d
        }
        const k = (pas * w * (d - t)) / 2
        x[i] += dx * k
        y[i] += dy * k
        x[j] -= dx * k
        y[j] -= dy * k
      }
  }
  separer(x, y, etendues)
  return Array.from({ length: n }, (_, i) => [x[i], y[i]])
}

export interface Disposition {
  centres: { x: number; y: number }[]
  demiLargeur: number
  demiHauteur: number
  rayonScene: number
}

/**
 * Dispose tous les systèmes. `groupe` : indices déjà placés entre eux (par
 * affinité) et leurs positions ; les autres vont en couronnes autour, dans
 * l'ordre des indices (le plus gros d'abord). Sans groupe, le premier système
 * (le plus gros) occupe le centre.
 */
export function disposerSystemes(
  etendues: readonly number[],
  groupe: { indices: readonly number[]; positions: readonly Point[] } | null,
  options: { etirement: number; rayonMin: number },
): Disposition {
  const n = etendues.length
  const pos: (Point | null)[] = Array.from({ length: n }, () => null)
  let coeur: number[] = []
  if (groupe && groupe.indices.length > 0) {
    groupe.indices.forEach((i, k) => {
      pos[i] = [groupe.positions[k][0], groupe.positions[k][1]]
    })
    coeur = [...groupe.indices]
  } else if (n > 0) {
    pos[0] = [0, 0]
    coeur = [0]
  }
  // Centre et rayon du cœur.
  let cx = 0
  let cy = 0
  for (const i of coeur) {
    cx += pos[i]![0]
    cy += pos[i]![1]
  }
  if (coeur.length > 0) {
    cx /= coeur.length
    cy /= coeur.length
  }
  let exterieur = 0
  for (const i of coeur)
    exterieur = Math.max(
      exterieur,
      Math.hypot(pos[i]![0] - cx, pos[i]![1] - cy) + etendues[i],
    )

  // Couronnes : chaque anneau a pour rayon celui qui laisse passer son plus
  // gros système (le premier, tri par montant), chacun y prend l'angle de sa
  // taille ; le reste de l'angle est réparti régulièrement.
  const reste: number[] = []
  for (let i = 0; i < n; i++) if (!pos[i]) reste.push(i)
  let k = 0
  let anneau = 0
  while (k < reste.length) {
    const eMax = etendues[reste[k]]
    const r = exterieur + ECART_SYSTEMES + eMax
    const angleDe = (i: number) =>
      2 * Math.asin(Math.min(1, (etendues[i] + ECART_SYSTEMES / 2) / r))
    const pris: number[] = []
    let somme = 0
    while (k < reste.length) {
      const a = angleDe(reste[k])
      if (pris.length > 0 && somme + a > TAU) break
      pris.push(reste[k])
      somme += a
      k++
    }
    const libre = Math.max(0, TAU - somme) / pris.length
    // Départ à droite (les écrans sont larges), décalé d'un anneau à
    // l'autre (pas d'alignement radial).
    let theta = anneau * 0.9
    for (const i of pris) {
      const a = angleDe(i)
      theta += a / 2
      pos[i] = [cx + r * Math.cos(theta), cy + r * Math.sin(theta)]
      theta += a / 2 + libre
    }
    exterieur = r + eMax
    anneau++
  }

  // Étirement horizontal (n'éloigne que), puis recentrage de la boîte.
  const centres = pos.map((p) => ({
    x: (p![0] - cx) * options.etirement,
    y: p![1] - cy,
  }))
  if (n > 0) {
    let x0 = Infinity
    let x1 = -Infinity
    let y0 = Infinity
    let y1 = -Infinity
    for (let i = 0; i < n; i++) {
      x0 = Math.min(x0, centres[i].x - etendues[i])
      x1 = Math.max(x1, centres[i].x + etendues[i])
      y0 = Math.min(y0, centres[i].y - etendues[i])
      y1 = Math.max(y1, centres[i].y + etendues[i])
    }
    const mx = (x0 + x1) / 2
    const my = (y0 + y1) / 2
    for (const c of centres) {
      c.x -= mx
      c.y -= my
    }
  }
  let demiLargeur = options.rayonMin
  let demiHauteur = options.rayonMin
  let rayonScene = options.rayonMin
  for (let i = 0; i < n; i++) {
    const e = etendues[i]
    demiLargeur = Math.max(demiLargeur, Math.abs(centres[i].x) + e)
    demiHauteur = Math.max(demiHauteur, Math.abs(centres[i].y) + e)
    rayonScene = Math.max(
      rayonScene,
      Math.hypot(centres[i].x, centres[i].y) + e,
    )
  }
  return { centres, demiLargeur, demiHauteur, rayonScene }
}
