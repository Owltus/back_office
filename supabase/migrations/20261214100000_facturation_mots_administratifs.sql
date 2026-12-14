-- 2026-12-14 — Facturation : effacer les mots ADMINISTRATIFS déjà appris (audit à
-- sept agents, `plan/facturation-mots-pertinents-2026-12-13/8-audit-sept-agents.md`).
-- Décision utilisateur du 2026-12-14 : « Les effacer ». DÉFINITIF.
-- L'app ne retient ni ne lit plus ces mots (`ADMINISTRATIF`, wordpool.ts, même liste).
-- Ils quittent le journal (`deltas`, `lignes[].mots`) et les deux nuages. Rien
-- d'autre ne change : imputations, montants, refus, lignes.
do $$
declare
  v_mots text[] := array['siret','siren','rcs','ape','naf','capital','social','societe','sas','sarl','sasu','eurl','siege','immatriculee','registre','commerce','tribunal','greffe','intracommunautaire','intracom','iban','bic','swift','banque','bancaire','bancaires','domiciliation','virement','cheque','prelevement','mandat','echeance','echeances','reglement','reglements','paiement','paiements','payer','acompte','solde','penalite','penalites','retard','interets','taux','legal','legale','indemnite','forfaitaire','recouvrement','escompte','conditions','condition','generales','reserve','propriete','loi','decret','adresse','ladresse','telephone','tel','fax','mail','email','courriel','www','http','com','contact','facturation','facturee','factures','emission','emise','emis','periode','designation','description','libelle','quantite','qte','unite','unites','unit','montants','totaux','base','bases','hors','taxe','taxes','exigible','debits','encaissement','encaissements','rue','avenue','boulevard','bis','cedex','france','compte','clients','numeros','nombre','duplicata','original','copie','merci','cordialement','madame','monsieur','votre','vous','nous','tout','toute','tous','toutes','non','oui','soit','selon','suivant','ainsi','dont','lors','entre','apres','avant','etc','eco','participation','contribution'];
begin
  update public.facturation_learned_docs d
     set deltas = coalesce(d.deltas, '{}'::jsonb) - v_mots,
         lignes = case
           when d.lignes is null or jsonb_typeof(d.lignes) <> 'array' then d.lignes
           else (select coalesce(jsonb_agg(
                    case when l.v ? 'mots' and jsonb_typeof(l.v -> 'mots') = 'object'
                         then jsonb_set(l.v, '{mots}', (l.v -> 'mots') - v_mots)
                         else l.v end order by l.i), '[]'::jsonb)
                   from jsonb_array_elements(d.lignes) with ordinality l(v, i))
         end
   where coalesce(d.deltas, '{}'::jsonb) ?| v_mots
      or exists (select 1 from jsonb_array_elements(
                   case when jsonb_typeof(d.lignes) = 'array' then d.lignes else '[]'::jsonb end) l(v)
                  where jsonb_typeof(l.v -> 'mots') = 'object' and (l.v -> 'mots') ?| v_mots);
  delete from public.facturation_wordpool where token = any (v_mots);
  delete from public.facturation_wordpool_emetteur where token = any (v_mots);
end $$;
