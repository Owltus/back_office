import { useEffect, useMemo, useRef, useState } from 'react'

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
  STAMP_RADIUS,
  STAMP_BOX_W,
  clampStampPosition,
  defaultStampPosition,
  stampBoxSize,
  stampLines,
} from '#/lib/facturation/stampLayout.ts'
import { computeGrid, pageAt } from '#/lib/facturation/grid.ts'
import { PREVIEW_RASTER_SCALE } from '#/lib/facturation/constants.ts'
import type {
  PagePreview,
  StampData,
  StampPosition,
} from '#/lib/facturation/types.ts'
import { clamp, cn } from '#/lib/utils.ts'
import { cleZone, teinte } from '#/lib/facturation/zonesMontants.ts'

/** Montants cliquables de l'aperçu : un clic ajoute le montant à l'imputation
 *  active, un second le retire (voir `basculerZone`). */
export interface ZonesCliquables {
  actif: string | null
  choix: Record<string, string>
  libelle: (code: string) => string
  /** Couleur de surligneur d'une imputation (montants, tampon, carte). */
  couleur: (code: string) => string
  onZone: (cle: string, valeur: number) => void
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
}: {
  previews: PagePreview[]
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
  const grid = useMemo(
    () => computeGrid(previews, size.w, size.h, PREVIEW_RASTER_SCALE),
    [previews, size.w, size.h],
  )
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
  function onPageClick(i: number, e: React.MouseEvent) {
    if (!contentRef.current || scale === 0) return
    const rect = contentRef.current.getBoundingClientRect()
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
    <div
      ref={containerRef}
      className="flex min-h-0 min-w-0 flex-1 flex-col items-center overflow-y-auto"
    >
      {scale > 0 && (
        <div
          ref={contentRef}
          className="relative"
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
                'absolute cursor-crosshair rounded-md shadow-lg ring-1 select-none',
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

          {/* Montants cliquables, SOUS le tampon (il garde la main au glisser). */}
          {zones &&
            previews.map((pg, i) =>
              (pg.montants ?? []).map((z, j) => {
                const cle = cleZone(i, j)
                const code = zones.choix[cle]
                const libre = !code
                const montant = z.texte
                const titre = !zones.actif
                  ? `${montant} : choisissez d'abord une imputation`
                  : libre
                    ? `Ajouter ${montant} à ${zones.libelle(zones.actif)}`
                    : code === zones.actif
                      ? `${montant} est dans ${zones.libelle(code)}. Cliquer pour le retirer.`
                      : `${montant} est dans ${zones.libelle(code)}. Cliquer pour le passer à ${zones.libelle(zones.actif)}.`
                return (
                  <button
                    key={cle}
                    type="button"
                    disabled={!zones.actif}
                    onClick={(e) => {
                      e.stopPropagation()
                      zones.onZone(cle, z.valeur)
                    }}
                    title={titre}
                    aria-label={titre}
                    aria-pressed={!libre}
                    className={cn(
                      'absolute cursor-pointer transition-colors disabled:cursor-not-allowed',
                      libre &&
                        'hover:bg-[var(--zone-survol)] hover:outline hover:outline-1 hover:outline-[var(--zone-trait)]',
                    )}
                    style={{
                      ...(zones.actif && {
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
              backgroundColor: 'rgba(255,255,255,0.33)',
              backdropFilter: `blur(${2 * scale}px)`,
              WebkitBackdropFilter: `blur(${2 * scale}px)`,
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
                  // Surlignage de l'imputation (aperçu seulement, jamais imprimé).
                  ...(line.code &&
                    zones && {
                      backgroundColor: teinte(zones.couleur(line.code), 0.6),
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
                      <span style={{ flexShrink: 0 }}>{line.right}</span>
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
  )
}
