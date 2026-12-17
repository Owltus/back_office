import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import {
  STAMP_BORDER,
  STAMP_COLORS,
  STAMP_INNER_BORDER,
  STAMP_INNER_GAP,
  STAMP_INNER_RADIUS,
  STAMP_LINE_GAP,
  STAMP_LINE_H,
  STAMP_MAX_SCALE,
  STAMP_MIN_SCALE,
  STAMP_PAD,
  STAMP_FLOU_PT,
  STAMP_RADIUS,
  STAMP_VOILE,
  STAMP_BOX_W,
  clampStampPosition,
  defaultStampPosition,
  stampBoxSize,
  stampLines,
} from '#/lib/facturation/stampLayout.ts'
import {
  bornerZoom,
  computeGrid,
  pageAt,
  zoomerGrille,
} from '#/lib/facturation/grid.ts'
import { PREVIEW_RASTER_SCALE } from '#/lib/facturation/constants.ts'
import { CalquesNets } from '#/components/facturation/CalquesNets.tsx'
import type {
  PagePreview,
  StampData,
  StampPosition,
} from '#/lib/facturation/types.ts'
import { clamp, cn } from '#/lib/utils.ts'
import { cleZone, teinte } from '#/lib/facturation/zonesMontants.ts'
import type { Designation } from '#/lib/facturation/zonesMontants.ts'

/** Montants cliquables de l'aperçu : un clic ajoute le montant à l'imputation
 *  active, un second le retire (voir `basculerZone`). */
export interface ZonesCliquables {
  actif: string | null
  /** Un total de l'en-tête attend un montant (« le total HT ») : le clic le
   *  remplit, sans surligner, à la place de l'imputation active. */
  cible?: string | null
  /** Le numéro de facture attend un mot de la page : les mots deviennent
   *  cliquables (et les montants ne le sont plus), un clic le donne. */
  onMot?: (texte: string) => void
  choix: Record<string, string>
  libelle: (code: string) => string
  /** Couleur de surligneur d'une imputation (montants, tampon, carte). */
  couleur: (code: string) => string
  onZone: (cle: string, valeur: number) => void
  /** Désignation d'un montant cliqué (corrigée ou lue), voir designations.ts. */
  designation?: (cle: string) => Designation | undefined
  /** Alt + clic sur une ligne de la page (points PDF) : corrige la désignation
   *  du dernier montant cliqué de l'imputation active (D9). */
  onCorriger?: (page: number, x: number, y: number) => void
  /** Montant dont la désignation se corrige par Alt + clic (le dernier cliqué
   *  de l'imputation active). */
  corrigeable?: string | null
}

/** Infobulle d'un montant cliqué : sa désignation, ou pourquoi elle n'est pas
 *  apprise et comment la corriger. */
function aideDesignation(
  d: Designation | undefined,
  corrigeable: boolean,
): string {
  const corriger = corrigeable
    ? 'Alt + clic sur la bonne ligne pour la corriger.'
    : 'Cliquez-le en dernier pour la corriger.'
  if (!d) return `Aucune désignation lue. ${corriger}`
  if (d.claire) return `Désignation : ${d.texte}. ${corriger}`
  return `Désignation non apprise (${d.raison ?? 'douteuse'}). ${corriger}`
}

