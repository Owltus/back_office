/*
 * Période de la galaxie des dépenses (D4) : sur la date du TAMPON, seule date
 * connue d'une facture. Pur : la date du jour est passée par l'appelant.
 */

export type ChoixPeriode = 'tout' | 'mois' | 'annee' | 'libre'

export interface Periode {
  choix: ChoixPeriode
  /** Bornes des dates libres (AAAA-MM-JJ), incluses. */
  du?: string
  au?: string
}

const deux = (n: number) => String(n).padStart(2, '0')
const iso = (d: Date) =>
  `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`

/** Bornes envoyées à la lecture : `null` = sans borne. */
export function bornesPeriode(
  p: Periode,
  aujourdhui: Date,
): { du: string | null; au: string | null } {
  const a = aujourdhui.getFullYear()
  const m = aujourdhui.getMonth()
  switch (p.choix) {
    case 'mois':
      return { du: iso(new Date(a, m, 1)), au: iso(new Date(a, m + 1, 0)) }
    case 'annee':
      return { du: `${a}-01-01`, au: `${a}-12-31` }
    case 'libre': {
      const du = p.du || null
      const au = p.au || null
      // Bornes inversées : on les remet dans l'ordre plutôt que de rendre vide.
      if (du && au && du > au) return { du: au, au: du }
      return { du, au }
    }
    default:
      return { du: null, au: null }
  }
}

const MOIS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
]

const jjmmaaaa = (s: string) => {
  const [y, mo, d] = s.split('-')
  return `${d}/${mo}/${y}`
}

/** Libellé de la période, pour l'en-tête. */
export function libellePeriode(p: Periode, aujourdhui: Date): string {
  switch (p.choix) {
    case 'mois':
      return `${MOIS[aujourdhui.getMonth()]} ${aujourdhui.getFullYear()}`
    case 'annee':
      return `Année ${aujourdhui.getFullYear()}`
    case 'libre': {
      const { du, au } = bornesPeriode(p, aujourdhui)
      if (du && au) return `Du ${jjmmaaaa(du)} au ${jjmmaaaa(au)}`
      if (du) return `Depuis le ${jjmmaaaa(du)}`
      if (au) return `Jusqu’au ${jjmmaaaa(au)}`
      return 'Toutes les factures'
    }
    default:
      return 'Toutes les factures'
  }
}
