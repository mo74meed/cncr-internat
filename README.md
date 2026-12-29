# Internat & Résidanat — Checklist Programme

Application web **100% statique** (HTML, CSS, JavaScript, JSON) pour suivre votre progression sur les **437 sujets** du Programme Commun des Concours d'Internat & Résidanat (Médecine — Décembre 2026).

## Fonctionnalités
- **Séance du jour** : révisions en attente et nouveaux sujets proposés (vos « fréquents » et « difficiles » d'abord, puis les rubriques les moins entamées).
- **Séance guidée** : un sujet à la fois, sans distraction.
- **Carte du programme** : les 437 sujets sur un écran, par niveau ou par points faibles.
- **Concours blanc** : un sujet par rubrique, chronométré, avec historique des scores.
- **Plan d’exposé** : rubriques vides à remplir, selon le type de question.
- **Rappel agenda** (.ics) et **checklist papier** imprimable.
- **Révision espacée notée** : Oublié / Difficile / Bien / Facile, paliers J+1 · 3 · 7 · 21 · 45 · 90, jamais planifiée après le concours.
- **Tirage au sort** : un sujet au hasard avec chronomètre, puis auto-évaluation.
- **Programme (437 sujets)** : liste, tableau, cartes ; recherche multi-mots insensible aux accents (y compris dans les notes) ; marquage « Lu » d'une spécialité entière.
- **Suivi** : 4 niveaux, favoris, difficiles, fréquents, notes, sujets liés, bouton « Annuler ».
- **Planning** : rythme par phase, prévision des révisions, historique d'activité et séries.
- **Sauvegarde** : export, fusion entre appareils, restauration, export CSV.
- **Hors connexion** : installable (PWA), polices incluses, aucune requête externe ; fonctionne aussi en `file://`.

Vos données restent dans le navigateur (`localStorage`, clé `internat_residanat_state_v1`).

## Développement
Aucune compilation. Logique dans `core.js`, interface dans `app.js`.

```
node --test tests/core.test.js
python3 -m http.server
```

Après une modification de `programme.json`, régénérez `programme-data.js`. Pour forcer le renouvellement du cache hors connexion, incrémentez `CACHE` dans `sw.js`.

## Mise en ligne
Chaque `push` sur `main` déploie le site via `.github/workflows/static.yml` (Settings → Pages → Source : GitHub Actions).
