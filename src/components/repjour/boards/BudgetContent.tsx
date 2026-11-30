import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import {
  fetchYearBudget,
  fetchBudgetYears,
  upsertBudget,
  deleteYearBudget,
} from '#/lib/repjour/services/daily.ts'
import { SkeletonTable } from '#/components/shared/skeleton/SkeletonTable.tsx'
import { MONTHS_LABELS, MONTHS_SHORT } from '#/lib/repjour/constants.ts'
import { fmt } from '#/lib/repjour/format.ts'
import type { MonthBudget } from '#/lib/repjour/types.ts'
import { Input } from '#/components/ui/input.tsx'
import { Button } from '#/components/ui/button.tsx'
import { log } from '#/lib/log.ts'
import { repjourKeys } from '#/lib/repjour/keys.ts'

/*
 * Onglet « Budget » de la gestion — porté de la source BudgetContent.
 *
 * Grille d'édition du budget annuel (HT) mois par mois : sélection de l'année,
 * ajout d'une année, saisie des objectifs (nuitées, TO, PM, RevPAR, room
 * revenue), puis `upsertBudget` (idempotent sur (year, month)) et
 * `deleteYearBudget` (suppression destructive gardée par assertWriteRole + RLS).
 * Édition/suppression gardées par la prop `readOnly` — seul l'admin les voit.
 *
 * Restylé du thème CLAIR source vers le thème DARK du Back Office (tokens
 * shadcn) : bg-white → bg-card, text-secondary → text-muted-foreground,
 * primary → primary, error → destructive, success → emerald (cf. mapping en
 * tête de styles/repjour.css).
 */

const currentYear = new Date().getFullYear()

function emptyBudget(year: number): MonthBudget[] {
  return Array.from({ length: 12 }, (_, i) => ({
    id: 0,
    year,
    month: i + 1,
    nuitees: 0,
    taux_occupation: 0,
    prix_moyen: 0,
    revpar: 0,
    room_revenue: 0,
  }))
}

function mergeBudgets(year: number, existing: MonthBudget[]): MonthBudget[] {
  const template = emptyBudget(year)
  return template.map((t) => {
    const found = existing.find((e) => e.month === t.month)
    return found ?? t
  })
}

