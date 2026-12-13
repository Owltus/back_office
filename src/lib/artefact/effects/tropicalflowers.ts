import type { EffectDefinition, EffectEnv, EffectRunner } from './types.ts'

/*
 * Fleurs tropicales — une gerbe d'hibiscus, de frangipaniers, de tiarés, de
 * feuilles et de pétales jaillit du bas de l'écran, s'ouvre au sommet de sa
 * course puis redescend en se balançant comme une feuille morte, avant de
 * sortir par le bas.
 *
 * Canvas 2D À TAMPONS (2026-12-13, signalement utilisateur : « très gourmand
 * en ressources »). La première version posait ~130 petits SVG dans la page et
 * transformait chaque pétale (~500 éléments) : le navigateur repeignait tous
 * les tracés et dégradés à chaque image. Ici, chaque PIÈCE (un pétale par
 * variété, un pistil, une feuille…) est peinte une seule fois dans un petit
 * canvas, puis recopiée avec sa rotation et son échelle. Même dessin, même
 * mouvement. Ne pas revenir à des éléments SVG animés un par un.
 *
 * Physique propre à chaque élément :
 *   - montée balistique freinée, gravité proportionnelle à la hauteur d'écran ;
 *   - descente à vitesse limite (les pétales tombent plus lentement que les
 *     fleurs), balancement et bascule qui montent en douceur ;
 *   - pétales fermés pendant la montée, ouverts au sommet, qui frémissent à la
 *     descente ; pistil et feuilles en retard sur le mouvement horizontal.
 * L'effet se termine quand le dernier élément est sorti par le bas.
 */

const DURATION = 7000
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)

/** Repère des dessins : un carré de 40 unités, centré sur (20, 20). */
const COTE = 40
/** Marge autour du carré : un trait qui dépasse n'est pas rogné. */
const MARGE = 2
/** Taille d'affichage maximale d'une fleur (px CSS) : finesse des tampons. */
const TAILLE_MAX = 58
const OMBRE = '#2C2C2A'
const TAU = Math.PI * 2
const DEG = Math.PI / 180

type Ctx = CanvasRenderingContext2D
type Arrets = readonly (readonly [number, string])[]

/** Dégradé du cœur vers le bord d'une fleur. */
function radial(c: Ctx, arrets: Arrets): CanvasGradient {
  const g = c.createRadialGradient(20, 20, 0, 20, 20, 19)
  for (const [o, couleur] of arrets) g.addColorStop(o, couleur)
  return g
}

/** Dégradé du bas vers le haut d'un pétale ou d'une feuille. */
function montant(c: Ctx, bas: string, haut: string): CanvasGradient {
  const g = c.createLinearGradient(9.6, 37.5, 16.2, 2.5)
  g.addColorStop(0, bas)
  g.addColorStop(1, haut)
  return g
}

function remplir(
  c: Ctx,
  d: string,
  fond: string | CanvasGradient,
  alpha = 1,
): void {
  c.globalAlpha = alpha
  c.fillStyle = fond
  c.fill(new Path2D(d))
  c.globalAlpha = 1
}

function tracer(
  c: Ctx,
  d: string,
  couleur: string,
  epaisseur: number,
  alpha = 1,
): void {
  c.globalAlpha = alpha
  c.strokeStyle = couleur
  c.lineWidth = epaisseur
  c.stroke(new Path2D(d))
  c.globalAlpha = 1
}

function disque(
  c: Ctx,
  x: number,
  y: number,
  rayon: number,
  couleur: string,
): void {
  c.fillStyle = couleur
  c.beginPath()
  c.arc(x, y, rayon, 0, TAU)
  c.fill()
}

// Hibiscus : deux rangées de pétales ondulés + pistil
const HP =
  'M20 20 C10 17 3.5 9.5 8.5 4 C11.5 1 15.5 3.2 20 1.8 C24.5 3.2 28.5 1 31.5 4 C36.5 9.5 30 17 20 20 Z'
const HS = 'M20 20 C10 17 3.5 9.5 8.5 4 C11.5 1 15.5 3.2 20 1.8 Z'

// Frangipanier : pétales en hélice, cœur jaune
const PP =
  'M20 20 C12.5 17.5 8.5 8.5 15.5 3 C23.5 1.5 29.5 8.5 27.5 14.5 C26 18 22.5 19.5 20 20 Z'

