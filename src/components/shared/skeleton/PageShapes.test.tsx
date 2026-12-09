// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'

import {
  CHAMBRES_PAR_ETAGE,
  ClasseurAvecColonne,
  EnteteSquelette,
  FormeAffichage,
  FormeCaisse,
  FormeChapitre,
  FormeClasseurDashboard,
  FormeClasseurListe,
  FormeComptes,
  FormeDetail,
  FormeEasterEggs,
  FormeEquipePlanning,
  FormeFacturation,
  FormeGalaxie,
  FormeGestion,
  FormeLiterie,
  FormeLiterieFidele,
  FormeParking,
  FormePdj,
  FormePlanningMois,
  FormePlanningSemaine,
  FormeProfil,
  FormeRapro,
  FormeRepjour,
  FormeReglagesPlanning,
  TuileSquelette,
} from '#/components/shared/skeleton/PageShapes.tsx'
import { ALL_ROOMS } from '#/lib/hotel/rooms.ts'

/*
 * Garde-fou des silhouettes de chargement.
 *
 * ⚠ POURQUOI CE FICHIER EXISTE, ET POURQUOI IL EST EN `.tsx`. Le précédent
 * garde-fou (`RouteSkeleton.test.ts`) prétendait vérifier « les invariants
 * comptables dont dépend la hauteur ». Ses trois assertions étaient en réalité
 * des tautologies : `CHAMBRES_PAR_ETAGE` est une PARTITION d'`ALL_ROOMS` par
 * étage, donc la somme de ses classes égale le cardinal quoi qu'il arrive, et
 * aucune classe ne peut être vide puisque chaque étage provient d'au moins une
 * chambre. Le fichier étant un `.ts`, il ne pouvait structurellement pas rendre
 * de JSX : aucun test du dépôt ne rendait la moindre silhouette. Elles ont donc
 * dérivé en silence — jusqu'à décrire, pour /literie, des cartes et un tableau
 * qui n'existent pas sur la page.
 *
 * Ce qui est testé ici est ce qui PILOTE LA HAUTEUR et qui peut réellement
 * casser : le nombre de tuiles, de colonnes, de lignes, la grille employée, et
 * la présence de chaque section. Un test qui ne peut pas échouer n'est pas un
 * garde-fou, c'est une décoration.
 */

afterEach(cleanup)

describe('TuileSquelette', () => {
  it('emploie les VRAIES classes de la tuile de statistique', () => {
    // `stat-tile__body` et son `py-[0.55rem]` sont ce qui donne 77,8 px à la
    // vraie tuile. Un gabarit maison en `p-4` en faisait 104.
    const { container } = render(<TuileSquelette />)
    expect(container.querySelector('.stat-tile')).not.toBeNull()
    const body = container.querySelector('.stat-tile__body')
    expect(body).not.toBeNull()
    expect(body?.className).toContain('py-[0.55rem]')
  })

  it('sait omettre la ligne de sous-texte', () => {
    // Les `sub` sont conditionnels dans `StatTile` (benchmark absent, total nul).
    const avec = render(<TuileSquelette />).container.querySelectorAll(
      'span,div',
    ).length
    cleanup()
    const sans = render(
      <TuileSquelette sub={false} />,
    ).container.querySelectorAll('span,div').length
    expect(sans).toBeLessThan(avec)
  })
})

