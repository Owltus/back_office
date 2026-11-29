/**
 * Journal console : un seul point d'entrée pour les erreurs et les
 * avertissements. Le premier argument donne le module d'origine ; il est
 * affiché entre crochets, en tête, comme `[pdj]`. Les autres arguments
 * sont transmis tels quels à la console.
 */
export const log = {
  error(scope: string, ...args: unknown[]): void {
    console.error(`[${scope}]`, ...args)
  },
  warn(scope: string, ...args: unknown[]): void {
    console.warn(`[${scope}]`, ...args)
  },
}