/** Une pièce peinte une fois pour toutes, recopiée à chaque image. */
type Tampon = HTMLCanvasElement

/** Les pièces d'un élément, dans l'ordre où elles se superposent. */
interface Modele {
  /** Pièce souple derrière les pétales (feuilles du tiaré). */
  dessous?: Tampon
  /** Couronnes de pétales, de l'arrière vers l'avant. */
  couronnes: { petale: Tampon; nombre: number; depart: number }[]
  /** Cœur, ou le dessin entier d'un pétale volant. */
  coeur?: Tampon
  /** Pièce souple devant (pistil). */
  dessus?: Tampon
  /** Feuille : se penche autour de sa tige au lieu de tourner. */
  feuille?: Tampon
  /** Pétales en hélice, qui se vrillent avec la rotation (frangipanier). */
  vrille?: boolean
}

interface Fleur {
  modele: Modele
  s: number
  x: number
  y: number
  vx: number
  vy: number
  v0: number
  g: number
  vt: number
  rot: number
  vr: number
  delay: number
  t: number
  fall: number
  ph: number
  fq: number
  amp: number
  rock: number
  tum: number
  tf: number
  ph2: number
  o: number
  lag: number
  fl: number
  sorti: boolean
}

// --- Pièces ---

function petaleHibiscus(c: Ctx, arrets: Arrets, d: string): void {
  c.lineJoin = 'round'
  c.lineCap = 'round'
  remplir(c, HP, radial(c, arrets))
  tracer(c, HP, d, 0.5)
  remplir(c, HS, OMBRE, 0.16)
  c.globalAlpha = 0.28
  c.fillStyle = '#FFFFFF'
  c.beginPath()
  c.ellipse(26, 7, 4.2, 2.2, 28 * DEG, 0, TAU)
  c.fill()
  c.globalAlpha = 1
  tracer(
    c,
    'M20 17 L20 6 M20 17 L14.5 7 M20 17 L25.5 7 M20 17 L10.5 10 M20 17 L29.5 10',
    d,
    0.4,
    0.5,
  )
}

function petaleArriere(c: Ctx, d: string): void {
  c.translate(20, 20)
  c.scale(0.93, 0.93)
  c.translate(-20, -20)
  remplir(c, HP, d)
}

function pistil(c: Ctx): void {
  c.lineCap = 'round'
  tracer(c, 'M20.8 20.6 Q25.8 15.6 30.8 7.6', OMBRE, 2, 0.2)
  tracer(c, 'M20 20 Q25 15 30 7', '#FAEEDA', 1.8)
  disque(c, 26.2, 11.2, 1.1, '#EF9F27')
  disque(c, 28.6, 10.6, 1.1, '#FAC775')
  disque(c, 27.2, 8.6, 1.1, '#EF9F27')
  disque(c, 29.8, 8.4, 1, '#FAC775')
  disque(c, 30.4, 5.6, 0.9, '#A32D2D')
  disque(c, 31.8, 6.8, 0.9, '#A32D2D')
  disque(c, 29, 5.4, 0.9, '#A32D2D')
}

function petaleFrangipanier(c: Ctx, arrets: Arrets, d: string): void {
  c.lineJoin = 'round'
  remplir(c, PP, radial(c, arrets))
  tracer(c, PP, d, 0.5)
  remplir(
    c,
    'M20 20 C12.5 17.5 8.5 8.5 15.5 3 C13.5 9 15 15 20 20 Z',
    OMBRE,
    0.13,
  )
  remplir(
    c,
    'M17 3.4 C23.5 2.4 28.6 8.5 27.4 13.5 C26.5 8.5 23 4.6 17 3.4 Z',
    '#FFFFFF',
    0.5,
  )
}

function petaleTiare(c: Ctx): void {
  const contour = 'M20 20 C15.5 15 15.5 6 20 1.5 C24.5 6 24.5 15 20 20 Z'
  c.lineCap = 'round'
  remplir(
    c,
    contour,
    radial(c, [
      [0, '#C0DD97'],
      [0.3, '#FFFFFF'],
      [0.8, '#FFFFFF'],
      [1, '#F1EFE8'],
    ]),
  )
  tracer(c, contour, '#B4B2A9', 0.45)
  remplir(
    c,
    'M20 20 C15.5 15 15.5 6 20 1.5 C18.6 7 18.6 14 20 20 Z',
    OMBRE,
    0.1,
  )
  tracer(c, 'M20 18 L20 5', '#D3D1C7', 0.4)
}