describe('FormePdj', () => {
  it('rend DEUX enfants de premier niveau, pas un conteneur englobant', () => {
    // `.pdj-doc` est un `flex flex-col gap-5` : `.pdj-stats` et `.pdj-floors`
    // doivent en être deux enfants DIRECTS. Les envelopper dans un `<div>`
    // annulait le `gap-5` et faisait remonter la grille des étages de 20 px.
    const { container } = render(<FormePdj />)
    expect(container.children).toHaveLength(2)
    expect(container.children[0].className).toContain('pdj-stats')
    expect(container.children[1].className).toContain('pdj-floors')
  })

  it('dessine six tuiles sur la grille normale', () => {
    const { container } = render(<FormePdj />)
    const grille = container.querySelector('.pdj-stats-grid')
    expect(grille).not.toBeNull()
    expect(grille?.className).not.toContain('--tablet-portrait')
    expect(grille?.querySelectorAll('.stat-tile')).toHaveLength(6)
  })

  it('dessine CINQ tuiles et la classe tablette en portrait', () => {
    // Le vrai contenu retire « Taux de captage » ET bascule la grille à cinq
    // colonnes. Sans la classe, six tuiles sur trois colonnes font deux rangs
    // contre un seul au contenu : ~90 px qui disparaissent au chargement.
    const { container } = render(<FormePdj tabletPortrait />)
    const grille = container.querySelector('.pdj-stats-grid')
    expect(grille?.className).toContain('pdj-stats-grid--tablet-portrait')
    expect(grille?.querySelectorAll('.stat-tile')).toHaveLength(5)
  })

  it('dessine un étage par étage réel et une ligne par chambre', () => {
    const { container } = render(<FormePdj />)
    const etages = container.querySelectorAll('.pdj-floor')
    expect(etages).toHaveLength(CHAMBRES_PAR_ETAGE.length)
    expect(container.querySelectorAll('.pdj-floors tr')).toHaveLength(
      ALL_ROOMS.length,
    )
    etages.forEach((etage, i) => {
      expect(etage.querySelectorAll('tr')).toHaveLength(CHAMBRES_PAR_ETAGE[i])
    })
  })

  it('dessine CINQ cellules par ligne, cale de ligne comprise', () => {
    // La silhouette n'en dessinait que quatre : elle omettait la colonne des
    // cases à cocher, l'élément le plus HAUT de la ligne. Mesuré : 35,5 px pour
    // une vraie ligne contre 26,4 px — 215 px manquants sur la page.
    const { container } = render(<FormePdj />)
    const premiere = container.querySelector('.pdj-floors tr')
    expect(premiere?.querySelectorAll('td')).toHaveLength(5)
    // La cale (U+200B) est ce qui rétablit la boîte de ligne du texte.
    expect(premiere?.textContent).toContain(String.fromCharCode(0x200b))
  })
})

describe('FormeRepjour', () => {
  it('dessine QUATRE cartes sur une grille de quatre colonnes', () => {
    // `SummaryCards` rend ses quatre `StatTile` inconditionnellement. Le
    // squelette du board en dessinait trois sur `sm:grid-cols-3`, si bien que
    // la rangée passait de 4 à 3 puis à 4 colonnes sous les yeux du lecteur.
    const { container } = render(<FormeRepjour />)
    const grille = container.querySelector('.grid')
    expect(grille?.className).toContain('sm:grid-cols-4')
    expect(grille?.querySelectorAll('.stat-tile')).toHaveLength(4)
  })

  it('ne dessine AUCUNE barre de date', () => {
    // La date est le `title` du PageHeader, déjà dessiné au-dessus : la barre
    // de 32 px que j'y avais mise était une section fantôme.
    const { container } = render(<FormeRepjour bande={null} />)
    expect(container.querySelector('.h-8')).toBeNull()
  })

  it('dessine la bande transverse selon les droits transmis', () => {
    const { container } = render(<FormeRepjour bande={[4, 3, 4]} />)
    const bande = container.querySelector('section')
    expect(bande?.children).toHaveLength(3)
    // 4 + 3 + 4 tuiles, comme DayCrossSummary (PDJ, Parking, Rapro).
    expect(bande?.querySelectorAll('.stat-tile')).toHaveLength(11)
  })

  it('omet la bande entière quand aucun droit ne la justifie', () => {
    // Même règle que le pavé d'import : une section qui disparaîtrait à
    // l'arrivée des données est pire que son absence.
    const { container } = render(<FormeRepjour bande={[]} />)
    expect(container.querySelector('section')).toBeNull()
  })
})

