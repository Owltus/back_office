import { useEffect, useRef } from 'react'

import {
  plusGros,
  positionsAuTemps,
  type SystemeDepenses,
} from '#/lib/facturation/systemeDepenses.ts'
import {
  compteurImages,
  LIBELLES_MAX,
  RAYON_SURVOL_MIN_PX,
  rgb,
  seChevauchent,
  type Rect,
  type VueGalaxieProps,
} from '#/components/facturation/galaxieVue.ts'
import { montantCourt } from '#/components/facturation/galaxieFormat.ts'

/*
 * Repli PLAN (Canvas 2D) de la galaxie des dépenses : même modèle, même
 * allure (fond étoilé, halos, astres éclairés par leur soleil, orbites), vue
 * de dessus, donc des tailles exactement comparables. Sert quand WebGL manque
 * ou se perd, et à la demande (bascule « 3D / Plan »).
 *
 * Fond (étoiles, poussière, nébuleuses) peint UNE fois par taille dans un
 * canevas hors écran ; à chaque image, seuls les astres et les orbites. La
 * boucle s'arrête quand rien ne bouge et quand l'onglet est caché.
 */

const DPR_MAX = 1
const ZOOM_MIN = 0.7
const ZOOM_MAX = 14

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

const css = (c: [number, number, number], a = 1, k = 1) =>
  `rgba(${Math.min(255, Math.round(c[0] * 255 * k))},${Math.min(255, Math.round(c[1] * 255 * k))},${Math.min(255, Math.round(c[2] * 255 * k))},${a})`

const melange = (
  c: [number, number, number],
  d: [number, number, number],
  t: number,
): [number, number, number] => [
  c[0] + (d[0] - c[0]) * t,
  c[1] + (d[1] - c[1]) * t,
  c[2] + (d[2] - c[2]) * t,
]

