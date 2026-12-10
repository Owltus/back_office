import { useEffect, useRef } from 'react'

import { positionsFixes } from '#/lib/facturation/systemeDepenses.ts'
import type { SystemeDepenses } from '#/lib/facturation/systemeDepenses.ts'
import {
  GrilleRects,
  libelleSelonTaille,
  mouvementReduit,
  opacite,
  RAYON_SURVOL_MIN_PX,
  rgb,
  sortieDouce,
} from '#/components/facturation/galaxieVue.ts'
import type {
  Rect,
  VueGalaxieProps,
} from '#/components/facturation/galaxieVue.ts'
import { montantCourt } from '#/components/facturation/galaxieFormat.ts'

/*
 * La galaxie des dépenses, vue de dessus (Canvas 2D) : tailles exactement
 * comparables, scène IMMOBILE (retour utilisateur du 2026-12-09 : « ça bouge
 * dans tous les sens, c'est illisible »).
 *
 * Le dessin ne se refait que sur un geste : survol, clic, molette, glisser,
 * changement de taille. Seules les réponses à un geste s'animent, brièvement
 * (≤ 300 ms, sortie douce) : l'éclairage du système survolé, le recentrage
 * sur l'astre choisi, le retour à la vue d'ensemble. Une seule autre
 * transition (≤ 400 ms) : quand le vocabulaire arrive, les systèmes glissent
 * de leur couronne vers leur place par affinité (mêmes astres). Aucune boucle
 * au repos ; `prefers-reduced-motion` : aucune transition.
 *
 * Fond (dégradé, étoiles fixes) peint UNE fois par taille dans sa couche ;
 * astres posés par des sprites en cache (aucun dégradé créé par image).
 */

const DPR_MAX = 2
const ZOOM_MIN = 0.6
const ZOOM_MAX = 16
/** Zoom le plus fort qu'un clic impose (la molette peut aller au-delà). */
const ZOOM_SELECTION = 7
const DUREE_VUE = 280
const DUREE_FOYER = 180
/** Glissement des systèmes vers leur place par affinité. */
const DUREE_PLACEMENT = 400
/** Largeur occupée à droite par le panneau de détail (w-80 + marges). */
const PANNEAU_PX = 352
const POLICE = "'Inter Variable', Inter, ui-sans-serif, system-ui, sans-serif"

type Rgb = [number, number, number]
type Vue = [number, number, number] // cx, cy (modèle), échelle (px / unité)