describe('FormeCaisse', () => {
  it('dessine la table des montants avec le libellé plus les colonnes du shift', () => {
    const { container } = render(<FormeCaisse cols={4} />)
    expect(container.querySelectorAll('thead th')).toHaveLength(5)
    // 3 lignes de saisie + 1 ligne d'écarts.
    expect(container.querySelectorAll('tbody tr')).toHaveLength(4)
  })

  it('suit le shift de nuit, qui n’a pas de colonne web', () => {
    const { container } = render(<FormeCaisse cols={3} />)
    expect(container.querySelectorAll('thead th')).toHaveLength(4)
  })

  it('dessine les quinze coupures à leur VRAIE hauteur', () => {
    // 15 cellules de 5,5rem (88 px), pas 15 barres de 36 px : c'était 150 px
    // manquants sur la page.
    const { container } = render(<FormeCaisse />)
    const cellules = container.querySelectorAll('.caisse-denoms > *')
    expect(cellules).toHaveLength(15)
    cellules.forEach((c) => expect(c.className).toContain('h-[5.5rem]'))
  })

  it('dessine la carte Commentaires, extensible comme la vraie', () => {
    const { container } = render(<FormeCaisse />)
    const derniere = container.children[container.children.length - 1]
    expect(derniere.className).toContain('flex-1')
  })
})

describe('FormeLiterie', () => {
  it('dessine la grille des étages, pas des cartes et un tableau', () => {
    // La silhouette précédente dessinait quatre cartes de stock et un tableau
    // de huit lignes : aucun des deux n'existe sur cette page.
    const { container } = render(<FormeLiterie />)
    expect(container.querySelector('.literie-floors')).not.toBeNull()
    expect(container.querySelector('table')).toBeNull()
    expect(container.querySelectorAll('.literie-floor')).toHaveLength(
      CHAMBRES_PAR_ETAGE.length,
    )
    expect(container.querySelectorAll('.literie-room')).toHaveLength(
      ALL_ROOMS.length,
    )
  })

  it('réserve la place du planning des lits bébé', () => {
    // Il n'était pas modélisé du tout : plusieurs centaines de pixels qui
    // surgissaient après coup. Plancher = en-tête + 4 lits, comme son propre
    // squelette.
    const { container } = render(<FormeLiterie />)
    const planning = container.querySelector('.rounded-2xl.border')
    expect(planning).not.toBeNull()
    expect(planning?.querySelector('[style*="height: 220px"]')).not.toBeNull()
  })
})

describe('FormeProfil', () => {
  it('dessine la carte d’identité et les TROIS cartes de formulaire', () => {
    // Les deux silhouettes précédentes en omettaient, chacune les siennes.
    const { container } = render(<FormeProfil />)
    expect(container.querySelectorAll('.rounded-xl.border')).toHaveLength(4)
  })

  it('ne dessine aucune barre d’en-tête', () => {
    // La page ne rend aucun PageHeader : lui en dessiner un était une ligne
    // fantôme de 36 px suivie de 24 px d'espacement.
    const { container } = render(<FormeProfil />)
    expect(container.querySelector('.h-7')).toBeNull()
  })
})

