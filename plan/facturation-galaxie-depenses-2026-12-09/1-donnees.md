# Étape 1 — Agrégat des dépenses dans la base

## Objectif

Une lecture unique, bornée par période, qui rend les totaux HT par compte
comptable, code analytique et fournisseur. Le calcul se fait dans la base,
seuls les totaux voyagent.

## Fichiers

- `supabase/migrations/<date>_facturation_depenses.sql` (ajout seul)
- `supabase/tests/06_facturation_depenses.test.sql`
- `src/lib/facturation/cloudService.ts`, `keys.ts`

## Travail

1. Fonction `public.facturation_depenses(p_du date, p_au date)` en
   `security invoker`, `stable`, `search_path` vide : déplie `codes`, lit
   `comptes->>code` (repli : compte unique du code au référentiel, sinon
   « compte non choisi »), `(montants->>code)::numeric` ; rend compte,
   libellé du compte, code, libellé du code, section, fournisseur (clé et nom
   affiché), total HT, nombre de factures (distinct `hash`), nombre de
   factures sans montant (jamais comptées à 0). Période sur `created_at`
   (date du tampon, seule date connue) ; bornes obligatoires.
2. pgTAP : lecteur de la page voit, sans droit ne voit rien, anon refusé ;
   facture à plusieurs codes jamais comptée deux fois ; sans montant à part ;
   repli du compte.
3. Client : `fetchDepenses(du, au)`, clé `facturationKeys.depenses(du, au)`
   (préfixe `facturation`, déjà hors du cache disque).

## Contrôle /borg

RLS respectée par la fonction (invoker) ; aucune donnée écrite ; garde des
lectures (`garde.test.ts`) verte.
