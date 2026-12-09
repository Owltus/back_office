# Décisions — apprendre l'imputation à la ligne

## A. Questions pour l'utilisateur

| #   | Question                                                                                                                                     | Choix                                                                                                                                         | Étape | Ce qui en dépend                                                                                     |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---------------------------------------------------------------------------------------------------- |
| D1  | La base locale montre 1 facture sur 40 avec plusieurs imputations. Faut-il mesurer la prod (lecture seule, avec ton accord) avant de bâtir ? | **(A)** oui, une lecture du journal de prod (nombre de codes par facture, par émetteur) / (B) non, je sais que ça arrive                      | 1     | l'ampleur du chantier ; si le multi-imputation est rare, l'apprentissage par émetteur suffit presque |
| D2  | Facture à UNE seule imputation : le montant reste obligatoire ?                                                                              | **(A)** pré-rempli avec le total HT lu, modifiable, un clic suffit / (B) obligatoire au clic / (C) facultatif                                 | 3     | la friction du flux Ctrl + Entrée                                                                    |
| D3  | Scan sans montant cliquable : on tamponne avec un montant tapé ?                                                                             | **(A)** oui, appris SANS ligne (la facture entière, poids réduit) / (B) oui, rien n'est appris en mots                                        | 3, 4  | ce que valent les scans pour l'apprentissage                                                         |
| D4  | Les nuages actuels sont mélangés.                                                                                                            | **(A)** reconstruire les nuages par émetteur depuis les factures du journal à UN seul code, laisser les autres de côté / (B) repartir de zéro | 7     | le démarrage du nouveau moteur                                                                       |
| D5  | Montant à 0 ou négatif (avoir) : accepté ?                                                                                                   | **(A)** oui, appris comme les autres / (B) refusé                                                                                             | 3     | les avoirs                                                                                           |
| D6  | Un refus = une imputation PROPOSÉE puis retirée. Une imputation ajoutée à la main puis retirée ne compte pas.                                | **(A)** oui / (B) les deux comptent                                                                                                           | 5     | le poids des refus                                                                                   |
| D7  | Désignation sur plusieurs lignes, montant en face d'une seule :                                                                              | **(A)** remonter les lignes de texte sans montant juste au-dessus, au plus 2 / (B) la seule ligne du montant                                  | 2     | la précision des mots appris                                                                         |
| D8  | Seuil pour proposer une imputation :                                                                                                         | **(A)** fixé par le banc (le meilleur compromis justes / en trop / manquantes), écrit dans le code / (B) réglable à l'écran                   | 6     | rien d'autre                                                                                         |
| D9  | Nouvelle désignation trouvée mal : corriger ?                                                                                                | **(A)** un clic sur une autre ligne du PDF la remplace / (B) pas de correction, la ligne est juste ignorée si elle est douteuse               | 3     | l'écran                                                                                              |

## B. Réponses par défaut (réversibles, décision de l'assistant à confirmer)

Les **(A)** en gras. Rien n'est exécuté avant les réponses.

## C. Révision datée

**2026-12-09, réponse de l'utilisateur sur D1** : pas de lecture de la prod.
L'outil vient d'être lancé, très peu de factures pour le moment. Jusqu'ici une
seule imputation était choisie par facture, faute d'avoir compris le
fonctionnement ; la majorité des factures auront une seule imputation, mais
plusieurs imputations arriveront souvent et doivent être bien traitées.
Conséquences : D1 = (B) ; le banc s'appuie surtout sur les factures générées
(le journal réel est trop petit pour conclure) ; D2 (facture à une
imputation, la plus fréquente) compte d'autant plus : zéro friction ajoutée.

**2026-12-09, « revois le plan et lance-le »** : D2 à D9 = réponses par défaut
**(A)**, acceptées par l'utilisateur. Exécution lancée.

Revue du plan avant exécution (assistant) :

- Étapes 1 et 4 menées en parallèle (indépendantes) ; 2 après 1 (elle réutilise
  le générateur de factures du banc).
- Le banc garde ses chiffres dans `1-banc-de-mesure.md` ; chaque étape du
  moteur les reprend pour comparer.
- Aucun commit par les agents d'exécution : l'assistant relit puis commite
  chaque étape (`pnpm commit`), jamais de push.
