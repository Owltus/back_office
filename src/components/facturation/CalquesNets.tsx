import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type * as OutilsModule from '#/lib/facturation/pdfNet.ts'

import { PREVIEW_RASTER_SCALE } from '#/lib/facturation/constants.ts'
import type { PageBox } from '#/lib/facturation/grid.ts'
import {
  DELAI_RENDU_NET,
  calqueSuffit,
  planifierRenduNet,
} from '#/lib/facturation/renduNet.ts'
import type { PlanPage } from '#/lib/facturation/renduNet.ts'
import { log } from '#/lib/log.ts'

type OutilsPdf = typeof OutilsModule

/*
 * Calques NETS de l'aperçu (méthode des lecteurs de PDF) : l'image JPEG de
 * l'aperçu reste le fond immédiat ; par-dessus, chaque page visible reçoit un
 * canvas de la seule zone visible, redessiné par pdf.js depuis le vrai fichier
 * à la densité de l'écran, un court instant après le dernier zoom ou
 * défilement. Le calque est en `pointer-events: none` et placé en points PDF ×
 * `scale` (comme les montants et le tampon) : il ne change aucun geste. Sans
 * fichier, ou si pdf.js échoue, l'image seule reste, sans message.
 */

interface Net {
  plan: PlanPage
  canvas: HTMLCanvasElement
}

/** Accroche un canvas déjà dessiné dans le DOM. */
/** Calque net par page (absent = l'image seule). */
type Nets = Partial<Record<number, Net>>

function Hote({ canvas }: { canvas: HTMLCanvasElement }) {
  return (
    <div
      className="absolute inset-0"
      ref={(el) => {
        if (el && el.firstChild !== canvas) {
          canvas.style.cssText =
            'display:block;width:100%;height:100%;position:absolute;inset:0'
          el.replaceChildren(canvas)
        }
      }}
    />
  )
}

function liberer(canvas: HTMLCanvasElement) {
  canvas.width = 0
  canvas.height = 0
}

export function CalquesNets({
  file,
  boxes,
  scale,
  containerRef,
  contentRef,
}: {
  file: File
  boxes: PageBox[]
  scale: number
  containerRef: RefObject<HTMLDivElement | null>
  contentRef: RefObject<HTMLDivElement | null>
}) {
  const [nets, setNets] = useState<Nets>({})
  const netsRef = useRef(nets)
  netsRef.current = nets
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const outils = useRef<OutilsPdf | null>(null)

  // Document pdf.js du fichier (chargé une fois, partagé, libéré au départ).
  useEffect(() => {
    let vivant = true
    let liberation: (() => void) | null = null
    import('#/lib/facturation/pdfNet.ts')
      .then((m) => {
        if (!vivant) return
        outils.current = m
        const pris = m.prendreDocument(file)
        liberation = pris.liberer
        return pris.doc.then((d) => {
          if (vivant) setDoc(d)
        })
      })
      .catch((err: unknown) => {
        if (vivant) log.warn('facturation', err)
      })
    return () => {
      vivant = false
      liberation?.()
    }
  }, [file])

  // Canvas libérés au départ (la mémoire d'un canvas ne suit pas le GC vite).
  useEffect(
    () => () => {
      for (const n of Object.values(netsRef.current)) if (n) liberer(n.canvas)
    },
    [],
  )

  // Replanifier après chaque zoom (boxes / scale) ou défilement.
  useEffect(() => {
    const el = containerRef.current
    const m = outils.current
    if (!doc || !el || !m) return
    let generation = 0
    let minuterie: ReturnType<typeof setTimeout> | null = null
    let enCours: Array<{ annuler: () => void }> = []

    const annulerTout = () => {
      for (const t of enCours) t.annuler()
      enCours = []
    }

    const dessiner = () => {
      const contenu = contentRef.current
      if (!contenu) return
      const gen = ++generation
      const cadre = el.getBoundingClientRect()
      const r = contenu.getBoundingClientRect()
      const plans = planifierRenduNet(
        boxes,
        {
          x: cadre.left - r.left,
          y: cadre.top - r.top,
          w: el.clientWidth,
          h: el.clientHeight,
        },
        scale,
        window.devicePixelRatio || 1,
        PREVIEW_RASTER_SCALE,
      )
      const pages = new Set(plans.map((p) => p.page))
      // Pages qui sortent du plan : calque retiré (budget de mémoire).
      setNets((prev) => {
        const garde = Object.entries(prev).filter(([k]) => pages.has(+k))
        if (garde.length === Object.keys(prev).length) return prev
        for (const [k, n] of Object.entries(prev))
          if (n && !pages.has(+k)) liberer(n.canvas)
        return Object.fromEntries(garde)
      })
      for (const plan of plans) {
        if (calqueSuffit(netsRef.current[plan.page]?.plan, plan)) continue
        const rendu = m.dessinerZone(doc, plan)
        enCours.push(rendu)
        rendu.promesse.then(
          (canvas) => {
            if (gen !== generation) return liberer(canvas)
            setNets((prev) => {
              const ancien = prev[plan.page]
              if (ancien) liberer(ancien.canvas)
              return { ...prev, [plan.page]: { plan, canvas } }
            })
          },
          (err: unknown) => {
            if (!m.estAnnulation(err)) log.warn('facturation', err)
          },
        )
      }
    }

    const relancer = () => {
      // L'utilisateur bouge encore : le rendu en cours est périmé.
      annulerTout()
      generation++
      if (minuterie) clearTimeout(minuterie)
      minuterie = setTimeout(dessiner, DELAI_RENDU_NET)
    }

    relancer()
    el.addEventListener('scroll', relancer, { passive: true })
    return () => {
      el.removeEventListener('scroll', relancer)
      if (minuterie) clearTimeout(minuterie)
      annulerTout()
      generation++
    }
  }, [doc, boxes, scale, containerRef, contentRef])

  return (
    <>
      {Object.entries(nets).map(([k, n]) => {
        const b = boxes[+k] as PageBox | undefined
        if (!n || !b) return null
        const z = n.plan.zone
        return (
          <div
            key={k}
            data-calque-net={k}
            className="pointer-events-none absolute overflow-hidden rounded-md"
            style={{ left: b.left, top: b.top, width: b.w, height: b.h }}
          >
            {/* En points PDF × scale : au zoom suivant, le calque s'étire en
                restant aligné, jusqu'au prochain rendu. */}
            <div
              className="absolute"
              style={{
                left: z.x * scale,
                top: z.y * scale,
                width: z.w * scale,
                height: z.h * scale,
              }}
            >
              <Hote canvas={n.canvas} />
            </div>
          </div>
        )
      })}
    </>
  )
}