function feuillesTiare(c: Ctx): void {
  remplir(c, 'M20 20 C10 26 6 34 4 38 C12 37 18 30 20 20 Z', '#0F6E56')
  remplir(c, 'M20 20 C30 25 35 32 37 37 C29 37 22 30 20 20 Z', '#1D9E75')
  tracer(c, 'M20 20 Q11 28 5 37 M20 20 Q29 28 36 36', '#04342C', 0.5, 0.4)
}

function coeurTiare(c: Ctx): void {
  disque(c, 20, 20, 2.6, '#FAC775')
  c.strokeStyle = '#BA7517'
  c.lineWidth = 0.5
  c.stroke()
  disque(c, 20, 20, 1, '#639922')
}

function feuille(c: Ctx): void {
  const contour = 'M20 2 C31 8 35 24 22 38 C20 39 19 39 18 38 C5 25 9 8 20 2 Z'
  c.lineCap = 'round'
  remplir(c, contour, montant(c, '#0F6E56', '#5DCAA5'))
  tracer(c, contour, '#0F6E56', 0.6)
  remplir(
    c,
    'M20 2 C9 8 5 25 18 38 C19 39 20 39 20 38 Q21.5 20 20 2 Z',
    '#04342C',
    0.22,
  )
  tracer(
    c,
    'M20 5 Q21.5 20 20 36 M20.5 12 L14 9 M20.8 12 L27 9 M21 19 L12 16 M21 19 L29.5 16 M20.8 26 L13.5 24 M20.8 26 L28 24',
    '#0F6E56',
    0.6,
  )
}

function petaleVolant(c: Ctx, bas: string, haut: string, d: string): void {
  const contour = 'M20 37 C7 29 6 12 19 3 C22 2 24 3 25 4 C36 14 33 29 20 37 Z'
  c.lineCap = 'round'
  remplir(c, contour, montant(c, bas, haut))
  tracer(c, contour, d, 0.8)
  remplir(c, 'M20 37 C7 29 6 12 19 3 Q17 20 20 37 Z', OMBRE, 0.12)
  tracer(c, 'M20 34 Q19 18 21 6', d, 0.7, 0.5)
}

// --- Variétés : couleurs du cœur vers le bord, puis couleur du contour ---

const HIBISCUS: [Arrets, string][] = [
  [
    [
      [0.26, '#791F1F'],
      [0.52, '#E24B4A'],
      [1, '#F09595'],
    ],
    '#A32D2D',
  ],
  [
    [
      [0.26, '#72243E'],
      [0.52, '#D4537E'],
      [1, '#F4C0D1'],
    ],
    '#993556',
  ],
  [
    [
      [0.26, '#A32D2D'],
      [0.52, '#F0997B'],
      [1, '#F5C4B3'],
    ],
    '#D85A30',
  ],
  [
    [
      [0.26, '#E24B4A'],
      [0.5, '#FAC775'],
      [1, '#FAEEDA'],
    ],
    '#EF9F27',
  ],
]

const FRANGIPANIERS: [Arrets, string][] = [
  [
    [
      [0, '#EF9F27'],
      [0.26, '#FAC775'],
      [0.6, '#FFFFFF'],
    ],
    '#D3D1C7',
  ],
  [
    [
      [0, '#EF9F27'],
      [0.26, '#FAC775'],
      [0.6, '#F4C0D1'],
      [1, '#ED93B1'],
    ],
    '#D4537E',
  ],
]

// Bas, haut, contour.
const PETALES: [string, string, string][] = [
  ['#D4537E', '#F4C0D1', '#D4537E'],
  ['#E24B4A', '#F7C1C1', '#E24B4A'],
  ['#D3D1C7', '#FFFFFF', '#B4B2A9'],
  ['#D85A30', '#F5C4B3', '#D85A30'],
  ['#EF9F27', '#FAEEDA', '#EF9F27'],
]

