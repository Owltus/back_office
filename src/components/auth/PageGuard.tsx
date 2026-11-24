import { useState } from 'react'
import type { ReactNode } from 'react'
import { Navigate, useRouterState } from '@tanstack/react-router'
import { RefreshCw, ShieldAlert } from 'lucide-react'

import { useAuth } from '#/components/auth/AuthContext.tsx'
import { atLeast, PAGE_BY_KEY } from '#/lib/permissions/index.ts'
import { homePage } from '#/lib/permissions/navigation.ts'
import type { PageKey, PageLevel } from '#/lib/permissions/index.ts'
import { PageContainer } from '#/components/shared/PageContainer.tsx'
import { RouteSkeleton } from '#/components/shared/skeleton/RouteSkeleton.tsx'
import { Button } from '#/components/ui/button.tsx'

/**
 * Squelette de page tant que session/profil/permissions ne sont pas résolus —
 * réserve la place du board (barre PageHeader + contenu). La forme suit la route
 * (`RouteSkeleton`) : évite le saut spinner → contenu au premier accès.
 */
function GuardSkeleton({
  pathname,
  recherche,
}: {
  pathname: string
  recherche: string
}) {
  return (
    <PageContainer>
      <RouteSkeleton pathname={pathname} recherche={recherche} />
    </PageContainer>
  )
}

/**
 * Message affiché à un utilisateur connecté qui n'a accès à AUCUNE page — donc
 * pas de page d'accueil vers laquelle le rediriger.
 */
export function NoAccessNotice() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-24 text-center">
      <ShieldAlert className="size-10 text-muted-foreground" />
      <div className="space-y-1">
        <p className="text-base font-medium text-foreground">
          Aucune page accessible
        </p>
        <p className="max-w-sm text-sm text-muted-foreground">
          Votre compte n'a accès à aucune page pour le moment. Contactez un
          administrateur pour obtenir des accès.
        </p>
      </div>
    </div>
  )
}

/**
 * Droits ILLISIBLES (revue du 2026-09-28) : une erreur de lecture qui n'est
 * pas une panne (jeton refusé, réponse inattendue…) laissait les gardes
 * conclure « aucun accès » ou « aucun rôle » — une affirmation fausse. On
 * dit ce qui se passe et on propose de relire.
 */
export function AccessReadErrorNotice() {
  const { refreshProfile } = useAuth()
  const [enCours, setEnCours] = useState(false)
  const [echec, setEchec] = useState(false)
  const relire = () => {
    setEnCours(true)
    setEchec(false)
    refreshProfile()
      .catch(() => setEchec(true))
      .finally(() => setEnCours(false))
  }
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-24 text-center">
      <ShieldAlert className="size-10 text-muted-foreground" />
      <div className="space-y-1">
        <p className="text-base font-medium text-foreground">
          Vos accès n'ont pas pu être lus
        </p>
        <p className="max-w-sm text-sm text-muted-foreground">
          {echec
            ? 'Nouvel échec. Réessayez dans un instant, ou reconnectez-vous.'
            : 'Réessayez dans un instant.'}
        </p>
      </div>
      <Button variant="outline" onClick={relire} disabled={enCours}>
        <RefreshCw className={enCours ? 'animate-spin' : undefined} />
        Réessayer
      </Button>
    </div>
  )
}

/**
 * Garde de route PAR PAGE. Remplace `ProtectedRoute` (rôle global) pour les
 * pages du registre `PAGES` : vérifie que l'utilisateur a au moins le niveau `min` sur
 * `page`. Sinon → redirection vers sa première page accordée (ou écran « aucun
 * accès » s'il n'en a aucune). Un grade admin a 'gestion' partout.
 *
 * `min` reste 'lecture' pour les pages : le raffinement des actions (écriture /
 * gestion) est appliqué DANS les boards, pas ici. La garde ne fait que « voir
 * ou pas ».
 *
 * Ordre des vérifications :
 *   1. `loading` → squelette (session pas encore résolue) ;
 *   2. `!user` → redirection vers `/login` ;
 *   3. niveau insuffisant MAIS profil/permissions en cours de résolution →
 *      squelette (ne pas rediriger à tort avant d'avoir les droits) ;
 *   4. niveau insuffisant confirmé → accueil accordé, ou « aucun accès » ;
 *   5. sinon → `children`.
 *
 * ERGONOMIQUE : la sécurité réelle des écritures reste assurée par les RLS
 * (`get_page_level`) côté Supabase.
 */
export function PageGuard({
  page,
  min = 'lecture',
  children,
}: {
  page: PageKey
  min?: PageLevel
  children: ReactNode
}) {
  const {
    user,
    loading,
    profileLoading,
    permissionsLoading,
    permsResolved,
    backendDown,
    authReadError,
    permissions,
    grade,
    profile,
  } = useAuth()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const recherche = useRouterState({ select: (s) => s.location.searchStr })

  if (loading)
    return <GuardSkeleton pathname={pathname} recherche={recherche} />
  if (!user) return <Navigate to="/login" replace />

  if (!atLeast(permissions, grade, page, min)) {
    // Droits pas encore résolus, OU backend en panne sans jamais avoir eu les
    // droits de ce compte : squelette (le bandeau de statut explique pourquoi).
    // Jamais « Aucune page accessible » sur une simple panne.
    if (profileLoading || permissionsLoading || (backendDown && !permsResolved))
      return <GuardSkeleton pathname={pathname} recherche={recherche} />
    // Droits jamais obtenus pour ce compte à cause d'une ERREUR (hors panne) :
    // « aucun accès » serait faux, on le dit et on propose de relire.
    if (!permsResolved && authReadError !== null)
      return <AccessReadErrorNotice />
    // MÊME source d'ordre que la racine et la Navbar (`profiles.page_order`),
    // sans quoi les deux notions d'accueil divergeraient et se renverraient la
    // balle. `homePage` dérive de l'ordre DÉJÀ filtré par les droits : elle ne
    // peut donc pas désigner une page interdite, et ne relit jamais la
    // préférence brute — c'est ce qui interdit la boucle de redirection.
    const home = homePage(permissions, grade, profile?.page_order)
    return home ? (
      <Navigate to={PAGE_BY_KEY[home].route} replace />
    ) : (
      <NoAccessNotice />
    )
  }

  return <>{children}</>
}
