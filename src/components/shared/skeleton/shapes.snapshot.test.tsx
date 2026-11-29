// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import * as Shapes from '#/components/shared/skeleton/PageShapes.tsx'

/*
 * Capture de référence des silhouettes de chargement.
 *
 * Fige le HTML rendu par CHAQUE forme exportée de `PageShapes.tsx`, pour que
 * le découpage du fichier par domaine (dossier `shapes/`) soit prouvé sans
 * effet sur le rendu : ce test doit passer à l'identique AVANT et APRÈS.
 * Un changement de snapshot n'est pas une mise à jour de routine : c'est un
 * changement de rendu, à justifier.
 */

describe('silhouettes de chargement : HTML figé', () => {
  it('TuileSquelette', () => {
    expect(renderToStaticMarkup(<Shapes.TuileSquelette />)).toMatchSnapshot()
    expect(
      renderToStaticMarkup(<Shapes.TuileSquelette sub={false} />),
    ).toMatchSnapshot()
  })

  it('BlocBandeSquelette', () => {
    expect(
      renderToStaticMarkup(<Shapes.BlocBandeSquelette />),
    ).toMatchSnapshot()
    expect(
      renderToStaticMarkup(<Shapes.BlocBandeSquelette tuiles={2} />),
    ).toMatchSnapshot()
  })

  it('EnteteSquelette', () => {
    expect(renderToStaticMarkup(<Shapes.EnteteSquelette />)).toMatchSnapshot()
    expect(
      renderToStaticMarkup(<Shapes.EnteteSquelette actions={null} />),
    ).toMatchSnapshot()
  })

  it('constantes et classes partagées', () => {
    expect(Shapes.CHAMBRES_PAR_ETAGE).toMatchSnapshot()
    expect(Shapes.TABLEAU_CLASSEURS).toMatchSnapshot()
    expect(Shapes.PANNEAU_ACCUEIL_CLASSEUR).toMatchSnapshot()
    expect(Shapes.SECTIONS_ACCUEIL_CLASSEUR).toMatchSnapshot()
    expect(Shapes.INTITULE_SECTION_CLASSEUR).toMatchSnapshot()
    expect(Shapes.LIGNES_SECTION_CLASSEUR).toMatchSnapshot()
  })

  it('PDJ et RepJour', () => {
    expect(renderToStaticMarkup(<Shapes.FormePdj />)).toMatchSnapshot()
    expect(
      renderToStaticMarkup(<Shapes.FormePdj tabletPortrait />),
    ).toMatchSnapshot()
    expect(renderToStaticMarkup(<Shapes.FormeRepjour />)).toMatchSnapshot()
  })

  it('Caisse', () => {
    expect(renderToStaticMarkup(<Shapes.FormeCaisse />)).toMatchSnapshot()
    expect(
      renderToStaticMarkup(<Shapes.FormeCaisse cols={2} />),
    ).toMatchSnapshot()
  })

  it('Literie et lits bébé', () => {
    expect(renderToStaticMarkup(<Shapes.FormeLiterie />)).toMatchSnapshot()
    expect(
      renderToStaticMarkup(<Shapes.FormeLiterieFidele />),
    ).toMatchSnapshot()
    expect(
      renderToStaticMarkup(<Shapes.FormeLiterieFidele grilleSeule lits={2} />),
    ).toMatchSnapshot()
  })

  it('Profil', () => {
    expect(renderToStaticMarkup(<Shapes.FormeProfil />)).toMatchSnapshot()
  })

  it('Classeur', () => {
    expect(
      renderToStaticMarkup(<Shapes.FormeClasseurListe />),
    ).toMatchSnapshot()
    expect(
      renderToStaticMarkup(
        <Shapes.FormeClasseurListe cartes={1} actions={false} sections={1} />,
      ),
    ).toMatchSnapshot()
    expect(
      renderToStaticMarkup(<Shapes.LigneActionSquelette />),
    ).toMatchSnapshot()
    expect(
      renderToStaticMarkup(<Shapes.FormeClasseurDashboard />),
    ).toMatchSnapshot()
    expect(renderToStaticMarkup(<Shapes.FormeChapitre />)).toMatchSnapshot()
    expect(
      renderToStaticMarkup(
        <Shapes.FormeChapitre cartes={2} recherche={false} />,
      ),
    ).toMatchSnapshot()
    expect(renderToStaticMarkup(<Shapes.FormeDetail />)).toMatchSnapshot()
    expect(
      renderToStaticMarkup(<Shapes.ColonneChapitresSquelette />),
    ).toMatchSnapshot()
    expect(
      renderToStaticMarkup(
        <Shapes.ClasseurAvecColonne>
          <span>contenu</span>
        </Shapes.ClasseurAvecColonne>,
      ),
    ).toMatchSnapshot()
  })

  it('Planning', () => {
    expect(renderToStaticMarkup(<Shapes.FormePlanningMois />)).toMatchSnapshot()
    expect(
      renderToStaticMarkup(<Shapes.FormePlanningSemaine />),
    ).toMatchSnapshot()
    expect(
      renderToStaticMarkup(<Shapes.FormePlanningSemaine sansEntete />),
    ).toMatchSnapshot()
    expect(
      renderToStaticMarkup(<Shapes.FormeReglagesPlanning />),
    ).toMatchSnapshot()
    expect(
      renderToStaticMarkup(<Shapes.FormeEquipePlanning />),
    ).toMatchSnapshot()
  })

  it('Affichage', () => {
    expect(renderToStaticMarkup(<Shapes.FormeAffichage />)).toMatchSnapshot()
    expect(
      renderToStaticMarkup(<Shapes.FormeAffichage apercuSeul />),
    ).toMatchSnapshot()
  })

  it('Parking', () => {
    expect(renderToStaticMarkup(<Shapes.FormeParking />)).toMatchSnapshot()
    expect(
      renderToStaticMarkup(<Shapes.FormeParking corpsSeul hauteur={300} />),
    ).toMatchSnapshot()
  })

  it('Easter eggs, gestion, rapro, facturation, galaxie, comptes', () => {
    expect(renderToStaticMarkup(<Shapes.FormeEasterEggs />)).toMatchSnapshot()
    expect(
      renderToStaticMarkup(<Shapes.FormeEasterEggs corpsSeul />),
    ).toMatchSnapshot()
    expect(renderToStaticMarkup(<Shapes.FormeGestion />)).toMatchSnapshot()
    expect(renderToStaticMarkup(<Shapes.FormeRapro />)).toMatchSnapshot()
    expect(renderToStaticMarkup(<Shapes.FormeFacturation />)).toMatchSnapshot()
    expect(renderToStaticMarkup(<Shapes.FormeGalaxie />)).toMatchSnapshot()
    expect(renderToStaticMarkup(<Shapes.FormeComptes />)).toMatchSnapshot()
    expect(
      renderToStaticMarkup(<Shapes.FormeComptes corpsSeul />),
    ).toMatchSnapshot()
  })
})
