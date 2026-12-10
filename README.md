# D&D Beyond Players (extension Owlbear Rodeo)

Colle le lien D&D Beyond d'un perso : son jeton apparaît sur la carte Owlbear avec son avatar et ses stats (PV, CA, initiative, vitesse, caractéristiques, sauvegardes, passifs, DD des sorts, états). Les PV se mettent à jour tout seuls quand le joueur les change sur D&D Beyond.

Aucune installation de logiciel, aucune étape de build : ce sont des fichiers HTML/JS statiques à héberger n'importe où.

---

## Ce que ça fait

| Où | Action |
|---|---|
| **Panneau « D&D Beyond »** (icône en haut à gauche dans Owlbear) | Colle le lien, puis **Créer le jeton** (posé au centre de l'écran, à la bonne taille, avec l'avatar D&D Beyond) ou **Lier à la sélection** (garde ton propre jeton, sélectionné sur la carte). Le panneau liste les persos de la scène avec PV, CA, initiative et Perception passive. |
| **Bibliothèque Owlbear** | Un jeton créé est aussi ajouté à *mes personnages* d'Owlbear (en bas de l'écran) : tu peux le poser dans d'autres scènes et changer son image avec les outils d'Owlbear. Désactivable dans les réglages MJ. |
| **Liaison automatique par nom** | La room retient les persos déjà ajoutés ou liés. Un jeton qui porte le même nom (posé depuis la bibliothèque, copié d'une autre scène, ou ton image renommée) est relié tout seul à la fiche. Désactivable dans les réglages MJ. |
| **Clic droit sur un jeton lié** → *Fiche D&D Beyond* | Fiche compacte directement dans le menu. |
| **Clic droit sur n'importe quel jeton** → *Lier à D&D Beyond* | Tu gardes ton propre visuel de jeton et tu y rattaches les stats. |
| **Clic droit sur plusieurs jetons liés** → *Actualiser* | Recharge leurs stats d'un coup. |
| **Synchro auto** (toutes les 30 s, sur le poste du MJ) | Les PV, la CA et les états suivent D&D Beyond. |
| **Avec l'extension « Battle Board »** | Le jeton arrive avec ses PV, sa CA et sa vitesse déjà remplis. Ajoute-le au combat avec le clic droit de Battle Board (*Add to initiative*) : il garde ses stats. Un jeton déjà en combat est corrigé à la synchro suivante. |
| **Avec l'extension « Dynamic Fog »** (officielle) | Le jeton reçoit une lumière à bord flou (*Edge : Soft*) dont le rayon est sa vision dans le noir. Un perso sans vision dans le noir n'en reçoit pas. Posée une seule fois : si tu la modifies ou la retires, l'extension n'y retouche plus. Désactivable dans les réglages MJ. |
| **Attachments d'états** (bibliothèque d'Owlbear) | Les états de la fiche D&D Beyond (Empoisonné, À terre…) sont posés sur le jeton avec les attachments d'Owlbear, et retirés quand le joueur les enlève. Une seule configuration : *Réglages (MJ)* → *Attachments d'états* → **Choisir…**, puis sélectionne tous les attachments d'états. Les attachments que tu poses à la main ne sont jamais retirés. |
| **Jetons ronds** (avec le proxy) | L'avatar est découpé en disque avec un liseré. Désactivable dans les réglages MJ si le jeton apparaît vide. Ne s'applique qu'aux nouveaux jetons. |
| **Avec l'extension « Stat Bubbles for D&D »** | La barre de PV et la CA s'affichent directement sur le jeton. |

---

## Prérequis côté joueurs

Chaque joueur passe son perso en **Public** sur D&D Beyond :
*Edit* → *Home* → *Character Privacy* → **Public**.

---

## Installation (≈ 10 min, une seule fois)

Owlbear charge une extension depuis une adresse web : il faut héberger ce dossier. GitHub Pages est gratuit.

### 1. Héberger sur GitHub Pages

1. Sur github.com : **New repository** → nom `ddb-owlbear` → *Public* → *Create*.
   ⚠️ Owlbear lit les chemins de `manifest.json` à partir de la **racine du domaine**. Ils commencent donc par `/ddb-owlbear/`. Si tu choisis un autre nom de dépôt, remplace `ddb-owlbear` par ce nom dans les 4 chemins de `manifest.json`.
2. **Add file → Upload files** : glisse **tous les fichiers de ce dossier** → *Commit*.
   (`worker.js` ne sert pas ici, mais il ne gêne pas.)
3. **Settings → Pages** → *Source : Deploy from a branch* → branche `main`, dossier `/ (root)` → *Save*.
4. Attends 1 à 2 minutes. Vérifie que cette adresse affiche bien du JSON :
   `https://TON-PSEUDO.github.io/ddb-owlbear/manifest.json`

### 2. L'ajouter dans Owlbear

1. Sur owlbear.rodeo : **profil → Extensions → +**.
2. Colle l'adresse du `manifest.json` → *Add*.
3. Dans ta room : menu des extensions → active **D&D Beyond Players**.

### 3. Le proxy (probablement nécessaire)

D&D Beyond n'autorise pas toujours les autres sites à lire ses fiches depuis le navigateur. Si l'ajout affiche « Le navigateur bloque l'accès direct à D&D Beyond », crée ce relais gratuit :

