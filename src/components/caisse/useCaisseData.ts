import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Shift } from '#/lib/caisse/types.ts'
import { FUND_TARGET, SHIFTS } from '#/lib/caisse/constants.ts'
import {
  effectiveFundTarget,
  isCautionActiveOn,
} from '#/lib/caisse/cautions.ts'
import { hasCountedFund } from '#/lib/caisse/calc.ts'
import {
  fetchCautionsPeriode,
  fetchOldestSlot,
  fetchPreviousSheet,
  fetchRecentValidatedSlots,
  fetchSheet,
} from '#/lib/caisse/service.ts'
import { resolveDisplaySlot, slotKey, stepSlot } from '#/lib/caisse/periode.ts'
import { caisseKeys } from '#/lib/caisse/keys.ts'
import { pdjKeys } from '#/lib/pdj/keys.ts'
import { fetchOldestServiceDate } from '#/lib/pdj/service.ts'

/*
 * Lectures de la page de caisse (feuille, report du fond, cautions, bornes de
 * navigation), extraites de CaisseBoard sans changement : mêmes clés, mêmes
 * options, même ordre d'appel. Le composant garde son état, ses mutations et
 * son rendu.
 */
export function useCaisseData({
  now,
  selectedDate,
  selectedShift,
}: {
  now: Date
  selectedDate: string
  selectedShift: Shift
}) {
  // Shifts déjà clôturés (récents) : permet de sauter, au chargement, ceux qui
  // sont faits — l'hôtelier tombe sur celui qu'il doit remplir.
  const { data: validatedSlots } = useQuery({
    queryKey: caisseKeys.validatedRecent(),
    queryFn: fetchRecentValidatedSlots,
  })
  const validatedKeys = useMemo(
    () => new Set((validatedSlots ?? []).map((s) => slotKey(s.date, s.shift))),
    [validatedSlots],
  )
  // Slot à afficher : le courant, ou le suivant s'il est clôturé (jamais en
  // arrière — une nuit oubliée n'est pas reprise au chargement).
  const displaySlot = useMemo(
    () => resolveDisplaySlot(now, (d, s) => validatedKeys.has(slotKey(d, s))),
    [now, validatedKeys],
  )

  // Bornes de navigation. Haute : le slot à afficher (= le courant, ou le
  // suivant si le courant est clôturé) — on peut donc atteindre le shift à
  // remplir même s'il n'a pas encore commencé, mais pas au-delà. Basse : le plus
  // ancien enregistrement, ou — s'il n'existe pas ou n'est pas plus ancien — le
  // shift JUSTE AVANT (base vide : on remonte d'un cran pour amorcer le fond).
  const nowKey = slotKey(displaySlot.date, displaySlot.shift)
  // Bornes historiques figées pour la session : elles ne reculent qu'à la création
  // d'une feuille plus ancienne (couvert par `invalidate()` → préfixe ['caisse'])
  // ou à un import In-House rétroactif (préfixe ['pdj'] invalidé par l'import).
  const { data: oldestSlot } = useQuery({
    queryKey: caisseKeys.oldest(),
    queryFn: fetchOldestSlot,
    staleTime: Infinity,
    gcTime: 60 * 60_000,
  })
  // Plus ancien jour ayant un rapport In-House (PDJ) : la caisse doit pouvoir
  // remonter jusque-là pour saisir les caisses historiques, même sans caisse
  // encore créée sur ces jours (le contenu de la caisse suit la dispo In-House).
  const { data: oldestServiceDate } = useQuery({
    queryKey: pdjKeys.oldestServiceDate(),
    queryFn: fetchOldestServiceDate,
    staleTime: Infinity,
    gcTime: 60 * 60_000,
  })
  const prevSlot = stepSlot(displaySlot.date, displaySlot.shift, -1)
  // Borne basse = le PLUS ANCIEN parmi : le shift juste avant (amorçage du fond),
  // le slot de caisse le plus ancien, et le 1er shift du plus ancien jour In-House.
  const lowerCandidates: Array<{ date: string; shift: Shift }> = [prevSlot]
  if (oldestSlot) lowerCandidates.push(oldestSlot)
  if (oldestServiceDate)
    lowerCandidates.push({ date: oldestServiceDate, shift: SHIFTS[0] })
  const lowerSlot = lowerCandidates.reduce((min, s) =>
    slotKey(s.date, s.shift) < slotKey(min.date, min.shift) ? s : min,
  )
  const lowerKey = slotKey(lowerSlot.date, lowerSlot.shift)
  const curKey = slotKey(selectedDate, selectedShift)
  const atLatestSlot = curKey >= nowKey
  const atLowerBound = curKey <= lowerKey

  const { data: sheet, isError: sheetError } = useQuery({
    queryKey: caisseKeys.sheet(selectedDate, selectedShift),
    queryFn: () => fetchSheet(selectedDate, selectedShift),
  })

  // Brouillon jamais compté (fond vide) : à traiter comme une feuille neuve pour
  // le report du fond — il doit hériter du dernier shift réel, pas rester vide.
  const emptyDraft =
    sheet != null && sheet.status === 'draft' && !hasCountedFund(sheet)
  // Le couple courant attend un report du fond : aucune feuille, ou brouillon
  // vide. Pilote UNIFORMÉMENT le chargement de la précédente, l'attente
  // d'hydratation et l'état « prêt » (sinon la condition se réécrit à 3 endroits).
  const needsCarry = sheet === null || emptyDraft

  /* Fond de caisse à reporter : feuille précédente RÉELLE.
   *
   * Chargée SYSTÉMATIQUEMENT depuis le 2026-09-21, et non plus seulement quand
   * `needsCarry` est vrai. `needsCarry` se déduit de `sheet` : la conditionner
   * créait une cascade — on attendait la feuille courante pour décider s'il
   * fallait lire la précédente, soit un aller-retour réseau complet de plus
   * avant que la page ne devienne éditable (`ready`, plus bas).
   *
   * Le calcul est simple : la lecture rend au plus douze lignes, la mesure du
   * 2026-09-21 donne ~96 ms par aller-retour vers la base. On paie donc une
   * petite lecture parfois inutile pour supprimer une attente toujours réelle.
   * Les deux requêtes partent maintenant dans la même salve. */
  const { data: prevSheet, isLoading: prevLoading } = useQuery({
    queryKey: caisseKeys.prev(selectedDate, selectedShift),
    queryFn: () => fetchPreviousSheet(selectedDate, selectedShift),
  })

  // Prêt = feuille chargée ET, pour une nouvelle feuille, le report du fond de
  // caisse (feuille précédente) réglé — évite d'éditer avant hydratation. On
  // gate sur le CHARGEMENT (pas la donnée) : une requête « précédente » en échec
  // n'empêche pas la saisie (on repart alors d'un comptage vide).
  // Cautions utiles au seul jour affiché (fond effectif + liste affichée) :
  // une période d'un jour, pas la table entière (fetchCautionsPeriode).
  const { data: cautions = [], isPending: cautionsPending } = useQuery({
    queryKey: caisseKeys.cautions(selectedDate, selectedDate),
    queryFn: () => fetchCautionsPeriode(selectedDate, selectedDate),
  })
  const ready =
    sheet !== undefined &&
    !(needsCarry && prevLoading) &&
    /*
     * ⚠ AJOUTÉ le 2026-09-24. Les cautions étaient lues HORS de cette garde :
     * `cautions` valait `[]` au premier rendu du contenu, donc le fond de
     * caisse attendu s'affichait à 150 € — sa valeur SANS caution — avant de se
     * corriger tout seul quelques centaines de millisecondes plus tard. Et avec
     * lui l'écart de caisse, puisque le comptage inclut les enveloppes actives.
     *
     * Ce n'est pas un saut de mise en page : c'est un MONTANT FAUX affiché sur
     * une feuille de caisse, que l'hôtelier peut lire et noter avant qu'il ne
     * change. Même famille que les faux états vides de la facturation.
     *
     * `isPending` et non la présence de la donnée : sur erreur de lecture, la
     * page doit s'ouvrir quand même (fond de base, sans caution) plutôt que de
     * rester en squelette.
     */
    !cautionsPending

  // Cautions clients : TOUTES (actives ET remboursées, table de petite taille) —
  // nécessaire pour recalculer le fond effectif d'une date passée (D4). Le fond
  // attendu n'est JAMAIS une valeur stockée : il se recalcule en direct pour le
  // jour affiché, ce qui permet à une caution ajoutée en retard de corriger
  // automatiquement l'affichage d'une feuille déjà clôturée (voir
  // plan/caisse-cautions/00-INDEX.md, D4).
  const effectiveTarget = useMemo(
    () => effectiveFundTarget(cautions, selectedDate, FUND_TARGET),
    [cautions, selectedDate],
  )
  // Cautions VRAIMENT actives ce jour-là (composent le fond effectif affiché,
  // cf. closeIssues plus bas).
  const activeCautions = useMemo(
    () => cautions.filter((c) => isCautionActiveOn(c, selectedDate)),
    [cautions, selectedDate],
  )
  // Cautions à AFFICHER pour le jour affiché : les actives, PLUS celles
  // remboursées CE jour-là précisément (borne exclusive de isCautionActiveOn :
  // une caution remboursée aujourd'hui ne compte plus dans le fond dès
  // aujourd'hui, mais doit rester visible pour repérer une erreur de saisie du
  // jour et pouvoir la remettre en cours — sans ce deuxième critère, un
  // remboursement disparaîtrait aussitôt de l'écran).
  const visibleCautions = useMemo(
    () =>
      cautions.filter(
        (c) =>
          isCautionActiveOn(c, selectedDate) || c.refundedDate === selectedDate,
      ),
    [cautions, selectedDate],
  )

  return {
    validatedSlots,
    displaySlot,
    nowKey,
    lowerSlot,
    lowerKey,
    curKey,
    atLatestSlot,
    atLowerBound,
    sheet,
    sheetError,
    prevSheet,
    prevLoading,
    emptyDraft,
    needsCarry,
    ready,
    cautions,
    effectiveTarget,
    activeCautions,
    visibleCautions,
  }
}
