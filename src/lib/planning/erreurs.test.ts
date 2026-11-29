import { describe, expect, it } from 'vitest'

import {
  jourFige,
  messageErreur,
  MSG_JOUR_PASSE,
  partielle,
} from '#/lib/planning/erreurs.ts'

describe('doublon refusé par la base (23505)', () => {
  // Oracle : le nom de la contrainte, tel que Postgres l'écrit dans le
  // message, dit quelle règle est refusée (audit RH du 2026-11-01).
  const doublon = (message: string) => ({ code: '23505', message })
  it('un horaire aux mêmes heures', () => {
    expect(
      messageErreur(
        doublon(
          'duplicate key value violates unique constraint "planning_horaires_heures_unique"',
        ),
        'Enregistrement impossible',
      ),
    ).toBe(
      'Enregistrement impossible : un horaire aux mêmes heures existe déjà.',
    )
  })
  it('un second shift le même jour', () => {
    expect(
      messageErreur(
        doublon(
          'duplicate key value violates unique constraint "planning_affectations_un_par_jour"',
        ),
        'Enregistrement impossible',
      ),
    ).toBe(
      'Enregistrement impossible : cette personne a déjà un shift ce jour-là, un seul par jour.',
    )
  })
  it('un autre doublon ne parle pas d’une personne', () => {
    expect(
      messageErreur(
        doublon('unique constraint "autre"'),
        'Enregistrement impossible',
      ),
    ).toBe('Enregistrement impossible : cet élément existe déjà.')
  })
})

describe('messages figés du Planning', () => {
  it('refus de droits : phrase du Planning', () => {
    expect(messageErreur({ code: '42501' }, 'Retrait refusé')).toBe(
      'Retrait refusé : vos droits sur la page Planning ne le permettent pas.',
    )
  })
  it('codes propres PL400 / PL409 / PL423 : message de la base montré tel quel', () => {
    for (const code of ['PL400', 'PL409', 'PL423']) {
      expect(
        messageErreur({ code, message: 'Semaine verrouillée.' }, 'Action'),
      ).toBe('Semaine verrouillée.')
    }
    // Sans message : retombe sur la famille générique (code non 23/22).
    expect(messageErreur({ code: 'PL400', message: '' }, 'Action')).toBe(
      'Action. Réessayez dans un instant.',
    )
  })
  it('doublon sans texte : le message « un seul par jour »', () => {
    expect(messageErreur({ code: '23505' }, 'Enregistrement impossible')).toBe(
      'Enregistrement impossible : cette personne a déjà un shift ce jour-là, un seul par jour.',
    )
  })
  it('doublon sur un nom : message dédié', () => {
    expect(
      messageErreur(
        { code: '23505', message: 'violates unique constraint "x_nom_unique"' },
        'Renommage impossible',
      ),
    ).toBe(
      "Renommage impossible : un autre élément porte déjà ce nom. Pour échanger deux noms, donnez d'abord un autre nom à l'un d'eux.",
    )
  })
  it('famille 22 et autre code : phrases génériques', () => {
    expect(messageErreur({ code: '22001' }, 'Action')).toBe(
      'Action : la base a refusé ces données.',
    )
    expect(messageErreur({ code: 'P0001' }, 'Action')).toBe(
      'Action. Réessayez dans un instant.',
    )
  })
  it('écriture partielle : suffixe ajouté après le message', () => {
    const err = partielle({ code: 'P0001' })
    expect(messageErreur(err, 'Enregistrement impossible')).toBe(
      'Enregistrement impossible. Réessayez dans un instant. Une partie a pu être enregistrée : votre saisie est gardée, vérifiez puis enregistrez à nouveau.',
    )
  })
  it('erreur du navigateur : son message, sans détail de la base', () => {
    expect(messageErreur(new TypeError('Failed to fetch'), 'Chargement')).toBe(
      'Chargement : Failed to fetch',
    )
  })
})

describe('jour passé figé (décision du 2026-11-18)', () => {
  // Oracle : la règle de la base (private.planning_garde_passe) recopiée à la
  // main : un jour avant aujourd'hui est figé, sauf pour la gestion.
  it("un jour passé est figé pour l'écriture", () => {
    expect(jourFige('2026-11-17', '2026-11-18', false)).toBe(true)
  })
  it("aujourd'hui et les jours suivants restent ouverts", () => {
    expect(jourFige('2026-11-18', '2026-11-18', false)).toBe(false)
    expect(jourFige('2026-11-19', '2026-11-18', false)).toBe(false)
  })
  it('la gestion corrige un jour passé', () => {
    expect(jourFige('2026-11-17', '2026-11-18', true)).toBe(false)
  })
  it('le message est celui de la base, sans tiret cadratin', () => {
    expect(MSG_JOUR_PASSE).toContain('On ne touche pas au passé')
    expect(MSG_JOUR_PASSE).not.toMatch(/[—«»]/)
  })
})
