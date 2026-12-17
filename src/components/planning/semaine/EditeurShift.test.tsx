// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'

import { TooltipProvider } from '#/components/ui/tooltip.tsx'
import { analyser } from '#/lib/planning/semaine.ts'
import { hotelDemo } from '#/lib/planning/test/hotelDemo.ts'
import { horaireTest } from '#/lib/planning/test/codesTest.ts'
import {
  DESARMEMENT_MS,
  EditeurShift,
  dateEnLettres,
} from '#/components/planning/semaine/EditeurShift.tsx'
import type { Edition } from '#/components/planning/semaine/EditeurShift.tsx'
import type { SourceCase } from '#/components/planning/codesCase.ts'
import type { JourType, Referentiel, Salarie } from '#/lib/planning/types.ts'

/*
 * Éditeur d'un shift, seul. Oracles : la suppression en deux temps se
 * désarme au bout de 4 s sans confirmation ; la vue mois y lit la date en
 * toutes lettres, la vue semaine le jour de la semaine.
 */

const LUNDI = '2026-11-02'
const { referentiel, absences } = hotelDemo(LUNDI)
const SHIFT = analyser({
  lundi: LUNDI,
  referentiel,
  absences,
  affectations: [
    {
      id: 7,
      lundi: LUNDI,
      salarie_id: 3,
      poste_id: 2,
      jour: 2,
      horaire_id: 1,
      debut: '07:00',
      fin: '15:45',
      epinglee: true,
      pause: 45,
    },
  ],
  avant: [],
  apres: [],
}).affectations[0]

