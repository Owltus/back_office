import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import {
  PendingRoute,
  SHELL_VARIANT,
  VARIANTES_DIVERGENTES,
  joursDuMois,
  paramsClasseur,
  skeletonVariant,
} from '#/components/shared/skeleton/RouteSkeleton.tsx'
import type { SkeletonVariant } from '#/components/shared/skeleton/RouteSkeleton.tsx'

// Le routeur n'est lu que par `PendingRoute` : on lui donne l'emplacement voulu.
const routeur = vi.hoisted(() => ({ pathname: '/', searchStr: '' }))
vi.mock('@tanstack/react-router', () => ({
  useRouterState: ({
    select,
  }: {
    select: (s: {
      location: { pathname: string; searchStr: string }
    }) => unknown
  }) =>
    select({
      location: { pathname: routeur.pathname, searchStr: routeur.searchStr },
    }),
}))

/*
 * L'application est une SPA dont le shell HTML est PRÉRENDU UNE SEULE FOIS puis
 * servi tel quel pour toutes les routes (rewrite Vercel vers `_shell.html`).
 *
 * Conséquence : tout ce qui dépend du chemin au PREMIER rendu client fait
 * diverger le DOM de celui déjà affiché, et React lève une erreur d'hydratation
 * (#418). La protection réelle : `AppAuthGate` force `SHELL_VARIANT` tant que
 * l'authentification n'a pas rendu la main. Ce fichier mesure donc ce qui
 * DIVERGE APRÈS hydratation, et s'assure que chaque route a une décision.
 */

/**
 * Famille attendue pour CHAQUE fichier de `src/routes/`. Le chemin d'échantillon
 * est une URL réelle de la route. Une route ajoutée sans ligne ici fait échouer
 * le test « toutes les routes sont listées » : c'est voulu, il faut décider de
 * sa silhouette.
 */
const ROUTES: Record<
  string,
  { chemin: string; recherche?: string; famille: SkeletonVariant }
> = {
  'affichage.tsx': { chemin: '/affichage', famille: 'affichage' },
  'caisse.tsx': { chemin: '/caisse', famille: 'caisse' },
  'caisse/analytique.$year.$month.tsx': {
    chemin: '/caisse/analytique/2026/9',
    famille: 'analytique',
  },
  'caisse/analytique.index.tsx': {
    chemin: '/caisse/analytique',
    famille: 'analytique',
  },
  'caisse/index.tsx': { chemin: '/caisse', famille: 'caisse' },
  'classeur.tsx': { chemin: '/classeur', famille: 'classeur' },
  'classeur/index.tsx': { chemin: '/classeur', famille: 'classeur' },
  'classeur/$classeurId.tsx': { chemin: '/classeur/1', famille: 'classeur' },
  'classeur/$classeurId/index.tsx': {
    chemin: '/classeur/1',
    famille: 'classeur',
  },
  'classeur/$classeurId/$chapterId.tsx': {
    chemin: '/classeur/1/2',
    famille: 'classeur',
  },
  'classeur/$classeurId/$chapterId/index.tsx': {
    chemin: '/classeur/1/2',
    famille: 'classeur',
  },
  'classeur/$classeurId/$chapterId/document.$id.tsx': {
    chemin: '/classeur/1/2/document/3',
    famille: 'classeur',
  },
  'classeur/$classeurId/$chapterId/intercalaire.$id.tsx': {
    chemin: '/classeur/1/2/intercalaire/3',
    famille: 'classeur',
  },
  'classeur/$classeurId/$chapterId/signature.$id.tsx': {
    chemin: '/classeur/1/2/signature/3',
    famille: 'classeur',
  },
  'classeur/$classeurId/$chapterId/suivi.$id.tsx': {
    chemin: '/classeur/1/2/suivi/3',
    famille: 'classeur',
  },
  'comptes.tsx': { chemin: '/comptes', famille: 'comptes' },
  'easter-eggs.tsx': { chemin: '/easter-eggs', famille: 'easter-eggs' },
  'facturation/galaxie.tsx': {
    chemin: '/facturation/galaxie',
    famille: 'facturation-galaxie',
  },
  'facturation/index.tsx': { chemin: '/facturation', famille: 'facturation' },
  'gestion.tsx': { chemin: '/gestion', famille: 'gestion' },
  'index.tsx': { chemin: '/', famille: 'board' },
  'literie.tsx': { chemin: '/literie', famille: 'literie' },
  'literie/index.tsx': { chemin: '/literie', famille: 'literie' },
  'login.tsx': { chemin: '/login', famille: 'board' },
  'parking.tsx': { chemin: '/parking', famille: 'parking' },
  'parking/analytique.$year.$month.tsx': {
    chemin: '/parking/analytique/2026/9',
    famille: 'analytique',
  },
  'parking/analytique.index.tsx': {
    chemin: '/parking/analytique',
    famille: 'analytique',
  },
  'parking/index.tsx': { chemin: '/parking', famille: 'parking' },
  'pdj.tsx': { chemin: '/pdj', famille: 'pdj' },
  'pdj/analytique.$year.$month.tsx': {
    chemin: '/pdj/analytique/2026/9',
    famille: 'analytique',
  },
  'pdj/analytique.index.tsx': {
    chemin: '/pdj/analytique',
    famille: 'analytique',
  },
  'pdj/index.tsx': { chemin: '/pdj', famille: 'pdj' },
  'planning.tsx': { chemin: '/planning', famille: 'planning-mois' },
  'planning/besoins.tsx': {
    chemin: '/planning/besoins',
    famille: 'planning-reglages',
  },
  'planning/equipe.tsx': {
    chemin: '/planning/equipe',
    famille: 'planning-equipe',
  },
  'planning/horaires.tsx': {
    chemin: '/planning/horaires',
    famille: 'planning-reglages',
  },
  'planning/index.tsx': { chemin: '/planning', famille: 'planning-mois' },
  'planning/postes.tsx': {
    chemin: '/planning/postes',
    famille: 'planning-reglages',
  },
  'profil.tsx': { chemin: '/profil', famille: 'profil' },
  'rapro.tsx': { chemin: '/rapro', famille: 'rapro' },
  'rapro/analytique.$year.$month.tsx': {
    chemin: '/rapro/analytique/2026/9',
    famille: 'analytique',
  },
  'rapro/analytique.index.tsx': {
    chemin: '/rapro/analytique',
    famille: 'analytique',
  },
  'rapro/index.tsx': { chemin: '/rapro', famille: 'rapro' },
  'repjour.tsx': { chemin: '/repjour', famille: 'repjour' },
  'repjour/analytique.$year.$month.tsx': {
    chemin: '/repjour/analytique/2026/9',
    famille: 'analytique',
  },
  'repjour/analytique.index.tsx': {
    chemin: '/repjour/analytique',
    famille: 'analytique',
  },
  'repjour/index.tsx': { chemin: '/repjour', famille: 'repjour' },
}

