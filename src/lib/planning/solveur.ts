/*
 * Appel du solveur depuis l'écran : dans un Web Worker (`solveur.worker.ts`),
 * chargé à la première génération seulement (HiGHS pèse ~3 Mo). Sans Worker,
 * repli dans la page.
 *
 * Arrêt (demande utilisateur du 2026-11-02 : « la génération est longue, un
 * second clic l'arrête ») : `arreterCalcul` coupe le Worker en plein calcul,
 * le calcul en cours échoue par `CalculArrete`, et un Worker neuf est lancé
 * au calcul suivant.
 */

import type { Esquisse, Probleme, Resultat } from '#/lib/planning/modele.ts'

/** Calcul arrêté à la demande : rien n'est écrit pour la semaine en cours. */
export class CalculArrete extends Error {
  constructor() {
    super('Calcul arrêté')
    this.name = 'CalculArrete'
  }
}

/**
 * Avancée du calcul en cours, de 0 à 1 (`Avancee` de generateur.ts) : lue
 * par la fenêtre du calcul (`useSyncExternalStore`). Remise à 0 à chaque
 * calcul. Avec elle, en TEMPS RÉEL (2026-12-16) : l'ESQUISSE (le planning
 * provisoire de la semaine après chaque niveau, null tant qu'aucun niveau
 * n'est résolu) et les COMBINAISONS testées depuis `remettreMesures`
 * (somme de celles de chaque niveau).
 */
let avancee = 0
let esquisse: Esquisse | null = null
let combinaisons = 0
/** Par jour, les horaires que le calcul en cours peut poser. */
let candidats: Esquisse['candidats'] | null = null
const abonnes = new Set<() => void>()
const prevenir = () => {
  for (const a of abonnes) a()
}
export function signalerAvancee(part: number, e?: Esquisse) {
  avancee = part
  if (e) {
    if (e.candidats) candidats = e.candidats
    if (esquisseRetenue(esquisse, e)) esquisse = e
    combinaisons += e.combinaisons
  }
  prevenir()
}
/**
 * LE SCHÉMA NE RECULE PAS (décision utilisateur du 2026-12-16 : « je vois
 * tous les shifts qui disparaissent, puis tu reviens à les replacer »). Une
 * semaine se calcule en plusieurs passages, chacun reparti du premier
 * niveau, qui ne place pas encore les heures : montré tel quel, le planning
 * semblait se défaire. Une esquisse n'est donc montrée que si elle n'est
 * pas `partiel` et qu'elle ne laisse pas plus de places vides que celle déjà
 * à l'écran ; sinon l'ancienne reste, jusqu'à ce que le nouveau passage
 * l'ait rattrapée. Le résultat final, lui, est toujours montré (la carte).
 */
export function esquisseRetenue(vue: Esquisse | null, e: Esquisse): boolean {
  if (e.partiel) return false
  if (!vue) return true
  const vides = (x: Esquisse) => x.jours.reduce((t, j) => t + j.manque, 0)
  return vides(e) <= vides(vue)
}
export const lireAvancee = () => avancee
export const lireEsquisse = () => esquisse
export const lireCombinaisons = () => combinaisons
export const lireCandidats = () => candidats ?? null
export function remettreMesures() {
  combinaisons = 0
  esquisse = null
  candidats = null
  prevenir()
}
export function suivreAvancee(a: () => void) {
  abonnes.add(a)
  return () => {
    abonnes.delete(a)
  }
}

let worker: Worker | null = null
let suivant = 0
const attentes = new Map<
  number,
  { ok: (r: Resultat) => void; ko: (e: Error) => void }
>()

function lancer(): Worker | null {
  if (worker) return worker
  if (typeof Worker === 'undefined') return null
  worker = new Worker(new URL('./solveur.worker.ts', import.meta.url), {
    type: 'module',
  })
  worker.onmessage = (
    e: MessageEvent<{
      id: number
      resultat?: Resultat
      erreur?: string
      avancee?: number
      esquisse?: Esquisse
    }>,
  ) => {
    const attente = attentes.get(e.data.id)
    if (!attente) return
    if (e.data.avancee !== undefined) {
      signalerAvancee(e.data.avancee, e.data.esquisse)
      return
    }
    attentes.delete(e.data.id)
    if (e.data.resultat) attente.ok(e.data.resultat)
    else attente.ko(new Error(e.data.erreur ?? 'le calcul a échoué'))
  }
  worker.onerror = () => {
    for (const a of attentes.values())
      a.ko(new Error('le moteur de calcul ne répond pas'))
    attentes.clear()
    worker?.terminate()
    worker = null
  }
  return worker
}

/** Coupe le calcul en cours (sans effet sans Worker). */
export function arreterCalcul() {
  if (!worker) return
  worker.terminate()
  worker = null
  for (const a of attentes.values()) a.ko(new CalculArrete())
  attentes.clear()
}

export async function resoudre(probleme: Probleme): Promise<Resultat> {
  esquisse = null
  candidats = null
  signalerAvancee(0)
  const w = lancer()
  if (!w) {
    const [{ default: highsLoader }, { generer }] = await Promise.all([
      import('highs'),
      import('#/lib/planning/generateur.ts'),
    ])
    const highs = await highsLoader()
    return generer(
      probleme,
      highs as unknown as Parameters<typeof generer>[1],
      signalerAvancee,
    )
  }
  const id = ++suivant
  return new Promise<Resultat>((ok, ko) => {
    attentes.set(id, { ok, ko })
    w.postMessage({ id, probleme })
  })
}
