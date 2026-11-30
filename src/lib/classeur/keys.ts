/*
 * Clés TanStack Query de la page Classeur — SOURCE UNIQUE.
 *
 * Toutes commencent par 'classeur' : c'est ce préfixe qu'on invalide après
 * une mutation, et c'est lui que le cache persisté (`lib/queryPersist.ts`)
 * accepte d'écrire sur disque — aucune donnée nominative ici.
 *
 * Rappel (CLAUDE.md) : l'invalidation compare ÉLÉMENT PAR ÉLÉMENT.
 * `['classeur','chapters', 3]` n'est attrapée que par un préfixe exact
 * (`['classeur']`, `['classeur','chapters']`, ou la clé entière).
 */
export const classeurKeys = {
  all: ['classeur'] as const,
  /** Liste des classeurs (non supprimés). */
  list: () => ['classeur', 'list'] as const,
  /** Date de modification du tableau des classeurs. */
  stats: () => ['classeur', 'stats'] as const,
  /** Un classeur par identifiant. */
  one: (classeurId: number) => ['classeur', 'one', classeurId] as const,
  /** Chapitres (non supprimés) d'un classeur. */
  chapters: (classeurId: number) =>
    ['classeur', 'chapters', classeurId] as const,
  /** Un chapitre par identifiant. */
  chapter: (chapterId: number) => ['classeur', 'chapter', chapterId] as const,
  /** Les quatre familles d'éléments d'un chapitre. */
  items: (chapterId: number) => ['classeur', 'items', chapterId] as const,
  /** Un seul élément (page de détail) : `fetchItem`, sans le chapitre. */
  item: (kind: string, id: number) => ['classeur', 'item', kind, id] as const,
  /** Tous les éléments d'un classeur (tableau de bord, recherche, export). */
  classeurItems: (classeurId: number) =>
    ['classeur', 'classeur-items', classeurId] as const,
  /** Documents seuls d'un classeur (suppression d'une image, lecture fraîche). */
  documentsClasseur: (classeurId: number) =>
    ['classeur', 'documents-classeur', classeurId] as const,
  /** Référentiel des périodicités (staleTime: Infinity côté appelant). */
  periodicites: () => ['classeur', 'periodicites'] as const,
  /** Historique des fusions d'un classeur. */
  mergeHistory: (classeurId: number) =>
    ['classeur', 'merge-history', classeurId] as const,
  /**
   * Une image de document (Blob, bucket privé). Immuable (UUID dans le
   * chemin) ; jamais persistée : un Blob ne survit pas au JSON.
   */
  image: (chemin: string) => ['classeur', 'image', chemin] as const,
  /**
   * Versions d'un document. Portent des NOMS de collègues : exclues du
   * cache disque (`PREFIXES_SENSIBLES`, poste partagé).
   */
  versions: (documentId: number) =>
    ['classeur', 'versions', documentId] as const,
  /**
   * La liste des personnes de la page (auteurs des classeurs) : identifiants
   * et NOMS — exclue du cache disque (`PREFIXES_SENSIBLES`, préfixe
   * `classeur/acces`).
   */
  personnes: () => ['classeur', 'acces', 'personnes'] as const,
  /**
   * Corbeille d'un classeur (étape 6) : titres et dates de suppression,
   * aucune donnée nominative — persistable.
   */
  corbeille: (classeurId: number) =>
    ['classeur', 'corbeille', classeurId] as const,
  /** Médiathèque d'un classeur (fiches `classeur_images`). */
  images: (classeurId: number) => ['classeur', 'images', classeurId] as const,
}