/** Fichiers de `src/routes/` qui ne sont pas des pages (racine du routeur). */
const HORS_PAGES = new Set(['__root.tsx'])

function fichiersDeRoutes(dir: string, prefixe = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? fichiersDeRoutes(`${dir}/${e.name}`, `${prefixe}${e.name}/`)
      : [`${prefixe}${e.name}`],
  )
}

/*
 * ÉTENDUE de la divergence post-hydratation : toutes les familles sauf `board`.
 * Un ajout ou une suppression de famille doit venir avec une mise à jour ici.
 */
describe('étendue de la divergence post-hydratation', () => {
  it('énumère exactement les familles qui divergent du shell', () => {
    const familles: SkeletonVariant[] = [
      'profil',
      'comptes',
      'analytique',
      'pdj',
      'repjour',
      'caisse',
      'literie',
      'classeur',
      'planning-mois',
      'planning-semaine',
      'planning-reglages',
      'planning-equipe',
      'affichage',
      'easter-eggs',
      'gestion',
      'parking',
      'rapro',
      'facturation',
      'facturation-galaxie',
      'board',
    ]
    expect(familles.filter((v) => v !== SHELL_VARIANT)).toEqual(
      VARIANTES_DIVERGENTES,
    )
  })

  it('la variante du shell est la famille de repli', () => {
    expect(SHELL_VARIANT).toBe('board')
    expect(VARIANTES_DIVERGENTES).not.toContain(SHELL_VARIANT)
  })
})

/*
 * Chaque route de `src/routes/` a une famille DÉCIDÉE et testée. Ce test échoue
 * si une route est ajoutée sans ligne dans `ROUTES`, ou si une famille change
 * sans que la table soit mise à jour (et réciproquement).
 */
describe('une famille par route de src/routes/', () => {
  const dossier = fileURLToPath(new URL('../../../routes', import.meta.url))
  const trouves = fichiersDeRoutes(dossier).filter((f) => !HORS_PAGES.has(f))

  it('chaque fichier de route a une ligne dans la table', () => {
    expect(trouves.filter((f) => !(f in ROUTES))).toEqual([])
  })

  it('chaque ligne de la table correspond à un fichier réel', () => {
    expect(Object.keys(ROUTES).filter((f) => !trouves.includes(f))).toEqual([])
  })

  for (const [fichier, { chemin, recherche = '', famille }] of Object.entries(
    ROUTES,
  )) {
    it(`${fichier} → ${famille}`, () => {
      expect(skeletonVariant(chemin, recherche)).toBe(famille)
    })
  }

  it('le planning suit la vue de la recherche d’URL', () => {
    expect(skeletonVariant('/planning', '?vue=semaine')).toBe(
      'planning-semaine',
    )
    expect(skeletonVariant('/planning', '?vue=mois')).toBe('planning-mois')
    expect(skeletonVariant('/planning', '')).toBe('planning-mois')
    expect(skeletonVariant('/planning', '?vue=n-importe-quoi')).toBe(
      'planning-mois',
    )
  })
})