function rendre(enLettres = false) {
  const onSupprimer = vi.fn()
  render(
    <TooltipProvider>
      <EditeurShift
        edition={{ mode: 'modification', shift: SHIFT }}
        lundi={LUNDI}
        referentiel={referentiel}
        absence={null}
        source={{ semaine: null }}
        dateEnLettres={enLettres}
        onFermer={vi.fn()}
        onCreer={vi.fn()}
        onModifier={vi.fn()}
        onSupprimer={onSupprimer}
        onPoserAbsence={vi.fn()}
        onRetirerAbsence={vi.fn()}
      />
    </TooltipProvider>,
  )
  return { onSupprimer }
}

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {}
  Element.prototype.hasPointerCapture = () => false
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('EditeurShift', () => {
  it('« Non attribué » vide la case', () => {
    const { onSupprimer } = rendre()
    fireEvent.click(screen.getByRole('button', { name: /Non attribué/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Vider la case' }))
    expect(onSupprimer).toHaveBeenCalledWith(7)
  })

  it('« Non attribué » retire une absence posée, pas celle de la semaine type', () => {
    const rendreAbsence = (fixe: boolean) => {
      const onRetirerAbsence = vi.fn()
      render(
        <TooltipProvider>
          <EditeurShift
            edition={{ mode: 'creation', salarie_id: 3, jour: 2 }}
            lundi={LUNDI}
            referentiel={referentiel}
            absence={{ motif_id: referentiel.motifs[0].id, fixe }}
            source={{ semaine: null }}
            onFermer={vi.fn()}
            onCreer={vi.fn()}
            onModifier={vi.fn()}
            onSupprimer={vi.fn()}
            onPoserAbsence={vi.fn()}
            onRetirerAbsence={onRetirerAbsence}
          />
        </TooltipProvider>,
      )
      return onRetirerAbsence
    }
    const retirer = rendreAbsence(false)
    fireEvent.click(screen.getByRole('button', { name: /Non attribué/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Vider la case' }))
    expect(retirer).toHaveBeenCalledWith(3, 2)
    cleanup()
    rendreAbsence(true)
    expect(screen.queryByRole('button', { name: /Non attribué/ })).toBeNull()
  })

  it('jour d’école : « Ou l’école » n’est pas reproposé', () => {
    const ecole = referentiel.motifs.find((m) => m.nature === 'ecole')!
    const rendreJour = (motif: number) =>
      render(
        <TooltipProvider>
          <EditeurShift
            edition={{ mode: 'creation', salarie_id: 3, jour: 2 }}
            lundi={LUNDI}
            referentiel={referentiel}
            absence={{ motif_id: motif, fixe: false }}
            source={{ semaine: null }}
            onFermer={vi.fn()}
            onCreer={vi.fn()}
            onModifier={vi.fn()}
            onSupprimer={vi.fn()}
            onPoserAbsence={vi.fn()}
            onRetirerAbsence={vi.fn()}
          />
        </TooltipProvider>,
      )
    rendreJour(ecole.id)
    expect(screen.getByText("Jour d'école")).toBeTruthy()
    expect(screen.queryByText("Ou l'école")).toBeNull()
    cleanup()
    const autre = referentiel.motifs.find((m) => m.nature !== 'ecole')!
    rendreJour(autre.id)
    expect(screen.getByText("Ou l'école")).toBeTruthy()
  })

  it('jour de repos : le titre et une ligne le disent', () => {
    const rendreRepos = (repos: { fixe: boolean } | null) =>
      render(
        <TooltipProvider>
          <EditeurShift
            edition={{ mode: 'creation', salarie_id: 3, jour: 2 }}
            lundi={LUNDI}
            referentiel={referentiel}
            absence={null}
            repos={repos}
            source={{ semaine: null }}
            onFermer={vi.fn()}
            onCreer={vi.fn()}
            onModifier={vi.fn()}
            onSupprimer={vi.fn()}
            onPoserAbsence={vi.fn()}
            onRetirerAbsence={vi.fn()}
          />
        </TooltipProvider>,
      )
    rendreRepos({ fixe: false })
    expect(screen.getByText('Jour de repos')).toBeTruthy()
    expect(screen.getByText('un shift posé ici remplace ce repos')).toBeTruthy()
    cleanup()
    rendreRepos({ fixe: true })
    expect(
      screen.getByText('vient de la semaine type : à changer dans sa fiche'),
    ).toBeTruthy()
    cleanup()
    rendreRepos(null)
    expect(screen.getByText('Planifier le jour')).toBeTruthy()
    expect(screen.queryByText('Jour de repos')).toBeNull()
  })

  it('seulement les postes que la personne tient', () => {
    rendre()
    const tenus = referentiel.salaries
      .find((x) => x.id === 3)!
      .competences.map((c) => c.poste_id)
    // Horaires : une seule liste, chaque horaire une fois, sans choisir de poste.
    expect(screen.queryByRole('group', { name: 'Poste' })).toBeNull()
    expect(
      screen.getAllByRole('button', { name: /^07:00–15:45/ }),
    ).toHaveLength(1)
    // Horaire spécifique : le choix du poste revient, mêmes postes, DANS
    // l'encart, avec les heures (2026-11-03 : « au même endroit »).
    fireEvent.click(screen.getByRole('button', { name: /Horaire spécifique/ }))
    const encart = screen.getByRole('group', { name: 'Horaire spécifique' })
    expect(within(encart).getByRole('group', { name: 'Poste' })).toBeTruthy()
    expect(within(encart).getByLabelText('Début')).toBeTruthy()
    expect(within(encart).getByLabelText('Fin')).toBeTruthy()
    expect(screen.queryByText('non tenu')).toBeNull()
    for (const p of referentiel.postes) {
      const bouton = screen.queryByRole('button', {
        name: new RegExp(`^${p.nom}`),
      })
      expect(!!bouton).toBe(tenus.includes(p.id) || p.id === SHIFT.poste_id)
    }
  })

  it('la suppression en deux temps se désarme après 4 s', () => {
    vi.useFakeTimers()
    const { onSupprimer } = rendre()
    fireEvent.click(screen.getByRole('button', { name: 'Supprimer' }))
    expect(
      screen.getByRole('button', { name: 'Confirmer la suppression' }),
    ).toBeTruthy()
    act(() => vi.advanceTimersByTime(DESARMEMENT_MS - 100))
    expect(
      screen.getByRole('button', { name: 'Confirmer la suppression' }),
    ).toBeTruthy()
    act(() => vi.advanceTimersByTime(200))
    expect(
      screen.queryByRole('button', { name: 'Confirmer la suppression' }),
    ).toBeNull()
    expect(onSupprimer).not.toHaveBeenCalled()
    // Réarmée, elle supprime.
    fireEvent.click(screen.getByRole('button', { name: 'Supprimer' }))
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirmer la suppression' }),
    )
    expect(onSupprimer).toHaveBeenCalledWith(7)
  })

  it('date en toutes lettres (vue mois) ou jour de la semaine (vue semaine)', () => {
    rendre(true)
    expect(screen.getByText(/mercredi 4 novembre 2026/)).toBeTruthy()
    cleanup()
    rendre(false)
    expect(screen.queryByText(/novembre/)).toBeNull()
    expect(screen.getByText(/· Mercredi/)).toBeTruthy()
    expect(dateEnLettres('2026-11-18')).toBe('mercredi 18 novembre 2026')
  })
})

// ------------------------------------- règle des codes dans l'éditeur

/** Le même hôtel, la personne 3 retouchée. */
function referentielAvec(champs: Partial<Salarie>): Referentiel {
  return {
    ...referentiel,
    salaries: referentiel.salaries.map((s) =>
      s.id === 3 ? { ...s, ...champs } : s,
    ),
  }
}
// Jour fermé (2026-12-17) : une absence fixe ; un repos fixe se travaille
// désormais à la main, avec son alerte.
const absenceLe = (jour: number): JourType[] =>
  Array.from({ length: 7 }, (_, j) =>
    j === jour ? { mode: 'absence' } : { mode: 'auto' },
  )
const idCode = (code: string) => horaireTest(referentiel.horaires, code).id

function rendreAvec(
  ref: Referentiel,
  edition: Edition,
  source: SourceCase = { semaine: null },
): {
  onCreer: ReturnType<typeof vi.fn>
  onModifier: ReturnType<typeof vi.fn>
} {
  const onCreer = vi.fn()
  const onModifier = vi.fn()
  render(
    <TooltipProvider>
      <EditeurShift
        edition={edition}
        lundi={LUNDI}
        referentiel={ref}
        absence={null}
        source={source}
        onFermer={vi.fn()}
        onCreer={onCreer}
        onModifier={onModifier}
        onSupprimer={vi.fn()}
        onPoserAbsence={vi.fn()}
        onRetirerAbsence={vi.fn()}
      />
    </TooltipProvider>,
  )
  return { onCreer, onModifier }
}

const libreBouton = () =>
  screen.getByRole('button', { name: /Horaire spécifique/ })
const presse = () =>
  screen.queryAllByRole('button', { pressed: true }).map((x) => x.textContent)
const principal = (nom: string) =>
  screen.getByRole<HTMLButtonElement>('button', { name: nom })

function choisirJour(nom: string) {
  const declencheur = screen.getByRole('combobox', { name: 'Jour' })
  fireEvent.pointerDown(declencheur, {
    button: 0,
    ctrlKey: false,
    pointerType: 'mouse',
  })
  fireEvent.click(screen.getByRole('option', { name: nom }))
}

describe('EditeurShift : règle des codes', () => {
  it('jour fermé : rien de choisi, horaire spécifique grisé avec la raison', () => {
    const { onCreer } = rendreAvec(
      referentielAvec({ semaine_type: absenceLe(4) }),
      { mode: 'creation', salarie_id: 3, jour: 4 },
    )
    expect(
      screen.getAllByText(
        'Absence fixée par sa semaine type : à changer dans sa fiche',
      ).length,
    ).toBeGreaterThan(0)
    expect(libreBouton().hasAttribute('disabled')).toBe(true)
    expect(presse().filter((t) => /Horaire spécifique/.test(t))).toEqual([])
    expect(principal('Ajouter le shift').disabled).toBe(true)
    fireEvent.click(libreBouton())
    fireEvent.click(principal('Ajouter le shift'))
    expect(onCreer).not.toHaveBeenCalled()
  })

  it('aucun code commun : horaire spécifique possible, jamais choisi d’office', () => {
    const { onCreer } = rendreAvec(
      // Fiche réduite à la nuit, poste Réception : rien en commun.
      referentielAvec({ shifts_autorises: [idCode('N')] }),
      { mode: 'creation', salarie_id: 3, jour: 2 },
    )
    expect(
      screen.getByText('Aucun horaire commun entre sa fiche et ses postes'),
    ).toBeTruthy()
    expect(libreBouton().hasAttribute('disabled')).toBe(false)
    expect(libreBouton().getAttribute('aria-pressed')).toBe('false')
    expect(principal('Ajouter le shift').disabled).toBe(true)
    fireEvent.click(libreBouton())
    expect(principal('Ajouter le shift').disabled).toBe(false)
    fireEvent.click(principal('Ajouter le shift'))
    expect(onCreer).toHaveBeenCalledWith(
      expect.objectContaining({ horaire_id: null, jour: 2 }),
    )
  })

  it('place à pourvoir : son poste et son code choisis d’office', () => {
    const pressees = () => presse().map((t) => t.trim())
    const posteChoisi = () =>
      within(screen.getByRole('group', { name: 'Poste de cet horaire' }))
        .getAllByRole('button', { pressed: true })
        .map((x) => x.textContent.trim())
    // Personne 3 : titulaire Réception (2) et Club (3), Réception d'office.
    rendreAvec(referentiel, { mode: 'creation', salarie_id: 3, jour: 2 })
    expect(pressees().some((t) => /^07:00–15:45/.test(t))).toBe(true)
    expect(posteChoisi()).toEqual(['Réception'])
    cleanup()
    const { onCreer } = rendreAvec(referentiel, {
      mode: 'creation',
      salarie_id: 3,
      jour: 2,
      poste_id: 3,
      horaire_id: idCode('AM'),
    })
    expect(pressees().filter((t) => /^15:00–23:45/.test(t))).toHaveLength(1)
    expect(posteChoisi()).toEqual(['Club'])
    fireEvent.click(principal('Ajouter le shift'))
    expect(onCreer).toHaveBeenCalledWith(
      expect.objectContaining({ poste_id: 3, horaire_id: idCode('AM') }),
    )
  })

  it('place à pourvoir : un code qui n’est pas permis n’est pas forcé', () => {
    const { onCreer } = rendreAvec(referentiel, {
      mode: 'creation',
      salarie_id: 3,
      jour: 2,
      poste_id: 3,
      horaire_id: idCode('N'),
    })
    expect(presse().some((t) => /^23:00–07:45/.test(t))).toBe(false)
    // Le premier horaire permis, sur le poste de la place.
    expect(presse().some((t) => /^07:00–15:45/.test(t.trim()))).toBe(true)
    fireEvent.click(principal('Ajouter le shift'))
    expect(onCreer).toHaveBeenCalledWith(
      expect.objectContaining({ poste_id: 3, horaire_id: idCode('M') }),
    )
  })

  it('place de l’accueil : un horaire de son moment (audit RH du 2026-11-01)', () => {
    // Oracle : la place du soir n'a pas d'horaire ; le volet propose un
    // horaire du soir permis, pas le premier matin de la liste.
    const avecMoments: Referentiel = {
      ...referentiel,
      horaires: referentiel.horaires.map((h) => ({
        ...h,
        periode:
          h.debut >= '21:00' || h.debut < '05:00'
            ? 'nuit'
            : h.debut >= '14:00'
              ? 'soir'
              : 'matin',
      })),
    }
    const periodeDe = (id: number) =>
      avecMoments.horaires.find((h) => h.id === id)?.periode
    const { onCreer } = rendreAvec(avecMoments, {
      mode: 'creation',
      salarie_id: 3,
      jour: 2,
      poste_id: 3,
      horaire_id: null,
      moment: 'soir',
    })
    fireEvent.click(principal('Ajouter le shift'))
    const id = (onCreer.mock.calls[0][0] as { horaire_id: number }).horaire_id
    expect(periodeDe(id)).toBe('soir')
    cleanup()
    // Refusé : sans moment, le premier horaire libre (un matin).
    const sans = rendreAvec(avecMoments, {
      mode: 'creation',
      salarie_id: 3,
      jour: 2,
      poste_id: 3,
      horaire_id: null,
    })
    fireEvent.click(principal('Ajouter le shift'))
    const id2 = (sans.onCreer.mock.calls[0][0] as { horaire_id: number })
      .horaire_id
    expect(periodeDe(id2)).toBe('matin')
  })

  it('changer de jour revalide le code ; revenir rend le code d’origine', () => {
    rendreAvec(referentielAvec({ semaine_type: absenceLe(4) }), {
      mode: 'modification',
      shift: SHIFT,
    })
    const matin = () =>
      screen
        .getByRole('button', { name: /^07:00–15:45/ })
        .getAttribute('aria-pressed')
    expect(matin()).toBe('true')
    choisirJour('Vendredi')
    // Vendredi en absence fixe : le Matin n'est plus proposé, rien n'est choisi.
    expect(screen.queryByRole('button', { name: /^07:00–15:45/ })).toBeNull()
    expect(
      presse().filter((t) => /^07:00–15:45|Horaire spécifique/.test(t)),
    ).toEqual([])
    expect(principal('Enregistrer').disabled).toBe(true)
    choisirJour('Mercredi')
    expect(matin()).toBe('true')
    expect(principal('Enregistrer').disabled).toBe(false)
  })

  it('code permis sur plusieurs postes : choix Réception | Club sous la liste', () => {
    const { onModifier } = rendreAvec(referentiel, {
      mode: 'modification',
      shift: SHIFT,
    })
    const choix = within(
      screen.getByRole('group', { name: 'Poste de cet horaire' }),
    )
    expect(
      choix.getAllByRole('button').map((x) => x.textContent.trim()),
    ).toEqual(['Réception', 'Club'])
    // Présélectionné sur le poste du shift.
    expect(
      choix
        .getByRole('button', { name: 'Réception' })
        .getAttribute('aria-pressed'),
    ).toBe('true')
    fireEvent.click(choix.getByRole('button', { name: 'Club' }))
    fireEvent.click(principal('Enregistrer'))
    expect(onModifier).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ poste_id: 3, horaire_id: idCode('M') }),
    )
  })

  it('code permis sur un seul poste : pas de choix de poste, poste non affiché', () => {
    // Fiche : Réception sans le Middle, Club avec. Le Middle va au Club.
    rendreAvec(
      {
        ...referentiel,
        postes: referentiel.postes.map((p) =>
          p.id === 2
            ? { ...p, horaires_autorises: [idCode('M'), idCode('AM')] }
            : p,
        ),
      },
      { mode: 'creation', salarie_id: 3, jour: 2 },
    )
    const middle = screen.getByRole('button', { name: /^09:00–17:45/ })
    expect(middle.textContent).not.toMatch(/Club|Réception/)
    expect(
      screen.getByRole('button', { name: /^07:00–15:45/ }).textContent,
    ).not.toMatch(/Club|Réception/)
    fireEvent.click(middle)
    expect(
      screen.queryByRole('group', { name: 'Poste de cet horaire' }),
    ).toBeNull()
  })

  it('coupure de 11 h : choisissable avec son alerte, jamais choisie d’office', () => {
    // Après-midi le mardi (fin 23:45) : le Matin du mercredi casse les 11 h.
    const semaine = analyser({
      lundi: LUNDI,
      referentiel,
      absences,
      affectations: [
        {
          id: 8,
          lundi: LUNDI,
          salarie_id: 3,
          poste_id: 2,
          jour: 1,
          horaire_id: idCode('AM'),
          debut: '15:00',
          fin: '23:45',
          epinglee: true,
          pause: 45,
        },
      ],
      avant: [],
      apres: [],
    })
    const { onCreer } = rendreAvec(
      referentiel,
      { mode: 'creation', salarie_id: 3, jour: 2 },
      { semaine },
    )
    const matin = screen.getByRole('button', { name: /^07:00–15:45/ })
    expect(matin.textContent).toContain('-11 h de repos')
    expect(matin.hasAttribute('disabled')).toBe(false)
    // Rien d'office qui casse la coupure : l'après-midi est proposé.
    expect(matin.getAttribute('aria-pressed')).toBe('false')
    expect(
      screen
        .getByRole('button', { name: /^15:00–23:45/ })
        .getAttribute('aria-pressed'),
    ).toBe('true')
    fireEvent.click(matin)
    fireEvent.click(principal('Ajouter le shift'))
    expect(onCreer).toHaveBeenCalledWith(
      expect.objectContaining({ poste_id: 2, horaire_id: idCode('M') }),
    )
  })
})

describe('EditeurShift : journée étoile (2026-11-02)', () => {
  // Personne 3 : 39 h, titulaire Réception et Club ; le shift est un Matin
  // (07:00–15:45) du mercredi. Sa version étoile : 07:00–14:45 (M7).
  const etoile = () =>
    screen.queryByText('Journée étoile', { selector: 'span' })
  const boutons = (heures: RegExp) =>
    screen.queryAllByRole('button', { name: heures })

  it("propose l'horaire de 7 h à part, pas répété dans la liste, posé tel quel", () => {
    const { onModifier } = rendreAvec(referentiel, {
      mode: 'modification',
      shift: SHIFT,
    })
    expect(etoile()).toBeTruthy()
    // Plus d'interrupteur qui retirait une heure.
    expect(screen.queryByRole('switch', { name: /étoile/i })).toBeNull()
    const sept = boutons(/^07:00–14:45/)
    expect(sept).toHaveLength(1)
    expect(sept[0].textContent).toContain('journée étoile · 7h00 de travail')
    fireEvent.click(sept[0])
    // Choisi : il passe dans la liste, et l'horaire de 8 h dans la rubrique.
    expect(boutons(/^07:00–14:45/)[0].getAttribute('aria-pressed')).toBe('true')
    const normale = boutons(/^07:00–15:45/)
    expect(normale).toHaveLength(1)
    expect(normale[0].textContent).toContain('journée normale')
    fireEvent.click(principal('Enregistrer'))
    expect(onModifier).toHaveBeenCalledWith(
      7,
      expect.objectContaining({
        poste_id: 2,
        horaire_id: idCode('M7'),
        debut: '07:00',
        fin: '14:45',
        pause: 45,
      }),
    )
    expect(onModifier.mock.calls[0][1]).not.toHaveProperty('court')
  })

  it('un horaire de 7 h choisi revient à sa journée normale', () => {
    const { onModifier } = rendreAvec(referentiel, {
      mode: 'modification',
      shift: { ...SHIFT, type_shift_id: idCode('M7'), fin: '14:45' },
    })
    const normale = boutons(/^07:00–15:45/)
    expect(normale).toHaveLength(1)
    expect(normale[0].textContent).toContain('journée normale')
    fireEvent.click(normale[0])
    fireEvent.click(principal('Enregistrer'))
    expect(onModifier).toHaveBeenCalledWith(
      7,
      expect.objectContaining({
        horaire_id: idCode('M'),
        debut: '07:00',
        fin: '15:45',
      }),
    )
  })

  it("jamais choisie d'office, et rien pour un contrat de 35 h", () => {
    rendreAvec(referentiel, { mode: 'creation', salarie_id: 3, jour: 2 })
    expect(boutons(/^07:00–15:45/)[0].getAttribute('aria-pressed')).toBe('true')
    expect(boutons(/^07:00–14:45/)[0].getAttribute('aria-pressed')).toBe(
      'false',
    )
    cleanup()
    rendreAvec(referentielAvec({ heures_hebdo: 35 }), {
      mode: 'modification',
      shift: SHIFT,
    })
    expect(etoile()).toBeNull()
    // L'horaire de 7 h reste un horaire comme un autre dans la liste.
    expect(boutons(/^07:00–14:45/)).toHaveLength(1)
  })

  it('rappelle la journée étoile déjà posée dans la semaine', () => {
    const semaine = analyser({
      lundi: LUNDI,
      referentiel,
      absences,
      affectations: [
        {
          id: 7,
          lundi: LUNDI,
          salarie_id: 3,
          poste_id: 2,
          jour: 2,
          horaire_id: idCode('M'),
          debut: '07:00',
          fin: '15:45',
          epinglee: true,
          pause: 45,
        },
        {
          id: 9,
          lundi: LUNDI,
          salarie_id: 3,
          poste_id: 2,
          jour: 4,
          horaire_id: idCode('M7'),
          debut: '07:00',
          fin: '14:45',
          epinglee: true,
          pause: 45,
        },
      ],
      avant: [],
      apres: [],
    })
    rendreAvec(referentiel, { mode: 'modification', shift: SHIFT }, { semaine })
    expect(
      screen.getByText('Déjà une journée étoile le vendredi.'),
    ).toBeTruthy()
  })
})
