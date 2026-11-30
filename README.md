# Mes Mangas

Appli web installable (PWA) pour lister ses mangas et suivre les prochains tomes sortis en France.

- **Données des tomes** : catalogue de la BnF (API SRU publique, sans clé).
- **Secours** : Google Books quand la BnF ne répond pas, avec une clé API personnelle saisie dans le menu ⋮ (gardée sur le téléphone, jamais dans le code).
- **Collection** : enregistrée sur le téléphone (localStorage). Export / import en `.json` via le menu ⋮.
- **Synchronisation GitHub** (facultative) : la collection est partagée entre tes appareils via `MesMangas/mangas.json` d'un dépôt privé. Chaque changement est envoyé (20 s après, ou quand l'appli passe en arrière-plan) et les changements faits ailleurs sont récupérés à l'ouverture. Si les deux côtés ont changé, les modifications sont réunies information par information (`merge.js`) : un tome coché sur un appareil reste coché ; une série supprimée l'est partout ; si la même information a changé des deux côtés, l'appareil qui synchronise gagne. Dans le menu ⋮, indiquer `compte/dépôt` et un jeton *fine-grained* limité à ce dépôt (permission *Contents* : lecture et écriture). Le jeton reste sur l'appareil. Sur un nouvel appareil, il suffit de saisir le dépôt et le jeton.
- **Sorties** : l'appli vérifie la BnF au plus toutes les 12 h et signale les nouveaux tomes. Les dates annoncées ailleurs se saisissent à la main dans la fiche de la série.
- **Scan** : code-barres ISBN au dos du tome (Chrome Android, en HTTPS).

Aucune dépendance, aucun build : `index.html`, `app.js`, `parse.js`, `merge.js`, `style.css`, `sw.js`, `manifest.webmanifest`.

## Tests

```
node test.mjs
```

Vérifie la lecture des titres et des ISBN (`parse.js`) sur des cas réels, et la fusion de la synchro (`merge.js`).

## Tester sur l'ordinateur

```
npx http-server -p 4173 -c-1
```

puis ouvrir http://localhost:4173.

Données d'essai (sur l'ordinateur seulement, la vraie collection n'est pas touchée) : ajouter `?data=worst` à l'adresse (ou `demo`, `empty`, `one`, `huge`). Un sélecteur en bas de l'écran passe de l'une à l'autre ; les jeux sont dans `dev-fixtures.js`.

## Mettre en ligne (GitHub Pages)

1. Créer un dépôt GitHub et y pousser ces fichiers.
2. Settings → Pages → Source : branche `main`, dossier `/ (root)`.
3. Ouvrir l'adresse `https://<compte>.github.io/<dépôt>/` dans Chrome sur Android → menu ⋮ → **Installer l'application**.
