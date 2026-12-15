import fc from 'fast-check'
import { momentPropose } from '#/lib/planning/moment.ts'
import highsLoader from 'highs'
import { beforeAll, describe, expect, it, vi } from 'vitest'

import { generer } from '#/lib/planning/generateur.ts'
import type { Highs } from '#/lib/planning/generateur.ts'
import {
  cle,
  cleAEviter,
  creneau as creneauModele,
  probleme,
  salarieSolveur,
} from '#/lib/planning/modele.ts'
import type {
  AffectationSolveur,
  Creneau,
  Probleme,
  SalarieSolveur,
} from '#/lib/planning/modele.ts'
import { versSolveur } from '#/lib/planning/regles.ts'
import {
  analyser,
  besoinsValides,
  contexte,
  equiteDe,
  correspondances,
  creneauBesoin,
  creneauRemplacant,
  estEcole,
  fiche,
  heureMurale,
  placerRepos,
  POSTE_ID_ACCUEIL,
  idRemplacant,
  preparerGeneration,
  raisonCommune,
  remplacantsDe,
  reposAProposer,
  semaineRemplie,
} from '#/lib/planning/semaine.ts'
import { REGLES_BLOCAGE } from '#/lib/planning/raisonsPlaces.ts'
import type { DonneesSemaine, SemaineOut } from '#/lib/planning/semaine.ts'
import { hotelDemo } from '#/lib/planning/test/hotelDemo.ts'
import { sansAccompagne } from '#/lib/planning/test/reglesTest.ts'
import { hotelReel } from '#/lib/planning/test/hotelReel.ts'
import { avecCode, codeTest } from '#/lib/planning/test/codesTest.ts'
import { PlanningMemoire } from '#/lib/planning/test/planningMemoire.ts'
import {
  ajouterJours,
  minuteReelle,
  MINUTES_PAR_JOUR,
} from '#/lib/planning/temps.ts'
import type {
  Affectation,
  Besoin,
  Consigne,
  Horaire,
  Poste,
  Salarie,
} from '#/lib/planning/types.ts'
import {
  presenceParCycle,
  trous,
  REGLES_MORALES,
  violations,
} from '#/lib/planning/verificateur.ts'
import type { Violation } from '#/lib/planning/verificateur.ts'

// Un vrai calcul, niveau par niveau (CALCUL PAR NIVEAUX du 2026-11-11, à
// peu près deux fois le temps d'avant) : lent quand toute la suite tourne.
vi.setConfig({ testTimeout: 30_000 })

/*
 * Port des tests du prototype qui passaient par l'API et SQLite
 * (`test_semaine_type.py`, `test_semi_auto.py`, `test_garde_fous.py`,
 * `test_fixes_backup.py`, `test_api.py`, `test_audit_api.py`), pour la part
 * dont la règle vit dans la logique pure (`semaine.ts` : analyser,
 * preparerGeneration, fiche ; `temps.ts`). Les données sont construites EN
 * MÉMOIRE (`PlanningMemoire`, qui rejoue les routes et les RPC d'écriture)
 * au lieu des appels HTTP. Valeurs attendues : celles du prototype.
 *
 * Jeux : l'hôtel fictif (`hotelDemo`, PLANNING_JEU=demo) et l'hôtel réel
 * (`hotelReel`, PLANNING_JEU=hotel, sous des pseudonymes). Le « lundi prochain » du jeu fictif est fixé au
 * 2026-11-02 ; la date du jour par défaut est celle du conftest (2026-09-01).
 */

const H = 60
const AUJOURDHUI = '2026-09-01'
const LUNDI = '2026-11-02'

let highs: Highs
beforeAll(async () => {
  highs = (await highsLoader()) as unknown as Highs
})

const range = (a: number, b?: number) => {
  const [debut, fin] = b === undefined ? [0, a] : [a, b]
  return Array.from({ length: fin - debut }, (_, i) => debut + i)
}

function demo(aujourdhui = AUJOURDHUI): PlanningMemoire {
  // Hôtel du prototype : un apprenti titulaire y tient une place seul. La
  // case « Jamais sans un salarié confirmé » (2026-11-09) est décochée ici,
  // regardée dans `accompagne.test.ts`.
  const demoHotel = hotelDemo(LUNDI)
  const { absences } = demoHotel
  const referentiel = sansAccompagne(demoHotel.referentiel)
  return new PlanningMemoire(referentiel, absences, aujourdhui, highs)
}

function reel(aujourdhui = AUJOURDHUI): PlanningMemoire {
  const { referentiel, absences } = hotelReel()
  return new PlanningMemoire(referentiel, absences, aujourdhui, highs)
}

const bilanDe = (sem: SemaineOut, id: number) =>
  sem.bilan.find((b) => b.salarie_id === id)!
const siens = (sem: SemaineOut, id: number) =>
  sem.affectations.filter((a) => a.salarie_id === id)
const joursDe = (sem: SemaineOut, id: number) =>
  new Set(siens(sem, id).map((a) => a.jour))
const bon = (sem: SemaineOut) =>
  sem.stats.infractions === 0 && sem.stats.pourvues === sem.stats.places
const repartition = (sem: SemaineOut) =>
  new Set(
    sem.affectations
      .filter((a) => !a.epinglee)
      .map((a) => `${a.salarie_id}|${a.jour}|${a.poste_id}|${a.type_shift_id}`),
  )
const ecartTotal = (sem: SemaineOut) =>
  sem.bilan.reduce((t, b) => t + Math.abs(b.minutes - b.minutes_contrat), 0)
const aJoursFixesDans = (x: Salarie) =>
  x.semaine_type.some((e) => e.mode === 'travail')

// =================================================== test_semaine_type.py

describe('compétences, semaine type et shifts épinglés (test_semaine_type.py)', () => {
  const creneau = (
    id: string,
    poste: string,
    jour: number,
    debutH: number,
    finH: number,
  ) =>
    creneauModele({
      id,
      poste,
      debut: jour * MINUTES_PAR_JOUR + debutH * H,
      fin: jour * MINUTES_PAR_JOUR + finH * H,
    })
  const receptionniste = (
    id: string,
    contratH = 35,
    kw: Partial<SalarieSolveur> = {},
  ) =>
    salarieSolveur({
      id,
      postes: new Set(['reception']),
      minutesHebdoContrat: contratH * H,
      minutesHebdoMax: 48 * H,
      minutesJourMax: 12 * H,
      joursTravaillesMaxSemaine: 5,
      reposQuotidienMin: 11 * H,
      ...kw,
    })
  const semaineReception = () =>
    range(7).flatMap((j) => [
      creneau(`matin-${j}`, 'reception', j, 7, 15),
      creneau(`soir-${j}`, 'reception', j, 15, 23),
    ])
  const aff = (s: string, c: string): AffectationSolveur => ({
    salarieId: s,
    creneauId: c,
  })
  const gen = (p: Probleme) => generer(p, highs)
  const paires = (p: Probleme) =>
    new Set(gen(p).affectations.map((a) => `${a.salarieId}|${a.creneauId}`))

  it('un profil soutien n’est jamais seul et ne compte pas dans l’effectif', () => {
    const creneaux = range(3).map((j) =>
      creneauModele({
        id: `rec-${j}`,
        poste: 'reception',
        debut: j * MINUTES_PAR_JOUR + 7 * H,
        fin: j * MINUTES_PAR_JOUR + 15 * H,
        effectif: 1,
        soutien: 1,
      }),
    )
    const stagiaire = receptionniste('stag', 35, {
      postes: new Set(),
      postesSoutien: new Set(['reception']),
    })
    // Titulaire absent le mercredi (le mardi, le mercredi serait un jour
    // isolé, interdit à un 35 h depuis le 2026-11-04).
    const titulaire = receptionniste('tit', 35, {
      indisponibilites: new Set([2]),
    })
    const p = probleme({ salaries: [stagiaire, titulaire], creneaux })
    const r = gen(p)
    const pris = new Set(
      r.affectations.map((a) => `${a.salarieId}|${a.creneauId}`),
    )
    expect(pris.has('stag|rec-2')).toBe(false)
    expect(pris.has('stag|rec-0') && pris.has('stag|rec-1')).toBe(true)
    expect(r.manques.map((m) => m.creneauId)).toEqual(['rec-2'])
    expect(violations(p, r.affectations)).toEqual([])
    expect(
      new Set(violations(p, [aff('stag', 'rec-2')]).map((v) => v.regle)),
    ).toEqual(new Set(['SOUTIEN-SEUL']))
  })

  it('le dépannage n’est utilisé que si le titulaire manque', () => {
    const creneaux = [creneau('club-0', 'club', 0, 7, 15)]
    const club = receptionniste('club', 35, { postes: new Set(['club']) })
    const polyvalent = receptionniste('poly', 35, {
      postes: new Set(['club']),
      postesOccasionnels: new Set(['club']),
    })
    expect(
      gen(
        probleme({ salaries: [polyvalent, club], creneaux }),
      ).affectations.map((a) => a.salarieId),
    ).toEqual(['club'])
    expect(
      gen(probleme({ salaries: [polyvalent], creneaux })).affectations.map(
        (a) => a.salarieId,
      ),
    ).toEqual(['poly'])
  })

  it('repos fixe, horaire imposé et horaires autorisés', () => {
    const creneaux = semaineReception().map((c) => ({
      ...c,
      typeShift: c.id.includes('matin') ? 'M' : 'S',
    }))
    const perso = receptionniste('perso', 35, {
      reposFixes: new Set([5, 6]),
      shiftImpose: [[0, 'S']],
      shiftsAutorises: new Set(['M', 'S']),
    })
    const p = probleme({ salaries: [perso], creneaux })
    const r = gen(p)
    const pris = new Set(r.affectations.map((a) => a.creneauId))
    for (const c of ['matin-5', 'soir-5', 'matin-6', 'soir-6', 'matin-0'])
      expect(pris.has(c)).toBe(false)
    expect(violations(p, r.affectations)).toEqual([])
    expect(
      new Set(violations(p, [aff('perso', 'matin-5')]).map((v) => v.regle)),
    ).toEqual(new Set(['REPOS-FIXE']))
  })

  it('un jour de travail habituel est préféré', () => {
    const creneaux = [
      creneau('j-1', 'reception', 1, 9, 17),
      creneau('j-3', 'reception', 3, 9, 17),
    ]
    for (const graine of range(3)) {
      const p = probleme({
        salaries: [
          receptionniste('autre', 8),
          receptionniste('h', 8, { travailFixe: new Set([3]) }),
        ],
        creneaux,
        graine,
      })
      expect(paires(p)).toEqual(new Set(['autre|j-1', 'h|j-3']))
    }
  })

  it('un shift épinglé est gardé même s’il enfreint une règle', () => {
    const creneaux: Creneau[] = [
      creneau('soir-0', 'reception', 0, 15, 23),
      creneau('matin-1', 'reception', 1, 7, 15),
    ]
    const p = probleme({
      salaries: [receptionniste('r0'), receptionniste('r1')],
      creneaux,
      imposees: new Set([cle('r0', 'soir-0'), cle('r0', 'matin-1')]),
    })
    const r = gen(p)
    expect(
      new Set(r.affectations.map((a) => `${a.salarieId}|${a.creneauId}`)),
    ).toEqual(new Set(['r0|soir-0', 'r0|matin-1']))
    expect(new Set(violations(p, r.affectations).map((v) => v.regle))).toEqual(
      new Set(['R-REPOS-QUOTIDIEN']),
    )
  })
})

// ===================================================== test_semi_auto.py