describe('Classeur — quatre silhouettes relevées sur les boards', () => {
  it('la liste dessine les tableaux : barre de deux boutons, un tableau par type', () => {
    const { container } = render(<FormeClasseurListe cartes={4} />)
    expect(container.querySelector('.max-w-4xl')).not.toBeNull()
    expect(container.querySelectorAll('.justify-end > *').length).toBe(2)
    // Deux tableaux par défaut (publics, privés), chacun son en-tête.
    expect(container.querySelectorAll('thead tr').length).toBe(2)
    // Le premier porte les lignes demandées, le suivant une seule.
    expect(container.querySelectorAll('tbody tr').length).toBe(5)
    // Classeur, auteur, date (le menu est au clic droit, pas de colonne
    // d'actions ; colonne Accès retirée le 2026-11-16).
    expect(
      container.querySelector('table')!.querySelectorAll('thead th').length,
    ).toBe(3)
    // Tableaux seuls (pendant le chargement, sous la barre réelle).
    const seule = render(
      <FormeClasseurListe cartes={2} actions={false} sections={4} />,
    )
    expect(seule.container.querySelector('.max-w-4xl')).toBeNull()
    expect(seule.container.querySelectorAll('table').length).toBe(4)
    expect(
      seule.container.querySelectorAll('tbody tr:first-child td').length,
    ).toBe(12)
  })

  it('l’accueil dessine la recherche puis UN panneau de 4 sections : 2, 3, 2, 2 lignes (9)', () => {
    const { container } = render(<FormeClasseurDashboard />)
    expect(container.querySelectorAll('.h-9.w-full').length).toBe(1)
    // Disposition du 2026-10-04 (panneau en liste) : Contenu (Nouveau
    // chapitre, Images), Imprimer (Classeur complet, Sommaire), Fichiers
    // (Échange avec un LLM, Markdown), Historique et sécurité
    // (Points, Corbeille).
    const panneaux = container.querySelectorAll('[data-accueil-panneau]')
    expect(panneaux.length).toBe(1)
    const panneau = panneaux[0]
    // 2026-10-05 : sections SÉPARÉES par un espace, une carte chacune.
    expect(panneau.className).toContain('gap-6')
    expect(panneau.className).not.toContain('rounded-xl')
    const sections = Array.from(panneau.children)
    expect(
      sections.map((s) => s.querySelectorAll('[data-ligne-squelette]').length),
    ).toEqual([2, 3, 2, 2])
    for (const s of sections) {
      expect(s.hasAttribute('data-section-actions')).toBe(true)
      // Un intitulé (UNE barre), puis la liste des lignes.
      expect(s.children.length).toBe(2)
      expect(s.firstElementChild?.querySelectorAll('[data-slot]').length).toBe(
        1,
      )
      expect(s.lastElementChild?.className).toContain('divide-y')
      expect(s.lastElementChild?.className).toContain('rounded-xl')
      expect(s.lastElementChild?.className).toContain('border')
    }
    // Lignes de la hauteur des vraies : h-14, carré d'icône de 32 px.
    for (const l of container.querySelectorAll('[data-ligne-squelette]')) {
      expect(l.className).toMatch(/(^| )h-14( |$)/)
      expect(l.querySelector('.size-8')).not.toBeNull()
    }
    // Plus de grille de tuiles ni de colonne étroite.
    expect(container.querySelector('[class*="grid-cols"]')).toBeNull()
    expect(container.querySelector('.max-w-md')).toBeNull()
  })

  it('le chapitre dessine N miniatures au rapport A4 et sa recherche', () => {
    const { container } = render(<FormeChapitre cartes={5} />)
    const pages = Array.from(container.querySelectorAll('[style]')).filter(
      (el) => (el as HTMLElement).style.aspectRatio === '210 / 297',
    )
    expect(pages.length).toBe(5)
    expect(container.querySelectorAll('.h-9.w-full').length).toBe(1)
    const sansRecherche = render(<FormeChapitre cartes={2} recherche={false} />)
    expect(sansRecherche.container.querySelectorAll('.h-9.w-full').length).toBe(
      0,
    )
  })

  it('le détail dessine UNE page A4 dans le cadre carte', () => {
    const { container } = render(<FormeDetail />)
    const pages = Array.from(container.querySelectorAll('[style]')).filter(
      (el) => (el as HTMLElement).style.aspectRatio === '210 / 297',
    )
    expect(pages.length).toBe(1)
    expect(pages[0].closest('.bg-card')).not.toBeNull()
  })

  it('le détail prend la grille DEUX colonnes à xl, aperçu puis édition', () => {
    // Même grille que `DocumentDetail` en édition (`xl:grid-cols-2`).
    const { container } = render(<FormeDetail />)
    const grille = container.firstElementChild as HTMLElement
    expect(grille.className).toContain('xl:grid-cols-2')
    expect(grille.children).toHaveLength(2)
  })
})