/** Peint toutes les pièces, à la finesse de l'écran (`echelle` = densité). */
function preparer(echelle: number) {
  const parUnite = (TAILLE_MAX * echelle) / COTE
  function tampon(peindre: (c: Ctx) => void): Tampon {
    const toile = document.createElement('canvas')
    toile.width = toile.height = Math.ceil((COTE + 2 * MARGE) * parUnite)
    const c = toile.getContext('2d')
    if (c) {
      const k = toile.width / (COTE + 2 * MARGE)
      c.setTransform(k, 0, 0, k, MARGE * k, MARGE * k)
      peindre(c)
    }
    return toile
  }

  const etamines = tampon(pistil)
  const hibiscus = HIBISCUS.map(([arrets, d]): Modele => ({
    couronnes: [
      { petale: tampon((c) => petaleArriere(c, d)), nombre: 5, depart: 44 },
      {
        petale: tampon((c) => petaleHibiscus(c, arrets, d)),
        nombre: 5,
        depart: 8,
      },
    ],
    coeur: tampon((c) => disque(c, 20, 20, 2.4, d)),
    dessus: etamines,
  }))
  const coeurFrangipanier = tampon((c) => disque(c, 20, 20, 1.3, '#BA7517'))
  const frangipaniers = FRANGIPANIERS.map(([arrets, d]): Modele => ({
    couronnes: [
      {
        petale: tampon((c) => petaleFrangipanier(c, arrets, d)),
        nombre: 5,
        depart: 0,
      },
    ],
    coeur: coeurFrangipanier,
    vrille: true,
  }))
  const tiare: Modele = {
    dessous: tampon(feuillesTiare),
    couronnes: [{ petale: tampon(petaleTiare), nombre: 7, depart: 0 }],
    coeur: tampon(coeurTiare),
  }
  return {
    // Le tiaré compte double : une fleur sur quatre.
    fleurs: [...hibiscus, ...frangipaniers, tiare, tiare],
    feuille: { couronnes: [], feuille: tampon(feuille) } satisfies Modele,
    petales: PETALES.map(([bas, haut, d]): Modele => ({
      couronnes: [],
      coeur: tampon((c) => petaleVolant(c, bas, haut, d)),
    })),
  }
}