describe('semi-auto (test_semi_auto.py, hôtel réel)', () => {
  it('on ne génère pas le passé', () => {
    const p = reel('2026-10-27')
    // Semaine terminée : plus aucun jour à créer (le refus 409 est en base, PL409).
    const g = preparerGeneration(p.donnees('2026-10-19'), {
      aujourdhui: '2026-10-27',
    })
    expect(g.depuis).toBe(7)
    expect(g.traduire(generer(g.probleme, highs))).toEqual([])
    // Semaine en cours : le lundi 26 (passé) garde son shift et ne reçoit rien.
    const clara = p.salarie('Clara')
    const rec = clara.competences[0].poste_id
    p.poser('2026-10-26', clara.id, rec, 0, {
      debut: '07:00',
      fin: '15:45',
      epinglee: false,
    })
    const sem = p.generer('2026-10-26')
    expect(
      sem.affectations.filter((a) => a.jour === 0).map((a) => a.salarie_id),
    ).toEqual([clara.id])
    expect(sem.affectations.some((a) => a.jour >= 1)).toBe(true)
    expect(p.generer('2026-11-02').affectations.length).toBeGreaterThan(0)
  })

  it('des repos fixes seuls ne posent rien d’avance (2026-12-16)', () => {
    // Signalement utilisateur : une fiche passée de « Travaille » à « Libre »
    // en gardant ses deux repos voyait encore ses shifts revenir.
    const p = reel('2026-10-27')
    const quelquun = p.referentiel.salaries.find(aJoursFixesDans)!
    p.referentiel.salaries = p.referentiel.salaries.map((x) =>
      x.id === quelquun.id
        ? {
            ...x,
            semaine_type: x.semaine_type.map((_, j) =>
              j >= 5 ? { mode: 'repos' as const } : { mode: 'auto' as const },
            ),
          }
        : x,
    )
    const sem = p.fixes('2026-11-02')
    expect(sem.affectations.some((a) => a.salarie_id === quelquun.id)).toBe(
      false,
    )
    // Les autres personnes à jours « Travaille » sont toujours posées.
    expect(sem.affectations.length).toBeGreaterThan(0)
  })

  it('les horaires fixes sont toujours posés', () => {
    const p = reel('2026-10-27')
    const tech = p.salarie('Paul')
    p.absent(tech.id, '2026-11-04', '2026-11-04', 'CP')
    const fixes = new Set(
      p.referentiel.salaries.filter(aJoursFixesDans).map((x) => x.id),
    )
    const sem = p.fixes('2026-11-02')
    expect(new Set(sem.affectations.map((a) => a.salarie_id))).toEqual(fixes)
    expect(
      sem.affectations.some((a) => a.salarie_id === tech.id && a.jour === 2),
    ).toBe(false)
    expect(p.fixes('2026-11-02').affectations).toEqual(sem.affectations)
    expect(p.fixes('2026-10-19').affectations).toEqual([])
    const complete = p.generer('2026-11-02')
    expect(complete.stats.infractions).toBe(0)
    expect(complete.stats.pourvues).toBe(complete.stats.places)
  })

  // Écart assumé au prototype (décision utilisateur du 2026-10-27) : le
  // week-end entre deux semaines d'école n'est plus un repos imposé.
  it('le week-end entre deux semaines d’école n’est pas un repos imposé', () => {
    const p = reel('2026-10-27')
    const eleve = p.salarie('Élise').id
    const bilan = (lundi: string) => bilanDe(p.analyser(lundi), eleve)
    expect(bilan('2026-11-16').repos_fixes).toEqual([])
    expect(bilan('2026-11-23').repos_fixes).toEqual([])
    const sem = p.generer('2026-11-16')
    const siens = sem.affectations.filter((a) => a.salarie_id === eleve)
    expect(siens.every((a) => a.jour >= 5)).toBe(true)
    expect(sem.stats.infractions).toBe(0)
  })
})

// ==================================================== test_fixes_backup.py

describe('horaires fixes puis « Compléter » (test_fixes_backup.py, hôtel réel)', () => {
  it('les fixes sur leur poste, puis renfort à la génération', () => {
    const p = reel('2026-10-27')
    const postes = new Map(p.referentiel.postes.map((x) => [x.id, x.nom]))
    const adjointes = new Set([p.salarie('Alice').id, p.salarie('Laure').id])

    let sem = p.fixes('2026-11-02')
    const desAdjointes = sem.affectations.filter((a) =>
      adjointes.has(a.salarie_id),
    )
    expect(desAdjointes.length).toBeGreaterThan(0)
    expect(new Set(desAdjointes.map((a) => postes.get(a.poste_id)))).toEqual(
      new Set(['Adjoint de direction']),
    )
    expect(sem.affectations.every((a) => a.role !== 'occasionnel')).toBe(true)

    for (const prenom of ['Clara', 'Agathe', 'Lise']) {
      p.absent(p.salarie(prenom).id, '2026-11-02', '2026-11-08', 'CP')
    }
    sem = p.generer('2026-11-02')
    const renforts = sem.affectations.filter(
      (a) =>
        adjointes.has(a.salarie_id) &&
        ['Réception', 'Club'].includes(postes.get(a.poste_id)!),
    )
    expect(renforts.length).toBeGreaterThan(0)
    for (const prenom of ['Alice', 'Laure']) {
      const x = p.salarie(prenom)
      const travail = new Set(
        range(7).filter((j) => x.semaine_type[j].mode === 'travail'),
      )
      for (const j of joursDe(sem, x.id))
        expect([prenom, travail.has(j)]).toEqual([prenom, true])
    }
    expect(sem.stats.infractions).toBe(0)
  })
})

// ===================================================== test_garde_fous.py