describe('Planning, affichage, parking, easter eggs, gestion, rapro, facturation, comptes', () => {
  it('FormePlanningMois : une carte de huit barres h-8', () => {
    const { container } = render(<FormePlanningMois />)
    const carte = container.querySelector('.rounded-xl.border.bg-card')
    expect(carte?.className).toContain('p-4')
    expect(carte?.querySelectorAll('.h-8')).toHaveLength(8)
  })

  it('FormePlanningSemaine : une barre d’en-tête puis une carte p-3 (h-10 puis huit h-16)', () => {
    const { container } = render(<FormePlanningSemaine />)
    const carte = container.querySelector('.rounded-xl.border.bg-card')
    expect(carte?.className).toContain('p-3')
    expect(carte?.querySelector('.h-10')).not.toBeNull()
    expect(carte?.querySelectorAll('.h-16')).toHaveLength(8)
    // La barre d'en-tête précède la carte.
    expect(container.firstElementChild?.firstElementChild?.className).toContain(
      'flex-wrap',
    )
  })

  it('FormeReglagesPlanning : trois blocs h-64 sur la grille des réglages', () => {
    const { container } = render(<FormeReglagesPlanning />)
    const grille = container.querySelector('.grid')
    expect(grille?.className).toContain('xl:grid-cols-3')
    expect(grille?.querySelectorAll('.h-64')).toHaveLength(3)
  })

  it('FormeEquipePlanning : un intitulé puis une liste de h-72', () => {
    const { container } = render(<FormeEquipePlanning />)
    expect(container.querySelectorAll('.h-72')).toHaveLength(1)
    expect(container.querySelector('.h-4.w-32')).not.toBeNull()
  })

  it('FormeAffichage : aperçu au ratio A3 et deux colonnes latérales de w-80', () => {
    const { container } = render(<FormeAffichage />)
    expect(container.querySelector('.aspect-\\[1123\\/1587\\]')).not.toBeNull()
    expect(container.querySelectorAll('.lg\\:w-80')).toHaveLength(2)
  })

  it('FormeParking : 14 places de 44 px sous un en-tête de 52 px', () => {
    const { container } = render(<FormeParking />)
    expect(container.querySelector('.parking-doc')).not.toBeNull()
    const rangees = Array.from(container.querySelectorAll('div')).filter(
      (el) => (el as HTMLElement).style.height === '44px',
    )
    expect(rangees).toHaveLength(14)
    const bloc = Array.from(container.querySelectorAll('div')).find(
      (el) => (el as HTMLElement).style.height === '668px',
    )
    expect(bloc).toBeDefined()
  })

  it('FormeEasterEggs : une bande de chips, un formulaire et deux lignes de h-[74px]', () => {
    const { container } = render(<FormeEasterEggs />)
    expect(container.querySelectorAll('.h-\\[74px\\]')).toHaveLength(2)
    expect(container.querySelector('.sm\\:flex-row')).not.toBeNull()
  })

  it('FormeGestion : en-tête à onglets puis un tableau de 12 lignes', () => {
    const { container } = render(<FormeGestion />)
    expect(container.querySelector('.bg-muted.p-1')).not.toBeNull()
    expect(container.querySelectorAll('.divide-y > div')).toHaveLength(12)
  })

  it('FormeRapro : six tuiles et les étages réels, une pastille par chambre', () => {
    const { container } = render(<FormeRapro />)
    expect(container.querySelectorAll('.rapro-stats .stat-tile')).toHaveLength(
      6,
    )
    expect(container.querySelectorAll('.rapro-floor')).toHaveLength(
      CHAMBRES_PAR_ETAGE.length,
    )
    expect(container.querySelectorAll('.rapro-room')).toHaveLength(
      ALL_ROOMS.length,
    )
  })

  it('FormeFacturation : trois colonnes, la droite et la gauche à w-80', () => {
    const { container } = render(<FormeFacturation />)
    expect(container.querySelectorAll('.lg\\:w-80')).toHaveLength(2)
    expect(container.querySelector('section')).not.toBeNull()
  })

  it('FormeGalaxie : toile sombre, pastille qui pulse, quatre périodes, barre de commandes', () => {
    const { container } = render(<FormeGalaxie />)
    expect(container.querySelector('.bg-\\[\\#03050c\\]')).not.toBeNull()
    expect(container.querySelectorAll('.size-40.animate-pulse')).toHaveLength(1)
    expect(container.querySelector('.grid-cols-4')?.children).toHaveLength(4)
    expect(container.querySelector('.right-4')).not.toBeNull()
  })

  it('FormeComptes : un seul bouton en-tête, puis UNE carte de six lignes', () => {
    const { container } = render(<FormeComptes />)
    const carte = container.querySelector('.divide-y')
    expect(carte?.children).toHaveLength(6)
    expect(container.querySelectorAll('.h-8.w-44')).toHaveLength(1)
  })

  it('FormeLiterieFidele : carte rounded-2xl, colonne Lit de 48 px, lignes de 44', () => {
    const { container } = render(<FormeLiterieFidele lits={4} />)
    const carte = container.firstElementChild as HTMLElement
    expect(carte.className).toContain('rounded-2xl')
    expect(carte.className).toContain('bg-card')
    const colonne = carte.firstElementChild as HTMLElement
    expect(colonne.style.width).toBe('48px')
    expect(colonne.querySelectorAll('[style*="height: 44px"]')).toHaveLength(5)
  })
})

