/*
 * Banc de mesure de la détection d'imputation — MESURES (pur, sans React ni base).
 *
 * Un « cas » = une facture : ce qui a été tamponné (`attendus`), ce que le moteur a
 * proposé (`proposes`) et le pourcentage qu'il affichait pour chaque code (`probas`).
 * On compte, sur l'ensemble :
 *  - justes : imputations proposées ET attendues ;
 *  - en trop : proposées mais pas attendues (bruit à retirer à la main) ;
 *  - manquantes : attendues mais pas proposées (à ajouter à la main) ;
 *  - factures entièrement justes : proposition = attendus, exactement ;
 *  - abstentions : rien proposé ;
 *  - calibration : par tranche de 10 % du pourcentage affiché, la part de
 *    propositions justes (une proposition à 80 % doit être juste ~8 fois sur 10).
 *
 * Plan : `plan/facturation-apprentissage-par-ligne-2026-12-09/1-banc-de-mesure.md`.
 */

export interface CasMesure {
  attendus: string[]
  proposes: string[]
  /** Pourcentage affiché (0..1) par code proposé. Un code absent compte à 0 %. */
  probas: Record<string, number>
  /** Durée de la détection pour cette facture, en millisecondes (facultatif). */
  ms?: number
}

export interface TrancheCalibration {
  /** Borne basse de la tranche, en % (0, 10, … 90). La dernière inclut 100 %. */
  de: number
  a: number
  propositions: number
  justes: number
  /** Part de propositions justes (null si la tranche est vide). */
  part: number | null
}

export interface Mesures {
  factures: number
  attendus: number
  proposes: number
  justes: number
  enTrop: number
  manquantes: number
  entierementJustes: number
  abstentions: number
  /** justes / proposés (null si rien proposé). */
  precision: number | null
  /** justes / attendus (null si rien attendu). */
  rappel: number | null
  calibration: TrancheCalibration[]
  /** Moyenne et maximum de `ms` sur les cas qui en portent (null sinon). */
  msMoyen: number | null
  msMax: number | null
}

/** Tranche de 10 % d'un pourcentage (0..1, rogné) : 0 → 0, 0,85 → 8, 1 → 9. */
export function tranche(p: number): number {
  const borne = Math.min(1, Math.max(0, Number.isFinite(p) ? p : 0))
  return Math.min(9, Math.floor(borne * 10))
}

export function mesurer(cas: CasMesure[]): Mesures {
  let attendus = 0
  let proposes = 0
  let justes = 0
  let enTrop = 0
  let manquantes = 0
  let entierementJustes = 0
  let abstentions = 0
  const parTranche = Array.from({ length: 10 }, () => ({ n: 0, ok: 0 }))
  const durees: number[] = []

  for (const c of cas) {
    const att = new Set(c.attendus)
    const pro = new Set(c.proposes)
    attendus += att.size
    proposes += pro.size
    let ok = 0
    for (const code of pro) {
      const juste = att.has(code)
      if (juste) ok++
      const t = parTranche[tranche(c.probas[code] ?? 0)]
      t.n++
      if (juste) t.ok++
    }
    justes += ok
    enTrop += pro.size - ok
    manquantes += att.size - ok
    if (ok === att.size && ok === pro.size) entierementJustes++
    if (pro.size === 0) abstentions++
    if (c.ms !== undefined) durees.push(c.ms)
  }

  return {
    factures: cas.length,
    attendus,
    proposes,
    justes,
    enTrop,
    manquantes,
    entierementJustes,
    abstentions,
    precision: proposes ? justes / proposes : null,
    rappel: attendus ? justes / attendus : null,
    calibration: parTranche.map((t, i) => ({
      de: i * 10,
      a: i * 10 + 10,
      propositions: t.n,
      justes: t.ok,
      part: t.n ? t.ok / t.n : null,
    })),
    msMoyen: durees.length
      ? durees.reduce((a, b) => a + b, 0) / durees.length
      : null,
    msMax: durees.length ? Math.max(...durees) : null,
  }
}

const pc = (x: number | null): string =>
  x === null ? '—' : `${(x * 100).toFixed(1)} %`

const ms = (x: number | null): string =>
  x === null ? '—' : `${x.toFixed(1)} ms`

/** Tableau texte (largeurs fixes) des mesures de un ou plusieurs moteurs côte à côte. */
export function rendreTableau(
  colonnes: { nom: string; mesures: Mesures }[],
): string {
  const lignes: [string, (m: Mesures) => string][] = [
    ['Factures', (m) => String(m.factures)],
    ['Imputations attendues', (m) => String(m.attendus)],
    ['Imputations proposées', (m) => String(m.proposes)],
    ['Justes', (m) => String(m.justes)],
    ['En trop', (m) => String(m.enTrop)],
    ['Manquantes', (m) => String(m.manquantes)],
    ['Précision (justes / proposées)', (m) => pc(m.precision)],
    ['Rappel (justes / attendues)', (m) => pc(m.rappel)],
    [
      'Factures entièrement justes',
      (m) =>
        `${m.entierementJustes} (${pc(m.factures ? m.entierementJustes / m.factures : null)})`,
    ],
    ['Abstentions', (m) => String(m.abstentions)],
    ['Temps moyen / max', (m) => `${ms(m.msMoyen)} / ${ms(m.msMax)}`],
  ]
  for (let i = 0; i < 10; i++)
    lignes.push([
      `Calibration ${i * 10}-${i * 10 + 10} %`,
      (m) => {
        const t = m.calibration[i]
        return t.propositions
          ? `${t.justes}/${t.propositions} ${pc(t.part)}`
          : '—'
      },
    ])

  const cellules = [
    ['', ...colonnes.map((c) => c.nom)],
    ...lignes.map(([libelle, f]) => [
      libelle,
      ...colonnes.map((c) => f(c.mesures)),
    ]),
  ]
  const largeurs = cellules[0].map((_, j) =>
    Math.max(...cellules.map((l) => l[j].length)),
  )
  const rendre = (l: string[]) =>
    `| ${l.map((x, j) => x.padEnd(largeurs[j])).join(' | ')} |`
  const separation = `|${largeurs.map((w) => '-'.repeat(w + 2)).join('|')}|`
  return [
    rendre(cellules[0]),
    separation,
    ...cellules.slice(1).map(rendre),
  ].join('\n')
}