describe('garde-fous (test_garde_fous.py)', () => {
  const motif = (
    nature: 'absence' | 'ecole' = 'absence',
    code = 'ZZ',
    nom = 'Motif',
  ) => ({
    nature,
    code,
    nom,
  })

  it('école par sa nature seule, jamais par son code ni son nom (2026-11-06)', () => {
    expect(estEcole(motif('ecole'))).toBe(true)
    expect(estEcole(motif('absence'))).toBe(false)
    expect(estEcole(motif('absence', 'EC'))).toBe(false)
    expect(estEcole(motif('absence', 'ZZ', 'École du soir'))).toBe(false)
    expect(estEcole(motif('absence', 'SS', 'Sans solde'))).toBe(false)
  })

  // Écart assumé au prototype (décision utilisateur du 2026-10-27) : plus de
  // repos imposé, école comme absence.
  it.each([
    ['ecole', []],
    ['absence', []],
  ] as const)(
    'le week-end entre deux semaines « %s » : repos %j',
    (nature, repos) => {
      const p = demo()
      const id = Math.max(...p.referentiel.motifs.map((m) => m.id)) + 1
      p.referentiel.motifs.push({
        id,
        code: 'ZQ',
        nom: 'Hors hôtel',
        couleur: '#000000',
        decompte: true,
        nature,
      })
      const x = p.referentiel.salaries.find(
        (s) => !s.semaine_type.some((e) => e.mode === 'repos'),
      )!
      p.absent(x.id, '2026-11-16', '2026-11-20', 'ZQ')
      p.absent(x.id, '2026-11-23', '2026-11-27', 'ZQ')
      const fixes = new Set(bilanDe(p.analyser('2026-11-16'), x.id).repos_fixes)
      expect([5, 6].filter((j) => fixes.has(j))).toEqual(repos)
    },
  )

  it('deux « Compléter » de suite donnent deux plannings', () => {
    const p = reel('2026-10-27')
    p.fixes(LUNDI)
    const premier = p.generer(LUNDI)
    const second = p.generer(LUNDI)
    expect(bon(premier) && bon(second)).toBe(true)
    const communs = [...repartition(premier)].filter((k) =>
      repartition(second).has(k),
    )
    expect(communs.length).toBeLessThanOrEqual(
      Math.floor(repartition(premier).size / 2),
    )
    expect(second.stats.pourvues).toBe(premier.stats.pourvues)
    expect(ecartTotal(second)).toBeLessThanOrEqual(ecartTotal(premier))

    const valide = second.affectations.find((a) => !a.epinglee)!
    p.valider(LUNDI, { salarie: valide.salarie_id, jour: valide.jour })
    const epinglees = (sem: SemaineOut) =>
      new Set(
        sem.affectations
          .filter((a) => a.epinglee)
          .map((a) => `${a.salarie_id}|${a.jour}|${a.debut}|${a.fin}`),
      )
    const avant = epinglees(p.analyser(LUNDI))
    expect(
      avant.has(
        `${valide.salarie_id}|${valide.jour}|${valide.debut}|${valide.fin}`,
      ),
    ).toBe(true)
    const troisieme = p.generer(LUNDI)
    expect(bon(troisieme)).toBe(true)
    expect(epinglees(troisieme)).toEqual(avant)
    // Trois calculs de l'hôtel réel : ~4 s seul depuis les règles morales du
    // PRD (2026-11-02), plus quand toute la suite tourne en parallèle.
  }, 20_000)

  it('deux graines donnent deux plannings', () => {
    const p = reel('2026-10-27')
    const resultats: SemaineOut[] = []
    for (const graine of [1, 2]) {
      // Sans historique : propositions effacées, validés gardés.
      p.semaines.set(
        LUNDI,
        p.shifts(LUNDI).filter((a) => a.epinglee),
      )
      const sem = p.generer(LUNDI, { graine })
      expect(bon(sem)).toBe(true)
      resultats.push(sem)
    }
    expect(repartition(resultats[0])).not.toEqual(repartition(resultats[1]))
    expect(ecartTotal(resultats[0])).toBe(ecartTotal(resultats[1]))
  })

  const receptionniste = (id: string, contratH = 8) =>
    salarieSolveur({
      id,
      postes: new Set(['rec']),
      minutesHebdoContrat: contratH * 60,
      minutesHebdoMax: 48 * 60,
      minutesJourMax: 12 * 60,
      joursTravaillesMaxSemaine: 5,
      reposQuotidienMin: 11 * 60,
    })
  const MATIN = creneauModele({
    id: 'm',
    poste: 'rec',
    debut: 7 * 60,
    fin: 15 * 60,
  })
  const qui = (p: Probleme) =>
    new Set(generer(p, highs).affectations.map((a) => a.salarieId))

  it.each(['r0', 'r1'])(
    'le solveur évite la proposition précédente (%s)',
    (deja) => {
      const autre = deja === 'r0' ? 'r1' : 'r0'
      const p = probleme({
        salaries: [receptionniste('r0'), receptionniste('r1')],
        creneaux: [MATIN],
        aEviter: new Set([cleAEviter(deja, 0, 'rec', null)]),
      })
      expect(qui(p)).toEqual(new Set([autre]))
      for (const k of [
        cleAEviter(deja, 1, 'rec', null),
        cleAEviter(deja, 0, 'club', null),
        cleAEviter(deja, 0, 'rec', 'M'),
      ]) {
        const evite = probleme({
          salaries: [receptionniste(deja)],
          creneaux: [MATIN],
          aEviter: new Set([k]),
        })
        expect(qui(evite)).toEqual(new Set([deja]))
      }
    },
  )

  it('éviter ne passe ni devant la couverture, ni les imposés, ni le contrat', () => {
    const k = new Set([cleAEviter('r0', 0, 'rec', null)])
    expect(
      qui(
        probleme({
          salaries: [receptionniste('r0')],
          creneaux: [MATIN],
          aEviter: k,
        }),
      ),
    ).toEqual(new Set(['r0']))
    const impose = probleme({
      salaries: [receptionniste('r0'), receptionniste('r1')],
      creneaux: [MATIN],
      aEviter: k,
      imposees: new Set([cle('r0', 'm')]),
    })
    expect(qui(impose)).toEqual(new Set(['r0']))
    const contrat = probleme({
      salaries: [receptionniste('r0'), receptionniste('r1', 0)],
      creneaux: [MATIN],
      aEviter: k,
    })
    expect(qui(contrat)).toEqual(new Set(['r0']))
  })

  it('après cinq jours d’école, le week-end est un repos', () => {
    const lundi = '2026-11-09'
    const p = demo()
    const avecAbsence = new Set(p.absences.map((a) => a.salarie_id))
    const staff = p.referentiel.salaries.filter(
      (x) =>
        !x.semaine_type.some((e) =>
          ['repos', 'travail', 'absence'].includes(e.mode),
        ) &&
        !['extra', 'apprenti', 'stagiaire'].includes(x.type_contrat) &&
        !avecAbsence.has(x.id),
    )
    const [eleve, temoin] = staff
    p.absent(eleve.id, '2026-11-09', '2026-11-13', 'EC')
    let sem = p.analyser(lundi)
    expect(bilanDe(sem, eleve.id).repos_deduits).toEqual([5, 6])
    expect(bilanDe(sem, temoin.id).repos_deduits).toEqual([])
    sem = p.generer(lundi)
    expect(siens(sem, eleve.id)).toEqual([])
    expect(bilanDe(sem, eleve.id).repos_deduits).toEqual([5, 6])
    const joursTemoin = joursDe(sem, temoin.id)
    expect(joursTemoin.size).toBeGreaterThanOrEqual(5)
    expect(bilanDe(sem, temoin.id).repos_deduits).toEqual(
      range(7).filter((j) => !joursTemoin.has(j)),
    )
  })

  it('apprenti : semaine entière d’école, week-end en repos une fois la semaine remplie', () => {
    const lundi = '2026-11-09'
    const p = demo()
    const avecAbsence = new Set(p.absences.map((a) => a.salarie_id))
    const eleve = p.referentiel.salaries.find(
      (x) =>
        x.semaine_type.every((e) => e.mode === 'auto') &&
        x.type_contrat !== 'extra' &&
        !x.forfait_jours &&
        !avecAbsence.has(x.id),
    )!
    eleve.type_contrat = 'apprenti'
    p.absent(eleve.id, '2026-11-09', '2026-11-13', 'EC')
    expect(bilanDe(p.analyser(lundi), eleve.id).repos_deduits).toEqual([])
    const sem = p.generer(lundi)
    expect(sem.affectations.length).toBeGreaterThan(0)
    expect(bilanDe(sem, eleve.id).repos_deduits).toEqual([5, 6])
  })

  // Demandes utilisateur du 2026-11-02 : pas de case vide qui ressemble à un
  // trou, une fin de contrat comptée sur les jours de présence, et une
  // Direction qui ne se remplace pas.
  const libres = (p: PlanningMemoire) => {
    const avecAbsence = new Set(p.absences.map((a) => a.salarie_id))
    return p.referentiel.salaries.filter(
      (x) =>
        x.semaine_type.every((e) => e.mode === 'auto') &&
        x.type_contrat === 'cdi' &&
        !x.forfait_jours &&
        Number(x.heures_hebdo) === 39 &&
        !avecAbsence.has(x.id),
    )
  }

  it('un congé dans la semaine : 4 shifts + le congé, les 2 autres jours en repos', () => {
    const lundi = '2026-11-09'
    const p = demo()
    const [x] = libres(p)
    p.absent(x.id, '2026-11-11', '2026-11-11', 'CP')
    const sem = p.generer(lundi)
    const jours = joursDe(sem, x.id)
    expect(jours.size).toBe(4)
    expect(jours.has(2)).toBe(false)
    expect(bilanDe(sem, x.id).repos_deduits).toEqual(
      range(7).filter((j) => j !== 2 && !jours.has(j)),
    )
    // Accepté puis refusé : sans le congé compté, 4 jours pris ne suffisent
    // pas (l'ancienne règle laissait ces 2 jours en blanc).
    expect(bilanDe(sem, x.id).repos_deduits).toHaveLength(2)
  })

  it('départ le jeudi : 4 jours de présence, 32 h dues (pas 16 h)', () => {
    const lundi = '2026-11-09'
    const p = demo()
    const [x] = libres(p)
    x.date_sortie = '2026-11-12'
    const sem = p.generer(lundi)
    expect(bilanDe(sem, x.id).minutes_contrat).toBe(32 * 60)
    expect(joursDe(sem, x.id)).toEqual(new Set([0, 1, 2, 3]))
    expect(bilanDe(sem, x.id).hors_contrat).toEqual([4, 5, 6])
    // Départ le mardi : 2 jours, 16 h.
    const q = demo()
    const [y] = libres(q)
    y.date_sortie = '2026-11-10'
    expect(bilanDe(q.analyser(lundi), y.id).minutes_contrat).toBe(16 * 60)
  })

  it('contrat fini le lundi, jour de repos : rien de dû, aucune alerte d’heures', () => {
    const lundi = '2026-11-09'
    const repos = (q: PlanningMemoire) => {
      q.referentiel.motifs.push({
        id: 101,
        code: 'RX',
        nom: 'Repos',
        couleur: '#000000',
        decompte: false,
        nature: 'repos',
      })
    }
    // Accepté : le seul jour de contrat est un repos posé.
    const p = demo()
    repos(p)
    const [x] = libres(p)
    x.date_sortie = lundi
    p.absent(x.id, lundi, lundi, 'RX')
    const b = bilanDe(p.analyser(lundi), x.id)
    expect(b.minutes_contrat).toBe(0)
    expect(b.alertes.filter((a) => a.regle === 'HEURES-CONTRAT')).toEqual([])
    // Refusé : sans repos posé, la journée reste due.
    const q = demo()
    const [y] = libres(q)
    y.date_sortie = lundi
    expect(bilanDe(q.analyser(lundi), y.id).minutes_contrat).toBe(8 * 60)
    // Départ le jeudi, un repos posé le mardi : 3 jours, 24 h.
    const r = demo()
    repos(r)
    const [z] = libres(r)
    z.date_sortie = '2026-11-12'
    r.absent(z.id, '2026-11-10', '2026-11-10', 'RX')
    expect(bilanDe(r.analyser(lundi), z.id).minutes_contrat).toBe(24 * 60)
    // Semaine entière : un repos posé ne retire aucune heure due.
    const s = demo()
    repos(s)
    const [w] = libres(s)
    const avant = bilanDe(s.analyser(lundi), w.id).minutes_contrat
    s.absent(w.id, '2026-11-10', '2026-11-12', 'RX')
    expect(bilanDe(s.analyser(lundi), w.id).minutes_contrat).toBe(avant)
  })

  it('Direction : la directrice absente, sa place n’est pas à pourvoir', () => {
    const lundi = '2026-11-09'
    const p = demo()
    const directrice = p.referentiel.salaries.find((x) => x.forfait_jours)!
    // Dans la démo, la Direction n'est qu'un renfort : une place, comme à l'hôtel.
    const placeDirection = (q: PlanningMemoire) => {
      const id = q.referentiel.postes.find((x) => x.nom === 'Direction')!.id
      for (const b of q.referentiel.besoins)
        if (b.poste_id === id) b.effectif = 1
    }
    placeDirection(p)
    const avant = p.analyser(lundi).stats
    p.absent(directrice.id, '2026-11-11', '2026-11-11', 'CP')
    const apres = p.analyser(lundi).stats
    expect(apres.places_jour[2]).toBe(avant.places_jour[2] - 1)
    expect(apres.places_jour[1]).toBe(avant.places_jour[1])
    // Refusé : un poste tenu aussi par un salarié à l'heure reste à pourvoir.
    const q = demo()
    const autre = libres(q)[0]
    autre.competences = [
      ...autre.competences,
      {
        poste_id: q.referentiel.postes.find((x) => x.nom === 'Direction')!.id,
        niveau: 'occasionnel',
      },
    ]
    const dir = q.referentiel.salaries.find((x) => x.forfait_jours)!
    placeDirection(q)
    const avantQ = q.analyser(lundi).stats
    q.absent(dir.id, '2026-11-11', '2026-11-11', 'CP')
    expect(q.analyser(lundi).stats.places_jour[2]).toBe(avantQ.places_jour[2])
  })

  describe('placerRepos : deux repos par semaine, logiques (2026-11-02)', () => {
    const T = 'travail' as const
    const L = 'libre' as const
    const C = 'conge' as const
    const R = 'repos' as const

    it('semaine entière de congé : 2 repos, samedi et dimanche', () => {
      expect(placerRepos([C, C, C, C, C, C, C], 2)).toEqual([5, 6])
    })

    it('un jour libre passe avant un congé', () => {
      // 6 congés + dimanche libre : le dimanche, puis le samedi collé.
      expect(placerRepos([C, C, C, C, C, C, L], 2)).toEqual([5, 6])
      // 5 congés + 2 libres : les 2 libres, aucun congé touché.
      expect(placerRepos([L, C, C, C, C, C, L], 2)).toEqual([0, 6])
    })

    it('congé du lundi au jeudi, travail le dimanche : repos vendredi et samedi', () => {
      expect(placerRepos([C, C, C, C, L, L, T], 2)).toEqual([4, 5])
    })

    it('jamais un jour de travail isolé entre congé et repos', () => {
      // Travail le vendredi : repos plutôt samedi-dimanche que lundi-mardi…
      // mais le vendredi reste entre un congé et un repos : c'est le moteur
      // qui évite ce cas (POIDS_JOUR_ISOLE). Ici, les repos se suivent.
      expect(placerRepos([C, C, C, C, T, L, L], 2)).toEqual([5, 6])
      // Libres mardi et dimanche, travail le lundi : choisir mardi isolerait
      // le lundi (bord = travail, donc non) ; les deux libres restent repos.
      expect(placerRepos([T, L, C, C, C, C, L], 2)).toEqual([1, 6])
    })

    it('les repos déjà là comptent (fiche, repos posé)', () => {
      expect(placerRepos([T, T, T, T, T, R, R], 2)).toEqual([])
      expect(placerRepos([C, C, C, C, C, C, R], 2)).toEqual([5])
    })

    it('les repos se suivent quand c’est possible', () => {
      expect(placerRepos([T, L, T, T, L, L, T], 2)).toEqual([4, 5])
    })
  })

  it('congé toute la semaine : 2 repos sur le congé, le reste en congé', () => {
    const lundi = '2026-11-09'
    const p = demo()
    const [x] = libres(p)
    p.absent(x.id, '2026-11-09', '2026-11-15', 'CP')
    const sem = p.analyser(lundi)
    expect(bilanDe(sem, x.id).repos_deduits).toEqual([5, 6])
    expect(bilanDe(sem, x.id).minutes_contrat).toBe(0)
  })

  it('congé du lundi au jeudi : le vendredi finit le bloc de 5 (rythme 5 et 2)', () => {
    // Au rythme 5 et 2, un congé court est du travail (décision de
    // l'utilisateur du 2026-11-09) : congé du lundi au jeudi puis vendredi =
    // un bloc de 5, puis les deux repos. Avant le 2026-11-10, la règle du
    // jour isolé lisait le congé comme un jour sans travail et interdisait
    // ce vendredi (deux définitions d'un même jour).
    const lundi = '2026-11-09'
    const p = demo()
    const [x] = libres(p)
    p.absent(x.id, '2026-11-09', '2026-11-12', 'CP')
    const sem = p.generer(lundi)
    const jours = joursDe(sem, x.id)
    expect(jours.size).toBe(1)
    expect(jours.has(4)).toBe(true)
    expect(bilanDe(sem, x.id).repos_deduits).toHaveLength(2)
  })

  it('deux semaines générées à la suite : jamais plus de 6 jours d’affilée', () => {
    // Demande utilisateur du 2026-11-02 : repos lundi-mardi puis samedi-
    // dimanche donnaient 9 jours d'affilée. La semaine d'avant compte.
    const p = demo()
    const lundis = ['2026-11-09', '2026-11-16', '2026-11-23']
    const semaines = lundis.map((l) => p.generer(l))
    for (const x of p.referentiel.salaries) {
      if (x.type_contrat === 'extra') continue
      const jours = new Set(
        semaines.flatMap((sem, k) =>
          [...joursDe(sem, x.id)].map((j) => 7 * k + j),
        ),
      )
      let serie = 0
      let max = 0
      for (let d = 0; d < 21; d++) {
        serie = jours.has(d) ? serie + 1 : 0
        max = Math.max(max, serie)
      }
      expect(max, `${x.prenom} ${x.nom}`).toBeLessThanOrEqual(6)
    }
  }, 30_000)

  it('trois semaines générées à la suite : 5 jours d’affilée visés (2026-11-02)', () => {
    // Demande utilisateur : « tu abuses beaucoup trop des 6 jours
    // d'affilée ». Le 6e jour enchaîné d'une semaine à l'autre coûte.
    const p = demo()
    const semaines = ['2026-11-09', '2026-11-16', '2026-11-23'].map((l) =>
      p.generer(l),
    )
    let six = 0
    for (const x of p.referentiel.salaries) {
      if (x.type_contrat === 'extra') continue
      const jours = new Set(
        semaines.flatMap((sem, k) =>
          [...joursDe(sem, x.id)].map((j) => 7 * k + j),
        ),
      )
      let serie = 0
      for (let d = 0; d < 21; d++) {
        serie = jours.has(d) ? serie + 1 : 0
        if (serie === 6) six++
      }
    }
    // Depuis la fatigue avant les heures (2026-11-03), le week-end libre de
    // chacun (règle 4) pèse plus que « viser 5 » : une série de 6 jours au
    // plus sur les trois semaines. Plus de 6 : jamais (dur).
    expect(six).toBeLessThanOrEqual(1)
  })

  it('semaineRemplie : les horaires fixes seuls ne remplissent pas la semaine', () => {
    const p = demo()
    const [fixe, libre] = p.referentiel.salaries
    fixe.semaine_type = fixe.semaine_type.map((e, j) =>
      j === 0 ? { ...e, mode: 'travail' } : e,
    )
    libre.semaine_type = libre.semaine_type.map((e) => ({ ...e, mode: 'auto' }))
    const shift = (salarie_id: number) =>
      ({ salarie_id, jour: 0 }) as unknown as Affectation
    const salaries = p.referentiel.salaries
    expect(semaineRemplie([], salaries)).toBe(false)
    expect(semaineRemplie([shift(fixe.id)], salaries)).toBe(false)
    expect(semaineRemplie([shift(fixe.id), shift(libre.id)], salaries)).toBe(
      true,
    )
  })

  it('apprenti et stagiaire : école respectée, repos placés une fois la semaine remplie', () => {
    const lundi = '2026-11-09'
    for (const type of ['apprenti', 'stagiaire'] as const) {
      const p = demo()
      const avecAbsence = new Set(p.absences.map((a) => a.salarie_id))
      const eleve = p.referentiel.salaries.find(
        (x) =>
          x.semaine_type.every((e) => e.mode === 'auto') &&
          x.type_contrat !== 'extra' &&
          !x.forfait_jours &&
          !avecAbsence.has(x.id),
      )!
      eleve.type_contrat = type
      p.absent(eleve.id, '2026-11-10', '2026-11-12', 'EC')
      // Semaine vide : aucun repos affiché.
      expect(bilanDe(p.analyser(lundi), eleve.id).repos_deduits).toEqual([])
      const sem = p.generer(lundi)
      const jours = joursDe(sem, eleve.id)
      // Semaine purgée (il ne reste que les horaires fixes) : aucun repos.
      const tous = p.shifts(lundi)
      const parId = new Map(p.referentiel.salaries.map((x) => [x.id, x]))
      p.semaines.set(
        lundi,
        tous.filter(
          (x) =>
            parId.get(x.salarie_id)?.semaine_type[x.jour].mode === 'travail',
        ),
      )
      expect(bilanDe(p.analyser(lundi), eleve.id).repos_deduits).toEqual([])
      p.semaines.set(lundi, tous)
      for (const j of [1, 2, 3]) expect(jours.has(j)).toBe(false)
      expect(jours.size).toBeGreaterThan(0)
      // Semaine remplie : ses jours libres (ni shift, ni école) sont des repos.
      expect(bilanDe(sem, eleve.id).repos_deduits).toEqual(
        range(7).filter((j) => !jours.has(j) && ![1, 2, 3].includes(j)),
      )
    }
  })
})

// ============================================================ test_api.py