describe('Variantes « corps seul » (le board garde son en-tête)', () => {
  it('FormeComptes corpsSeul : la carte divide-y de six lignes, sans en-tête', () => {
    const { container } = render(<FormeComptes corpsSeul />)
    const carte = container.firstElementChild as HTMLElement
    expect(carte.className).toContain('divide-y')
    expect(carte.children).toHaveLength(6)
    // Lignes réelles : px-5 py-4, 70 px de hauteur, badge de grade à droite.
    expect(carte.firstElementChild?.className).toContain('py-4')
    expect(container.querySelector('.h-8.w-44')).toBeNull()
  })

  it('FormeEasterEggs corpsSeul : deux blocs h-[74px], ni en-tête ni formulaire', () => {
    const { container } = render(<FormeEasterEggs corpsSeul />)
    expect(container.querySelectorAll('.h-\\[74px\\]')).toHaveLength(2)
    expect(container.querySelector('.sm\\:flex-row')).toBeNull()
    expect(container.querySelector('.max-w-2xl')).toBeNull()
  })

  it('FormeLiterieFidele grilleSeule : la zone de grille, sans la colonne Lit', () => {
    const { container } = render(<FormeLiterieFidele lits={4} grilleSeule />)
    const zone = container.firstElementChild as HTMLElement
    expect(zone.className).toContain('flex-1')
    expect(zone.className).not.toContain('rounded-2xl')
    expect(zone.style.width).toBe('')
    // En-tête 44 + quatre lits de 44 = 220 px.
    expect(zone.querySelector('[style*="height: 220px"]')).not.toBeNull()
  })

  it('FormePlanningSemaine sansEntete : la carte seule, barre h-10 puis huit h-16', () => {
    const { container } = render(<FormePlanningSemaine sansEntete />)
    const carte = container.firstElementChild as HTMLElement
    expect(carte.className).toContain('p-3')
    expect(carte.className).toContain('bg-card')
    expect(carte.querySelectorAll('.h-10')).toHaveLength(1)
    expect(carte.querySelectorAll('.h-16')).toHaveLength(8)
    // Aucune barre d'en-tête (flex-wrap de EnteteSquelette) n'est dessinée.
    expect(container.querySelector('.flex-wrap')).toBeNull()
  })
})

describe('Colonne des chapitres d’un classeur', () => {
  it('ClasseurAvecColonne pose une colonne de w-80 visible à partir de lg', () => {
    const { container } = render(
      <ClasseurAvecColonne>
        <div data-contenu="" />
      </ClasseurAvecColonne>,
    )
    const aside = container.querySelector('aside')
    expect(aside?.className).toContain('w-80')
    expect(aside?.className).toContain('hidden')
    expect(aside?.className).toContain('lg:flex')
    expect(container.querySelector('[data-contenu]')).not.toBeNull()
  })
})

describe('EnteteSquelette', () => {
  it('sans actions : deux boutons ; actions null : aucun bouton', () => {
    const avec = render(<EnteteSquelette />).container
    expect(avec.querySelectorAll('.flex.shrink-0 > *')).toHaveLength(2)
    cleanup()
    const sans = render(<EnteteSquelette actions={null} />).container
    expect(sans.querySelector('.shrink-0')).toBeNull()
  })
})