1. Compte gratuit sur **dash.cloudflare.com**.
2. **Workers & Pages → Create → Create Worker** → nom `ddb-proxy` → *Deploy*.
3. **Edit code** : efface tout, colle le contenu de `worker.js` → *Deploy*.
4. Copie l'adresse du worker (`https://ddb-proxy.TON-PSEUDO.workers.dev`). En l'ouvrant dans le navigateur, tu dois voir « Proxy D&D Beyond → Owlbear : OK ».
5. Dans Owlbear : panneau **D&D Beyond** → *Réglages (MJ)* → colle l'adresse → **OK**.

**Variante : relier le dépôt GitHub au lieu de coller le code.** Dans Cloudflare, *Create → Import a repository* → choisis ce dépôt. Le fichier `wrangler.jsonc` indique à Cloudflare d'exécuter `worker.js`, et chaque `git push` redéploie le proxy. Le nom du worker dans Cloudflare doit être identique au champ `name` de `wrangler.jsonc` (`ddb-owlbear`).

Le réglage est stocké dans la room : les joueurs n'ont rien à configurer. Le proxy ne relaie que les fiches D&D Beyond et les avatars hébergés par D&D Beyond. Il refuse toute autre adresse.

Le proxy sert aussi à afficher l'**avatar** du perso sur le jeton. Sans lui, le jeton utilise souvent l'image par défaut (`token.png`), car Owlbear exige des images qui autorisent l'accès depuis un autre site.

---

## Tester en local (optionnel, pour modifier le code)

Owlbear accepte une extension servie depuis `localhost`, à condition que le serveur autorise le CORS :

```sh
npx http-server --cors -c-1 -p 5173
```

Puis ajoute `http://localhost:5173/manifest.json` dans Owlbear (profil → Extensions → +). Recharge la room après chaque modification.

Attention : en local, les fichiers sont servis à la racine (`localhost:5173/index.html`) et non sous `/ddb-owlbear/`. Retire temporairement le préfixe `/ddb-owlbear` des chemins de `manifest.json` (sans le committer).

---

## Dépannage

| Symptôme | Cause / solution |
|---|---|
| « Perso introuvable ou privé » | Le perso n'est pas en **Public** sur D&D Beyond, ou le lien est faux. |
| « Le navigateur bloque l'accès direct… » | Configure le proxy (étape 3). |
| « Impossible de joindre le proxy… » | L'adresse du proxy est fausse, ou le worker n'est pas déployé. Ouvre-la dans le navigateur pour vérifier. |
| Le jeton a l'image par défaut | Avatar inaccessible sans proxy (voir étape 3), ou perso sans avatar. |
| Icône vide, ou « Impossible de trouver l'adresse IP du serveur de pseudo.github.ioindex.html » | Les chemins de `manifest.json` doivent commencer par `/NOM-DU-DEPOT/` (voir étape 1). |

---

## Limites à connaître

- **Pas d'API officielle.** L'extension lit l'adresse interne que D&D Beyond utilise pour ses propres fiches. Ça marche aujourd'hui, mais une mise à jour du site peut tout casser. Leurs conditions d'utilisation ne prévoient pas cet usage : à réserver à un usage perso entre amis, à tes risques.
- **Stats recalculées.** D&D Beyond ne fournit pas les totaux, seulement les éléments de la fiche. L'extension recalcule PV, CA, sauvegardes, passifs, initiative et vitesse (armures, boucliers, Défense sans armure, objets harmonisés, maîtrises, expertise, Touche-à-tout…). C'est juste pour la grande majorité des persos. Si un chiffre diffère, utilise la **surcharge de CA ou de PV** dans D&D Beyond : l'extension la respecte.
- **Synchro intelligente.** Une stat n'est recopiée vers Battle Board ou Stat Bubbles que quand elle **change sur D&D Beyond**. Des dégâts saisis dans Battle Board restent en place, jusqu'à ce que le joueur modifie ses PV sur D&D Beyond : c'est alors la valeur de D&D Beyond qui l'emporte. Pour tout gérer à la main sur la carte, décoche la synchro auto.
- **La synchro tourne sur le poste du MJ.** Si le MJ n'a pas la room ouverte, rien ne se met à jour.

---

## Fichiers

| Fichier | Rôle |
|---|---|
| `manifest.json` | Déclaration de l'extension pour Owlbear |
| `index.html`, `panel.js` | Panneau principal (ajout, liste, réglages MJ) |
| `background.html`, `background.js` | Menus clic droit et synchro auto (tourne en arrière-plan) |
| `sheet.html`, `sheet.js` | Fiche compacte dans le menu clic droit |
| `link.html` | « Lier à D&D Beyond » pour un jeton existant |
| `ddb.js` | Lecture de la fiche D&D Beyond et calcul des stats |
| `common.js` | Code partagé : réglages, création et mise à jour des jetons |
| `theme.js`, `style.css` | Apparence (suit le thème clair / sombre d'Owlbear) |
| `token.png`, `icon.svg` | Jeton par défaut et icône |
| `worker.js`, `wrangler.jsonc` | Proxy Cloudflare (étape 3) et sa config |

Le SDK Owlbear est chargé depuis un CDN (`@owlbear-rodeo/sdk@3.1.0` via jsDelivr), d'où l'absence de `package.json`.