describe('planning de la semaine (test_api.py)', () => {
  it('génération de la semaine de démo', () => {
    const p = demo()
    const sem = p.generer(LUNDI)
    expect(sem.stats.infractions).toBe(0)
    expect(sem.stats.pourvues).toBe(sem.stats.places)
    const chloe = p.salarie('Chloé').id
    const ines = p.salarie('Inès').id
    expect(
      sem.affectations.some((a) => a.salarie_id === chloe && a.jour < 5),
    ).toBe(false)
    const ecole = p.motif('EC')
    expect(bilanDe(sem, chloe).absences).toEqual(
      Object.fromEntries(range(5).map((j) => [j, ecole])),
    )
    expect(siens(sem, ines).length).toBeGreaterThan(0)
    const lea = siens(sem, p.salarie('Léa').id)
    expect(lea.length).toBeGreaterThan(0)
    expect(lea.every((a) => a.role === 'soutien')).toBe(true)
  })

  // Trois calculs de la semaine de démo (environ 4 s, plus en parallèle).
  it(
    'un shift déplacé est épinglé et la régénération le garde',
    { timeout: 60_000 },
    () => {
      const p = demo()
      let sem = p.generer(LUNDI)
      const karim = p.salarie('Karim').id
      const nuit = siens(sem, karim)[0]
      const lucas = p.salarie('Lucas').id
      // Retouche (RPC planning_modifier_shift) : toute retouche épingle.
      p.semaines.set(
        LUNDI,
        p
          .shifts(LUNDI)
          .map((a) =>
            a.id === nuit.id ? { ...a, salarie_id: lucas, epinglee: true } : a,
          ),
      )
      sem = p.analyser(LUNDI)
      const deplace = sem.affectations.find((a) => a.id === nuit.id)!
      expect(deplace.epinglee && deplace.salarie_id === lucas).toBe(true)
      expect(deplace.alertes.map((x) => x.regle)).toContain('POSTE')
      sem = p.generer(LUNDI, { graine: 2 })
      expect(sem.affectations.some((a) => a.id === nuit.id)).toBe(true)
      sem = p.generer(LUNDI, { tout: true })
      expect(
        sem.affectations.some(
          (a) => a.salarie_id === lucas && a.poste_id === nuit.poste_id,
        ),
      ).toBe(false)
    },
  )

  it('scénario sans les apprentis et stagiaires', () => {
    const p = demo()
    const exclus = new Set([p.salarie('Léa').id, p.salarie('Chloé').id])
    const sem = p.generer(LUNDI, { exclus })
    expect(sem.affectations.some((a) => exclus.has(a.salarie_id))).toBe(false)
    expect(sem.stats.infractions).toBe(0)
  })

  it('ajout manuel d’un besoin et d’un horaire', () => {
    const p = demo()
    const ref = p.referentiel
    const horaire = avecCode<Horaire>(
      {
        id: 100,
        nom: 'Coupure',
        debut: '10:00',
        fin: '14:00',
        couleur: '#000000',
        pause: 0,
        periode: null,
      },
      'C',
    )
    ref.horaires.push(horaire)
    const poste = {
      id: 100,
      nom: 'Spa',
      jour_max_minutes: 690,
      couleur: '#000000',
      horaires_autorises: [],
      zone_id: null,
    }
    ref.postes.push(poste)
    ref.besoins.push({
      id: 1000,
      poste_id: poste.id,
      jour: 0,
      horaire_id: horaire.id,
      debut: '10:00',
      fin: '14:00',
      effectif: 1,
      soutien: 1,
      renfort: 0,
    })
    let sem = p.analyser(LUNDI)
    const trou = sem.a_pourvoir.find((t) => t.poste_id === poste.id)!
    expect([trou.debut, trou.fin, trou.raisons]).toEqual(['10:00', '14:00', []])
    sem = p.poser(LUNDI, p.salarie('Nadia').id, poste.id, 0, { code: 'C' })
    expect(sem.a_pourvoir.some((t) => t.poste_id === poste.id)).toBe(false)
  })

  it('jours de repos variables, sauf les jours fixes', () => {
    const p = demo()
    const jours: Array<Map<number, Set<number>>> = []
    for (const decalage of [0, 7, 14]) {
      const sem = p.generer(ajouterJours(LUNDI, decalage))
      expect(sem.stats.infractions).toBe(0)
      const travail = new Map<number, Set<number>>()
      for (const a of sem.affectations)
        travail.set(
          a.salarie_id,
          (travail.get(a.salarie_id) ?? new Set()).add(a.jour),
        )
      jours.push(travail)
    }
    const claire = p.salarie('Claire').id
    for (const j of jours)
      expect(j.get(claire)).toEqual(new Set([0, 1, 2, 3, 4]))
    const hoteliers = ['Lucas', 'Nadia', 'Emma'].map((x) => p.salarie(x).id)
    const signature = (s: Set<number> | undefined) =>
      [...(s ?? [])].sort().join(',')
    expect(
      hoteliers.some(
        (h) => new Set(jours.map((j) => signature(j.get(h)))).size > 1,
      ),
    ).toBe(true)
  })

  it('les hôteliers à 39 h ont un jour court', () => {
    const p = demo()
    let sem = p.generer(LUNDI)
    const lucas = p.salarie('Lucas').id
    const bilan = bilanDe(sem, lucas)
    expect(bilan.minutes).toBe(39 * 60)
    expect(bilan.minutes_contrat).toBe(39 * 60)
    // Journée étoile sur un horaire de 7 h qui existe (2026-11-02).
    const courts = siens(sem, lucas).filter((a) => a.etoile)
    expect(courts.length).toBe(1)
    expect(courts[0].duree).toBe(7 * 60)
    expect(courts[0].pause).toBe(45)
    p.semaines.set(
      LUNDI,
      p
        .shifts(LUNDI)
        .map((a) => (a.id === courts[0].id ? { ...a, epinglee: true } : a)),
    )
    sem = p.generer(LUNDI, { graine: 3 })
    const garde = sem.affectations.find((a) => a.id === courts[0].id)!
    expect(garde.etoile).toBe(true)
    expect(garde.fin).toBe(courts[0].fin)
    expect(sem.stats.pourvues).toBe(sem.stats.places)
  })

  it('le middle n’est jamais à pourvoir', () => {
    const p = demo()
    const middle = p.horaire('MI').id
    const exclus = new Set(
      p.referentiel.salaries
        .filter((s) => s.prenom !== 'Karim')
        .map((s) => s.id),
    )
    const sem = p.generer(LUNDI, { exclus })
    expect(sem.a_pourvoir.length).toBeGreaterThan(0)
    expect(sem.a_pourvoir.every((t) => t.type_shift_id !== middle)).toBe(true)
    expect(sem.stats.places).toBe(35)
  })

  it('une absence posée depuis le planning apparaît au bilan, jour par jour', () => {
    const p = demo()
    let sem = p.generer(LUNDI)
    const lucas = p.salarie('Lucas').id
    const jour = siens(sem, lucas)[0].jour
    const rtt = 100
    p.referentiel.motifs.push({
      id: rtt,
      code: 'RTT',
      nom: 'RTT',
      couleur: '#000000',
      decompte: true,
      nature: 'absence',
    })
    for (const j of [jour, (jour + 1) % 7, (jour + 2) % 7]) {
      const d = ajouterJours(LUNDI, j)
      p.absent(lucas, d, d, 'RTT')
    }
    sem = p.analyser(LUNDI)
    expect(bilanDe(sem, lucas).absences[jour]).toBe(rtt)
    p.absences = p.absences.filter(
      (a) => !(a.salarie_id === lucas && a.jour === ajouterJours(LUNDI, jour)),
    )
    const absences = bilanDe(p.analyser(LUNDI), lucas).absences
    expect(jour in absences).toBe(false)
    expect(Object.keys(absences).length).toBe(2)
  })

  it('horaires possibles par poste', () => {
    const p = demo()
    const direction = p.referentiel.postes.find((x) => x.nom === 'Direction')!
    expect(direction.horaires_autorises).toEqual([p.horaire('D').id])
    const nuit = p.horaire('N')
    p.referentiel.besoins.push({
      id: 1000,
      poste_id: direction.id,
      jour: 0,
      horaire_id: nuit.id,
      debut: nuit.debut,
      fin: nuit.fin,
      effectif: 1,
      soutien: 1,
      renfort: 0,
    })
    let sem = p.generer(LUNDI)
    expect(
      sem.alertes_besoins.some((a) => a.message.includes('pas prévu')),
    ).toBe(true)
    expect(
      sem.affectations.some(
        (a) => a.poste_id === direction.id && a.type_shift_id === nuit.id,
      ),
    ).toBe(false)
    const claire = p.salarie('Claire').id
    sem = p.poser(LUNDI, claire, direction.id, 5, { code: 'N' })
    const carte = sem.affectations.find(
      (a) => a.type_shift_id === nuit.id && a.salarie_id === claire,
    )!
    expect(carte.alertes.map((x) => x.regle)).toContain('HORAIRE-POSTE')
  })

  it('horaires de la fiche : jamais le matin, nuits du week-end', () => {
    const p = demo()
    const lucas = p.salarie('Lucas')
    lucas.shifts_autorises = [p.horaire('MI').id, p.horaire('AM').id]
    const yannis = p.salarie('Yannis')
    yannis.heures_hebdo = 24
    yannis.semaine_type = range(7).map((j) => ({
      mode: 'auto' as const,
      type_absence_id: null,
      type_shift_id: j < 5 ? p.horaire('AM').id : p.horaire('N').id,
    }))
    const sem = p.generer(LUNDI)
    expect(sem.stats.infractions).toBe(0)
    expect(siens(sem, lucas.id).length).toBeGreaterThan(0)
    expect(
      siens(sem, lucas.id).every((a) => a.type_shift_id !== p.horaire('M').id),
    ).toBe(true)
    expect(siens(sem, yannis.id).length).toBeGreaterThan(0)
    for (const a of siens(sem, yannis.id)) {
      expect(a.type_shift_id).toBe(
        a.jour < 5 ? p.horaire('AM').id : p.horaire('N').id,
      )
    }
  }, 30_000)

  it('les plannings fixes sont placés d’office', () => {
    const p = demo()
    const sem = p.generer(LUNDI)
    expect(sem.stats.infractions).toBe(0)
    const semaineDe = (prenom: string) =>
      Object.fromEntries(
        siens(sem, p.salarie(prenom).id).map((a) => [a.jour, [a.debut, a.fin]]),
      )
    expect(semaineDe('Claire')).toEqual(
      Object.fromEntries(range(5).map((j) => [j, ['08:00', '18:00']])),
    )
    expect(semaineDe('Marc')).toEqual({
      ...Object.fromEntries(range(4).map((j) => [j, ['08:00', '16:45']])),
      4: ['08:00', '15:45'],
    })
    const thomas = semaineDe('Thomas')
    expect(new Set(Object.keys(thomas).map(Number))).toEqual(
      new Set([1, 2, 3, 4, 5]),
    )
    expect(Object.values(thomas).every(([debut]) => debut === '15:00')).toBe(
      true,
    )
    const yannis = semaineDe('Yannis')
    expect(new Set(Object.keys(yannis).map(Number))).toEqual(
      new Set([1, 2, 3, 4, 5]),
    )
    expect([1, 2, 3].every((j) => yannis[j][0] === '15:00')).toBe(true)
    expect([4, 5].every((j) => yannis[j][0] === '23:00')).toBe(true)
    const forfait = new Set(
      p.referentiel.salaries.filter((x) => x.forfait_jours).map((x) => x.id),
    )
    for (const b of sem.bilan) {
      if (!forfait.has(b.salarie_id) && Object.keys(b.absences).length < 7) {
        expect([b.salarie_id, b.minutes]).toEqual([
          b.salarie_id,
          b.minutes_contrat,
        ])
      }
    }
    expect(
      siens(sem, p.salarie('Yannis').id).filter((a) => a.etoile).length,
    ).toBe(1)
  })

  it('11 h de repos d’une semaine à l’autre', () => {
    const p = demo()
    const services = new Map<number, Array<[number, number]>>()
    const enMinutes = (hhmm: string) => {
      const [h, m] = hhmm.split(':').map(Number)
      return h * 60 + m
    }
    for (let k = 0; k < 3; k++) {
      const sem = p.generer(ajouterJours(LUNDI, 7 * k))
      expect(sem.stats.infractions).toBe(0)
      for (const a of sem.affectations) {
        const debut = (7 * k + a.jour) * 1440 + enMinutes(a.debut)
        let fin = (7 * k + a.jour) * 1440 + enMinutes(a.fin)
        if (fin <= debut) fin += 1440
        services.set(a.salarie_id, [
          ...(services.get(a.salarie_id) ?? []),
          [debut, fin],
        ])
      }
    }
    for (const liste of services.values()) {
      liste.sort((a, b) => a[0] - b[0] || a[1] - b[1])
      for (let i = 0; i + 1 < liste.length; i++) {
        expect(liste[i + 1][0] - liste[i][1]).toBeGreaterThanOrEqual(11 * 60)
      }
    }
  })

  // L'alternance seule : avec le rythme 5 et 2 strict, une apprentie dont
  // les jours possibles sont peu nombreux peut rester sans shift
  // (`rythmeStrict.test.ts`).
  it('deux apprenties en alternance décalée', () => {
    const p = demo()
    p.referentiel = {
      ...p.referentiel,
      reglages: { ...p.referentiel.reglages, rythme_strict: false },
    }
    const chloe = p.salarie('Chloé').id
    const ines = p.salarie('Inès').id
    const aLEcole: string[] = []
    for (let k = 0; k < 6; k++) {
      const sem = p.generer(ajouterJours(LUNDI, 7 * k))
      expect(sem.stats.infractions).toBe(0)
      const enSemaine = new Set(
        sem.affectations.filter((a) => a.jour < 5).map((a) => a.salarie_id),
      )
      const presentes = [chloe, ines].filter((x) => enSemaine.has(x))
      const ecole = new Set(
        sem.bilan
          .filter((b) => Object.keys(b.absences).length === 5)
          .map((b) => b.salarie_id),
      )
      expect(presentes.length).toBe(1)
      expect(presentes.some((x) => ecole.has(x))).toBe(false)
      aLEcole.push(ecole.has(chloe) ? 'Chloé' : 'Inès')
    }
    expect(aLEcole).toEqual([
      'Chloé',
      'Chloé',
      'Inès',
      'Inès',
      'Chloé',
      'Chloé',
    ])
  }, 30_000) // un vrai calcul : lent quand toute la suite tourne

  it('valider puis régénérer le reste (semi-auto)', () => {
    const p = demo()
    let sem = p.generer(LUNDI)
    expect(sem.affectations.some((a) => a.epinglee)).toBe(false)
    const lucas = p.salarie('Lucas').id
    p.valider(LUNDI, { jour: 2 })
    sem = p.valider(LUNDI, { salarie: lucas })
    const cleDe = (a: { salarie_id: number; jour: number; debut: string }) =>
      `${a.salarie_id}|${a.jour}|${a.debut}`
    const valides = new Set(
      sem.affectations.filter((a) => a.epinglee).map(cleDe),
    )
    expect(valides).toEqual(
      new Set(
        sem.affectations
          .filter((a) => a.jour === 2 || a.salarie_id === lucas)
          .map(cleDe),
      ),
    )
    for (const graine of [1, 2, 3]) {
      const nouvelle = new Set(
        p.generer(LUNDI, { graine }).affectations.map(cleDe),
      )
      for (const v of valides) expect(nouvelle.has(v)).toBe(true)
    }
    sem = p.valider(LUNDI, { epinglee: false })
    expect(sem.affectations.some((a) => a.epinglee)).toBe(false)
  })

  it('fin de contrat et arrivée', () => {
    const p = demo()
    const lucas = p.salarie('Lucas')
    const nadia = p.salarie('Nadia')
    lucas.date_sortie = ajouterJours(LUNDI, 2)
    nadia.date_entree = ajouterJours(LUNDI, 3)
    let sem = p.generer(LUNDI)
    expect(sem.stats.infractions).toBe(0)
    for (const j of joursDe(sem, lucas.id)) expect([0, 1, 2]).toContain(j)
    for (const j of joursDe(sem, nadia.id)) expect([3, 4, 5, 6]).toContain(j)
    expect(bilanDe(sem, lucas.id).hors_contrat).toEqual([3, 4, 5, 6])
    expect(bilanDe(sem, lucas.id).minutes_contrat).toBeLessThan(39 * 60)
    sem = p.poser(LUNDI, lucas.id, lucas.competences[0].poste_id, 5, {
      debut: '07:00',
      fin: '15:00',
    })
    const alertes = siens(sem, lucas.id)
      .filter((a) => a.jour === 5)
      .flatMap((a) => a.alertes.map((x) => x.regle))
    expect(alertes).toContain('HORS-CONTRAT')
  })

  it('vrai hôtel : semaine relevée (S42) puis semaine neuve', () => {
    const p = reel()
    const yohan = p.salarie('Yohan').id
    const tech = p.salarie('Paul').id
    const jeanne = p.salarie('Jeanne').id
    // Les quelques shifts de la S42 utiles ici, tels que le chargeur les pose.
    const S42 = '2026-10-12'
    p.absent(tech, S42, ajouterJours(S42, 4), 'CP')
    // La nuit étoile : l'horaire de minuit à 7 h, écrit 24:00 sur son jour.
    p.poser(S42, yohan, p.poste('Veille de nuit'), 6, { code: 'N7' })
    p.poser(S42, jeanne, p.poste('Direction'), 0, {
      debut: '08:00',
      fin: '17:30',
      pause: 15,
    })
    const s42 = p.analyser(S42)
    const bilanTech = bilanDe(s42, tech)
    expect(new Set(Object.keys(bilanTech.absences))).toEqual(
      new Set(['0', '1', '2', '3', '4']),
    )
    expect(bilanTech.alertes).toEqual([])
    const nuit = siens(s42, yohan).find((a) => a.jour === 6)!
    expect([nuit.debut, nuit.fin, nuit.duree]).toEqual([
      '24:00',
      '07:00',
      7 * 60,
    ])
    expect(siens(s42, jeanne).find((a) => a.jour === 0)!.duree).toBe(
      9 * 60 + 15,
    )

    const sem = p.generer('2026-11-02')
    expect(sem.stats.infractions).toBe(0)
    expect(sem.stats.pourvues).toBe(sem.stats.places)
    const fiches = new Map(p.referentiel.salaries.map((x) => [x.id, x]))
    for (const b of sem.bilan) {
      const x = fiches.get(b.salarie_id)!
      if (
        x.forfait_jours ||
        x.type_contrat === 'extra' ||
        Object.keys(b.absences).length
      )
        continue
      expect([x.prenom, b.minutes]).toEqual([x.prenom, b.minutes_contrat])
      if (x.heures_hebdo > 35) {
        expect([
          x.prenom,
          siens(sem, x.id).filter((a) => a.duree < 8 * 60).length,
        ]).toEqual([x.prenom, 1])
      }
    }
    const shift = (qui: number, jour: number) =>
      sem.affectations.find((a) => a.salarie_id === qui && a.jour === jour)!
    expect([
      shift(tech, 4).debut,
      shift(tech, 4).fin,
      shift(tech, 4).etoile,
    ]).toEqual(['08:00', '15:45', true])
    expect([shift(yohan, 6).debut, shift(yohan, 6).fin]).toEqual([
      '24:00',
      '07:00',
    ])
    const bilanYohan = bilanDe(sem, yohan)
    expect(bilanYohan.minutes).toBe(39 * 60)
    expect(bilanYohan.alertes).toEqual([])
    const extras = new Set([p.salarie('Max').id, p.salarie('Louna').id])
    expect(sem.affectations.some((a) => extras.has(a.salarie_id))).toBe(false)
  }, 30_000)

  it('vrai hôtel : apprenties en alternance', () => {
    const p = reel()
    const lou = p.salarie('Lou').id
    const elise = p.salarie('Élise').id
    const aLEcole: string[] = []
    for (let k = 0; k < 8; k++) {
      const sem = p.generer(ajouterJours('2026-10-19', 7 * k))
      expect(sem.stats.infractions).toBe(0)
      const ecole = new Set(
        sem.bilan
          .filter((b) => Object.keys(b.absences).length === 5)
          .map((b) => b.salarie_id),
      )
      const enSemaine = new Set(
        sem.affectations.filter((a) => a.jour < 5).map((a) => a.salarie_id),
      )
      const presentes = [lou, elise].filter((x) => enSemaine.has(x))
      expect([lou, elise].filter((x) => ecole.has(x)).length).toBe(1)
      expect(presentes.some((x) => ecole.has(x))).toBe(false)
      aLEcole.push(ecole.has(elise) ? 'Élise' : 'Lou')
    }
    expect(aLEcole).toEqual([
      'Élise',
      'Élise',
      'Lou',
      'Lou',
      'Élise',
      'Élise',
      'Lou',
      'Lou',
    ])
  }, 30_000)

  it('vrai hôtel : vacances et heures dues', () => {
    const p = reel()
    const fixes = new Set(
      p.referentiel.salaries
        .filter((x) => x.semaine_type.some((e) => e.mode !== 'auto'))
        .map((x) => x.prenom),
    )
    expect(fixes).toEqual(
      new Set(['Jeanne', 'Alice', 'Laure', 'Paul', 'Théo', 'Yves', 'Yohan']),
    )
    const clara = p.salarie('Clara').id
    const agathe = p.salarie('Agathe').id
    p.absent(clara, '2026-11-16', '2026-11-29', 'CP')
    p.absent(agathe, '2026-11-18', '2026-11-18', 'CP')
    for (const lundi of ['2026-11-16', '2026-11-23']) {
      const sem = p.generer(lundi)
      expect(sem.stats.infractions).toBe(0)
      const b = bilanDe(sem, clara)
      expect(Object.keys(b.absences).length).toBe(7)
      expect(b.minutes_contrat).toBe(0)
      expect(b.minutes).toBe(0)
    }
    const b = bilanDe(p.analyser('2026-11-16'), agathe)
    expect(b.minutes_contrat).toBe(32 * 60)
    expect(b.minutes).toBe(32 * 60)
    expect(b.alertes).toEqual([])
  }, 30_000)

  it('vrai hôtel : les extras ne sont jamais placés d’office', () => {
    const p = reel()
    const extras = new Set(
      p.referentiel.salaries
        .filter((x) => x.type_contrat === 'extra')
        .map((x) => x.id),
    )
    for (const prenom of ['Clara', 'Agathe', 'Lise', 'Théo', 'Antoine']) {
      p.absent(p.salarie(prenom).id, '2026-12-07', '2026-12-13', 'CP')
    }
    const sem = p.generer('2026-12-07')
    expect(sem.affectations.some((a) => extras.has(a.salarie_id))).toBe(false)
    expect(sem.a_pourvoir.length).toBeGreaterThan(0)
    const raisons = sem.a_pourvoir
      .flatMap((t) => t.raisons)
      .filter((r) => extras.has(r.salarie_id))
    expect(raisons.length).toBeGreaterThan(0)
    expect(
      raisons.every((r) => r.messages[0].includes('extra disponible')),
    ).toBe(true)
    // Étape 8 : chaque message porte l'identifiant de sa règle, connue de
    // `raisonsPlaces.ts` (phrase et lien à l'écran).
    const toutes = sem.a_pourvoir.flatMap((t) => t.raisons)
    expect(toutes.some((r) => r.regles.length > 0)).toBe(true)
    for (const r of toutes) {
      expect(r.regles).toHaveLength(r.messages.length)
      for (const regle of r.regles) expect(REGLES_BLOCAGE).toContain(regle)
    }
  }, 30_000)

  it('vrai hôtel : horaires fixes posés d’avance', () => {
    const p = reel()
    const fixes = new Set(
      p.referentiel.salaries.filter(aJoursFixesDans).map((x) => x.id),
    )
    const tech = p.salarie('Paul').id
    const clara = p.salarie('Clara')
    p.absent(tech, '2026-11-04', '2026-11-04', 'CP')
    p.poser(LUNDI, clara.id, clara.competences[0].poste_id, 0, {
      debut: '07:00',
      fin: '15:45',
    })
    let sem = p.generer(LUNDI, { seulement: fixes })
    expect(new Set(sem.affectations.map((a) => a.salarie_id))).toEqual(
      new Set([...fixes, clara.id]),
    )
    expect(
      sem.affectations.some((a) => a.salarie_id === tech && a.jour === 2),
    ).toBe(false)
    sem = p.generer(LUNDI)
    expect(sem.stats.pourvues).toBe(sem.stats.places)
    expect(sem.stats.infractions).toBe(0)
  }, 30_000)

  it('désactiver puis réactiver', () => {
    const p = reel()
    const max = p.salarie('Max')
    // Son shift réel d'une semaine passée (S40 : 07:00 → 13:00, sans pause).
    p.poser('2026-09-28', max.id, p.poste('Réception'), 4, {
      debut: '07:00',
      fin: '13:00',
    })
    max.actif = false
    expect(p.analyser(LUNDI).bilan.some((b) => b.salarie_id === max.id)).toBe(
      false,
    )
    expect(
      p
        .analyser('2026-09-28')
        .affectations.some((a) => a.salarie_id === max.id),
    ).toBe(true)
    max.actif = true
    expect(p.analyser(LUNDI).bilan.some((b) => b.salarie_id === max.id)).toBe(
      true,
    )
  })
})