/*
 * Aperçu des pages de la facture avec le tampon DÉPLAÇABLE à la souris.
 *
 * Agencement responsive : une page seule occupe tout le cadre (largeur ET
 * hauteur) ; plusieurs pages se rangent en GRILLE — de gauche à droite puis de
 * haut en bas — dont le nombre de colonnes s'adapte à la largeur disponible.
 *
 * Le tampon vit dans l'espace de coordonnées PDF (points) : sa position
 * `{page,x,y}` se rejoue à l'identique sur le PDF (stamp.ts). Chaque page a une
 * boîte 2D (left/top en px) qui sert au placement du tampon et à la détection de
 * la page survolée au glisser / cliquée.
 *
 * ZOOM (demande utilisateur du 2026-12-09 : zoomer et se déplacer dans le PDF
 * sans agrandir la page web) : Ctrl + molette (ou pincement du pavé tactile)
 * zoome SOUS LE CURSEUR, de 100 % à 400 % ; Ctrl + 0 / + / − au-dessus de
 * l'aperçu. Le zoom du navigateur est bloqué seulement là. Déplacement : molette
 * (Maj + molette en largeur), barres de défilement, clic molette ou Espace
 * maintenu + glisser, ou glisser sur le fond gris. Le zoom agrandit la grille
 * (`zoomerGrille`), donc le tampon, les montants et les clics suivent. Il repart
 * à 100 % à chaque nouvelle facture.
 *
 * NETTETÉ (2026-12-09, « on zoome dans du pixel ») : l'image JPEG reste le fond
 * immédiat ; `CalquesNets` pose par-dessus, page par page, la zone visible
 * redessinée par pdf.js à la densité de l'écran, après chaque zoom ou
 * défilement. Calque sans clic, sous les montants et le tampon.
 */

// Poignées de redimensionnement, une par coin (hissé : constant, sans dépendance).
const HANDLES = [
  { isLeft: true, isTop: true, cls: '-top-1 -left-1 cursor-nwse-resize' },
  { isLeft: false, isTop: true, cls: '-top-1 -right-1 cursor-nesw-resize' },
  { isLeft: true, isTop: false, cls: '-bottom-1 -left-1 cursor-nesw-resize' },
  { isLeft: false, isTop: false, cls: '-bottom-1 -right-1 cursor-nwse-resize' },
]

