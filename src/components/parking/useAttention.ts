import { useEffect, useRef, useState } from 'react'

import {
  ATTENTION_CONTROLE_MS,
  ATTENTION_DELAI_MS,
  estAttentif,
} from '#/lib/parking/attention.ts'

const GESTES = ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const

/**
 * Vrai tant que la page est utilisée : onglet affiché ET un geste récent
 * (souris, clavier, doigt, molette). Revenir sur l'onglet compte comme un geste.
 *
 * Un geste ne provoque un rendu que s'il fait SORTIR de la veille : le reste du
 * temps il ne fait que noter l'heure dans une référence.
 */
export function useAttention(delai: number = ATTENTION_DELAI_MS): boolean {
  const dernierGeste = useRef(Date.now())
  const [attentif, setAttentif] = useState(
    () => document.visibilityState === 'visible',
  )

  useEffect(() => {
    const evaluer = () =>
      setAttentif(
        estAttentif({
          visible: document.visibilityState === 'visible',
          dernierGeste: dernierGeste.current,
          maintenant: Date.now(),
          delai,
        }),
      )

    const surGeste = () => {
      dernierGeste.current = Date.now()
      // `setAttentif(true)` sur un état déjà vrai ne rend rien.
      if (document.visibilityState === 'visible') setAttentif(true)
    }
    const surVisibilite = () => {
      if (document.visibilityState === 'visible') {
        dernierGeste.current = Date.now()
      }
      evaluer()
    }

    for (const geste of GESTES) {
      window.addEventListener(geste, surGeste, { passive: true })
    }
    document.addEventListener('visibilitychange', surVisibilite)
    const controle = window.setInterval(evaluer, ATTENTION_CONTROLE_MS)

    return () => {
      for (const geste of GESTES) window.removeEventListener(geste, surGeste)
      document.removeEventListener('visibilitychange', surVisibilite)
      window.clearInterval(controle)
    }
  }, [delai])

  return attentif
}