// ====================================================== test_audit_api.py

describe('shift sans code (test_audit_api.py)', () => {
  it('un shift passé en horaire spécifique garde ses heures et sa pause', () => {
    const p = reel()
    let sem = p.generer(LUNDI)
    const a = sem.affectations.find((x) => x.type_shift_id !== null)!
    p.semaines.set(
      LUNDI,
      p
        .shifts(LUNDI)
        .map((x): Affectation =>
          x.id === a.id ? { ...x, horaire_id: null } : x,
        ),
    )
    sem = p.analyser(LUNDI)
    const b = sem.affectations.find((x) => x.id === a.id)!
    expect(b.type_shift_id).toBeNull()
    expect(b.duree).toBe(a.duree)
  })

  it('un code libre supprimé : le shift garde sa pause et sa durée', () => {
    const p = reel()
    p.referentiel.horaires.push(
      avecCode<Horaire>(
        {
          id: 100,
          nom: 'Z',
          debut: '08:00',
          fin: '17:00',
          couleur: '#000000',
          pause: 60,
          periode: null,
        },
        'Z',
      ),
    )
    const x = p.salarie('Clara')
    let sem = p.poser(LUNDI, x.id, x.competences[0].poste_id, 0, { code: 'Z' })
    const a = siens(sem, x.id).find((s) => s.jour === 0)!
    expect([a.pause, a.duree]).toEqual([60, 480])
    // Suppression du code (RPC planning_supprimer_horaire) : le shift passe sans code.
    p.semaines.set(
      LUNDI,
      p
        .shifts(LUNDI)
        .map((s) => (s.id === a.id ? { ...s, horaire_id: null } : s)),
    )
    p.referentiel.horaires = p.referentiel.horaires.filter((h) => h.id !== 100)
    sem = p.analyser(LUNDI)
    const b = sem.affectations.find((s) => s.id === a.id)!
    expect(b.type_shift_id).toBeNull()
    expect([b.pause, b.duree]).toEqual([60, 480])
  })
})

