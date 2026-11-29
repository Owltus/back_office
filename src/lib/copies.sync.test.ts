// Non-dérive des COPIES entre l'application (src/) et les Edge Functions Deno
// (supabase/functions/_shared/). Deno ne peut pas importer src/ : les fichiers
// sont donc dupliqués, et ce test lit le TEXTE des deux côtés (node:fs) pour
// qu'une divergence casse le build au lieu de passer en silence.
//
// Trois catégories, tranchées par l'utilisateur (plan organisation-base-
// 2026-11-29, étape 4.1) :
//   - IDENTIQUES : comparaison du texte (fins de ligne ignorées) ; toute
//     modification d'un seul côté fait échouer le test.
//   - DIVERGENTES : NE PAS réconcilier (décision de règle métier). Les écarts
//     sont figés ici : le test échoue dès qu'ils changent, pour forcer une
//     revue explicite (mettre à jour le fixe, ou réconcilier et retirer le fixe).
//
// Lecture seule : aucune écriture, aucun réseau.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

const RACINE = fileURLToPath(new URL('../../', import.meta.url))

function lire(relatif: string): string {
  return readFileSync(`${RACINE}${relatif}`, 'utf8').replace(/\r\n?/g, '\n')
}

/** Retire espaces, fins de ligne, `;` et virgules finales : seul le contenu compte. */
function normaliser(texte: string): string {
  return texte
    .replace(/;/g, '')
    .replace(/\s+/g, '')
    .replace(/,(?=[\]})])/g, '')
}

/** Corps d'un `export const NOM = [ … ]` (ou `{ … }`), crochets équilibrés. */
function constanteLitterale(texte: string, nom: string): string {
  const debut = texte.indexOf(`export const ${nom} =`)
  if (debut < 0) throw new Error(`constante absente : ${nom}`)
  const ouvre = texte.indexOf('[', debut)
  let profondeur = 0
  for (let i = ouvre; i < texte.length; i++) {
    if (texte[i] === '[') profondeur++
    else if (texte[i] === ']' && --profondeur === 0)
      return texte.slice(debut, i + 1)
  }
  throw new Error(`crochet non fermé : ${nom}`)
}

/** Une constante scalaire : `export const NOM = valeur`. */
function constanteScalaire(texte: string, nom: string): string {
  const m = new RegExp(`^export const ${nom} = ([^;\\n]+)`, 'm').exec(texte)
  if (!m) throw new Error(`constante absente : ${nom}`)
  return m[1].trim()
}

/** Une fonction de premier niveau : de `export function NOM` à la `}` de colonne 0. */
function fonction(texte: string, nom: string): string {
  const debut = texte.indexOf(`export function ${nom}(`)
  if (debut < 0) throw new Error(`fonction absente : ${nom}`)
  const fin = texte.indexOf('\n}', debut)
  if (fin < 0) throw new Error(`fonction non fermée : ${nom}`)
  return texte.slice(debut, fin + 2)
}

/** Noms exportés de premier niveau (fonctions, constantes, types, interfaces). */
function exportes(texte: string): string[] {
  return [
    ...texte.matchAll(/^export (?:const|function|type|interface) (\w+)/gm),
  ]
    .map((m) => m[1])
    .sort()
}

// ─── IDENTIQUES ────────────────────────────────────────────────────────────

describe('copies identiques : le texte doit rester le même', () => {
  test('repjour/format.ts (app ↔ Edge), texte intégral', () => {
    // Fichiers identiques au caractère près, hors fins de ligne (CRLF côté Edge).
    expect(
      normaliser(lire('supabase/functions/_shared/repjour/format.ts')),
    ).toBe(normaliser(lire('src/lib/repjour/format.ts')))
  })

  test('shared/dates.ts ↔ _shared/repjour/dates.ts : constantes identiques', () => {
    const app = lire('src/lib/shared/dates.ts')
    const edge = lire('supabase/functions/_shared/repjour/dates.ts')
    for (const nom of [
      'MONTHS',
      'MONTHS_LABELS',
      'MONTHS_SHORT',
      'DAY_NAMES',
    ]) {
      expect(normaliser(constanteLitterale(edge, nom)), nom).toBe(
        normaliser(constanteLitterale(app, nom)),
      )
    }
  })

  test('businessDay.ts : constantes de la fenêtre identiques', () => {
    const app = lire('src/lib/businessDay.ts')
    const edge = lire('supabase/functions/_shared/businessDay.ts')
    for (const nom of [
      'DAY_CUTOFF_HOUR',
      'PIPELINE_WINDOW_START_HOUR',
      'PIPELINE_WINDOW_END_HOUR',
    ]) {
      expect(constanteScalaire(edge, nom), nom).toBe(
        constanteScalaire(app, nom),
      )
    }
  })
})

// ─── DIVERGENTES (écart figé, NE PAS réconcilier sans décision) ────────────

describe('copies divergentes : écart documenté, non réconcilié (décision métier)', () => {
  test.todo(
    'businessDay : réconcilier businessDateStr et isWithinPipelineWindow (décision utilisateur requise)',
  )
  test.todo(
    'environnement : réconcilier les deux modules (exports différents, décision utilisateur requise)',
  )

  test('businessDay : exports figés (app = frontière + mode manuel ; Edge = heure de Paris + sens des envois)', () => {
    expect(exportes(lire('src/lib/businessDay.ts'))).toEqual([
      'DAY_CUTOFF_HOUR',
      'MANUAL_MODE_HOUR',
      'PIPELINE_WINDOW_END_HOUR',
      'PIPELINE_WINDOW_START_HOUR',
      'businessDateStr',
      'businessNow',
      'isManualImportOpen',
      'isManualModeHour',
      'isWithinPipelineWindow',
    ])
    expect(exportes(lire('supabase/functions/_shared/businessDay.ts'))).toEqual(
      [
        'DAY_CUTOFF_HOUR',
        'PIPELINE_WINDOW_END_HOUR',
        'PIPELINE_WINDOW_START_HOUR',
        'businessDateStr',
        'isWithinPipelineWindow',
        'parisHour',
        'shiftDateStr',
      ],
    )
  })

  test('businessDay : businessDateStr et isWithinPipelineWindow ont des corps différents', () => {
    const app = lire('src/lib/businessDay.ts')
    const edge = lire('supabase/functions/_shared/businessDay.ts')
    expect(normaliser(fonction(edge, 'businessDateStr'))).not.toBe(
      normaliser(fonction(app, 'businessDateStr')),
    )
    expect(normaliser(fonction(edge, 'isWithinPipelineWindow'))).not.toBe(
      normaliser(fonction(app, 'isWithinPipelineWindow')),
    )
  })

  test('environnement : aucun export commun, exports figés des deux côtés', () => {
    const app = exportes(lire('src/lib/environnement.ts'))
    const edge = exportes(lire('supabase/functions/_shared/environnement.ts'))
    expect(app).toEqual([
      'Bandeau',
      'Cible',
      'MESSAGE_DEMARRAGE_REFUSE',
      'REF_PROD',
      'bandeauDe',
      'cibleDe',
      'cleSession',
      'clesSessionEtrangeres',
      'demarrageRefuse',
      'estHoteLocal',
      'proprietaireCache',
      'titreDe',
    ])
    expect(edge).toEqual([
      'LireVariable',
      'MAILPIT_DEFAUT',
      'Transport',
      'cleResend',
      'cleServeur',
      'corpsMailpit',
      'enLocal',
      'estLocal',
      'transportMail',
    ])
    expect(app.filter((n) => edge.includes(n))).toEqual([])
  })
})
