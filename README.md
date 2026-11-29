# Mes Mangas

Appli web installable (PWA) pour lister ses mangas et suivre les prochains tomes sortis en France.

- **Données des tomes** : catalogue de la BnF (API SRU publique, sans clé).
- **Secours** : Google Books quand la BnF ne répond pas, avec une clé API personnelle saisie dans le menu ⋮ (gardée sur le téléphone, jamais dans le code).
- **Collection** : enregistrée sur le téléphone (localStorage). Export / import en `.json` via le menu ⋮.
- **Sauvegarde GitHub** (facultative) : après chaque changement, la collection est copiée dans `MesMangas/mangas.json` d'un dépôt privé. Dans le menu ⋮, indiquer `compte/dépôt` et un jeton *fine-grained* limité à ce dépôt (permission *Contents* : lecture et écriture). Le jeton reste sur le téléphone. « Restaurer depuis GitHub » recharge la collection, par exemple sur un nouveau téléphone.
- **Sorties** : l'appli vérifie la BnF au plus toutes les 12 h et signale les nouveaux tomes. Les dates annoncées ailleurs se saisissent à la main dans la fiche de la série.
- **Scan** : code-barres ISBN au dos du tome (Chrome Android, en HTTPS).

Aucune dépendance, aucun build : `index.html`, `app.js`, `parse.js`, `style.css`, `sw.js`, `manifest.webmanifest`.

## Tests

```
node test.mjs
```

Vérifie la lecture des titres et des ISBN (`parse.js`) sur des cas réels.

## Tester sur l'ordinateur

```
npx http-server -p 4173 -c-1
```

puis ouvrir http://localhost:4173.

## Mettre en ligne (GitHub Pages)

1. Créer un dépôt GitHub et y pousser ces fichiers.
2. Settings → Pages → Source : branche `main`, dossier `/ (root)`.
3. Ouvrir l'adresse `https://<compte>.github.io/<dépôt>/` dans Chrome sur Android → menu ⋮ → **Installer l'application**.