// ======================== cycles : rattachement et remplaçants (2026-10-30)

/*
 * Plan planning-cycles-2026-10-30, étapes 3 à 5 (contrat de la vague 1,
 * §2 et §5). Petit hôtel construit à la main, sous des pseudonymes : un
 * poste Accueil (présence) aux codes M3, M6 (matin), S4 (soir), MI, MI2
 * (middle), D, D2 (sans famille) ; M9 existe mais n'est pas un code du
 * poste ; une Veille aux codes N (nuit).
 */
describe('cycles : un shift posé tient la place de son cycle', () => {
  const ACCUEIL = 1
  const VEILLE = 2
  const code = (
    id: number,
    c: string,
    debut: string,
    fin: string,
    periode: Horaire['periode'],
  ): Horaire =>
    avecCode<Horaire>(
      {
        id,
        nom: c,
        debut,
        fin,
        couleur: '#888888',
        // 7 h de travail : les journées d'un 35 h (2026-11-04).
        pause: 60,
        periode,
      },
      c,
    )
  const M3 = code(1, 'M3', '07:00', '15:00', 'matin')
  const M6 = code(2, 'M6', '08:00', '16:00', 'matin')
  const S4 = code(3, 'S4', '15:00', '23:00', 'soir')
  const MI = code(4, 'MI', '10:00', '18:00', 'middle')
  const MI2 = code(5, 'MI2', '11:00', '19:00', 'middle')
  const D = code(6, 'D', '09:00', '17:00', null)
  const D2 = code(7, 'D2', '08:00', '16:00', null)
  const M9 = code(8, 'M9', '06:30', '14:30', 'matin')
  const N = code(9, 'N', '23:00', '07:00', 'nuit')
  const HORAIRES = [M3, M6, S4, MI, MI2, D, D2, M9, N]
  const POSTES: Poste[] = [
    {
      id: ACCUEIL,
      nom: 'Accueil',
      jour_max_minutes: 720,
      couleur: '#111111',
      horaires_autorises: [1, 2, 3, 4, 5, 6, 7],
      // Poste « à part » depuis le 2026-11-01 (plan planning-accueil,
      // D13) : un poste coché « présence » n'a plus de besoins (le tableau
      // de l'accueil les remplace), or ce bloc éprouve le rattachement par
      // cycle et les remplaçants, qui ne servent plus qu'aux postes à part.
      // Les tests du tableau de l'accueil sont plus bas (`accueilAvec`).
      zone_id: null,
    },
    {
      id: VEILLE,
      nom: 'Veille',
      jour_max_minutes: 720,
      zone_id: 1,
      couleur: '#222222',
      horaires_autorises: [9],
    },
  ]
  const personne = (
    id: number,
    prenom: string,
    niveau: 'titulaire' | 'soutien' = 'titulaire',
    poste = ACCUEIL,
  ): Salarie => ({
    id,
    prenom,
    nom: 'Essai',
    groupe_id: null,
    type_contrat: niveau === 'soutien' ? 'apprenti' : 'cdi',
    heures_hebdo: 35,
    forfait_jours: false,
    mineur: false,
    competences: [{ poste_id: poste, niveau }],
    semaine_type: Array.from({ length: 7 }, () => ({ mode: 'auto' as const })),
    shifts_autorises: [],
    date_entree: null,
    date_sortie: null,
    actif: true,
    suite_de: null,
  })
  const ALPHA = personne(10, 'Alpha')
  const BRAVO = personne(11, 'Bravo')
  const CHARLIE = personne(12, 'Charlie')
  const DELTA = personne(13, 'Delta', 'soutien')
  const besoin = (
    id: number,
    h: Horaire | null,
    jour = 1,
    effectif = 1,
    kw: Partial<Besoin> = {},
  ): Besoin => ({
    id,
    poste_id: ACCUEIL,
    jour,
    horaire_id: h ? h.id : null,
    debut: h ? h.debut : '07:00',
    fin: h ? h.fin : '15:00',
    effectif,
    soutien: 0,
    renfort: 0,
    ...kw,
  })
  /** Le même jeu, l'Accueil coché « présence » : le tableau de l'accueil
   * est en service (plan planning-accueil-2026-11-01), la Veille de nuit
   * compte la nuit (D10). */
  const accueilAvec = (d: DonneesSemaine): DonneesSemaine => ({
    ...d,
    referentiel: {
      ...d.referentiel,
      postes: d.referentiel.postes.map((p) =>
        p.id === ACCUEIL ? { ...p, zone_id: 1 } : p,
      ),
    },
  })
  let prochainId = 1000
  const shift = (
    x: Salarie,
    h: Horaire | null,
    jour = 1,
    kw: Partial<Affectation> = {},
  ): Affectation => ({
    id: prochainId++,
    lundi: LUNDI,
    salarie_id: x.id,
    poste_id: ACCUEIL,
    jour,
    horaire_id: h ? h.id : null,
    debut: h ? h.debut : '07:00',
    fin: h ? h.fin : '15:00',
    epinglee: true,
    pause: h ? h.pause : 0,
    ...kw,
  })
  const donnees = (
    besoins: Besoin[],
    affectations: Affectation[],
    salaries: Salarie[] = [ALPHA, BRAVO, CHARLIE],
    consignes: Consigne[] = [],
  ): DonneesSemaine => ({
    lundi: LUNDI,
    referentiel: {
      horaires: HORAIRES,
      motifs: [],
      postes: POSTES,
      groupes: [],
      salaries,
      besoins,
      consignes,
      verrous: [],
    },
    absences: [],
    affectations,
    avant: [],
    apres: [],
  })
  const corr = (d: DonneesSemaine) => {
    const ctx = contexte(d)
    const salaries = new Map(
      ctx.staff.map((x) => [x.id, versSolveur(fiche(x, ctx.lundi, ctx))]),
    )
    return correspondances(ctx, besoinsValides(ctx).valides, salaries)
  }
  const shiftOut = (sem: SemaineOut, id: number) =>
    sem.affectations.find((a) => a.id === id)!
  const idsR = (p: Probleme) =>
    p.creneaux.filter((c) => c.id.startsWith('r')).map((c) => c.id)

  it('M6 posé, besoin M3 : la place est tenue, code_demande = M3, aucun doublon', () => {
    const a = shift(ALPHA, M6)
    const d = donnees([besoin(100, M3)], [a])
    const sem = analyser(d)
    expect(sem.a_pourvoir).toEqual([])
    expect(shiftOut(sem, a.id)).toMatchObject({
      besoin_id: 100,
      code_demande: M3.id,
    })
    expect([sem.stats.places, sem.stats.pourvues]).toEqual([1, 1])
    const g = preparerGeneration(d, { aujourdhui: AUJOURDHUI })
    // Le M6 est imposé sur le remplaçant qui le porte, et rien d'autre.
    expect(idsR(g.probleme)).toEqual([idRemplacant(100, M6.id)])
    expect(g.probleme.imposees.has(cle('10', idRemplacant(100, M6.id)))).toBe(
      true,
    )
    const nouveaux = g.traduire(generer(g.probleme, highs))
    expect(nouveaux.filter((n) => n.jour === 1)).toEqual([])
  })

  it('S4 posé ne tient pas un M3', () => {
    const a = shift(ALPHA, S4)
    const sem = analyser(donnees([besoin(100, M3)], [a]))
    expect(sem.a_pourvoir.map((x) => x.besoin_id)).toEqual([100])
    expect(shiftOut(sem, a.id)).toMatchObject({
      besoin_id: null,
      code_demande: null,
    })
  })

  it('un code sans famille ne se rattache que par code exact', () => {
    const exact = shift(ALPHA, D)
    const voisin = shift(BRAVO, D2)
    const sem = analyser(
      donnees([besoin(100, D), besoin(101, D, 2)], [exact, voisin]),
    )
    expect(shiftOut(sem, exact.id)).toMatchObject({
      besoin_id: 100,
      code_demande: null,
    })
    expect(shiftOut(sem, voisin.id).besoin_id).toBeNull()
    // Et un shift de code sans famille ne tient pas une place à code familier.
    const r = corr(donnees([besoin(102, M3)], [shift(ALPHA, D2)]))
    expect(r.lien.size).toBe(0)
  })

  it('un horaire libre ne se rattache que par ses heures exactes', () => {
    const libre = shift(ALPHA, null, 1, { debut: '08:00', fin: '16:00' })
    const r = corr(donnees([besoin(100, M3)], [libre]))
    expect(r.lien.size).toBe(0)
  })

  it('un middle ne tient pas un matin, il tient un autre middle', () => {
    const mi = shift(ALPHA, MI)
    expect(corr(donnees([besoin(100, M3)], [mi])).lien.size).toBe(0)
    const r = corr(donnees([besoin(101, MI)], [shift(BRAVO, MI2)]))
    expect([...r.lien.values()]).toEqual([101])
    expect([...r.demande.values()]).toEqual([MI.id])
    // Et un matin ne tient pas un middle.
    expect(corr(donnees([besoin(102, MI)], [shift(ALPHA, M6)])).lien.size).toBe(
      0,
    )
  })

  it('remplaçants : même cycle, codes du poste seulement', () => {
    const ctx = contexte(donnees([], []))
    const nomDe = (h: Horaire) => codeTest(HORAIRES.find((x) => x.id === h.id))
    const ids = (b: Besoin) => remplacantsDe(ctx, b).map(nomDe)
    // M9 est un matin, mais pas un code de l'Accueil.
    expect(ids(besoin(1, M3))).toEqual(['M6'])
    expect(ids(besoin(2, M6))).toEqual(['M3'])
    expect(ids(besoin(3, S4))).toEqual([])
    expect(ids(besoin(4, MI))).toEqual(['MI2'])
    expect(ids(besoin(5, D))).toEqual([])
    expect(ids(besoin(6, null))).toEqual([])
    // Poste qui permet tous les codes : M9 devient un remplaçant possible.
    const tous = contexte({
      ...donnees([], []),
      referentiel: {
        ...donnees([], []).referentiel,
        postes: [{ ...POSTES[0], horaires_autorises: [] }, POSTES[1]],
      },
    })
    expect(remplacantsDe(tous, besoin(7, M3)).map(nomDe)).toEqual(['M6', 'M9'])
  })

  it('créneau remplaçant : forme du contrat (§2)', () => {
    const ctx = contexte(donnees([], []))
    const b = besoin(100, M3)
    const c = creneauRemplacant(ctx, b, M6)
    const [debut, fin] = [8 * H, 16 * H].map((m) => MINUTES_PAR_JOUR + m) as [
      number,
      number,
    ]
    expect(c).toMatchObject({
      id: 'r100-2',
      place: 'b100',
      poste: String(ACCUEIL),
      effectif: 0,
      facultatif: 0,
      soutien: 0,
      typeShift: '2',
      ferme: false,
      pause: M6.pause,
      etoile: false,
      // Poste à part (D13 du 2026-11-01) : aucun moment du tableau.
      presence: [],
      jourPlanning: 1,
      debut,
      fin,
    })
    // Le besoin, lui, n'a pas de place.
    expect(creneauBesoin(ctx, b).place).toBeNull()
  })

  it('place pleine : aucun remplaçant ; place ouverte : les voisins du cycle', () => {
    const plein = preparerGeneration(
      donnees([besoin(100, M3)], [shift(ALPHA, M3)]),
      { aujourdhui: AUJOURDHUI },
    )
    expect(idsR(plein.probleme)).toEqual([])
    const ouvert = preparerGeneration(
      donnees([besoin(100, M3, 1, 2), besoin(101, D)], [shift(ALPHA, M3)]),
      { aujourdhui: AUJOURDHUI },
    )
    expect(idsR(ouvert.probleme)).toEqual(['r100-2'])
    // Sans aucun shift posé : un remplaçant par code voisin, pour chaque besoin.
    const vide = preparerGeneration(
      donnees(
        [
          besoin(100, M3),
          besoin(101, S4),
          besoin(102, MI, 2, 0, { renfort: 1 }),
        ],
        [],
      ),
      { aujourdhui: AUJOURDHUI },
    )
    expect(idsR(vide.probleme).sort()).toEqual(['r100-2', 'r102-5'])
  })

  it('M3 impossible (repos de 11 h), M6 possible : le moteur pose un M6 au lieu du M3', () => {
    // Alpha, seul, finit lundi à 21 h : 10 h avant 7 h, 11 h avant 8 h.
    const veille = shift(ALPHA, null, 0, { debut: '13:00', fin: '21:00' })
    const d = donnees([besoin(100, M3)], [veille], [ALPHA])
    const g = preparerGeneration(d, { aujourdhui: AUJOURDHUI })
    const nouveaux = g.traduire(generer(g.probleme, highs))
    const mardi = nouveaux.filter((n) => n.jour === 1)
    expect(mardi).toEqual([
      expect.objectContaining({
        salarie_id: ALPHA.id,
        poste_id: ACCUEIL,
        horaire_id: M6.id,
        debut: '08:00',
        fin: '16:00',
        pause: M6.pause,
        code_demande: M3.id,
      }),
    ])
    // Posé, il tient la place.
    const sem = analyser({
      ...d,
      affectations: [
        veille,
        ...mardi.map((n, i) => ({
          ...n,
          id: 5000 + i,
          lundi: LUNDI,
          epinglee: false,
        })),
      ],
    })
    expect(sem.a_pourvoir).toEqual([])
    expect(shiftOut(sem, 5000).code_demande).toBe(M3.id)
  })

  it('M3 possible : le moteur pose le M3, jamais un remplaçant', () => {
    // Un M3 lundi, mardi et mercredi : le mardi seul serait un jour isolé
    // (interdit à un 35 h depuis le 2026-11-04).
    const d = donnees(
      [besoin(99, M3, 0), besoin(100, M3), besoin(101, M3, 2)],
      [],
      [ALPHA],
    )
    const g = preparerGeneration(d, { aujourdhui: AUJOURDHUI })
    const mardi = g
      .traduire(generer(g.probleme, highs))
      .filter((n) => n.jour === 1)
    expect(mardi).toHaveLength(1)
    expect(mardi[0].horaire_id).toBe(M3.id)
    expect(mardi[0].code_demande).toBeUndefined()
  })

  it('place vide : raisons sur le code imposé et sur chaque remplaçant, raison commune', () => {
    // Alpha finit lundi à 23 h : ni M3 ni M6 mardi (repos de 11 h).
    const tard = shift(ALPHA, S4, 0)
    const sem = analyser(donnees([besoin(100, M3)], [tard], [ALPHA]))
    const place = sem.a_pourvoir.find((x) => x.besoin_id === 100)!
    expect(place.raisons[0].regles).toContain('R-REPOS-QUOTIDIEN')
    expect(place.remplacants.map((r) => r.type_shift_id)).toEqual([M6.id])
    expect(place.remplacants[0].raisons[0].regles).toContain(
      'R-REPOS-QUOTIDIEN',
    )
    expect(place.raison_commune).toBe('R-REPOS-QUOTIDIEN')
    // Fin à 21 h : le M6 reste possible, rien ne bloque tout le monde.
    const t21 = shift(ALPHA, null, 0, { debut: '13:00', fin: '21:00' })
    const sem2 = analyser(donnees([besoin(100, M3)], [t21], [ALPHA]))
    const place2 = sem2.a_pourvoir.find((x) => x.besoin_id === 100)!
    expect(place2.raisons[0].regles).toContain('R-REPOS-QUOTIDIEN')
    // Seules des règles morales (repos de 12 h, soir puis matin) : à éviter,
    // jamais bloquantes.
    expect(
      place2.remplacants[0].raisons[0].regles.filter(
        (r) => !REGLES_MORALES.has(r),
      ),
    ).toEqual([])
    expect(place2.raison_commune).toBeNull()
  })

  it('raisonCommune : personne, un libre, un extra à appeler', () => {
    const v = (regle: string): Violation => ({
      salarieId: 's',
      regle,
      message: regle,
      creneaux: [],
      nature: 'loi',
    })
    expect(raisonCommune([])).toBeNull()
    expect(raisonCommune([new Map()])).toBeNull()
    expect(
      raisonCommune([
        new Map([
          ['a', [v('A'), v('B')]],
          ['b', [v('B')]],
        ]),
        new Map([['a', [v('C'), v('B')]]]),
      ]),
    ).toBe('B')
    expect(
      raisonCommune([
        new Map([
          ['a', [v('A')]],
          ['b', []],
        ]),
      ]),
    ).toBeNull()
    expect(
      raisonCommune([
        new Map([
          ['a', [v('A')]],
          ['x', [v('EXTRA')]],
        ]),
      ]),
    ).toBe('A')
    expect(raisonCommune([new Map([['x', [v('EXTRA')]]])])).toBeNull()
  })

  it('soutien : place de soutien seulement, par code exact ou par cycle', () => {
    const b = besoin(100, M3, 1, 1, { soutien: 1 })
    const sM6 = shift(DELTA, M6)
    const r = corr(donnees([b], [sM6], [ALPHA, DELTA]))
    expect(r.lien.size).toBe(0)
    expect([...r.soutien]).toEqual([[sM6.id, 100]])
    expect(r.demande.get(sM6.id)).toBe(M3.id)
    // Sans place de soutien, il ne prend pas la place d'un autonome.
    const r2 = corr(
      donnees([besoin(101, M3)], [shift(DELTA, M6)], [ALPHA, DELTA]),
    )
    expect(r2.lien.size + r2.soutien.size).toBe(0)
  })

  it('nuit : comptée sur la Veille de nuit seule, quand le tableau est en service (D10)', () => {
    // Décision D10 du 2026-11-01 : la nuit = les veilleurs (puis le
    // dépannage sur la Veille), personne d'autre ; le tableau n'existe que si
    // un poste est coché « présence » (sans lui, la Veille garde ses besoins).
    const veille = personne(14, 'Echo', 'titulaire', VEILLE)
    const nuit = shift(veille, N, 2, { poste_id: VEILLE })
    const consignes: Consigne[] = [
      { id: 1, jour: 2, periode: 'nuit', minimum: 1, maximum: 1 },
    ]
    const sem = analyser(accueilAvec(donnees([], [nuit], [veille], consignes)))
    expect(sem.presence).toEqual([
      expect.objectContaining({
        jour: 2,
        periode: 'nuit',
        compte: 1,
        ecart: 0,
      }),
    ])
    // Refusé : sans poste dans une zone, pas de tableau, rien ne compte.
    const d0 = donnees([], [nuit], [veille], consignes)
    const sans = analyser({
      ...d0,
      referentiel: {
        ...d0.referentiel,
        postes: d0.referentiel.postes.map((p) => ({ ...p, zone_id: null })),
      },
    })
    expect(sans.presence[0]).toMatchObject({ compte: 0, ecart: -1 })
  })

  it('trous de l’accueil entier : en heures d’horloge, au jour de la plage (D15)', () => {
    // Révisé le 2026-11-01 (D13, D15) : l'accueil n'a plus de besoins ; la
    // plage va du début le plus TARD des matins permis (M6, 08:00) à la fin
    // la plus TÔT des soirs permis (S4, 23:00), les jours où le matin et le
    // soir sont demandés. M3 07:00-15:00 puis S4 15:00-23:00 : rien. Le soir
    // décalé à 16:00 : personne de 15 h à 16 h, le mardi.
    const consignes: Consigne[] = [
      { id: 1, jour: 1, periode: 'matin', minimum: 1, maximum: 1 },
      { id: 2, jour: 1, periode: 'soir', minimum: 1, maximum: 1 },
    ]
    const plein = analyser(
      accueilAvec(
        donnees([], [shift(ALPHA, M3), shift(BRAVO, S4)], undefined, consignes),
      ),
    )
    expect(plein.trous).toEqual([])
    const sem = analyser(
      accueilAvec(
        donnees(
          [],
          [
            shift(ALPHA, M3),
            shift(BRAVO, null, 1, { debut: '16:00', fin: '23:00' }),
          ],
          undefined,
          consignes,
        ),
      ),
    )
    expect(sem.trous).toEqual([
      { poste_id: POSTE_ID_ACCUEIL, jour: 1, debut: '15:00', fin: '16:00' },
    ])
    // Un soutien seul ne bouche pas le trou (jusqu'à la fin de la plage).
    const soutien = analyser(
      accueilAvec(
        donnees(
          [],
          [
            shift(ALPHA, M3),
            shift(DELTA, null, 1, { debut: '15:00', fin: '24:00' }),
          ],
          [ALPHA, DELTA],
          consignes,
        ),
      ),
    )
    expect(soutien.trous).toEqual([
      { poste_id: POSTE_ID_ACCUEIL, jour: 1, debut: '15:00', fin: '23:00' },
    ])
    // Refusé : un jour où rien n'est demandé n'a pas de plage.
    const rien = analyser(
      accueilAvec(donnees([], [shift(ALPHA, M3)], undefined, [])),
    )
    expect(rien.trous).toEqual([])
  })

  it('heure murale : inverse des minutes réelles, changement d’heure compris', () => {
    // La semaine du 19 octobre 2026 contient le passage à l'heure d'hiver
    // (dimanche 25) : l'aller-retour tient aussi ce jour-là.
    expect(heureMurale(LUNDI, 15 * H)).toBe('15:00')
    expect(heureMurale(LUNDI, MINUTES_PAR_JOUR + 7 * H + 30)).toBe('07:30')
    const lundi = '2026-10-19'
    for (const m of [
      0,
      6 * MINUTES_PAR_JOUR + 3 * H,
      6 * MINUTES_PAR_JOUR + 23 * H,
    ]) {
      expect(heureMurale(lundi, minuteReelle(lundi, m))).toBe(
        `${String(Math.floor((m % MINUTES_PAR_JOUR) / H)).padStart(2, '0')}:00`,
      )
    }
  })

  it('propriétés : rattaché une fois, jamais au-delà de la place, code exact préféré', () => {
    const codes = [M3, M6, S4, MI, MI2, D, D2, null]
    const gens = [ALPHA, BRAVO, CHARLIE, DELTA]
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            code: fc.integer({ min: 0, max: codes.length - 1 }),
            jour: fc.integer({ min: 0, max: 1 }),
            effectif: fc.integer({ min: 0, max: 2 }),
            renfort: fc.integer({ min: 0, max: 1 }),
            soutien: fc.integer({ min: 0, max: 1 }),
          }),
          { maxLength: 6 },
        ),
        fc.array(
          fc.record({
            code: fc.integer({ min: 0, max: codes.length - 1 }),
            jour: fc.integer({ min: 0, max: 1 }),
            qui: fc.integer({ min: 0, max: gens.length - 1 }),
            epinglee: fc.boolean(),
          }),
          { maxLength: 8 },
        ),
        (bs, as) => {
          const besoins = bs.map((b, i) =>
            besoin(200 + i, codes[b.code], b.jour, b.effectif, {
              renfort: b.renfort,
              soutien: b.soutien,
            }),
          )
          const affs = as.map((a) =>
            shift(gens[a.qui], codes[a.code], a.jour, { epinglee: a.epinglee }),
          )
          const r = corr(donnees(besoins, affs, gens))
          // Un shift rattaché au plus une fois.
          for (const id of r.lien.keys()) expect(r.soutien.has(id)).toBe(false)
          for (const id of r.demande.keys())
            expect(r.lien.has(id) || r.soutien.has(id)).toBe(true)
          // Une place jamais au-delà de son effectif (+ renfort), ni de son soutien.
          for (const b of besoins) {
            const n = [...r.lien.values()].filter((x) => x === b.id).length
            const s = [...r.soutien.values()].filter((x) => x === b.id).length
            expect(n).toBeLessThanOrEqual(b.effectif + b.renfort)
            expect(s).toBeLessThanOrEqual(b.soutien)
          }
          // Code exact préféré : si une place est tenue par un voisin, tout
          // shift (autonome) au code exact de ce poste et de ce jour est
          // rattaché par son code.
          const parId = new Map(affs.map((a) => [a.id, a]))
          const parBesoin = new Map(besoins.map((b) => [b.id, b]))
          for (const [aId, bId] of r.lien) {
            if (!r.demande.has(aId)) continue
            const b = parBesoin.get(bId)!
            const a = parId.get(aId)!
            expect(a.horaire_id).not.toBe(b.horaire_id)
            for (const autre of affs) {
              if (
                autre.horaire_id !== b.horaire_id ||
                autre.jour !== b.jour ||
                autre.salarie_id === DELTA.id
              )
                continue
              expect(r.lien.has(autre.id)).toBe(true)
              expect(r.demande.has(autre.id)).toBe(false)
            }
          }
          // Sans code voisin posé, rien n'est rattaché par cycle.
          if (
            affs.every((a) =>
              besoins.every(
                (b) =>
                  a.horaire_id === b.horaire_id ||
                  !remplacantsDe(contexte(donnees([], [])), b).some(
                    (h) => h.id === a.horaire_id,
                  ),
              ),
            )
          )
            expect(r.demande.size).toBe(0)
        },
      ),
      { numRuns: 300 },
    )
  })

  it('un horaire libre : le même moment pour les nuits et pour l’équité (2026-11-05)', () => {
    const ctx = contexte(donnees([], []))
    const libre = (debut: string, fin: string) =>
      equiteDe(ctx, { poste_id: ACCUEIL, horaire_id: null, debut, fin })
    // 21:30-07:00 : une nuit, pas un soir de l'équité.
    expect(libre('21:30', '07:00')).toMatchObject({
      moment: 'nuit',
      soir: false,
    })
    // 06:00-21:00 : il ne finit pas APRÈS 21 h et commence avant 8 h, un
    // matin (moments en dur du 2026-11-11, `momentFixe`).
    expect(libre('06:00', '21:00')).toMatchObject({
      moment: 'matin',
      soir: false,
    })
  })

  it('Martin V3-I : recompte par cycle = oracle à la main (middle jamais, soutien compté)', () => {
    // Oracle (révisé le 2026-11-01, D5 du plan planning-accueil, et le
    // 2026-11-05) : matin / soir = famille du code sur l'Accueil (coché
    // présence) ; middle : nulle part (un coup de main) ; horaire libre : ses heures (momentPropose) ; code sans
    // famille : jamais ; soutien : compté. Une personne par jour au plus.
    type Choix = { h: Horaire | null; debut: string; fin: string } | null
    const choix: Choix[] = [
      null,
      { h: M3, debut: M3.debut, fin: M3.fin },
      { h: M6, debut: M6.debut, fin: M6.fin },
      { h: S4, debut: S4.debut, fin: S4.fin },
      { h: MI, debut: MI.debut, fin: MI.fin },
      { h: MI2, debut: MI2.debut, fin: MI2.fin },
      { h: D, debut: D.debut, fin: D.fin },
      { h: null, debut: '07:00', fin: '12:00' },
      { h: null, debut: '12:30', fin: '20:00' },
      { h: null, debut: '12:15', fin: '19:00' },
    ]
    const oracle = (c: NonNullable<Choix>): Array<'matin' | 'soir'> => {
      if (c.h) {
        if (c.h.periode === 'middle') return []
        return c.h.periode === 'matin' || c.h.periode === 'soir'
          ? [c.h.periode]
          : []
      }
      // Horaire libre (2026-11-05) : ses heures, comme un horaire.
      const libre = momentPropose({ debut: c.debut, fin: c.fin, pause: 0 })
      return libre === 'matin' || libre === 'soir' ? [libre] : []
    }
    const gens = [ALPHA, BRAVO, CHARLIE, DELTA]
    const consignes: Consigne[] = []
    let n = 1
    for (let j = 0; j < 3; j++)
      for (const periode of ['matin', 'soir'] as const)
        consignes.push({ id: n++, jour: j, periode, minimum: 0, maximum: null })
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: choix.length - 1 }), {
          minLength: gens.length * 3,
          maxLength: gens.length * 3,
        }),
        (tirage) => {
          const affs: Affectation[] = []
          const attendu = new Map<string, number>()
          tirage.forEach((k, i) => {
            const c = choix[k]
            if (!c) return
            const x = gens[i % gens.length]
            const jour = Math.floor(i / gens.length)
            affs.push(shift(x, c.h, jour, { debut: c.debut, fin: c.fin }))
            for (const p of oracle(c)) {
              const cleP = `${jour}|${p}`
              attendu.set(cleP, (attendu.get(cleP) ?? 0) + 1)
            }
          })
          const d = accueilAvec(donnees([], affs, gens, consignes))
          const g = preparerGeneration(d, { aujourdhui: AUJOURDHUI })
          const recompte = presenceParCycle(g.probleme, [])
          const sem = analyser(d)
          for (const c of consignes) {
            const v = attendu.get(`${c.jour}|${c.periode}`) ?? 0
            expect(
              recompte.find((x) => x.jour === c.jour && x.periode === c.periode)
                ?.compte,
            ).toBe(v)
            expect(
              sem.presence.find(
                (x) => x.jour === c.jour && x.periode === c.periode,
              )?.compte,
            ).toBe(v)
          }
        },
      ),
      { numRuns: 300 },
    )
  })

  it('version étoile : place tenue sans « au lieu de », trous sur ses vraies heures', () => {
    // Remplace le cas Martin V3-I de la journée courte (raccourci retiré le
    // 2026-11-02). Un soir de 8 h (15:00–23:30, pause 30) et sa version
    // étoile de 7 h qui EXISTE (15:30–23:00) : posée sur la place du soir,
    // elle la tient, sans coût ni « au lieu de » ; avec un M3 de 07:00 à
    // 15:00, il n'y a personne de 15:00 à 15:30 ni de 23:00 à 23:30.
    const SL = { ...code(20, 'SL', '15:00', '23:30', 'soir'), pause: 30 }
    const SE = { ...code(21, 'SE', '15:30', '23:00', 'soir'), pause: 0 }
    const d = donnees([besoin(100, M3), besoin(101, SL)], [])
    d.referentiel.horaires = [...HORAIRES, SL, SE]
    d.referentiel.postes = POSTES.map((x) =>
      x.id === ACCUEIL
        ? { ...x, horaires_autorises: [...x.horaires_autorises, 20, 21] }
        : x,
    )
    const ctx = contexte(d)
    expect(remplacantsDe(ctx, besoin(101, SL)).map((h) => h.id)).not.toContain(
      21,
    )
    const g = preparerGeneration(d, { aujourdhui: AUJOURDHUI })
    const etoile = g.probleme.creneaux.find(
      (c) => c.id === idRemplacant(101, 21),
    )
    expect(etoile).toMatchObject({ place: 'b101', etoile: true })
    const affs: AffectationSolveur[] = [
      { salarieId: String(ALPHA.id), creneauId: 'b100' },
      { salarieId: String(BRAVO.id), creneauId: idRemplacant(101, 21) },
    ]
    const ecrit = g.traduire({ affectations: affs } as never)
    const bravo = ecrit.find((n) => n.salarie_id === BRAVO.id)
    expect(bravo).toMatchObject({
      horaire_id: 21,
      debut: '15:30',
      fin: '23:00',
    })
    expect(bravo?.code_demande).toBeUndefined()
    const vus = trous(g.probleme, affs, new Set([String(ACCUEIL)])).map((t) => [
      heureMurale(LUNDI, t.debut),
      heureMurale(LUNDI, t.fin),
    ])
    expect(vus).toEqual([
      ['15:00', '15:30'],
      ['23:00', '23:30'],
    ])
    // Posée à la main, la version étoile tient la place sans « au lieu de ».
    const a = shift(BRAVO, SE)
    const sem = analyser({
      ...d,
      referentiel: { ...d.referentiel, besoins: [besoin(101, SL)] },
      affectations: [a],
    })
    expect(shiftOut(sem, a.id)).toMatchObject({
      besoin_id: 101,
      code_demande: null,
    })
    expect(sem.a_pourvoir).toEqual([])
  })
})

