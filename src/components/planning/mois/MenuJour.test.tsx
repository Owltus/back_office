// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'

import { analyser } from '#/lib/planning/semaine.ts'
import type { Referentiel } from '#/lib/planning/types.ts'
import { hotelDemo } from '#/lib/planning/test/hotelDemo.ts'
import { horaireTest } from '#/lib/planning/test/codesTest.ts'
import { MenuJour } from '#/components/planning/mois/MenuJour.tsx'

/*
 * Menu d'un jour (vue mois). Oracle : un shift dont le code n'est plus
 * permis (ici, repos fixé depuis par la semaine type) montre ce code sur
 * une ligne grisée « actuel », non cliquable, avec la raison.
 */

const LUNDI = '2026-11-02'
const { referentiel, absences } = hotelDemo(LUNDI)

function rendre(
  ref: Referentiel,
  place?: { posteId: number; horaireId?: number | null },
  salarieId = 3,
  posteShift = 2,
) {
  const semaine = analyser({
    lundi: LUNDI,
    referentiel: ref,
    absences,
    affectations: [
      {
        id: 7,
        lundi: LUNDI,
        salarie_id: 3,
        poste_id: posteShift,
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
  })
  const onHoraire = vi.fn()
  render(
    <MenuJour
      ouverture={{
        salarieId,
        date: '2026-11-04',
        x: 0,
        y: 0,
        ...place,
      }}
      titre="Essai"
      personne={ref.salaries.find((s) => s.id === salarieId)!}
      referentiel={ref}
      jour={2}
      source={{ semaine }}
      shift={place || salarieId !== 3 ? undefined : semaine.affectations[0]}
      ecrire
      onHoraire={onHoraire}
      onSemaine={vi.fn()}
      onFermer={vi.fn()}
    />,
  )
  return { onHoraire }
}

afterEach(cleanup)

describe('MenuJour : code actuel non permis', () => {
  it('ligne grisée « actuel » avec la raison', () => {
    rendre({
      ...referentiel,
      salaries: referentiel.salaries.map((s) =>
        s.id === 3
          ? {
              ...s,
              semaine_type: s.semaine_type.map((j, i) =>
                i === 2 ? { mode: 'repos' as const } : j,
              ),
            }
          : s,
      ),
    })
    const ligne = screen.getByRole('menuitem', {
      name: '07:00–15:45, actuel, Repos fixé par sa semaine type',
    })
    expect(ligne.getAttribute('aria-disabled')).toBe('true')
    expect(ligne.tagName).not.toBe('BUTTON')
    // La raison n'est pas répétée sur une seconde ligne (hors des autres
    // shifts, qui la disent chacun en alerte, 2026-11-18).
    // La raison n'est écrite que sur la ligne « actuel ».
    expect(screen.getAllByText(/Repos fixé par sa semaine type/)).toHaveLength(
      1,
    )
    // L'horaire actuel n'est pas proposé une seconde fois.
    expect(
      screen
        .getAllByRole('menuitem')
        .filter((e) => e.hasAttribute('data-inhabituel'))
        .some((e) => e.getAttribute('aria-label')!.startsWith('07:00–15:45')),
    ).toBe(false)
  })

  it('autres shifts : un repos fixe est dit, jamais bloqué', () => {
    const { onHoraire } = rendre({
      ...referentiel,
      salaries: referentiel.salaries.map((s) =>
        s.id === 3
          ? {
              ...s,
              semaine_type: s.semaine_type.map((j, i) =>
                i === 2 ? { mode: 'repos' as const } : j,
              ),
            }
          : s,
      ),
    })
    // Dans les colonnes des moments, en gris (2026-12-15 : plus de groupe
    // « Autres shifts » avec ses propres colonnes Matin et Soir).
    expect(screen.queryByText('Autres shifts')).toBeNull()
    const noms = screen
      .getAllByRole('group')
      .map((g) => g.getAttribute('aria-label'))
    expect(new Set(noms).size).toBe(noms.length)
    const lignes = screen
      .getAllByRole('menuitem')
      .filter((e) => e.hasAttribute('data-inhabituel'))
    expect(lignes.length).toBeGreaterThan(0)
    // Aucun texte sous l'horaire ni légende : les heures en orange, la
    // raison au survol et dans le nom de chaque ligne.
    expect(screen.queryByText(/En gris/)).toBeNull()
    for (const l of lignes) {
      expect(l.textContent).not.toContain('Repos fixé')
      expect(l.querySelector('[data-alerte]')).not.toBeNull()
      expect(l.getAttribute('title')).toContain(
        'Repos fixé par sa semaine type',
      )
      expect(l.getAttribute('aria-label')).toContain(
        'Repos fixé par sa semaine type',
      )
    }
    fireEvent.click(lignes[0])
    expect(onHoraire).toHaveBeenCalledTimes(1)
  })

  it('place à pourvoir : le code choisi est posé sur le poste de la place', () => {
    // Personne 3 : titulaire Réception (2, métier habituel) et Club (3).
    const { onHoraire } = rendre(referentiel, { posteId: 3 })
    fireEvent.click(screen.getByRole('menuitem', { name: '15:00–23:45, 8h00' }))
    expect(onHoraire).toHaveBeenCalledWith(
      expect.objectContaining({
        id: horaireTest(referentiel.horaires, 'AM').id,
      }),
      3,
    )
  })

  it('place à pourvoir : son code en tête, une seule fois, posé d’un clic', () => {
    const am = horaireTest(referentiel.horaires, 'AM')
    const { onHoraire } = rendre(referentiel, {
      posteId: 3,
      horaireId: am.id,
    })
    const groupe = screen.getByRole('group', { name: 'Place à pourvoir' })
    const items = screen.getAllByRole('menuitem')
    // Premier élément du menu : l'horaire de la place, focalisé à l'ouverture.
    expect(items[0].getAttribute('aria-label')).toBe('15:00–23:45, 8h00')
    expect(groupe.contains(items[0])).toBe(true)
    expect(
      screen.getAllByRole('menuitem', { name: /^15:00–23:45,/ }),
    ).toHaveLength(1)
    fireEvent.click(items[0])
    expect(onHoraire).toHaveBeenCalledWith(
      expect.objectContaining({
        id: horaireTest(referentiel.horaires, 'AM').id,
      }),
      3,
    )
  })

  it('sans place : pas de groupe « Place à pourvoir »', () => {
    rendre(referentiel, { posteId: 3 })
    expect(screen.queryByRole('group', { name: 'Place à pourvoir' })).toBeNull()
  })

  it('jour de repos : le menu le dit, sans le cacher', () => {
    const semaine = analyser({
      lundi: LUNDI,
      referentiel,
      absences,
      affectations: [],
      avant: [],
      apres: [],
    })
    const monter = (repos: { fixe: boolean } | null) =>
      render(
        <MenuJour
          ouverture={{ salarieId: 3, date: '2026-11-04', x: 0, y: 0 }}
          titre="Essai"
          personne={referentiel.salaries.find((s) => s.id === 3)!}
          referentiel={referentiel}
          jour={2}
          source={{ semaine }}
          repos={repos}
          ecrire
          onHoraire={vi.fn()}
          onSemaine={vi.fn()}
          onFermer={vi.fn()}
        />,
      )
    monter({ fixe: false })
    expect(screen.getByText(/un horaire choisi ici le remplace/)).toBeTruthy()
    cleanup()
    monter({ fixe: true })
    expect(screen.getByText(/vient de la semaine type/)).toBeTruthy()
    cleanup()
    monter(null)
    expect(screen.queryByText('Repos')).toBeNull()
  })

  it('code encore permis : pas de ligne « actuel »', () => {
    rendre(referentiel)
    expect(screen.queryByRole('menuitem', { name: /actuel/ })).toBeNull()
    expect(
      screen.getByRole('menuitem', { name: '07:00–15:45, 8h00' }),
    ).toBeTruthy()
  })
})

const etiquettes = () =>
  screen
    .getAllByRole('menuitem')
    .map((e) => e.getAttribute('aria-label') ?? '')
    .filter((n) => /^\d\d:\d\d–\d\d:\d\d, /.test(n))

describe('MenuJour : une seule liste, poste déduit (mode manuel)', () => {
  it('chaque code une seule fois, rangés par moment', () => {
    // Personne 3 : Réception et Club ont les mêmes horaires.
    rendre(referentiel)
    const heures = etiquettes().map((n) => n.split(',')[0])
    expect(heures.length).toBeGreaterThan(0)
    expect(new Set(heures).size).toBe(heures.length)
    expect(screen.queryByRole('group', { name: 'Réception' })).toBeNull()
  })

  it('poste du shift existant s’il permet le code, jamais affiché', () => {
    // Shift de la personne 3 sur le Club : ses codes y restent.
    const { onHoraire } = rendre(referentiel, undefined, 3, 3)
    expect(etiquettes()).toContain('15:00–23:45, 8h00')
    // Heures seulement : aucun nom de poste dans le menu.
    expect(
      screen
        .getAllByRole('menuitem')
        .every((m) => !/Club|Réception/.test(m.textContent ?? '')),
    ).toBe(true)
    fireEvent.click(screen.getByRole('menuitem', { name: '15:00–23:45, 8h00' }))
    expect(onHoraire).toHaveBeenCalledWith(
      expect.objectContaining({
        id: horaireTest(referentiel.horaires, 'AM').id,
      }),
      3,
    )
  })

  it('sans shift : le premier poste de la fiche, titulaire d’abord', () => {
    // Personne 2 : titulaire Réception, dépannage Club.
    const { onHoraire } = rendre(referentiel, undefined, 2)
    expect(etiquettes().every((n) => !n.includes('Club'))).toBe(true)
    fireEvent.click(screen.getByRole('menuitem', { name: '07:00–15:45, 8h00' }))
    expect(onHoraire).toHaveBeenCalledWith(
      expect.objectContaining({
        id: horaireTest(referentiel.horaires, 'M').id,
      }),
      2,
    )
  })
})

describe('MenuJour : un horaire se lit par ses heures (2026-10-31)', () => {
  it('pastille de couleur et heures, jamais de code ni de rouge', () => {
    // Oracle : décisions utilisateur du 2026-10-31 (plus de code, plus
    // d'« heures écrites en rouge »).
    rendre(referentiel)
    const ligne = screen.getByRole('menuitem', { name: '15:00–23:45, 8h00' })
    // Aucun badge de code : le texte de la ligne n'est que ses heures (la
    // durée est dans le nom accessible et au survol, 2026-12-15).
    expect(ligne.textContent).toBe('15:00–23:45')
    expect(ligne.getAttribute('title')).toBe('15:00–23:45 · 8h00')
    expect(within(ligne).getByText('15:00–23:45').style.color).toBe('')
  })
})

describe('MenuJour : repos et absences posés d’un clic', () => {
  // Oracle : demande utilisateur du 2026-10-31, « poser un repos normal,
  // comme celui de la semaine type » — le repos (nature « repos ») en tête
  // du menu, les absences en bas, l'école jamais (elle se pose dans la
  // fiche).
  const REPOS = {
    id: 99,
    code: 'R',
    nom: 'Repos',
    couleur: '#64748b',
    decompte: false,
    nature: 'repos' as const,
  }
  const ref = { ...referentiel, motifs: [...referentiel.motifs, REPOS] }
  function rendreAvecAbsences(actuel: number | null = null) {
    const semaine = analyser({
      lundi: LUNDI,
      referentiel: ref,
      absences,
      affectations: [],
      avant: [],
      apres: [],
    })
    const onPoser = vi.fn()
    render(
      <MenuJour
        ouverture={{ salarieId: 3, date: '2026-11-04', x: 0, y: 0 }}
        titre="Essai"
        personne={ref.salaries.find((s) => s.id === 3)!}
        referentiel={ref}
        jour={2}
        source={{ semaine }}
        ecrire
        onHoraire={vi.fn()}
        absences={{ actuel, onPoser }}
        onSemaine={vi.fn()}
        onFermer={vi.fn()}
      />,
    )
    return { onPoser }
  }

  it('le repos est en tête, avant les horaires ; les absences en bas', () => {
    rendreAvecAbsences()
    const groupes = screen
      .getAllByRole('group')
      .map((g) => g.getAttribute('aria-label'))
    // Le choix du poste d'abord (2026-12-15), puis le repos.
    expect(groupes.filter((g) => g !== 'Poste du shift')[0]).toBe('Repos')
    expect(groupes.at(-1)).toBe('Absences')
    expect(
      screen
        .getByRole('group', { name: 'Repos' })
        .querySelectorAll('[role=menuitem]'),
    ).toHaveLength(1)
    const bas = screen.getByRole('group', { name: 'Absences' }).textContent
    expect(bas).toContain('CP')
    expect(bas).toContain('RP')
    expect(bas).not.toContain('EC')
  })

  it('un clic pose le repos', () => {
    const { onPoser } = rendreAvecAbsences()
    fireEvent.click(screen.getByRole('menuitem', { name: 'R, Repos' }))
    expect(onPoser).toHaveBeenCalledWith(REPOS.id)
  })

  it('le repos déjà posé est coché et ne se repose pas', () => {
    const { onPoser } = rendreAvecAbsences(REPOS.id)
    fireEvent.click(screen.getByRole('menuitem', { name: 'R, Repos' }))
    expect(onPoser).not.toHaveBeenCalled()
  })

  it('sans absences fournies (jour figé) : aucun groupe de motifs', () => {
    rendre(referentiel)
    expect(screen.queryByRole('group', { name: 'Repos' })).toBeNull()
    expect(screen.queryByRole('group', { name: 'Absences' })).toBeNull()
  })
})

describe('MenuJour : journée étoile (2026-11-02)', () => {
  // Personne 3 : 39 h ; son shift du mercredi est un Matin (07:00–15:45).
  const m7 = () => horaireTest(referentiel.horaires, 'M7')

  it("l'horaire de 7 h à part, pas répété dans la liste, posé sur le poste du shift", () => {
    const { onHoraire } = rendre(referentiel, undefined, 3, 3)
    const groupe = screen.getByRole('group', { name: 'Journée étoile' })
    // Plus de bouton qui retirait une heure : des horaires qui existent.
    expect(
      within(groupe).queryByRole('menuitem', { name: /^Journée étoile$/ }),
    ).toBeNull()
    expect(
      screen.queryAllByRole('menuitem', { name: /^07:00–14:45/ }),
    ).toHaveLength(0)
    fireEvent.click(
      within(groupe).getByRole('menuitem', {
        name: 'Journée étoile, 07:00–14:45, 7h00',
      }),
    )
    expect(onHoraire).toHaveBeenCalledWith(
      expect.objectContaining({ id: m7().id }),
      3,
    )
  })

  it('un shift de 7 h propose la journée normale', () => {
    const ref = referentiel
    const semaine = analyser({
      lundi: LUNDI,
      referentiel: ref,
      absences,
      affectations: [
        {
          id: 7,
          lundi: LUNDI,
          salarie_id: 3,
          poste_id: 2,
          jour: 2,
          horaire_id: m7().id,
          debut: '07:00',
          fin: '14:45',
          epinglee: true,
          pause: 45,
        },
      ],
      avant: [],
      apres: [],
    })
    const onHoraire = vi.fn()
    render(
      <MenuJour
        ouverture={{ salarieId: 3, date: '2026-11-04', x: 0, y: 0 }}
        titre="Essai"
        personne={ref.salaries.find((s) => s.id === 3)!}
        referentiel={ref}
        jour={2}
        source={{ semaine }}
        shift={semaine.affectations[0]}
        ecrire
        onHoraire={onHoraire}
        onSemaine={vi.fn()}
        onFermer={vi.fn()}
      />,
    )
    const groupe = screen.getByRole('group', { name: 'Journée étoile' })
    fireEvent.click(
      within(groupe).getByRole('menuitem', {
        name: 'Journée normale, 07:00–15:45, 8h00',
      }),
    )
    expect(onHoraire).toHaveBeenCalledWith(
      expect.objectContaining({ id: horaireTest(ref.horaires, 'M').id }),
      2,
    )
  })

  it('rien pour un contrat de 35 h, ni sans shift', () => {
    rendre({
      ...referentiel,
      salaries: referentiel.salaries.map((s) =>
        s.id === 3 ? { ...s, heures_hebdo: 35 } : s,
      ),
    })
    expect(screen.queryByRole('group', { name: 'Journée étoile' })).toBeNull()
    expect(
      screen.getByRole('menuitem', { name: '07:00–14:45, 7h00' }),
    ).toBeTruthy()
    cleanup()
    rendre(referentiel, { posteId: 2 })
    expect(screen.queryByRole('group', { name: 'Journée étoile' })).toBeNull()
  })
})

describe('MenuJour en colonnes (demande utilisateur du 2026-12-15)', () => {
  const court = {
    ...referentiel.horaires[0],
    id: 999,
    nom: 'Court',
    debut: '17:00',
    fin: '21:00',
    pause: 0,
    extra: false,
    moment_force: false,
  }
  const avecCourt: Referentiel = {
    ...referentiel,
    horaires: [...referentiel.horaires, court],
  }
  const lignes = () =>
    screen
      .getAllByRole('menuitem')
      .map((e) => e.getAttribute('aria-label') ?? '')

  it('un horaire du tableau Extra n’est pas montré à un salarié', () => {
    rendre(avecCourt)
    expect(lignes().some((l) => l.startsWith('17:00–21:00'))).toBe(false)
    // Les autres horaires restent.
    expect(lignes().some((l) => l.startsWith('15:00–23:45'))).toBe(true)
  })

  it('il l’est à un contrat placé à la main (un extra)', () => {
    const type = avecCourt.salaries.find((s) => s.id === 3)!.type_contrat
    rendre({
      ...avecCourt,
      modelesContrat: [
        {
          ...(referentiel.modelesContrat ?? [])[0],
          type_contrat: type,
          journees_imposees: false,
          journee_etoile: false,
          placement_manuel: true,
          contrat_indicatif: true,
          ferie_rattrape: false,
          feries_jour_meme: false,
        },
      ],
    })
    expect(lignes().some((l) => l.startsWith('17:00–21:00'))).toBe(true)
  })

  it('le poste du shift se change d’un clic quand l’horaire est permis ailleurs', () => {
    const ref: Referentiel = {
      ...referentiel,
      salaries: referentiel.salaries.map((s) =>
        s.id === 3
          ? {
              ...s,
              competences: [
                { poste_id: 2, niveau: 'titulaire' },
                { poste_id: 3, niveau: 'titulaire' },
              ],
            }
          : s,
      ),
    }
    const { onHoraire } = rendre(ref)
    const groupe = screen.getByRole('group', { name: 'Poste du shift' })
    const choix = within(groupe).getAllByRole('menuitemradio')
    expect(choix.length).toBe(2)
    const actuel = choix.find((c) => c.getAttribute('aria-checked') === 'true')!
    const autre = choix.find((c) => c.getAttribute('aria-checked') === 'false')!
    expect(actuel.textContent).toBe(ref.postes.find((p) => p.id === 2)!.nom)
    fireEvent.click(autre)
    expect(onHoraire).toHaveBeenCalledWith(
      expect.objectContaining({ id: 1 }),
      3,
    )
    // Le menu reste ouvert, sur le poste choisi.
    expect(autre.getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('menu')).toBeTruthy()
  })

  it('les horaires montrés sont ceux du poste choisi', () => {
    // Le poste 3 ne permet que l'horaire 1 ; le poste 2 les permet tous.
    const ref: Referentiel = {
      ...referentiel,
      postes: referentiel.postes.map((p) =>
        p.id === 3 ? { ...p, horaires_autorises: [1] } : p,
      ),
      salaries: referentiel.salaries.map((s) =>
        s.id === 3
          ? {
              ...s,
              competences: [
                { poste_id: 2, niveau: 'titulaire' },
                { poste_id: 3, niveau: 'titulaire' },
              ],
            }
          : s,
      ),
    }
    rendre(ref)
    const habituels = () =>
      screen
        .getAllByRole('menuitem')
        .filter(
          (e) =>
            e.getAttribute('aria-label')?.startsWith('15:00–23:45') &&
            !e.hasAttribute('data-inhabituel'),
        )
    expect(habituels()).toHaveLength(1)
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Poste du shift' }))
        .getAllByRole('menuitemradio')
        .find((c) => c.getAttribute('aria-checked') === 'false')!,
    )
    // Sur le poste 3, 15:00–23:45 n'est plus un horaire habituel.
    expect(habituels()).toHaveLength(0)
  })

  it('un seul poste possible : pas de choix de poste', () => {
    rendre({
      ...referentiel,
      salaries: referentiel.salaries.map((s) =>
        s.id === 3
          ? { ...s, competences: [{ poste_id: 2, niveau: 'titulaire' }] }
          : s,
      ),
    })
    expect(screen.queryByRole('group', { name: 'Poste du shift' })).toBeNull()
  })
})