export function BudgetContent({ readOnly = false }: { readOnly?: boolean }) {
  const queryClient = useQueryClient()
  // Années ajoutées à la main, pas encore sauvegardées : elles disparaissent à la
  // prochaine sauvegarde ou suppression, comme avant.
  const [anneesAjoutees, setAnneesAjoutees] = useState<number[]>([])
  const [anneeChoisie, setAnneeChoisie] = useState<number | null>(null)
  // Saisie en cours pour une année. Une relecture ne la remplace jamais : elle
  // n'est effacée que par une sauvegarde, une suppression ou un changement d'année.
  const [brouillon, setBrouillon] = useState<{
    year: number
    rows: MonthBudget[]
  } | null>(null)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  // Couleur portée par l'appelant : une erreur brute de la base (42501…) ne
  // contient pas « Erreur » et s'affichait en vert.
  const [messageErreur, setMessageErreur] = useState(false)
  const afficher = (texte: string, erreur = false) => {
    setMessage(texte)
    setMessageErreur(erreur)
  }
  const [showAddYear, setShowAddYear] = useState(false)
  const [newYear, setNewYear] = useState('')

  // Années ayant un budget : une ligne par mois budgété, petite liste.
  const anneesQ = useQuery({
    queryKey: repjourKeys.budgetAnnees(),
    queryFn: fetchBudgetYears,
  })
  // Liste affichée : celles de la base ; l'année courante si aucune (ou si la
  // lecture échoue) ; rien tant que la base n'a pas répondu.
  const anneesBase = anneesQ.data
    ? anneesQ.data.length > 0
      ? anneesQ.data
      : [currentYear]
    : anneesQ.isError
      ? [currentYear]
      : []
  const years = [...new Set([...anneesBase, ...anneesAjoutees])].sort()
  // Année courante si elle existe, sinon la dernière.
  const anneeParDefaut = years.includes(currentYear)
    ? currentYear
    : (years[years.length - 1] ?? currentYear)
  const year = anneeChoisie ?? anneeParDefaut
  const setYear = (y: number) => {
    setBrouillon(null)
    setAnneeChoisie(y)
  }

  // Budget de l'année affichée, lu une fois puis mis en cache.
  const budgetQ = useQuery({
    queryKey: repjourKeys.budgetAnnee(year),
    queryFn: () => fetchYearBudget(year),
  })
  const loading = budgetQ.isPending
  /* Échec de LECTURE du budget de l'année : le tableau n'est pas rendu.
   * Sans cela, une coupure réseau afficherait douze mois à zéro, et un clic sur
   * « Sauvegarder » écraserait le vrai budget (upsert des douze lignes). */
  const loadError = budgetQ.error
    ? budgetQ.error instanceof Error
      ? budgetQ.error.message
      : 'Lecture impossible'
    : null
  const budgets: MonthBudget[] =
    brouillon?.year === year
      ? brouillon.rows
      : budgetQ.data
        ? mergeBudgets(year, budgetQ.data)
        : []

  useEffect(() => {
    if (anneesQ.error) {
      log.error('repjour', 'chargement des années budget échoué', anneesQ.error)
    }
  }, [anneesQ.error])
  useEffect(() => {
    if (budgetQ.error) {
      log.error('repjour', 'chargement du budget annuel échoué', budgetQ.error)
    }
  }, [budgetQ.error])

  const updateField = (
    month: number,
    field: keyof MonthBudget,
    value: string,
  ) => {
    setBrouillon({
      year,
      rows: budgets.map((b) =>
        b.month === month ? { ...b, [field]: parseFloat(value) || 0 } : b,
      ),
    })
  }

  const handleSave = async () => {
    setSaving(true)
    afficher('')
    try {
      await upsertBudget(
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        budgets.map(({ id, ...rest }) => rest),
      )
      // Sans relecture : l'année a désormais un budget, donc figure dans la liste.
      queryClient.setQueryData<MonthBudget[]>(
        repjourKeys.budgetAnnee(year),
        budgets,
      )
      queryClient.setQueryData<number[]>(repjourKeys.budgetAnnees(), (prev) =>
        [...new Set([...(prev ?? []), year])].sort(),
      )
      setAnneesAjoutees([])
      setBrouillon(null)
      afficher('Budget sauvegardé')
    } catch (err) {
      afficher(err instanceof Error ? err.message : 'Erreur', true)
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteYear = async () => {
    if (
      !confirm(`Supprimer le budget ${year} ? Cette action est irréversible.`)
    )
      return
    setSaving(true)
    afficher('')
    try {
      await deleteYearBudget(year)
      queryClient.setQueryData<number[]>(repjourKeys.budgetAnnees(), (prev) =>
        (prev ?? []).filter((y) => y !== year),
      )
      queryClient.removeQueries({ queryKey: repjourKeys.budgetAnnee(year) })
      setAnneesAjoutees([])
      setBrouillon(null)
      const restantes =
        queryClient.getQueryData<number[]>(repjourKeys.budgetAnnees()) ?? []
      const maj = restantes.length > 0 ? restantes : [currentYear]
      setAnneeChoisie(maj[maj.length - 1])
      afficher(`Budget ${year} supprimé`)
    } catch (err) {
      afficher(err instanceof Error ? err.message : 'Erreur', true)
    } finally {
      setSaving(false)
    }
  }

  const handleAddYear = () => {
    const y = parseInt(newYear, 10)
    if (isNaN(y) || y < 2020 || y > 2099) {
      afficher('Année invalide (2020-2099)', true)
      return
    }
    if (years.includes(y)) {
      setYear(y)
      setShowAddYear(false)
      setNewYear('')
      return
    }
    setAnneesAjoutees((prev) => [...prev, y])
    setYear(y)
    setShowAddYear(false)
    setNewYear('')
    afficher('')
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-foreground">
          Budget annuel (HT)
        </h2>

        <div className="flex items-center gap-2">
          <select
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            aria-label="Choisir une année"
            disabled={years.length === 0}
            className="rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground disabled:opacity-50"
          >
            {years.length === 0 ? (
              <option value={year}>{year}</option>
            ) : (
              years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))
            )}
          </select>

          {!readOnly &&
            (showAddYear ? (
              <div className="flex items-center gap-1">
                <Input
                  type="number"
                  value={newYear}
                  onChange={(e) => setNewYear(e.target.value)}
                  placeholder="2027"
                  className="w-24"
                  autoFocus
                  onKeyDown={(e) => e.key === 'Enter' && handleAddYear()}
                />
                <Button size="sm" onClick={handleAddYear}>
                  OK
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setShowAddYear(false)
                    setNewYear('')
                  }}
                >
                  Annuler
                </Button>
              </div>
            ) : (
              <button
                onClick={() => {
                  const maxYear =
                    years.length > 0 ? Math.max(...years) : currentYear
                  setNewYear(String(maxYear + 1))
                  setShowAddYear(true)
                }}
                className="rounded-lg border border-dashed border-border px-3 py-2 text-sm text-muted-foreground transition-colors hover:border-primary hover:text-primary"
              >
                + Ajouter une année
              </button>
            ))}
        </div>
      </div>

      {loading ? (
        <SkeletonTable cols={5} rows={12} bounded={false} />
      ) : loadError ? (
        <div className="rounded-xl border border-border bg-card p-8 text-center">
          <p className="mb-3 text-4xl text-muted-foreground">—</p>
          <p className="text-lg font-medium text-foreground">
            Impossible de lire le budget {year}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Vérifie ta connexion et rouvre la page. Rien n'est affiché ici tant
            que le budget n'a pas été lu : un tableau à zéro pourrait être
            enregistre par-dessus le vrai budget.
          </p>
        </div>
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-border bg-card p-4">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className="px-2 py-2 text-left font-medium text-muted-foreground">
                    Mois
                  </th>
                  <th
                    className={`${readOnly ? 'text-center' : 'text-right'} px-2 py-2 font-medium text-muted-foreground`}
                  >
                    <span className={readOnly ? 'hidden sm:inline' : ''}>
                      Nuitées
                    </span>
                    {readOnly && <span className="sm:hidden">Nuit.</span>}
                  </th>
                  <th
                    className={`${readOnly ? 'text-center' : 'text-right'} px-2 py-2 font-medium text-muted-foreground`}
                  >
                    TO
                  </th>
                  <th
                    className={`${readOnly ? 'text-center' : 'text-right'} px-2 py-2 font-medium text-muted-foreground`}
                  >
                    PM
                  </th>
                  <th
                    className={`${readOnly ? 'text-center' : 'text-right'} px-2 py-2 font-medium text-muted-foreground ${readOnly ? 'hidden sm:table-cell' : ''}`}
                  >
                    RevPAR
                  </th>
                  <th
                    className={`${readOnly ? 'text-center' : 'text-right'} px-2 py-2 font-medium text-muted-foreground`}
                  >
                    <span className={readOnly ? 'hidden sm:inline' : ''}>
                      Room Rev
                    </span>
                    {readOnly && <span className="sm:hidden">CA</span>}
                  </th>
                </tr>
              </thead>
              <tbody>
                {budgets.map((b) => (
                  <tr key={b.month} className="border-b border-border/50">
                    <td className="whitespace-nowrap px-2 py-2 text-xs font-medium text-foreground">
                      {readOnly ? (
                        <>
                          <span className="hidden sm:inline">
                            {MONTHS_LABELS[b.month - 1]}
                          </span>
                          <span className="sm:hidden">
                            {MONTHS_SHORT[b.month - 1]}
                          </span>
                        </>
                      ) : (
                        MONTHS_LABELS[b.month - 1]
                      )}
                    </td>
                    {readOnly ? (
                      <>
                        <td className="px-2 py-2 text-center text-xs tabular-nums text-foreground">
                          {fmt.nuitees(b.nuitees)}
                        </td>
                        <td className="px-2 py-2 text-center text-xs tabular-nums text-foreground">
                          {fmt.pct(b.taux_occupation)}
                        </td>
                        <td className="px-2 py-2 text-center text-xs tabular-nums text-foreground">
                          {fmt.eur(b.prix_moyen)}
                        </td>
                        <td className="hidden px-2 py-2 text-center text-xs tabular-nums text-foreground sm:table-cell">
                          {fmt.eur(b.revpar)}
                        </td>
                        <td className="px-2 py-2 text-center text-xs tabular-nums text-foreground">
                          {fmt.eurInt(b.room_revenue)}
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="px-1 py-2">
                          <Input
                            type="number"
                            value={b.nuitees || ''}
                            placeholder="0"
                            onChange={(e) =>
                              updateField(b.month, 'nuitees', e.target.value)
                            }
                            className="h-8 text-right text-sm tabular-nums"
                          />
                        </td>
                        <td className="px-1 py-2">
                          <Input
                            type="number"
                            step="0.1"
                            value={b.taux_occupation || ''}
                            placeholder="0"
                            onChange={(e) =>
                              updateField(
                                b.month,
                                'taux_occupation',
                                e.target.value,
                              )
                            }
                            className="h-8 text-right text-sm tabular-nums"
                          />
                        </td>
                        <td className="px-1 py-2">
                          <Input
                            type="number"
                            step="0.1"
                            value={b.prix_moyen || ''}
                            placeholder="0"
                            onChange={(e) =>
                              updateField(b.month, 'prix_moyen', e.target.value)
                            }
                            className="h-8 text-right text-sm tabular-nums"
                          />
                        </td>
                        <td className="px-1 py-2">
                          <Input
                            type="number"
                            step="0.1"
                            value={b.revpar || ''}
                            placeholder="0"
                            onChange={(e) =>
                              updateField(b.month, 'revpar', e.target.value)
                            }
                            className="h-8 text-right text-sm tabular-nums"
                          />
                        </td>
                        <td className="px-1 py-2">
                          <Input
                            type="number"
                            value={b.room_revenue || ''}
                            placeholder="0"
                            onChange={(e) =>
                              updateField(
                                b.month,
                                'room_revenue',
                                e.target.value,
                              )
                            }
                            className="h-8 text-right text-sm tabular-nums"
                          />
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {!readOnly && (
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <Button onClick={handleSave} disabled={saving}>
                  {saving ? 'Sauvegarde...' : 'Sauvegarder'}
                </Button>
                {message && (
                  <span
                    className={`text-sm ${
                      messageErreur ? 'text-destructive' : 'text-emerald-500'
                    }`}
                  >
                    {message}
                  </span>
                )}
              </div>
              <Button
                variant="ghost"
                onClick={handleDeleteYear}
                disabled={saving}
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                Supprimer {year}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