describe('Martin V3-I : heure murale, propriété', () => {
  // Oracle indépendant : la règle UE écrite ici (le dimanche du changement
  // est le dernier de mars ou d'octobre, donc le 25 au plus tôt). Hors de
  // l'heure qui n'existe pas (dernier dimanche de mars, 02:00 à 02:59),
  // revenir à l'heure d'horloge rend l'heure de départ.
  const hhmm = (m: number) => {
    const j = ((m % MINUTES_PAR_JOUR) + MINUTES_PAR_JOUR) % MINUTES_PAR_JOUR
    return `${String(Math.floor(j / 60)).padStart(2, '0')}:${String(j % 60).padStart(2, '0')}`
  }
  const lundiArb = fc.oneof(
    fc
      .integer({ min: 0, max: 400 })
      .map((n) => ajouterJours('2024-01-01', 7 * n)),
    fc.constantFrom('2026-03-23', '2026-10-19', '2027-03-22', '2027-10-25'),
  )
  it('heureMurale ∘ minuteReelle = identité hors heure qui n’existe pas', () => {
    fc.assert(
      fc.property(
        lundiArb,
        fc.integer({ min: 0, max: 7 * MINUTES_PAR_JOUR + 8 * 60 }),
        (lundi, m) => {
          const jour = Math.floor(m / MINUTES_PAR_JOUR)
          const date = ajouterJours(lundi, jour)
          const [, mois, j] = date.split('-').map(Number)
          const dimanche = new Date(`${date}T12:00:00Z`).getUTCDay() === 0
          const reste = m % MINUTES_PAR_JOUR
          const inexistante =
            dimanche && mois === 3 && j >= 25 && reste >= 120 && reste < 180
          fc.pre(!inexistante)
          expect(heureMurale(lundi, minuteReelle(lundi, m))).toBe(hhmm(m))
        },
      ),
      { numRuns: 1000 },
    )
  })

  it('l’heure d’hiver dure 25 h réelles : deux minutes réelles pour 02:30', () => {
    // Semaine du 19 octobre 2026 : dimanche 25, 03:00 CEST → 02:00 CET.
    const lundi = '2026-10-19'
    const premiere = minuteReelle(lundi, 6 * MINUTES_PAR_JOUR + 2 * 60 + 30)
    expect(heureMurale(lundi, premiere)).toBe('02:30')
    expect(heureMurale(lundi, premiere + 60)).toBe('02:30')
    expect(heureMurale(lundi, premiere + 120)).toBe('03:30')
    // Fin de semaine : la semaine compte 7 × 24 h + 1 h réelles.
    expect(minuteReelle(lundi, 7 * MINUTES_PAR_JOUR)).toBe(
      7 * MINUTES_PAR_JOUR + 60,
    )
  })

  it('l’heure d’été dure 23 h réelles : 01:59 puis 03:00', () => {
    const lundi = '2026-03-23'
    const avant = minuteReelle(lundi, 6 * MINUTES_PAR_JOUR + 60 + 59)
    expect(heureMurale(lundi, avant)).toBe('01:59')
    expect(heureMurale(lundi, avant + 1)).toBe('03:00')
    expect(minuteReelle(lundi, 7 * MINUTES_PAR_JOUR)).toBe(
      7 * MINUTES_PAR_JOUR - 60,
    )
  })
})