describe('skeletonVariant — bornage des préfixes', () => {
  it('ne confond pas une route voisine avec une page', () => {
    // `startsWith('/pdj')` aurait donné la silhouette PDJ à `/pdjXXX`.
    expect(skeletonVariant('/pdjXXX')).toBe(SHELL_VARIANT)
    expect(skeletonVariant('/profilage')).toBe(SHELL_VARIANT)
    expect(skeletonVariant('/gestionnaire')).toBe(SHELL_VARIANT)
    expect(skeletonVariant('/pdj/2026-09-24')).toBe('pdj')
  })

  it('range les analytiques AVANT leur page mère', () => {
    expect(skeletonVariant('/pdj/analytique')).toBe('analytique')
    expect(skeletonVariant('/parking/analytique/2026/9')).toBe('analytique')
  })
})

describe('joursDuMois — le vrai nombre de jours, pas 31 fixe', () => {
  it('lit le dernier jour du mois du chemin', () => {
    expect(joursDuMois('/pdj/analytique/2026/2')).toBe(28)
    expect(joursDuMois('/pdj/analytique/2028/2')).toBe(29)
    expect(joursDuMois('/repjour/analytique/2026/4')).toBe(30)
    expect(joursDuMois('/repjour/analytique/2026/11')).toBe(30)
    expect(joursDuMois('/caisse/analytique/2026/12')).toBe(31)
  })

  it('rend null hors vue mensuelle ou pour un mois hors de 1..12', () => {
    expect(joursDuMois('/pdj/analytique')).toBeNull()
    expect(joursDuMois('/pdj/analytique/2026/13')).toBeNull()
    expect(joursDuMois('/pdj/analytique/2026/0')).toBeNull()
  })
})

describe('paramsClasseur — la forme suit la profondeur du chemin', () => {
  it('liste, tableau de bord, chapitre, détail', () => {
    expect(paramsClasseur('/classeur')).toBe('liste')
    expect(paramsClasseur('/classeur/')).toBe('liste')
    expect(paramsClasseur('/classeur/1')).toBe('dashboard')
    expect(paramsClasseur('/classeur/1/2')).toBe('chapitre')
    expect(paramsClasseur('/classeur/1/2/document/3')).toBe('detail')
    expect(paramsClasseur('/classeur/1/2/suivi/3')).toBe('detail')
    expect(paramsClasseur('/classeur/1/2/signature/3')).toBe('detail')
    expect(paramsClasseur('/classeur/1/2/intercalaire/3')).toBe('detail')
  })
})

/*
 * Nombre de conteneurs de page (`PageContainer`, padding `p-4 md:p-6`).
 *
 * Le squelette d'une route doit poser autant de niveaux de padding que la page
 * réelle. Le réel est compté dans le FICHIER de la route : chaque `<PageContainer`
 * qu'elle écrit est un niveau rendu. Le squelette (`PendingRoute`) est rendu et
 * compté. Un doublon remis dans la branche classeur fait échouer ce test.
 */
const ROUTES_CLASSEUR: { chemin: string; fichier: string }[] = [
  { chemin: '/classeur', fichier: 'classeur/index.tsx' },
  { chemin: '/classeur/1', fichier: 'classeur/$classeurId/index.tsx' },
  {
    chemin: '/classeur/1/2',
    fichier: 'classeur/$classeurId/$chapterId/index.tsx',
  },
  {
    chemin: '/classeur/1/2/document/3',
    fichier: 'classeur/$classeurId/$chapterId/document.$id.tsx',
  },
]

const ROUTES_DIR = fileURLToPath(new URL('../../../routes', import.meta.url))

function niveauxPendants(pathname: string): number {
  routeur.pathname = pathname
  routeur.searchStr = ''
  const html = renderToStaticMarkup(createElement(PendingRoute))
  return html.split('p-4 md:p-6').length - 1
}

describe('pending classeur — un seul conteneur, comme la page réelle', () => {
  for (const { chemin, fichier } of ROUTES_CLASSEUR) {
    it(`${chemin} : même nombre de conteneurs que ${fichier}`, () => {
      const source = readFileSync(`${ROUTES_DIR}/${fichier}`, 'utf-8')
      const reels = source.split('<PageContainer').length - 1
      expect(reels).toBe(1)
      expect(niveauxPendants(chemin)).toBe(reels)
    })
  }
})
