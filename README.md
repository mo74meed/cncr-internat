# Internat & Résidanat — Checklist Programme

Application web **100% statique** (HTML, CSS, JavaScript, JSON) pour suivre votre progression sur les **437 sujets** du Programme Commun des Concours d'Internat & Résidanat (Médecine — Décembre 2026).

## Fonctionnalités
- **Tableau de bord** : anneau de progression global, barre de maîtrise multi-segments, objectif quotidien, série de jours consécutifs, compte à rebours (Admissibilité / Admission), progression par phase et par rubrique.
- **Programme (437 sujets)** : 3 vues (Accordéon, Tableau compact, Cartes), onglets Admissibilité / Admission, spécialités chirurgicales structurées, sujets liés, recherche instantanée insensible aux accents (`/`), filtres combinables.
- **Suivi à 4 niveaux** : Non vu → Lu → Consolidé → Maîtrisé, favoris, difficiles, fréquents au concours, notes personnelles auto-sauvegardées.
- **Révision espacée (SRS)** : file automatique « À réviser aujourd'hui » (J+1, J+3, J+7, J+21).
- **Planning automatique** : calcul du rythme quotidien selon vos dates de concours.
- **100% statique & hors connexion** : fonctionne directement via `file://` (grâce à `programme-data.js`), sur GitHub Pages (`programme.json`), et installable en PWA (`manifest.json` + `sw.js`).
- **Thème clair par défaut** avec mode sombre optionnel, vue imprimable, sauvegarde/import JSON.

## Mise en ligne sur GitHub Pages
1. Allez dans **Settings → Pages** de ce dépôt.
2. Sous **Build and deployment**, choisissez **Deploy from a branch**.
3. Sélectionnez la branche `main` et le dossier `/ (root)`, puis cliquez sur **Save**.