describe('Martin V3-I : remplaçants, propriété', () => {
  // Oracle écrit à la main : un remplaçant est un AUTRE code permis sur le
  // poste (liste vide = tous), de la MÊME famille non nulle que le code du
  // besoin ; rien pour un horaire libre ni un code sans famille ; trié par id.
  const familles: Horaire['periode'][] = [
    'matin',
    'soir',
    'nuit',
    'middle',
    null,
  ]
  // `long` : 8 h de travail, sinon 6 h (court, moins de 7 h).
  const codeArb = fc.record({
    periode: fc.constantFrom(...familles),
    h: fc.integer({ min: 0, max: 23 }),
    long: fc.boolean(),
  })
  it('remplacantsDe = autres codes permis du poste, même famille', () => {
    fc.assert(
      fc.property(
        fc.array(codeArb, { minLength: 1, maxLength: 8 }),
        fc.array(fc.boolean(), { minLength: 8, maxLength: 8 }),
        fc.nat(),
        fc.boolean(),
        (specs, permis, pick, libre) => {
          const horaires: Horaire[] = specs.map((s, i) => ({
            id: 50 - i * 3, // ids non triés à l'entrée
            code: `C${i}`,
            nom: `C${i}`,
            debut: `${String(s.h).padStart(2, '0')}:00`,
            fin: `${String((s.h + (s.long ? 8 : 6)) % 24).padStart(2, '0')}:00`,
            couleur: '#888888',
            pause: 0,
            periode: s.periode,
          }))
          const autorises = horaires
            .filter((_, i) => permis[i])
            .map((h) => h.id)
          const poste: Poste = {
            id: 1,
            nom: 'P',
            jour_max_minutes: 720,
            couleur: '#000000',
            horaires_autorises: autorises,
            zone_id: 1,
          }
          const ctx = {
            horaires: new Map(horaires.map((h) => [h.id, h])),
            postes: new Map([[1, poste]]),
          }
          const h = horaires[pick % horaires.length]
          const r = remplacantsDe(ctx, {
            poste_id: 1,
            horaire_id: libre ? null : h.id,
          }).map((x) => x.id)
          const attendu =
            libre || h.periode === null
              ? []
              : horaires
                  .filter(
                    (c) =>
                      c.id !== h.id &&
                      c.periode === h.periode &&
                      // Un court ne remplace qu'un court (2026-10-31).
                      specs[horaires.indexOf(c)].long ===
                        specs[horaires.indexOf(h)].long &&
                      (autorises.length === 0 || autorises.includes(c.id)),
                  )
                  .map((c) => c.id)
                  .sort((a, b) => a - b)
          expect(r).toEqual(attendu)
        },
      ),
      { numRuns: 500 },
    )
  })
})

describe('reposAProposer (2026-11-03)', () => {
  const b = (kw: Record<string, unknown>) =>
    ({
      salarie_id: 1,
      repos_deduits: [],
      absences: {},
      hors_contrat: [],
      repos_fixes: [],
      ...kw,
    }) as never
  it('pose les repos déduits des jours vides à venir, en proposition', () => {
    const r = reposAProposer(
      {
        affectations: [{ salarie_id: 1, jour: 4 }] as never,
        bilan: [
          b({
            repos_deduits: [0, 2, 4, 5, 6],
            absences: { 5: 3 },
            hors_contrat: [6],
          }),
        ],
      },
      1,
      12,
    )
    // 0 : passé ; 4 : un shift ; 5 : une absence ; 6 : hors contrat.
    expect(r).toEqual([{ salarie_id: 1, jour: 2, motif_id: 12 }])
  })
  it('refusé : un repos de la semaine type (déjà officiel)', () => {
    expect(
      reposAProposer(
        {
          affectations: [],
          bilan: [b({ repos_deduits: [3], repos_fixes: [3] })],
        },
        0,
        12,
      ),
    ).toEqual([])
  })
})