export function GalaxieDepenses2D(props: VueGalaxieProps) {
  const hote = useRef<HTMLDivElement>(null)
  const propsRef = useRef(props)
  propsRef.current = props
  const commande = useRef<{
    setSysteme: (s: SystemeDepenses) => void
    setSelection: (i: number) => void
    setMouvement: (m: boolean) => void
    vueEnsemble: () => void
  } | null>(null)

  useEffect(() => {
    const el = hote.current
    if (!el) return
    const canvas = document.createElement('canvas')
    canvas.className = 'absolute inset-0 block h-full w-full touch-none'
    canvas.style.cursor = 'grab'
    el.appendChild(canvas)
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      canvas.remove()
      return
    }
    // Fond peint une fois dans sa propre couche, sous la toile animée :
    // le recopier à chaque image coûtait l'essentiel du temps de dessin.
    const fond = document.createElement('canvas')
    fond.className = 'pointer-events-none absolute inset-0 block h-full w-full'
    el.insertBefore(fond, canvas)
    const ratio = Math.min(window.devicePixelRatio || 1, DPR_MAX)
    let largeur = 0
    let hauteur = 0
    let sys = propsRef.current.systeme
    let pos = new Float32Array(sys.astres.length * 3)
    let libelles = plusGros(sys, LIBELLES_MAX)
    let couleurs = sys.astres.map((a) => {
      const c = rgb(a.couleur)
      return a.niveau === 'fournisseur' ? melange(c, [1, 1, 1], 0.32) : c
    })
    let selection = -1
    let survol = -1
    let mouvement = propsRef.current.mouvement
    let temps = 0
    let precedent = 0
    let raf = 0
    let visible = !document.hidden
    let mesureJusqua = performance.now() + 2100
    // Vue : centre (modèle) et échelle (px par unité).
    let cx = 0
    let cy = 0
    let echelle = 1
    let echelleBase = 1
    let anim: {
      debut: number
      de: [number, number, number]
      a: [number, number, number]
    } | null = null
    let pointeur = { x: 0, y: 0, dedans: false }
    let survolDemande = false
    const compteur = compteurImages((fps) => {
      el.dataset.fps = fps.toFixed(1)
      propsRef.current.onMesure?.({ fps, bloom: false, constructionMs: 0 })
    })

    const ensemble = (): [number, number, number] => {
      const R = sys.rayonScene
      return [0, 0, (Math.min(largeur, hauteur) / 2 / R) * 0.94]
    }
    const versEcran = (x: number, y: number): [number, number] => [
      largeur / 2 + (x - cx) * echelle,
      hauteur / 2 - (y - cy) * echelle,
    ]

    function peindreFond() {
      fond.width = Math.round(largeur * ratio)
      fond.height = Math.round(hauteur * ratio)
      const f = fond.getContext('2d')
      if (!f) return
      f.setTransform(ratio, 0, 0, ratio, 0, 0)
      const g = f.createRadialGradient(
        largeur / 2,
        hauteur / 2,
        0,
        largeur / 2,
        hauteur / 2,
        Math.max(largeur, hauteur) * 0.75,
      )
      g.addColorStop(0, '#070b18')
      g.addColorStop(1, '#03050c')
      f.fillStyle = g
      f.fillRect(0, 0, largeur, hauteur)
      const rnd = alea(7)
      const teintes = ['29,78,216', '124,58,237', '14,116,144', '190,24,93']
      f.globalCompositeOperation = 'lighter'
      for (let i = 0; i < 6; i++) {
        const x = rnd() * largeur
        const y = rnd() * hauteur
        const r = (0.25 + 0.3 * rnd()) * Math.max(largeur, hauteur)
        const n = f.createRadialGradient(x, y, 0, x, y, r)
        n.addColorStop(0, `rgba(${teintes[i % 4]},0.06)`)
        n.addColorStop(1, `rgba(${teintes[i % 4]},0)`)
        f.fillStyle = n
        f.fillRect(0, 0, largeur, hauteur)
      }
      const r2 = alea(42)
      for (let i = 0; i < 900; i++) {
        const b = 0.25 + 0.75 * Math.pow(r2(), 3)
        f.fillStyle = `rgba(255,255,255,${b * 0.8})`
        const t = 0.4 + Math.pow(r2(), 6) * 1.4
        f.beginPath()
        f.arc(r2() * largeur, r2() * hauteur, t, 0, Math.PI * 2)
        f.fill()
      }
      f.globalCompositeOperation = 'source-over'
    }

    // Sprites par (genre, couleur) : dessinés une fois, posés par drawImage.
    const sprites = new Map<string, HTMLCanvasElement>()
    function sprite(
      genre: 'halo' | 'soleil' | 'corps',
      i: number,
    ): HTMLCanvasElement {
      const c = couleurs[i]
      const cle = `${genre}|${c.join(',')}`
      const deja = sprites.get(cle)
      if (deja) return deja
      const T = 96
      const cv = document.createElement('canvas')
      cv.width = T
      cv.height = T
      const g2 = cv.getContext('2d')
      if (g2) {
        const m = T / 2
        let g: CanvasGradient
        if (genre === 'halo') {
          g = g2.createRadialGradient(m, m, 0, m, m, m)
          g.addColorStop(0, css(c, 1))
          g.addColorStop(0.22, css(c, 0.4))
          g.addColorStop(0.55, css(c, 0.1))
          g.addColorStop(1, css(c, 0))
        } else if (genre === 'soleil') {
          g = g2.createRadialGradient(m, m, 0, m, m, m)
          g.addColorStop(0, css(melange(c, [1, 0.97, 0.9], 0.6)))
          g.addColorStop(0.75, css(c, 1, 1.1))
          g.addColorStop(1, css(c, 1, 0.85))
        } else {
          // Éclairé depuis la droite (+x) : tourné vers le soleil au dessin.
          g = g2.createRadialGradient(m + m * 0.45, m, m * 0.05, m, m, m)
          g.addColorStop(0, css(melange(c, [1, 1, 1], 0.3)))
          g.addColorStop(0.55, css(c, 1, 0.8))
          g.addColorStop(1, css(c, 1, 0.18))
        }
        g2.fillStyle = g
        g2.beginPath()
        g2.arc(m, m, m, 0, Math.PI * 2)
        g2.fill()
      }
      sprites.set(cle, cv)
      return cv
    }

    function dessiner() {
      if (!ctx) return
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      ctx.clearRect(0, 0, largeur, hauteur)
      const { astres, soleils } = sys
      const eclat = (i: number) => {
        let e = 1
        if (selection >= 0 && astres[i].soleil !== astres[selection].soleil)
          e = 0.3
        if (i === survol || i === selection) e *= 1.25
        return e
      }
      ctx.globalCompositeOperation = 'lighter'
      // Orbites.
      ctx.lineWidth = 1
      const vusAnneaux = new Set<string>()
      for (let i = sys.nbSoleils; i < astres.length; i++) {
        const a = astres[i]
        if (a.niveau === 'fournisseur') {
          const cle = `${a.parent}|${a.orbite}`
          if (vusAnneaux.has(cle)) continue
          vusAnneaux.add(cle)
        }
        const p = a.parent
        const [x, y] = versEcran(pos[p * 3], pos[p * 3 + 1])
        const rx = a.orbite * echelle
        if (rx < 2) continue
        const plan = soleils[a.soleil]
        ctx.strokeStyle = css(
          couleurs[i],
          (a.niveau === 'code' ? 0.3 : 0.1) * Math.min(eclat(i), 1.4),
        )
        ctx.beginPath()
        ctx.ellipse(
          x,
          y,
          rx,
          rx * Math.cos(plan.inclinaison),
          -plan.noeud,
          0,
          Math.PI * 2,
        )
        ctx.stroke()
      }
      // Halos (sprites mis en cache : aucun dégradé créé par image).
      for (let i = 0; i < astres.length; i++) {
        const a = astres[i]
        if (a.niveau === 'fournisseur') continue
        const [x, y] = versEcran(pos[i * 3], pos[i * 3 + 1])
        const r = a.rayon * echelle * (a.niveau === 'compte' ? 5 : 2.6)
        if (r < 2 || x < -r || y < -r || x > largeur + r || y > hauteur + r)
          continue
        ctx.globalAlpha = Math.min(
          1,
          (a.niveau === 'compte' ? 0.6 : 0.2) * Math.min(eclat(i), 1.15),
        )
        ctx.drawImage(sprite('halo', i), x - r, y - r, r * 2, r * 2)
      }
      ctx.globalCompositeOperation = 'source-over'
      // Astres : soleils lumineux, corps éclairés du côté de leur soleil.
      const petits = new Map<
        string,
        { couleur: [number, number, number]; rects: number[] }
      >()
      for (let i = 0; i < astres.length; i++) {
        const a = astres[i]
        const [x, y] = versEcran(pos[i * 3], pos[i * 3 + 1])
        const r = Math.max(0.8, a.rayon * echelle)
        if (x < -r || y < -r || x > largeur + r || y > hauteur + r) continue
        ctx.globalAlpha = Math.min(1, eclat(i))
        if (a.niveau === 'compte') {
          ctx.drawImage(sprite('soleil', i), x - r, y - r, r * 2, r * 2)
        } else if (r < 2.5) {
          // Petits corps regroupés par couleur : un seul remplissage par teinte.
          const cle = couleurs[i].join(',')
          let lot = petits.get(cle)
          if (!lot) {
            lot = { couleur: couleurs[i], rects: [] }
            petits.set(cle, lot)
          }
          lot.rects.push(x - r, y - r, r * 2)
        } else {
          const so = a.soleil * 3
          const [sx, sy] = versEcran(pos[so], pos[so + 1])
          ctx.save()
          ctx.translate(x, y)
          ctx.rotate(Math.atan2(sy - y, sx - x))
          ctx.drawImage(sprite('corps', i), -r, -r, r * 2, r * 2)
          ctx.restore()
        }
        if (i === selection) {
          ctx.globalAlpha = 1
          ctx.strokeStyle = 'rgba(220,230,255,0.85)'
          ctx.setLineDash([4, 4])
          ctx.beginPath()
          ctx.arc(x, y, r * 1.8, 0, Math.PI * 2)
          ctx.stroke()
          ctx.setLineDash([])
        }
      }
      ctx.globalAlpha = 1
      for (const { couleur, rects } of petits.values()) {
        ctx.fillStyle = css(couleur)
        ctx.beginPath()
        for (let k = 0; k < rects.length; k += 3)
          ctx.rect(rects[k], rects[k + 1], rects[k + 2], rects[k + 2])
        ctx.fill()
      }
      // Libellés des plus gros astres, sans chevauchement.
      const occupes: Rect[] = []
      ctx.textAlign = 'center'
      ctx.textBaseline = 'top'
      for (const i of libelles) {
        const a = astres[i]
        const [x, y] = versEcran(pos[i * 3], pos[i * 3 + 1])
        const r = a.rayon * echelle
        if (r < 3) continue
        const nom = a.nom.length > 34 ? `${a.nom.slice(0, 32)}…` : a.nom
        ctx.font =
          a.niveau === 'compte'
            ? '600 12px Inter, sans-serif'
            : '500 11px Inter, sans-serif'
        const l = Math.max(ctx.measureText(nom).width, 40)
        const rect = { x: x - l / 2, y: y + r + 5, l, h: 26 }
        if (occupes.some((o) => seChevauchent(o, rect))) continue
        occupes.push(rect)
        const alpha = eclat(i) < 0.5 ? 0.35 : 1
        ctx.lineWidth = 3
        ctx.lineJoin = 'round'
        ctx.strokeStyle = 'rgba(3,5,12,0.85)'
        ctx.strokeText(nom, x, rect.y)
        ctx.fillStyle = `rgba(241,245,249,${alpha})`
        ctx.fillText(nom, x, rect.y)
        ctx.font = '400 10px Inter, sans-serif'
        const m = montantCourt(a.montant)
        ctx.strokeText(m, x, rect.y + 14)
        ctx.fillStyle = `rgba(148,163,184,${alpha})`
        ctx.fillText(m, x, rect.y + 14)
        ctx.lineWidth = 1
      }
    }

    function viser(px: number, py: number): number {
      let meilleur = -1
      let score = Infinity
      for (let i = 0; i < sys.astres.length; i++) {
        const [x, y] = versEcran(pos[i * 3], pos[i * 3 + 1])
        const r = Math.max(sys.astres[i].rayon * echelle, RAYON_SURVOL_MIN_PX)
        const d = Math.hypot(x - px, y - py)
        if (d > r) continue
        const sc = d / r + r * 0.001
        if (sc < score) {
          score = sc
          meilleur = i
        }
      }
      return meilleur
    }

    function demander() {
      if (raf || !visible) return
      raf = requestAnimationFrame(image)
    }

    function image(now: number) {
      raf = 0
      const dt = precedent ? Math.min((now - precedent) / 1000, 0.1) : 0
      precedent = now
      let continuer = false
      if (mouvement) {
        temps += dt
        continuer = true
      }
      positionsAuTemps(sys, temps, pos)
      if (anim) {
        const k = Math.min(1, (now - anim.debut) / 650)
        const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2
        cx = anim.de[0] + (anim.a[0] - anim.de[0]) * e
        cy = anim.de[1] + (anim.a[1] - anim.de[1]) * e
        echelle = anim.de[2] + (anim.a[2] - anim.de[2]) * e
        if (k >= 1) anim = null
        continuer = true
      }
      if (survolDemande || (survol >= 0 && mouvement)) {
        survolDemande = false
        const i = pointeur.dedans ? viser(pointeur.x, pointeur.y) : -1
        if (i !== survol) {
          survol = i
          canvas.style.cursor = i >= 0 ? 'pointer' : 'grab'
        }
        propsRef.current.onSurvol(survol, pointeur.x, pointeur.y)
      }
      dessiner()
      compteur.image(now)
      if (now < mesureJusqua) continuer = true
      if (continuer) demander()
      else {
        precedent = 0
        compteur.remettre()
      }
    }

    const redimensionner = () => {
      const l = Math.max(1, el.clientWidth)
      const h = Math.max(1, el.clientHeight)
      if (l === largeur && h === hauteur) return
      const premier = largeur === 0
      largeur = l
      hauteur = h
      canvas.width = Math.round(l * ratio)
      canvas.height = Math.round(h * ratio)
      peindreFond()
      echelleBase = ensemble()[2]
      if (premier) echelle = echelleBase
      demander()
    }
    const ro = new ResizeObserver(redimensionner)
    ro.observe(el)
    redimensionner()
    const surVisibilite = () => {
      visible = !document.hidden
      if (visible) {
        precedent = 0
        demander()
      } else if (raf) {
        cancelAnimationFrame(raf)
        raf = 0
      }
    }
    document.addEventListener('visibilitychange', surVisibilite)

    const local = (e: PointerEvent | MouseEvent | WheelEvent) => {
      const r = canvas.getBoundingClientRect()
      return { x: e.clientX - r.left, y: e.clientY - r.top }
    }
    let glisse: {
      x: number
      y: number
      cx: number
      cy: number
      bouge: boolean
    } | null = null
    const borner = () => {
      const R = sys.rayonScene
      const d = Math.hypot(cx, cy)
      if (d > R) {
        cx = (cx / d) * R
        cy = (cy / d) * R
      }
    }
    const surAppui = (e: PointerEvent) => {
      const p = local(e)
      glisse = { ...p, cx, cy, bouge: false }
      canvas.setPointerCapture(e.pointerId)
      canvas.style.cursor = 'grabbing'
      anim = null
    }
    const surDeplacement = (e: PointerEvent) => {
      const p = local(e)
      pointeur = { ...p, dedans: true }
      if (glisse) {
        const dx = p.x - glisse.x
        const dy = p.y - glisse.y
        if (Math.hypot(dx, dy) > 4) glisse.bouge = true
        if (glisse.bouge) {
          cx = glisse.cx - dx / echelle
          cy = glisse.cy + dy / echelle
          borner()
        }
      }
      survolDemande = true
      demander()
    }
    const surRelache = (e: PointerEvent) => {
      canvas.style.cursor = survol >= 0 ? 'pointer' : 'grab'
      const g = glisse
      glisse = null
      if (!g || g.bouge || e.button !== 0) return
      const p = local(e)
      propsRef.current.onSelection(viser(p.x, p.y))
    }
    const surSortie = () => {
      pointeur = { ...pointeur, dedans: false }
      survolDemande = true
      demander()
    }
    const surMolette = (e: WheelEvent) => {
      e.preventDefault()
      const p = local(e)
      const avant = [
        cx + (p.x - largeur / 2) / echelle,
        cy - (p.y - hauteur / 2) / echelle,
      ]
      const k = Math.exp(-e.deltaY * 0.0015)
      echelle = Math.min(
        echelleBase * ZOOM_MAX,
        Math.max(echelleBase * ZOOM_MIN, echelle * k),
      )
      cx = avant[0] - (p.x - largeur / 2) / echelle
      cy = avant[1] + (p.y - hauteur / 2) / echelle
      borner()
      anim = null
      demander()
    }
    const centrer = (i: number) => {
      const a = sys.astres[i]
      const e = Math.min(
        echelleBase * ZOOM_MAX,
        Math.max(
          echelleBase,
          Math.min(largeur, hauteur) / 2 / (a.etendue * 1.4),
        ),
      )
      anim = {
        debut: performance.now(),
        de: [cx, cy, echelle],
        a: [pos[i * 3], pos[i * 3 + 1], e],
      }
      demander()
    }
    const surDoubleClic = (e: MouseEvent) => {
      const p = local(e)
      const i = viser(p.x, p.y)
      if (i >= 0) centrer(i)
      else {
        anim = {
          debut: performance.now(),
          de: [cx, cy, echelle],
          a: ensemble(),
        }
        demander()
      }
    }
    canvas.addEventListener('pointerdown', surAppui)
    canvas.addEventListener('pointermove', surDeplacement)
    canvas.addEventListener('pointerup', surRelache)
    canvas.addEventListener('pointerleave', surSortie)
    canvas.addEventListener('wheel', surMolette, { passive: false })
    canvas.addEventListener('dblclick', surDoubleClic)

    commande.current = {
      setSysteme(s) {
        sys = s
        pos = new Float32Array(s.astres.length * 3)
        libelles = plusGros(s, LIBELLES_MAX)
        couleurs = s.astres.map((a) => {
          const c = rgb(a.couleur)
          return a.niveau === 'fournisseur' ? melange(c, [1, 1, 1], 0.32) : c
        })
        selection = -1
        survol = -1
        echelleBase = ensemble()[2]
        ;[cx, cy, echelle] = ensemble()
        demander()
      },
      setSelection(i) {
        selection = i
        demander()
      },
      setMouvement(m) {
        mouvement = m
        precedent = 0
        demander()
      },
      vueEnsemble() {
        anim = {
          debut: performance.now(),
          de: [cx, cy, echelle],
          a: ensemble(),
        }
        demander()
      },
    }
    commande.current.setSelection(propsRef.current.selection)
    el.dataset.astres = String(sys.astres.length)

    return () => {
      if (raf) cancelAnimationFrame(raf)
      ro.disconnect()
      document.removeEventListener('visibilitychange', surVisibilite)
      canvas.remove()
      fond.remove()
      commande.current = null
    }
  }, [])

  const { systeme, selection, mouvement, vueEnsemble } = props
  const systemeVu = useRef(systeme)
  useEffect(() => {
    if (systemeVu.current === systeme) return
    systemeVu.current = systeme
    commande.current?.setSysteme(systeme)
  }, [systeme])
  useEffect(() => {
    commande.current?.setSelection(selection)
  }, [selection])
  useEffect(() => {
    commande.current?.setMouvement(mouvement)
  }, [mouvement])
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
