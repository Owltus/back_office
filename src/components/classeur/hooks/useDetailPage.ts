import { useMutation } from '@tanstack/react-query'
import { useNavigate, useParams } from '@tanstack/react-router'

import {
  useChapter,
  useClasseur,
  useInvaliderClasseur,
  useItem,
} from '#/components/classeur/hooks/useClasseur.ts'
import { useDroitsClasseur } from '#/components/classeur/hooks/useDroitsClasseur.ts'
import { updateItem } from '#/lib/classeur/service.ts'
import type {
  DocumentInput,
  SignatureSheetInput,
  TrackingSheetInput,
} from '#/lib/classeur/service.ts'
import {
  DEFAULT_REGISTRY_NAME,
  buildEstablishment,
} from '#/lib/classeur/naming.ts'
import type { ChapterItem, ItemKind } from '#/lib/classeur/types.ts'

/*
 * Hook partagé par les quatre pages de détail (document, feuille de suivi,
 * feuille de signature, intercalaire) — porté de Registre
 * (`lib/hooks/useDetailPage.ts`) sur TanStack Router + TanStack Query.
 *
 * Routes servies : `/classeur/$classeurId/$chapterId/{document,suivi,
 * signature,intercalaire}.$id`. Les trois paramètres sont lus en `strict:
 * false` (le hook ne connaît pas la route qui l'appelle) et convertis en
 * nombres ; un identifiant invalide donne `NaN`, que les lectures refusent
 * (`enabled`) et que `itemIntrouvable` signale.
 *
 * L'élément seul est lu (`useItem`, `fetchItem`) : le chapitre entier, corps
 * de tous ses documents compris, n'est plus chargé pour une page de détail.
 */

type Patch = Partial<DocumentInput & TrackingSheetInput & SignatureSheetInput>

export type ItemOf<TKind extends ItemKind> = Extract<
  ChapterItem,
  { kind: TKind }
>['data']

export function useDetailPage<TKind extends ItemKind>(kind: TKind) {
  const params: Record<string, string | undefined> = useParams({
    strict: false,
  })
  const classeurId = Number(params.classeurId)
  const chapterId = Number(params.chapterId)
  const id = Number(params.id)
  const navigate = useNavigate()
  const { canWrite } = useDroitsClasseur(classeurId)

  /** Cible du bouton « Retour » : la page du chapitre. */
  const backTo = '/classeur/$classeurId/$chapterId' as const
  const backParams = {
    classeurId: String(classeurId),
    chapterId: String(chapterId),
  }
  const goBack = () => navigate({ to: backTo, params: backParams })

  // Un seul élément (`fetchItem`), pas le chapitre : la navigation ne dépend
  // pas des autres éléments (aucun précédent / suivant sur ces pages).
  const elementQ = useItem(kind, id)
  const item = (elementQ.data ?? null) as ItemOf<TKind> | null
  const itemIntrouvable = elementQ.isSuccess && elementQ.data === null

  const classeurQ = useClasseur(classeurId)
  const classeur = classeurQ.data ?? null
  const classeurName = classeur?.name ?? DEFAULT_REGISTRY_NAME
  const establishment = buildEstablishment(classeur)

  const chapterQ = useChapter(chapterId)
  const chapter = chapterQ.data ?? null

  const invalider = useInvaliderClasseur()
  const update = useMutation({
    mutationFn: (patch: Patch) => updateItem(kind, id, patch),
    onSuccess: () => invalider(),
  })

  return {
    id,
    chapterId,
    classeurId,
    navigate,
    backTo,
    backParams,
    goBack,
    /** L'élément, `null` tant qu'il n'est pas chargé ou s'il est introuvable. */
    item,
    itemIntrouvable,
    /** Garde de chargement : `isPending`, jamais `isSuccess`. */
    isPending: elementQ.isPending,
    isError: elementQ.isError,
    error: elementQ.error,
    classeur,
    classeurName,
    establishment,
    chapter,
    /** `update.mutateAsync(patch)` écrit puis invalide `classeurKeys.all`. */
    update,
    canWrite,
  }
}
