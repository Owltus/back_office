-- Doublon par numéro (2026-12-17) : les factures numérotées d'un fournisseur
-- se lisent par son émetteur (`fetchNumerosEmetteur`). Ajout seul.
create index facturation_versions_issuer_numero_idx
  on public.facturation_versions (issuer, version desc) where numero is not null;