function create({ ctx, width: W, height: H }: EffectEnv): EffectRunner {
  const modeles = preparer(ctx.getTransform().a || 1)

  /** Recopie une pièce, centrée sur l'origine du repère courant. */
  function poser(piece: Tampon) {
    const c = -COTE / 2 - MARGE
    ctx.drawImage(piece, c, c, COTE + 2 * MARGE, COTE + 2 * MARGE)
  }

  /** Pièce souple : tourne autour du cœur, en retard sur le mouvement. */
  function poserSouple(piece: Tampon, angle: number) {
    ctx.save()
    ctx.rotate(angle * DEG)
    poser(piece)
    ctx.restore()
  }

  let parts: Fleur[] = []

  function add(kind: 'f' | 'l' | 'q') {
    let s: number
    let modele: Modele
    let tum: number
    let vtK: number
    if (kind === 'f') {
      modele = modeles.fleurs[Math.floor(Math.random() * modeles.fleurs.length)]
      s = 30 + Math.random() * (TAILLE_MAX - 30)
      tum = 0.26
      vtK = 0.4 + Math.random() * 0.16
    } else if (kind === 'l') {
      modele = modeles.feuille
      s = 22 + Math.random() * 16
      tum = 0.6
      vtK = 0.3 + Math.random() * 0.1
    } else {
      modele =
        modeles.petales[Math.floor(Math.random() * modeles.petales.length)]
      s = 11 + Math.random() * 10
      tum = 0.85
      vtK = 0.2 + Math.random() * 0.12
    }
    const g = H * 2.0
    const peak = H * (0.42 + Math.random() * 0.6)
    const off = Math.random() - 0.5
    const v0 = Math.sqrt(2 * g * peak) * 1.1
    const big = kind === 'f'
    parts.push({
      modele,
      s,
      x: W * (0.5 + off * 0.5),
      y: H + s,
      vx: off * W * 0.55 + (Math.random() - 0.5) * W * 0.35,
      vy: -v0,
      v0,
      g,
      vt: H * vtK,
      rot: Math.random() * 360,
      vr: (Math.random() - 0.5) * 500,
      delay: Math.random() * 0.5,
      t: 0,
      fall: 0,
      ph: Math.random() * 6.28,
      fq: 1.4 + Math.random() * 1.6,
      amp: (big ? 14 : 26) + Math.random() * 22,
      rock: (big ? 16 : 34) + Math.random() * 14,
      tum,
      tf: (big ? 1.6 : 3.2) + Math.random() * 2,
      ph2: Math.random() * 6.28,
      o: 0.3,
      lag: 0,
      fl: 6 + Math.random() * 5,
      sorti: false,
    })
  }

  // Ordre d'ajout = ordre d'empilement : feuilles derrière, fleurs devant.
  const nF = Math.round(clamp(W / 26, 24, 60))
  const nP = Math.round(nF * 0.85)
  const nL = Math.round(nF * 0.3)
  for (let i = 0; i < nL; i++) add('l')
  for (let i = 0; i < nP; i++) add('q')
  for (let i = 0; i < nF; i++) add('f')

  return {
    frame(_elapsed, dtMs) {
      const dt = Math.min(0.034, dtMs / 1000)
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
      let sortis = false
      for (const p of parts) {
        if (p.delay > 0) {
          p.delay -= dt
          continue
        }
        p.t += dt
        p.vy += p.g * dt
        if (p.vy < 0) {
          p.vy *= 1 - 0.5 * dt
          p.vx *= 1 - 0.5 * dt
        } else {
          p.fall = Math.min(1, p.fall + dt * 1.4)
          p.vy -= p.vy * (p.g / p.vt) * dt
          p.vx *= 1 - 1.6 * dt
          p.vr *= 1 - 2.2 * dt
        }
        p.x += p.vx * dt
        p.y += p.vy * dt
        p.rot += p.vr * dt
        if (p.vy > 0 && p.y > H + p.s * 1.5) {
          p.sorti = true
          sortis = true
          continue
        }

        // Trajectoire : balancement et bascule à la descente
        const e = p.fall * p.fall * (3 - 2 * p.fall)
        const a = p.t * p.fq + p.ph
        const sx = Math.sin(a) * p.amp * e
        const rk = Math.cos(a) * p.rock * e
        const sc =
          1 -
          p.tum * (0.5 - 0.5 * Math.cos(p.t * p.tf + p.ph2)) * (0.35 + 0.65 * e)
        ctx.save()
        ctx.translate(p.x + sx, p.y)
        ctx.rotate((p.rot + rk) * DEG)
        ctx.scale(p.s / COTE, (p.s / COTE) * sc)

        // Pistil / feuilles : retard sur le mouvement horizontal
        const hv = p.vx + Math.cos(a) * p.amp * p.fq * e
        p.lag += (clamp(-hv * 0.14, -30, 30) - p.lag) * Math.min(1, dt * 7)
        const m = p.modele
        if (m.feuille) {
          // La feuille se penche autour de sa tige, 18 unités sous le centre.
          ctx.translate(0, 18)
          ctx.transform(1, 0, Math.tan(p.lag * 0.6 * DEG), 1, 0, 0)
          ctx.translate(0, -18)
          poser(m.feuille)
        }
        if (m.dessous) poserSouple(m.dessous, p.lag)

        // Pétales : fermés à la montée, ouverts au sommet, frémissement à la descente
        if (m.couronnes.length > 0) {
          const target =
            p.vy < 0
              ? 1 - 0.7 * clamp(-p.vy / (0.65 * p.v0), 0, 1)
              : 1 - 0.14 * clamp(p.vy / p.vt, 0, 1)
          p.o += (target - p.o) * Math.min(1, dt * 9)
          const tw = m.vrille ? clamp(p.vr * 0.035, -16, 16) : 0
          let k = 0
          for (const { petale, nombre, depart } of m.couronnes) {
            for (let i = 0; i < nombre; i++, k++) {
              const o = clamp(
                p.o + Math.sin(p.t * p.fl + k * 1.9) * 0.08 * e,
                0.2,
                1.06,
              )
              ctx.save()
              ctx.rotate((depart + (i * 360) / nombre + tw) * DEG)
              ctx.scale(0.72 + 0.28 * o, 0.42 + 0.58 * o)
              poser(petale)
              ctx.restore()
            }
          }
        }
        if (m.coeur) poser(m.coeur)
        if (m.dessus) poserSouple(m.dessus, p.lag)
        ctx.restore()
      }
      if (sortis) parts = parts.filter((p) => !p.sorti)
      return parts.length > 0
    },
  }
}

export const tropicalFlowersEffect: EffectDefinition = {
  id: 'tropicalflowers',
  label: 'Fleurs tropicales',
  hint: 'Une gerbe de fleurs jaillit puis retombe en se balançant',
  durationMs: DURATION,
  create,
}
