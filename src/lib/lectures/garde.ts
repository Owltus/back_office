// Garde-fou des lectures Supabase : repère, dans le source, les lectures qui
// chargent plus que ce que l'écran affiche.
//
// Deux motifs sont signalés :
//   - « sans-borne » : une lecture (select) sans aucun filtre ni limite.
//     Une pagination (range) seule ne borne pas : elle parcourt toute la table ;
//   - « select-etoile » : une lecture qui demande toutes les colonnes (select '*').
//
// C'est une heuristique textuelle, volontairement simple : elle lit la chaîne
// d'appels qui suit `.from('table')` jusqu'à la suivante. Elle ne remplace pas la
// revue de code, elle empêche la régression silencieuse.

export type Motif = 'sans-borne' | 'select-etoile'

export interface Signalement {
  fichier: string
  table: string
  motif: Motif
}

const FILTRES = [
  '.eq(',
  '.neq(',
  '.gt(',
  '.gte(',
  '.lt(',
  '.lte(',
  '.in(',
  '.is(',
  '.match(',
  '.or(',
  '.ilike(',
  '.not(',
  '.limit(',
  '.single(',
  '.maybeSingle(',
]

const ECRITURES = ['.insert(', '.update(', '.delete(', '.upsert(']

// `.from('table')` ou `.from(CONSTANTE)` : la constante est résolue ensuite.
const RE_FROM = /\.from\(\s*(['"][a-z_]+['"]|[A-Za-z_][A-Za-z0-9_]*)\s*\)/g
const RE_ETOILE = /\.select\(\s*['"`]\*['"`]\s*\)/
const RE_CONSTANTE =
  /(?:export\s+)?const\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*['"]([a-z_]+)['"]/g

/** Toutes les constantes `NOM = 'table'` déclarées dans le source, pour résoudre `.from(NOM)`. */
export function constantesDe(source: string): Map<string, string> {
  const carte = new Map<string, string>()
  RE_CONSTANTE.lastIndex = 0
  let c: RegExpExecArray | null
  while ((c = RE_CONSTANTE.exec(source)) !== null) carte.set(c[1], c[2])
  return carte
}

/** Fenêtre d'une chaîne d'appels : jusqu'au prochain `.from(` ou 700 caractères. */
function fenetre(source: string, debut: number): string {
  const suivant = source.indexOf('.from(', debut + 1)
  const fin = Math.min(
    suivant === -1 ? source.length : suivant,
    debut + 700,
    source.length,
  )
  return source.slice(debut, fin)
}

/** Cherche les signalements d'un seul fichier. */
export function analyser(
  fichier: string,
  source: string,
  constantes: Map<string, string> = new Map(),
): Signalement[] {
  const resultat: Signalement[] = []
  RE_FROM.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = RE_FROM.exec(source)) !== null) {
    const arg = m[1]
    const table = /^['"]/.test(arg)
      ? arg.slice(1, -1)
      : (constantes.get(arg) ?? null)
    // Une constante non résolue reste signalée sous son nom, pour ne pas la perdre.
    const nom = table ?? arg
    // supabase.storage.from('bucket') : pas une table, on ignore.
    // Array.from(...), Object.from... : pas de l'accès base, on ignore.
    const avant = source.slice(Math.max(0, m.index - 40), m.index)
    if (/storage\s*$/.test(avant)) continue
    if (/(Array|Object|Promise|Buffer|Set|Map|Uint8Array)\s*$/.test(avant)) {
      continue
    }

    const chaine = fenetre(source, m.index)
    const estEcriture = ECRITURES.some((e) => chaine.includes(e))
    if (estEcriture) continue

    if (!FILTRES.some((f) => chaine.includes(f))) {
      resultat.push({ fichier, table: nom, motif: 'sans-borne' })
    }
    if (RE_ETOILE.test(chaine)) {
      resultat.push({ fichier, table: nom, motif: 'select-etoile' })
    }
  }
  return resultat
}

/** Clé stable d'un signalement, utilisée par la liste des cas connus. */
export function cle(s: Signalement): string {
  return `${s.fichier}|${s.table}|${s.motif}`
}