export function StampPreview({
  previews,
  data,
  position,
  onPositionChange,
  onScaleChange,
  zones,
  file,
}: {
  previews: PagePreview[]
  /** Le PDF d'origine : redessine NET la zone visible par-dessus l'image
   *  (CalquesNets). Absent : l'image seule. */
  file?: File
  zones?: ZonesCliquables
  data: StampData
  position: StampPosition | null
  onPositionChange: (pos: StampPosition) => void
  onScaleChange: (scale: number) => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const recompute = () => setSize({ w: el.clientWidth, h: el.clientHeight })
    recompute()
    const observer = new ResizeObserver(recompute)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const box = useMemo(() => stampBoxSize(data), [data]) // à l'échelle du tampon
  const lines = useMemo(() => stampLines(data), [data])
  const ss = data.scale || 1 // échelle intrinsèque du tampon (redimensionnement)

  // Agencement responsive des pages (logique pure, mémoïsée : stable pendant un
  // glisser de position — seul `position` change alors, pas la grille).
  const grille = useMemo(
    () => computeGrid(previews, size.w, size.h, PREVIEW_RASTER_SCALE),
    [previews, size.w, size.h],
  )

  // --- Zoom et déplacement dans l'aperçu ---------------------------------------
  const [zoom, setZoom] = useState(1)
  // Nouvelle facture : retour à 100 % (pendant le rendu, sans effet en cascade).
  const [previewsZoom, setPreviewsZoom] = useState(previews)
  if (previewsZoom !== previews) {
    setPreviewsZoom(previews)
    setZoom(1)
  }
  const grid = useMemo(() => zoomerGrille(grille, zoom), [grille, zoom])

  // Point de la page à garder sous le curseur pendant un changement de zoom :
  // fraction du contenu (fx, fy) et position à l'écran.
  const ancre = useRef<{
    fx: number
    fy: number
    cx: number
    cy: number
  } | null>(null)
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  function zoomerVers(suivant: number, cx?: number, cy?: number) {
    const el = containerRef.current
    const contenu = contentRef.current
    if (!el || !contenu) return
    const z = bornerZoom(suivant)
    if (z === zoomRef.current) return
    const r = contenu.getBoundingClientRect()
    const cadre = el.getBoundingClientRect()
    const x = cx ?? cadre.left + cadre.width / 2
    const y = cy ?? cadre.top + cadre.height / 2
    ancre.current = {
      fx: r.width > 0 ? (x - r.left) / r.width : 0.5,
      fy: r.height > 0 ? (y - r.top) / r.height : 0.5,
      cx: x,
      cy: y,
    }
    zoomRef.current = z
    setZoom(z)
  }
  // Après le rendu au nouveau zoom : faire défiler pour que le point visé
  // revienne sous le curseur.
  useLayoutEffect(() => {
    const a = ancre.current
    const el = containerRef.current
    const contenu = contentRef.current
    if (!a || !el || !contenu) return
    ancre.current = null
    const r = contenu.getBoundingClientRect()
    el.scrollLeft += r.left + a.fx * r.width - a.cx
    el.scrollTop += r.top + a.fy * r.height - a.cy
  }, [zoom])

  // Ctrl + molette : écouteur NON passif, seul moyen d'empêcher le zoom du
  // navigateur. Molette seule : défilement normal du cadre.
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const surMolette = (e: WheelEvent) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      const lignes = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1
      const delta = clamp(e.deltaY * lignes, -100, 100)
      zoomerVers(
        zoomRef.current * Math.exp(-delta * 0.002),
        e.clientX,
        e.clientY,
      )
    }
    el.addEventListener('wheel', surMolette, { passive: false })
    return () => el.removeEventListener('wheel', surMolette)
  })

  // Clavier, seulement quand la souris est au-dessus de l'aperçu (ailleurs, le
  // Ctrl + / − du navigateur reste intact) : Ctrl + 0 / + / −, Espace = main.
  const survol = useRef(false)
  const [espace, setEspace] = useState(false)
  useEffect(() => {
    const champ = (t: EventTarget | null) =>
      t instanceof HTMLElement &&
      (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
    const bas = (e: KeyboardEvent) => {
      if (!survol.current || champ(e.target)) return
      if (e.ctrlKey && !e.altKey) {
        if (e.key === '0') zoomerVers(1)
        else if (e.key === '+' || e.key === '=')
          zoomerVers(zoomRef.current * 1.25)
        else if (e.key === '-') zoomerVers(zoomRef.current / 1.25)
        else return
        e.preventDefault()
      } else if (e.key === ' ' && !e.repeat) {
        e.preventDefault()
        setEspace(true)
      } else if (e.key === ' ') e.preventDefault()
    }
    const haut = (e: KeyboardEvent) => {
      if (e.key === ' ') setEspace(false)
    }
    const perdu = () => setEspace(false)
    window.addEventListener('keydown', bas, true)
    window.addEventListener('keyup', haut, true)
    window.addEventListener('blur', perdu)
    return () => {
      window.removeEventListener('keydown', bas, true)
      window.removeEventListener('keyup', haut, true)
      window.removeEventListener('blur', perdu)
    }
  })

  // Main : clic molette, Espace + glisser, ou glisser sur le fond (hors pages).
  const main = useRef<{
    x: number
    y: number
    id: number
    bouge: boolean
  } | null>(null)
  const [enMain, setEnMain] = useState(false)
  const apresMain = useRef(false)
  function onMainDown(e: React.PointerEvent<HTMLDivElement>) {
    const fond = e.target === e.currentTarget || e.target === contentRef.current
    if (!(e.button === 1 || (e.button === 0 && (espace || fond)))) return
    e.preventDefault()
    e.stopPropagation()
    main.current = { x: e.clientX, y: e.clientY, id: e.pointerId, bouge: false }
    e.currentTarget.setPointerCapture(e.pointerId)
    setEnMain(true)
  }
  function onMainMove(e: React.PointerEvent<HTMLDivElement>) {
    const m = main.current
    if (!m || m.id !== e.pointerId) return
    const dx = e.clientX - m.x
    const dy = e.clientY - m.y
    if (Math.abs(dx) + Math.abs(dy) > 2) m.bouge = true
    e.currentTarget.scrollLeft -= dx
    e.currentTarget.scrollTop -= dy
    m.x = e.clientX
    m.y = e.clientY
  }
  function onMainUp(e: React.PointerEvent<HTMLDivElement>) {
    const m = main.current
    if (!m || m.id !== e.pointerId) return
    apresMain.current = m.bouge || espace
    main.current = null
    setEnMain(false)
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId)
  }
  // Un déplacement ne doit ni poser le tampon ni cocher un montant.
  function onClicCapture(e: React.MouseEvent) {
    if (!apresMain.current) return
    apresMain.current = false
    e.preventDefault()
    e.stopPropagation()
  }
  const { scale, boxes, contentW, contentH } = grid

  // Page + coordonnées effectives du tampon (bornées à la page).
  const raw = position ?? defaultStampPosition(previews[0].width, data)
  const pageIdx = clamp(raw.page, 0, previews.length - 1)
  const pageDims = previews[pageIdx]
  const pos = clampStampPosition(
    { page: pageIdx, x: raw.x, y: raw.y },
    pageDims.width,
    pageDims.height,
    data,
  )

  // --- Glisser : le point saisi reste sous le curseur ------------------------
  const grab = useRef<{ gx: number; gy: number } | null>(null)
  function onPointerDown(e: React.PointerEvent) {
    e.preventDefault()
    const rect = e.currentTarget.getBoundingClientRect()
    grab.current = { gx: e.clientX - rect.left, gy: e.clientY - rect.top }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function onPointerMove(e: React.PointerEvent) {
    if (!grab.current || scale === 0 || !contentRef.current) return
    const rect = contentRef.current.getBoundingClientRect()
    const px = e.clientX - rect.left
    const py = e.clientY - rect.top
    const p = pageAt(grid, px, py)
    const dims = previews[p]
    onPositionChange(
      clampStampPosition(
        {
          page: p,
          x: (px - grab.current.gx - boxes[p].left) / scale,
          y: (py - grab.current.gy - boxes[p].top) / scale,
        },
        dims.width,
        dims.height,
        data,
      ),
    )
  }
  function onPointerUp(e: React.PointerEvent) {
    grab.current = null
    e.currentTarget.releasePointerCapture(e.pointerId)
  }

  // Cliquer sur une page y pose le tampon (centré sur le clic) — permet de
  // l'envoyer sur une page non visible sans avoir à l'y faire glisser.
  // Alt + clic : corriger une désignation (D9), le tampon ne bouge pas. Geste à
  // part pour ne jamais confondre avec « poser le tampon ici ».
  function onPageClick(i: number, e: React.MouseEvent) {
    if (!contentRef.current || scale === 0) return
    const rect = contentRef.current.getBoundingClientRect()
    if (e.altKey) {
      e.preventDefault()
      zones?.onCorriger?.(
        i,
        (e.clientX - rect.left - boxes[i].left) / scale,
        (e.clientY - rect.top - boxes[i].top) / scale,
      )
      return
    }
    const dims = previews[i]
    onPositionChange(
      clampStampPosition(
        {
          page: i,
          x: (e.clientX - rect.left - boxes[i].left) / scale - box.width / 2,
          y: (e.clientY - rect.top - boxes[i].top) / scale - box.height / 2,
        },
        dims.width,
        dims.height,
        data,
      ),
    )
  }

  // --- Redimensionnement par les coins ---------------------------------------
  // Le coin OPPOSÉ à celui saisi sert d'ancre (reste fixe). L'échelle est
  // déduite de la largeur entre l'ancre et le curseur (proportions conservées).
  const resize = useRef<{
    page: number
    anchorX: number
    anchorY: number
    isLeft: boolean
    isTop: boolean
  } | null>(null)
  function onResizeDown(
    e: React.PointerEvent,
    isLeft: boolean,
    isTop: boolean,
  ) {
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    resize.current = {
      page: pos.page,
      anchorX: isLeft ? pos.x + box.width : pos.x,
      anchorY: isTop ? pos.y + box.height : pos.y,
      isLeft,
      isTop,
    }
  }
  function onResizeMove(e: React.PointerEvent) {
    const r = resize.current
    if (!r || scale === 0 || !contentRef.current) return
    e.stopPropagation()
    const rect = contentRef.current.getBoundingClientRect()
    const px = (e.clientX - rect.left - boxes[r.page].left) / scale
    const width = r.isLeft ? r.anchorX - px : px - r.anchorX
    const nextScale = clamp(
      width / STAMP_BOX_W,
      STAMP_MIN_SCALE,
      STAMP_MAX_SCALE,
    )
    const scaled: StampData = { ...data, scale: nextScale }
    const nb = stampBoxSize(scaled)
    const dims = previews[r.page]
    onScaleChange(nextScale)
    onPositionChange(
      clampStampPosition(
        {
          page: r.page,
          x: r.isLeft ? r.anchorX - nb.width : r.anchorX,
          y: r.isTop ? r.anchorY - nb.height : r.anchorY,
        },
        dims.width,
        dims.height,
        scaled,
      ),
    )
  }
  function onResizeUp(e: React.PointerEvent) {
    resize.current = null
    e.currentTarget.releasePointerCapture(e.pointerId)
  }

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        ref={containerRef}
        onPointerEnter={() => (survol.current = true)}
        onPointerLeave={() => (survol.current = false)}
        onPointerDownCapture={onMainDown}
        onPointerMove={onMainMove}
        onPointerUp={onMainUp}
        onPointerCancel={onMainUp}
        onClickCapture={onClicCapture}
        onAuxClick={(e) => e.preventDefault()}
        className={cn(
          'flex min-h-0 min-w-0 flex-1 flex-col items-center-safe overflow-auto',
          enMain ? 'cursor-grabbing' : espace && 'cursor-grab',
        )}
      >
        {scale > 0 && (
          <div
            ref={contentRef}
            className="relative shrink-0"
            style={{ width: contentW, height: contentH }}
          >
            {previews.map((pg, i) => (
              <img
                key={i}
                src={pg.dataUrl}
                alt={`Page ${i + 1}`}
                draggable={false}
                onClick={(e) => onPageClick(i, e)}
                className={cn(
                  'absolute rounded-md shadow-lg ring-1 select-none',
                  !espace && !enMain && 'cursor-crosshair',
                  i === pos.page ? 'ring-2 ring-primary/50' : 'ring-border',
                )}
                style={{
                  left: boxes[i].left,
                  top: boxes[i].top,
                  width: boxes[i].w,
                  height: boxes[i].h,
                }}
              />
            ))}

            {file && (
              <CalquesNets
                file={file}
                boxes={boxes}
                scale={scale}
                containerRef={containerRef}
                contentRef={contentRef}
              />
            )}

            {/* Désignations des montants cliqués, SOUS les montants et sans clic :
                la couleur de l'imputation, plus pâle. Une désignation douteuse
                n'est pas surlignée (elle ne sera pas apprise). */}
            {zones?.designation &&
              Object.entries(zones.choix).map(([cle, code]) => {
                const d = zones.designation?.(cle)
                const page = Number(cle.split(':')[0])
                if (!d?.claire || !boxes[page]) return null
                return (
                  <div
                    key={`d${cle}`}
                    data-designation={cle}
                    className="pointer-events-none absolute"
                    style={{
                      mixBlendMode: 'multiply',
                      backgroundColor: teinte(zones.couleur(code), 0.3),
                      left: boxes[page].left + d.boite.x * scale - 2,
                      top: boxes[page].top + d.boite.y * scale - 2,
                      width: d.boite.w * scale + 4,
                      height: d.boite.h * scale + 4,
                    }}
                  />
                )
              })}

            {/* Numéro de facture attendu : chaque mot de la page se clique. */}
            {zones?.onMot &&
              previews.map((pg, i) =>
                (pg.lignes ?? []).flatMap((l, li) =>
                  l.mots.map((m, mi) => (
                    <button
                      key={`mot-${i}-${li}-${mi}`}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        zones.onMot?.(m.texte)
                      }}
                      title={`Prendre ${m.texte} comme numéro de facture`}
                      aria-label={`Prendre ${m.texte} comme numéro de facture`}
                      className="absolute cursor-pointer hover:bg-primary/20 hover:outline hover:outline-1 hover:outline-primary"
                      style={{
                        left: boxes[i].left + m.x * scale - 1,
                        top: boxes[i].top + m.y * scale - 1,
                        width: m.w * scale + 2,
                        height: m.h * scale + 2,
                      }}
                    />
                  )),
                ),
              )}
            {/* Montants cliquables, SOUS le tampon (il garde la main au glisser). */}
            {zones &&
              !zones.onMot &&
              previews.map((pg, i) =>
                (pg.montants ?? []).map((z, j) => {
                  const cle = cleZone(i, j)
                  const code = zones.choix[cle]
                  const libre = !code
                  const montant = z.texte
                  const titre = zones.cible
                    ? `Prendre ${montant} comme ${zones.cible}`
                    : !zones.actif
                      ? `${montant} : choisissez d'abord une imputation`
                      : libre
                        ? `Ajouter ${montant} à ${zones.libelle(zones.actif)}`
                        : code === zones.actif
                          ? `${montant} est dans ${zones.libelle(code)}. Cliquer pour le retirer. ${aideDesignation(zones.designation?.(cle), zones.corrigeable === cle)}`
                          : `${montant} est dans ${zones.libelle(code)}. Cliquer pour le passer à ${zones.libelle(zones.actif)}.`
                  return (
                    <button
                      key={cle}
                      type="button"
                      disabled={!zones.actif && !zones.cible}
                      onClick={(e) => {
                        e.stopPropagation()
                        // Alt + clic sur un montant : même geste qu'Alt + clic sur
                        // une ligne (D9), la ligne de ce montant devient la
                        // désignation ; le montant n'est pas basculé.
                        if (e.altKey) {
                          e.preventDefault()
                          zones.onCorriger?.(i, z.x + z.w / 2, z.y + z.h / 2)
                          return
                        }
                        zones.onZone(cle, z.valeur)
                      }}
                      title={titre}
                      aria-label={titre}
                      aria-pressed={!libre}
                      className={cn(
                        'absolute cursor-pointer transition-colors disabled:cursor-not-allowed',
                        (libre || zones.cible) &&
                          'hover:bg-[var(--zone-survol)] hover:outline hover:outline-1 hover:outline-[var(--zone-trait)]',
                      )}
                      style={{
                        // Un total visé : la couleur de l'app au survol.
                        ...(zones.cible && {
                          '--zone-survol':
                            'color-mix(in oklab, var(--primary) 25%, transparent)',
                          '--zone-trait': 'var(--primary)',
                        }),
                        ...(zones.actif &&
                          !zones.cible && {
                            '--zone-survol': teinte(
                              zones.couleur(zones.actif),
                              0.25,
                            ),
                            '--zone-trait': zones.couleur(zones.actif),
                          }),
                        // Surligneur : la couleur de l'imputation qui a pris ce montant.
                        // Surligneur carré, SOUS le texte : en mode « produit », le
                        // blanc du papier prend la couleur et l'encre reste noire.
                        mixBlendMode: 'multiply',
                        ...(code && {
                          backgroundColor: teinte(zones.couleur(code), 0.6),
                        }),
                        left: boxes[i].left + z.x * scale - 2,
                        top: boxes[i].top + z.y * scale - 2,
                        width: z.w * scale + 4,
                        height: z.h * scale + 4,
                      }}
                    />
                  )
                }),
              )}

            {/* Cartouche déplaçable ET redimensionnable — réplique HTML de pdf-lib. */}
            <div
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              className="absolute flex cursor-move flex-col"
              style={{
                left: boxes[pos.page].left + pos.x * scale,
                top: boxes[pos.page].top + pos.y * scale,
                width: box.width * scale,
                height: box.height * scale,
                padding: STAMP_PAD * ss * scale,
                backgroundColor: `rgba(255,255,255,${STAMP_VOILE})`,
                backdropFilter: `blur(${STAMP_FLOU_PT * scale}px)`,
                WebkitBackdropFilter: `blur(${STAMP_FLOU_PT * scale}px)`,
                border: `${STAMP_BORDER * ss * scale}px solid ${STAMP_COLORS.red}`,
                borderRadius: STAMP_RADIUS * ss * scale,
                touchAction: 'none',
                boxSizing: 'border-box',
              }}
            >
              {/* Cadre intérieur (double filet du cartouche). */}
              <div
                className="pointer-events-none absolute"
                style={{
                  inset: STAMP_INNER_GAP * ss * scale,
                  border: `${STAMP_INNER_BORDER * ss * scale}px solid ${STAMP_COLORS.red}`,
                  borderRadius: STAMP_INNER_RADIUS * ss * scale,
                }}
              />
              {lines.map((line, i) => (
                <span
                  key={i}
                  style={{
                    fontSize: line.size * ss * scale,
                    lineHeight: STAMP_LINE_H,
                    flexShrink: 0,
                    marginTop: i ? STAMP_LINE_GAP * ss * scale : 0,
                    fontWeight: line.bold ? 700 : 400,
                    color: STAMP_COLORS[line.color],
                    fontFamily: 'Helvetica, Arial, sans-serif',
                    // Sans crénage, comme pdf-lib : colonnes au même endroit.
                    fontKerning: 'none',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    textAlign: line.align === 'right' ? 'right' : 'left',
                    ...((line.right || line.col2) && {
                      display: 'flex',
                      gap: 6 * ss * scale,
                    }),
                  }}
                >
                  {line.right || line.col2 ? (
                    <>
                      {line.col2 && line.tab !== undefined ? (
                        <>
                          <span
                            style={{
                              width: line.tab * ss * scale,
                              flexShrink: 0,
                              overflow: 'hidden',
                              marginRight: -6 * ss * scale,
                            }}
                          >
                            {line.text}
                          </span>
                          <span
                            style={{
                              flex: 1,
                              minWidth: 0,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {line.col2}
                          </span>
                        </>
                      ) : (
                        <span
                          style={{
                            flex: 1,
                            minWidth: 0,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {line.text}
                        </span>
                      )}
                      {line.right && (
                        <span
                          style={{
                            flexShrink: 0,
                            // Seul le montant porte la couleur de l'imputation,
                            // comme dans le PDF tamponné.
                            ...(line.code &&
                              zones && {
                                backgroundColor: teinte(
                                  zones.couleur(line.code),
                                  0.6,
                                ),
                                padding: `0 ${2 * ss * scale}px`,
                                margin: `0 ${-2 * ss * scale}px`,
                              }),
                          }}
                        >
                          {line.right}
                        </span>
                      )}
                    </>
                  ) : (
                    line.text
                  )}
                </span>
              ))}

              {/* Poignées de redimensionnement (coins) */}
              {HANDLES.map((h, i) => (
                <div
                  key={i}
                  onPointerDown={(e) => onResizeDown(e, h.isLeft, h.isTop)}
                  onPointerMove={onResizeMove}
                  onPointerUp={onResizeUp}
                  className={cn(
                    'absolute size-2.5 rounded-sm border border-white bg-primary shadow',
                    h.cls,
                  )}
                  style={{ touchAction: 'none' }}
                />
              ))}
            </div>
          </div>
        )}
      </div>
      {/* Niveau de zoom, seulement quand l'aperçu est agrandi. */}
      {zoom > 1 && (
        <div className="pointer-events-none absolute right-3 bottom-3 flex justify-end">
          <button
            type="button"
            onClick={() => zoomerVers(1)}
            title="Revenir à la taille d'origine (Ctrl + 0)"
            className="pointer-events-auto rounded-full border border-border bg-background/90 px-3 py-1 text-xs text-muted-foreground tabular-nums shadow-sm backdrop-blur transition-colors hover:text-foreground"
          >
            {Math.round(zoom * 100)} % · Ajuster
          </button>
        </div>
      )}
    </div>
  )
}