const rgba = (c: Rgb, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`
const vers = (c: Rgb, d: Rgb, t: number): Rgb => [
  Math.round(c[0] + (d[0] - c[0]) * t),
  Math.round(c[1] + (d[1] - c[1]) * t),
  Math.round(c[2] + (d[2] - c[2]) * t),
]
const BLANC: Rgb = [255, 255, 255]
const NUIT: Rgb = [6, 9, 22]

function alea(graine: number) {
  let a = graine >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const tronquer = (s: string, n: number) =>
  s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s

export function GalaxieDepenses2D(props: VueGalaxieProps) {
  const hote = useRef<HTMLDivElement>(null)
  const propsRef = useRef(props)
  propsRef.current = props
  const commande = useRef<{
    setSysteme: (s: SystemeDepenses) => void
    setSelection: (i: number) => void
    vueEnsemble: () => void
  } | null>(null)

  useEffect(() => {
    const el = hote.current
    if (!el) return
    const fond = document.createElement('canvas')
    fond.className = 'pointer-events-none absolute inset-0 block h-full w-full'
    const canvas = document.createElement('canvas')
    canvas.className = 'absolute inset-0 block h-full w-full touch-none'
    canvas.style.cursor = 'grab'
    el.append(fond, canvas)
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      fond.remove()
      canvas.remove()
      return
    }
    const reduit = mouvementReduit()
    let ratio = Math.min(window.devicePixelRatio || 1, DPR_MAX)
    let largeur = 0
    let hauteur = 0
    let sys = propsRef.current.systeme
    // `posCible` : positions définitives ; `pos` : affichées (égales hors du
    // glissement de placement).
    let posCible = positionsFixes(sys)
    let pos = Float64Array.from(posCible)
    let placement: { debut: number; de: Float64Array } | null = null
    let interagi = false
    let couleurs: Rgb[] = []
    const preparer = () => {
      couleurs = sys.astres.map((a) => rgb(a.couleur))
    }
    preparer()

    let selection = -1
    let survol = -1
    // Foyer (astre regardé) : transition douce de l'ancien au nouveau.
    let foyer = -1
    let foyerAvant = -1
    let foyerDebut = 0
    let foyerT = 1
    // Vue : centre (modèle) et échelle.
    let vue: Vue = [0, 0, 1]
    let echelleBase = 1
    let anim: { debut: number; de: Vue; a: Vue } | null = null
    let raf = 0
    let images = 0
    let pointeur = { x: 0, y: 0, dedans: false }

    /** Vue d'ensemble : la boîte englobante cadrée dans la toile. */
    const ensemble = (): Vue => [
      0,
      0,
      Math.min(
        largeur / 2 / sys.demiLargeur,
        hauteur / 2 / (sys.demiHauteur + 1.5),
      ) * 0.88,
    ]
    const versEcran = (i: number): [number, number] => [
      largeur / 2 + (pos[i * 2] - vue[0]) * vue[2],
      hauteur / 2 - (pos[i * 2 + 1] - vue[1]) * vue[2],
    ]
    /** Rayon à l'écran, borné en bas par niveau (rien ne disparaît). */
    const rayonEcran = (i: number) => {
      const a = sys.astres[i]
      const min = a.niveau === 'compte' ? 5 : a.niveau === 'code' ? 3 : 2
      return Math.max(min, a.rayon * vue[2])
    }

    // ── Fond : dégradé sombre et étoiles fixes, une fois par taille. ──
    function peindreFond() {
      fond.width = Math.round(largeur * ratio)
      fond.height = Math.round(hauteur * ratio)
      const f = fond.getContext('2d')
      if (!f) return
      f.setTransform(ratio, 0, 0, ratio, 0, 0)
      const g = f.createRadialGradient(
        largeur * 0.5,
        hauteur * 0.42,
        0,
        largeur * 0.5,
        hauteur * 0.5,
        Math.hypot(largeur, hauteur) * 0.62,
      )
      g.addColorStop(0, '#0b1226')
      g.addColorStop(0.55, '#060a18')
      g.addColorStop(1, '#03050c')
      f.fillStyle = g
      f.fillRect(0, 0, largeur, hauteur)
      const r = alea(42)
      const n = Math.round((largeur * hauteur) / 2600)
      for (let i = 0; i < n; i++) {
        const x = r() * largeur
        const y = r() * hauteur
        const p = r()
        const t = 0.35 + Math.pow(p, 8) * 0.9
        const a = 0.12 + Math.pow(r(), 2.5) * 0.55
        f.fillStyle =
          r() < 0.2 ? `rgba(186,210,255,${a})` : `rgba(255,255,255,${a})`
        f.beginPath()
        f.arc(x, y, t, 0, Math.PI * 2)
        f.fill()
      }
    }

    // ── Sprites par (genre, couleur), dessinés une fois. ──
    const sprites = new Map<string, HTMLCanvasElement>()
    function sprite(genre: 'halo' | 'soleil' | 'planete' | 'lune', c: Rgb) {
      const cle = `${genre}|${c.join(',')}`
      const deja = sprites.get(cle)
      if (deja) return deja
      const T = genre === 'lune' ? 64 : 256
      const cv = document.createElement('canvas')
      cv.width = T
      cv.height = T
      const g2 = cv.getContext('2d')
      if (g2) {
        const m = T / 2
        let g: CanvasGradient
        if (genre === 'halo') {
          g = g2.createRadialGradient(m, m, 0, m, m, m)
          g.addColorStop(0, rgba(c, 0.55))
          g.addColorStop(0.3, rgba(c, 0.2))
          g.addColorStop(0.65, rgba(c, 0.05))
          g.addColorStop(1, rgba(c, 0))
        } else if (genre === 'soleil') {
          // Cœur clair, bord à la couleur : lumineux sans éblouir.
          g = g2.createRadialGradient(m * 0.85, m * 0.8, 0, m, m, m)
          g.addColorStop(0, rgba(vers(c, BLANC, 0.75), 1))
          g.addColorStop(0.45, rgba(vers(c, BLANC, 0.25), 1))
          g.addColorStop(1, rgba(c, 1))
        } else if (genre === 'planete') {
          // Éclairée d'en haut à gauche, ombre douce en bas à droite.
          g = g2.createRadialGradient(m * 0.7, m * 0.62, 0, m, m, m)
          g.addColorStop(0, rgba(vers(c, BLANC, 0.45), 1))
          g.addColorStop(0.55, rgba(c, 1))
          g.addColorStop(1, rgba(vers(c, NUIT, 0.55), 1))
        } else {
          g = g2.createRadialGradient(m * 0.75, m * 0.7, 0, m, m, m)
          g.addColorStop(0, rgba(vers(c, BLANC, 0.7), 1))
          g.addColorStop(1, rgba(vers(c, BLANC, 0.2), 1))
        }
        g2.fillStyle = g
        g2.beginPath()
        g2.arc(m, m, m, 0, Math.PI * 2)
        g2.fill()
      }
      sprites.set(cle, cv)
      return cv
    }

    /** Opacité courante (transition du foyer comprise). */
    const alphaDe = (i: number) => {
      const b = opacite(sys, i, foyer)
      if (foyerT >= 1) return b
      const a = opacite(sys, i, foyerAvant)
      return a + (b - a) * sortieDouce(foyerT)
    }

    // ── Dessin. ──
    function dessiner() {
      if (!ctx) return
      const t0 = performance.now()
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      ctx.clearRect(0, 0, largeur, hauteur)
      const { astres } = sys
      const n = astres.length
      const alpha = new Float32Array(n)
      const ecran = new Float32Array(n * 3)
      for (let i = 0; i < n; i++) {
        alpha[i] = alphaDe(i)
        const [x, y] = versEcran(i)
        ecran[i * 3] = x
        ecran[i * 3 + 1] = y
        ecran[i * 3 + 2] = rayonEcran(i)
      }
      const horsCadre = (x: number, y: number, r: number) =>
        x < -r || y < -r || x > largeur + r || y > hauteur + r

      // Orbites : traits très fins, à peine visibles ; celle du foyer ressort.
      ctx.lineWidth = 1
      const anneaux = new Set<string>()
      for (let i = sys.nbSoleils; i < n; i++) {
        const a = astres[i]
        if (alpha[i] <= 0.01) continue
        if (a.niveau === 'fournisseur') {
          // Anneaux des lunes : seulement autour du foyer (sinon un voile).
          if (alpha[i] < 0.9) continue
          const cle = `${a.parent}|${a.orbite}`
          if (anneaux.has(cle)) continue
          anneaux.add(cle)
        }
        const p = a.parent
        const r = a.orbite * vue[2]
        if (r < 3) continue
        const regarde = i === foyer || i === selection
        const base = a.niveau === 'code' ? 0.075 : 0.06
        ctx.strokeStyle = regarde
          ? rgba(couleurs[i], 0.4)
          : `rgba(200,214,255,${base * Math.min(1, alpha[a.parent] + 0.15)})`
        ctx.beginPath()
        ctx.arc(ecran[p * 3], ecran[p * 3 + 1], r, 0, Math.PI * 2)
        ctx.stroke()
      }

      // Halos statiques, légers (additifs).
      ctx.globalCompositeOperation = 'lighter'
      for (let i = 0; i < sys.nbSoleils + sys.nbPlanetes; i++) {
        const x = ecran[i * 3]
        const y = ecran[i * 3 + 1]
        const soleil = astres[i].niveau === 'compte'
        const r = ecran[i * 3 + 2] * (soleil ? 2.6 : 2)
        if (horsCadre(x, y, r)) continue
        ctx.globalAlpha = alpha[i] * (soleil ? 0.75 : 0.35)
        ctx.drawImage(sprite('halo', couleurs[i]), x - r, y - r, r * 2, r * 2)
      }
      ctx.globalCompositeOperation = 'source-over'

      // Corps : soleils, planètes, lunes (ordre du tableau = du plus gros au
      // plus petit niveau ; les enfants passent au-dessus). Les lunes
      // minuscules (vue d'ensemble) : un seul chemin par couleur et opacité,
      // au lieu d'un sprite chacune (des centaines par image).
      const points = new Map<string, number[]>()
      for (let i = 0; i < n; i++) {
        if (alpha[i] <= 0.01) continue
        const x = ecran[i * 3]
        const y = ecran[i * 3 + 1]
        const r = ecran[i * 3 + 2]
        if (horsCadre(x, y, r)) continue
        const niv = astres[i].niveau
        if (niv === 'fournisseur' && r < 3.5) {
          const cle = `${astres[i].couleur}|${alpha[i].toFixed(2)}`
          const l = points.get(cle)
          if (l) l.push(i)
          else points.set(cle, [i])
          continue
        }
        ctx.globalAlpha = alpha[i]
        ctx.drawImage(
          sprite(
            niv === 'compte' ? 'soleil' : niv === 'code' ? 'planete' : 'lune',
            couleurs[i],
          ),
          x - r,
          y - r,
          r * 2,
          r * 2,
        )
      }
      ctx.globalAlpha = 1
      for (const l of points.values()) {
        const c = vers(couleurs[l[0]], BLANC, 0.45)
        ctx.fillStyle = rgba(c, alpha[l[0]])
        ctx.beginPath()
        for (const i of l) {
          const x = ecran[i * 3]
          const y = ecran[i * 3 + 1]
          const r = ecran[i * 3 + 2]
          ctx.moveTo(x + r, y)
          ctx.arc(x, y, r, 0, Math.PI * 2)
        }
        ctx.fill()
      }

      // Anneau fin autour de l'astre choisi, plus discret autour du survolé
      // (une seule fois s'il est aussi le choisi).
      const anneauxFins: [number, number][] = [[selection, 0.85]]
      if (survol !== selection) anneauxFins.push([survol, 0.45])
      for (const [i, a] of anneauxFins) {
        if (i < 0) continue
        ctx.strokeStyle = `rgba(226,232,255,${a})`
        ctx.lineWidth = 1.25
        ctx.beginPath()
        ctx.arc(
          ecran[i * 3],
          ecran[i * 3 + 1],
          ecran[i * 3 + 2] + 4,
          0,
          Math.PI * 2,
        )
        ctx.stroke()
      }

      dessinerLibelles(ecran, alpha)
      const ms = performance.now() - t0
      if (el) {
        el.dataset.images = String(++images)
        el.dataset.dessinMs = ms.toFixed(2)
      }
    }

    /**
     * Libellés : seulement ceux qui ont la place, jamais deux qui se
     * recouvrent, jamais sur un soleil ou une planète. Ordre de priorité :
     * l'astre regardé, les soleils (du plus gros au plus petit), les planètes
     * et lunes du foyer, puis, selon leur taille À L'ÉCRAN (zoom sémantique,
     * `libelleSelonTaille`), les planètes puis les lunes, plus grosses d'abord.
     */
    function dessinerLibelles(ecran: Float32Array, alpha: Float32Array) {
      if (!ctx) return
      const { astres } = sys
      const visible = (i: number, marge: number) => {
        const x = ecran[i * 3]
        const y = ecran[i * 3 + 1]
        const r = ecran[i * 3 + 2] + marge
        return x > -r && y > -r && x < largeur + r && y < hauteur + r
      }
      // Obstacles : les corps à l'écran (un libellé ne couvre jamais un
      // astre). Soleils et planètes toujours (un libellé ne saute pas d'un côté
      // à l'autre au survol) ; une lune seulement quand elle est assez grosse
      // pour qu'on la cache.
      const obstacles = new GrilleRects()
      for (let i = 0; i < astres.length; i++) {
        const lune = astres[i].niveau === 'fournisseur'
        if (lune && ecran[i * 3 + 2] < 4) continue
        if (!visible(i, 120)) continue
        const r = ecran[i * 3 + 2] + (lune ? 1 : 2)
        obstacles.ajouter(
          {
            x: ecran[i * 3] - r,
            y: ecran[i * 3 + 1] - r,
            l: r * 2,
            h: r * 2,
          },
          i,
        )
      }
      const occupes = new GrilleRects()
      const vus = new Set<number>()
      const ordre: number[] = []
      const ajouter = (i: number) => {
        if (i >= 0 && !vus.has(i)) {
          vus.add(i)
          ordre.push(i)
        }
      }
      ajouter(foyer >= 0 ? foyer : -1)
      for (let i = 0; i < sys.nbSoleils; i++) ajouter(i)
      if (foyer >= 0) {
        const f = astres[foyer]
        const soleil = f.soleil
        const planete =
          f.niveau === 'code'
            ? foyer
            : f.niveau === 'fournisseur'
              ? f.parent
              : -1
        if (planete >= 0) for (const l of astres[planete].enfants) ajouter(l)
        for (const p of astres[soleil].enfants) ajouter(p)
      }
      // Zoom sémantique : planètes puis lunes assez grandes à l'écran.
      const parTaille = (de: number, a: number) => {
        const l: number[] = []
        for (let i = de; i < a; i++)
          if (
            libelleSelonTaille(
              astres[i].niveau,
              ecran[i * 3 + 2],
              vue[2] / echelleBase,
            ) &&
            visible(i, 0)
          )
            l.push(i)
        l.sort((x, y) => ecran[y * 3 + 2] - ecran[x * 3 + 2] || x - y)
        for (const i of l) ajouter(i)
      }
      parTaille(sys.nbSoleils, sys.nbSoleils + sys.nbPlanetes)
      parTaille(sys.nbSoleils + sys.nbPlanetes, astres.length)

      ctx.textAlign = 'center'
      ctx.textBaseline = 'top'
      ctx.lineJoin = 'round'
      for (const i of ordre) {
        const a = astres[i]
        const al = alpha[i]
        if (al < 0.15) continue
        const x = ecran[i * 3]
        const y = ecran[i * 3 + 1]
        const r = ecran[i * 3 + 2]
        const soleil = a.niveau === 'compte'
        const lune = a.niveau === 'fournisseur'
        const tNom = soleil ? 12.5 : lune ? 10.5 : 11.5
        const tMontant = soleil ? 11.5 : 10
        const nom = tronquer(a.nom, soleil ? 30 : 26)
        const montant = montantCourt(a.montant)
        ctx.font = `${soleil ? 600 : 500} ${tNom}px ${POLICE}`
        const lNom = ctx.measureText(nom).width
        ctx.font = `500 ${tMontant}px ${POLICE}`
        const lMontant = ctx.measureText(montant).width
        const l = Math.max(lNom, lMontant) + 6
        const h = tNom + tMontant + 6
        const ecart = soleil ? 8 : 5
        const essais: [number, number][] = [
          [x - l / 2, y + r + ecart],
          [x - l / 2, y - r - ecart - h],
          [x + r + ecart, y - h / 2],
          [x - r - ecart - l, y - h / 2],
        ]
        const force = i === foyer || i === selection
        let rect: Rect | null = null
        for (const [rx, ry] of essais) {
          const c = { x: rx, y: ry, l, h }
          if (
            c.x < 4 ||
            c.y < 4 ||
            c.x + l > largeur - 4 ||
            c.y + h > hauteur - 4
          )
            continue
          if (occupes.touche(c)) continue
          if (obstacles.touche(c, i)) continue
          rect = c
          break
        }
        if (!rect && force) rect = { x: essais[0][0], y: essais[0][1], l, h }
        if (!rect) continue
        occupes.ajouter(rect)
        const cx = rect.x + l / 2
        const lisible = al < 0.5 ? 0.45 : 1
        ctx.lineWidth = 3.5
        ctx.strokeStyle = 'rgba(4,7,18,0.85)'
        ctx.font = `${soleil ? 600 : 500} ${tNom}px ${POLICE}`
        ctx.strokeText(nom, cx, rect.y)
        ctx.fillStyle = `rgba(241,245,249,${(soleil ? 0.96 : 0.86) * lisible})`
        ctx.fillText(nom, cx, rect.y)
        ctx.font = `500 ${tMontant}px ${POLICE}`
        ctx.strokeText(montant, cx, rect.y + tNom + 3)
        ctx.fillStyle = soleil
          ? rgba(vers(couleurs[i], BLANC, 0.35), 0.95 * lisible)
          : `rgba(148,163,184,${lisible})`
        ctx.fillText(montant, cx, rect.y + tNom + 3)
      }
    }

    // ── Images : seulement à la demande, et tant qu'une transition court. ──
    function demander() {
      if (raf) return
      raf = requestAnimationFrame(image)
    }
    function image(now: number) {
      raf = 0
      let encore = false
      if (anim) {
        const k = reduit ? 1 : Math.min(1, (now - anim.debut) / DUREE_VUE)
        const e = sortieDouce(k)
        // Échelle interpolée en logarithme : le zoom paraît régulier.
        vue = [
          anim.de[0] + (anim.a[0] - anim.de[0]) * e,
          anim.de[1] + (anim.a[1] - anim.de[1]) * e,
          Math.exp(
            Math.log(anim.de[2]) +
              (Math.log(anim.a[2]) - Math.log(anim.de[2])) * e,
          ),
        ]
        if (k >= 1) {
          anim = null
          // La scène a glissé sous le pointeur : l'astre survolé a changé.
          if (pointeur.dedans && !glisse) majSurvol()
        } else encore = true
      }
      if (foyerT < 1) {
        foyerT = reduit ? 1 : Math.min(1, (now - foyerDebut) / DUREE_FOYER)
        if (foyerT < 1) encore = true
      }
      if (placement) {
        const k = reduit
          ? 1
          : Math.min(1, (now - placement.debut) / DUREE_PLACEMENT)
        const e = sortieDouce(k)
        const de = placement.de
        for (let i = 0; i < pos.length; i++)
          pos[i] = de[i] + (posCible[i] - de[i]) * e
        if (k >= 1) {
          placement = null
          pos.set(posCible)
          if (pointeur.dedans && !glisse) majSurvol()
        } else encore = true
      }
      dessiner()
      if (encore) demander()
    }

    const changerFoyer = () => {
      const f = survol >= 0 ? survol : selection
      if (f === foyer) return
      // Repart de l'état affiché (une transition interrompue ne saute pas).
      foyerAvant = foyerT >= 0.5 ? foyer : foyerAvant
      foyer = f
      foyerDebut = performance.now()
      foyerT = reduit ? 1 : 0
      demander()
    }

    const animerVers = (cible: Vue) => {
      anim = { debut: performance.now(), de: [...vue], a: cible }
      demander()
    }

    /** Vue qui cadre l'astre `i` et ce qui tourne autour, à gauche du panneau. */
    const cadrage = (i: number): Vue => {
      const a = sys.astres[i]
      const cadre = a.niveau === 'fournisseur' ? a.parent : i
      const ca = sys.astres[cadre]
      const panneau = largeur >= 640 ? PANNEAU_PX : 0
      const l = largeur - panneau
      // Un soleil : tout son système. Une planète : elle, ses lunes et un peu
      // de son voisinage (on garde le contexte, jamais un astre plein écran).
      const champ =
        ca.niveau === 'compte' ? ca.etendue * 1.15 + 1 : ca.etendue * 3 + 2
      const e = Math.min(
        echelleBase * ZOOM_SELECTION,
        Math.max(echelleBase * 1.2, (Math.min(l, hauteur) / 2 / champ) * 0.92),
      )
      return [posCible[cadre * 2] + panneau / 2 / e, posCible[cadre * 2 + 1], e]
    }

    // ── Taille. ──
    const redimensionner = () => {
      const l = Math.max(1, el.clientWidth)
      const h = Math.max(1, el.clientHeight)
      const r = Math.min(window.devicePixelRatio || 1, DPR_MAX)
      if (l === largeur && h === hauteur && r === ratio) return
      const premier = largeur === 0
      largeur = l
      hauteur = h
      ratio = r
      canvas.width = Math.round(l * ratio)
      canvas.height = Math.round(h * ratio)
      peindreFond()
      echelleBase = ensemble()[2]
      if (premier) vue = ensemble()
      demander()
    }
    const ro = new ResizeObserver(redimensionner)
    ro.observe(el)
    redimensionner()

    // ── Gestes. ──
    function viser(px: number, py: number): number {
      let meilleur = -1
      let score = Infinity
      for (let i = 0; i < sys.astres.length; i++) {
        if (opacite(sys, i, foyer) <= 0) continue
        const [x, y] = versEcran(i)
        const r = Math.max(rayonEcran(i), RAYON_SURVOL_MIN_PX)
        const d = Math.hypot(x - px, y - py)
        if (d > r) continue
        // Le plus proche de son centre ; à égalité, le plus petit (une lune
        // posée sur sa planète reste attrapable).
        const sc = d / r + r * 0.002
        if (sc < score) {
          score = sc
          meilleur = i
        }
      }
      return meilleur
    }
    const local = (e: MouseEvent) => {
      const r = canvas.getBoundingClientRect()
      return { x: e.clientX - r.left, y: e.clientY - r.top }
    }
    const majSurvol = () => {
      const i =
        pointeur.dedans && !glisse?.bouge ? viser(pointeur.x, pointeur.y) : -1
      if (i !== survol) {
        survol = i
        canvas.style.cursor = glisse?.bouge
          ? 'grabbing'
          : i >= 0
            ? 'pointer'
            : 'grab'
        changerFoyer()
        demander()
      }
      propsRef.current.onSurvol(survol, pointeur.x, pointeur.y)
    }
    const borner = () => {
      const d = Math.hypot(vue[0], vue[1])
      const R = sys.rayonScene
      if (d > R) vue = [(vue[0] / d) * R, (vue[1] / d) * R, vue[2]]
    }
    let glisse: { x: number; y: number; vue: Vue; bouge: boolean } | null = null
    const surAppui = (e: PointerEvent) => {
      if (e.button !== 0) return
      const p = local(e)
      glisse = { ...p, vue: [...vue], bouge: false }
      canvas.setPointerCapture(e.pointerId)
      anim = null
    }
    const surDeplacement = (e: PointerEvent) => {
      const p = local(e)
      pointeur = { ...p, dedans: true }
      if (glisse) {
        const dx = p.x - glisse.x
        const dy = p.y - glisse.y
        if (!glisse.bouge && Math.hypot(dx, dy) > 4) {
          glisse.bouge = true
          canvas.style.cursor = 'grabbing'
        }
        if (glisse.bouge) {
          interagi = true
          vue = [
            glisse.vue[0] - dx / vue[2],
            glisse.vue[1] + dy / vue[2],
            vue[2],
          ]
          borner()
          demander()
          return
        }
      }
      majSurvol()
    }
    const surRelache = (e: PointerEvent) => {
      const g = glisse
      glisse = null
      if (canvas.hasPointerCapture(e.pointerId))
        canvas.releasePointerCapture(e.pointerId)
      if (!g) return
      if (g.bouge) {
        majSurvol()
        return
      }
      const p = local(e)
      propsRef.current.onSelection(viser(p.x, p.y))
    }
    const surSortie = () => {
      pointeur = { ...pointeur, dedans: false }
      if (!glisse) majSurvol()
    }
    const surMolette = (e: WheelEvent) => {
      e.preventDefault()
      const p = local(e)
      const ax = vue[0] + (p.x - largeur / 2) / vue[2]
      const ay = vue[1] - (p.y - hauteur / 2) / vue[2]
      const e2 = Math.min(
        echelleBase * ZOOM_MAX,
        Math.max(echelleBase * ZOOM_MIN, vue[2] * Math.exp(-e.deltaY * 0.0015)),
      )
      vue = [ax - (p.x - largeur / 2) / e2, ay + (p.y - hauteur / 2) / e2, e2]
      borner()
      anim = null
      interagi = true
      demander()
      majSurvol()
    }
    canvas.addEventListener('pointerdown', surAppui)
    canvas.addEventListener('pointermove', surDeplacement)
    canvas.addEventListener('pointerup', surRelache)
    canvas.addEventListener('pointercancel', surRelache)
    canvas.addEventListener('pointerleave', surSortie)
    canvas.addEventListener('wheel', surMolette, { passive: false })

    commande.current = {
      setSysteme(s) {
        if (s.astres === sys.astres) {
          // Mêmes astres, systèmes reposés (le vocabulaire est arrivé) : ils
          // glissent de leur place affichée vers la nouvelle ; sélection et
          // survol tiennent. La vue suit si l'utilisateur n'a pas bougé.
          sys = s
          placement = { debut: performance.now(), de: Float64Array.from(pos) }
          posCible = positionsFixes(s)
          echelleBase = ensemble()[2]
          if (selection >= 0) animerVers(cadrage(selection))
          else if (!interagi) animerVers(ensemble())
          demander()
          return
        }
        sys = s
        posCible = positionsFixes(s)
        pos = Float64Array.from(posCible)
        placement = null
        interagi = false
        preparer()
        selection = -1
        survol = -1
        foyer = -1
        foyerAvant = -1
        foyerT = 1
        anim = null
        echelleBase = ensemble()[2]
        vue = ensemble()
        demander()
      },
      setSelection(i) {
        if (i === selection) return
        const avant = selection
        selection = i
        changerFoyer()
        if (i >= 0) animerVers(cadrage(i))
        else if (avant >= 0) animerVers(ensemble())
        demander()
      },
      vueEnsemble() {
        animerVers(ensemble())
      },
    }
    commande.current.setSelection(propsRef.current.selection)
    el.dataset.astres = String(sys.astres.length)

    return () => {
      if (raf) cancelAnimationFrame(raf)
      ro.disconnect()
      canvas.remove()
      fond.remove()
      commande.current = null
    }
  }, [])

  const { systeme, selection, vueEnsemble } = props
  const systemeVu = useRef(systeme)
  useEffect(() => {
    if (systemeVu.current === systeme) return
    systemeVu.current = systeme
    commande.current?.setSysteme(systeme)
    if (hote.current)
      hote.current.dataset.astres = String(systeme.astres.length)
  }, [systeme])
  useEffect(() => {
    commande.current?.setSelection(selection)
  }, [selection])
  const vueVue = useRef(vueEnsemble)
  useEffect(() => {
    if (vueVue.current === vueEnsemble) return
    vueVue.current = vueEnsemble
    commande.current?.vueEnsemble()
  }, [vueEnsemble])

  return (
    <div
      ref={hote}
      className="absolute inset-0 overflow-hidden"
      data-rendu="plan"
    />
  )
}
