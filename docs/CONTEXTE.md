# NeuroSpace — contexte du projet (pour reprendre le travail)

*Mis à jour le 8 décembre 2026, version en ligne v0.14.*

## En bref

NeuroSpace est le « deuxième cerveau » d'Antoine : une bibliothèque personnelle, qui peut devenir énorme, de tout ce qu'il sait. Antoine a parfois des soucis de mémoire, donc le but est de **retrouver une info en quelques secondes**. Chaque info est un point lumineux sur fond noir, et les points s'assemblent en amas par sujet, comme des neurones, en 2D ou en 3D.

- **Appli :** https://retrotiti.github.io/NeuroSpace/ (appli web installable, téléphone d'abord, PC ensuite)
- **Code :** dépôt GitHub `Retrotiti/NeuroSpace`, branche `main`. Chaque envoi sur `main` publie l'appli tout seul (GitHub Actions → GitHub Pages).
- **Site racine :** dépôt `Retrotiti/Retrotiti.github.io` (renvoi vers NeuroSpace, plus le fichier `.well-known/assetlinks.json` pour l'appli Android).
- **Documents de conception :** [conception v1](https://claude.ai/artifact/XQj5aMuNND4rHf3gT1cYeX) et [plan v2](https://claude.ai/artifact/AtsDefVpNi2VznVw1jAEvz).
- **Firebase :** projet `neurospace-3b50e` (offre gratuite Spark, sans carte bancaire), connexion Google, Firestore en `europe-west9`.
- Antoine code avec Claude. Il ne code pas lui-même, mais il fait les réglages de comptes (Firebase, GitHub, Google Cloud) en étant guidé pas à pas.

## Décisions d'Antoine

- Interface **entièrement en français**, pensée d'abord pour le téléphone (Samsung Android, Chrome).
- Deux styles : **Ordinateur** par défaut (vieux terminal : majuscules espacées, police IBM Plex Mono, écran cathodique, démarrage façon BIOS) et **Classique** (police Inter).
- Palette : noir dominant, rouge `#e0322b`, rouge foncé `#7a1410`, une touche de bleu `#3b82f6`. Couleurs d'écran rétro en option : phosphore vert, ambre, bleu IBM.
- Le cerveau s'ouvre **en 2D**, la 3D est en option. Aucun sujet créé au départ.
- Infos cachées : déverrouillage par **empreinte** ou **code**, reverrouillage automatique après **2 minutes**.
- Synchro téléphone ↔ PC avec le **compte Google**. Une copie dans **Google Drive** permet à Claude de lire les infos.
- Révisions : **1 à 2 infos à la fois, environ toutes les 8 h**. Images : **10 au maximum par info**.
- Android : **APK installé directement**, pas de Play Store.
- Les « petits plus » sont choisis par Claude, avec les sons rétro coupés par défaut.

## Ce qui est fait (étapes 1 à 11)

1. **Mise en place :** appli installable (PWA), connexion Google, Firestore avec cache hors ligne. Règles de sécurité : chaque compte n'accède qu'à `users/{uid}/**`.
2. **Infos et sujets :** titre (seul champ obligatoire), texte, sujet, sous-sujets, importance de 1 à 5, favori. Listes Toutes, Récentes, Favoris et À organiser, filtre par sujet. Synchro en direct, marche sans réseau.
3. **Retrouver :** barre de recherche sans accents, tous les mots obligatoires (titre avant sujet avant texte), mots surlignés. Filtres par importance minimale et par période.
4. **Cerveau 2D/3D** (canvas maison, sans librairie) : amas par sujet reliés à leur noyau, liens entre infos, influx animés, positions stables, sphères en relief, brume de profondeur. Console « Console neuronale » : `ajouter`, `chercher`, `viser`, `synapse`, `chemin a > b`, `hasard`, `sante`, `reviser`, `2d`, `3d`, `effacer`.
5. **Infos cachées :** une clé maîtresse AES-GCM 256 créée sur l'appareil, rangée verrouillée par le code (PBKDF2, 600 000 tours) et par l'empreinte (passkey + extension PRF). Le titre, le texte et les images sont chiffrés. Le sujet, l'importance, les liens et les dates restent visibles.
6. **Noter vite :** « Partager → NeuroSpace » depuis les autres applis (texte, liens, images), dictée vocale 🎤 en français, raccourcis d'icône (Nouvelle, Dicter, Rechercher, Console, Réviser).
7. **Texte enrichi :** lecture d'abord, puis ✎ pour modifier. Gras, titres, listes, cases à cocher qu'on coche en lecture, liens web, `[[Titre]]` vers une autre info (qui crée une synapse ; si l'info n'existe pas encore, le lien la crée). Barre de mise en forme au-dessus du texte.
8. **Images :** photo ou galerie, réduites en WebP (1600 px, environ 150 Ko), un document Firestore par image, chiffrées pour les infos cachées. Visionneuse plein écran, vignettes dans la liste et le cerveau.
9. **Ne rien perdre :**
   - corbeille de 30 jours, avec « Annuler » juste après la suppression ;
   - historique des 10 dernières versions de chaque info ;
   - sauvegarde complète `NeuroSpace - sauvegarde.json` dans Drive, et restauration qui n'ajoute que ce qui manque ;
   - robot Google (Apps Script) qui tient la copie Drive à jour toutes les 10 minutes.
10. **Mémoire active :**
    - « Tu te souviens ? » : répétition espacée sur 1, 3, 7, 21, 60 puis 120 jours, pour les infos d'importance 4-5 ou marquées « À retenir » ;
    - souvenir du jour ;
    - liens suggérés (mots rares en commun) ;
    - rappels par notification en option (synchro périodique de Chrome).
11. **Petits plus :** naissance animée d'une info, éclair quand on crée une synapse, double appui sur un noyau pour plonger dans le sujet, le cerveau qui respire pendant la synchro, écrans rétro, réglage des lignes de balayage, carte d'activité sur un an, sons rétro.

## En cours : étape 12, vraie appli Android (APK)

- Le dépôt `Retrotiti.github.io` est prêt : `.nojekyll`, `index.html` qui renvoie vers `/NeuroSpace/`, et un `.well-known/assetlinks.json` **provisoire (`[]`)**.
- Antoine utilise **Android Studio** (plus PWABuilder). Le projet est dans le dossier `android/` de ce dépôt (Trusted Web Activity, modèle Bubblewrap), avec son guide pas à pas `android/LISEZMOI.md`.
- **Prochaine action d'Antoine :** ouvrir `android/` dans Android Studio, créer la clé `neurospace.keystore` (alias `neurospace`, à garder précieusement), générer l'APK signé, puis envoyer à Claude l'APK ou l'empreinte SHA-256.
- **Ensuite, Claude :** mettre l'empreinte dans `.well-known/assetlinks.json` du dépôt `Retrotiti.github.io`, publier, puis guider l'installation. Antoine pourra alors désinstaller la version installée depuis Chrome : ses données restent dans son compte.

## Technique

- **Pile :** TypeScript + Vite + vite-plugin-pwa (service worker maison `src/sw.ts`, stratégie injectManifest), Firebase Auth (Google, popup) et Firestore (cache persistant de 300 Mo).
- **Fichiers :**
  - `main.ts` : écrans, actions, mémoire active, coffre, Drive, corbeille ;
  - `store.ts` : données Firestore ;
  - `brain.ts` : le cerveau ;
  - `coffre.ts` : chiffrement ;
  - `drive.ts` : copie et sauvegarde Drive ;
  - `texte.ts` : texte enrichi ;
  - `images.ts` : compression et visionneuse ;
  - `sons.ts` ;
  - `background.ts` : fond animé de l'écran de connexion ;
  - `sw.ts` : hors ligne, partage, rappels ;
  - `style.css`.
- **Données Firestore** (toutes sous `users/{uid}/`) :
  - `infos/{id}` : titre, texte, sujetId, importance, favori, retenir, rev, liens[], images[], miniature, cachee, chiffre, creeLe, consulteLe, modifieLe, majLe, supprimeLe ;
  - `sujets/{id}` : nom, couleur, parentId ;
  - `images/{id}` : `donnees` en base64, ou `chiffre` pour une info cachée ;
  - `historique/{infoId}` ;
  - `meta/coffre` : les clés verrouillées ;
  - `meta/drive` : les ids des fichiers Drive ;
  - `meta/etat` : la date de dernière modification et les purges, pour le robot.
- **Google Drive :** autorisation `drive.file`, avec l'ID client `814128557356-vdt89g8kuk2pdd1r6o5d0i74iuo2kcth.apps.googleusercontent.com`. L'appli crée « NeuroSpace - ma mémoire.txt » (copie lisible) et « NeuroSpace - sauvegarde.json ». L'autorisation Google ne dure qu'une heure : un ☁ rouge apparaît alors et un appui la renouvelle. Le robot (`robot/`) évite ce souci.
- **Claude et NeuroSpace :** il est noté dans la mémoire de Claude qu'il doit chercher les infos personnelles d'Antoine dans « NeuroSpace - ma mémoire.txt » (connecteur Google Drive), sans qu'Antoine ait à le préciser.
- **Tests :** `npx vite` puis `http://localhost:5173/?demo` (données d'exemple en mémoire, sans compte) ou `?demo=1500` (test de charge). Captures Playwright en 390 × 844. Toujours lancer `npm run build` avant d'envoyer.
- **Habitudes :** messages de commit en français, un commit par étape, numéro de version affiché en bas des réglages (constante `VERSION` dans `main.ts`).

## Pas encore vérifié sur le vrai téléphone

- Le **robot Google** : il n'est peut-être pas encore installé (guide dans `robot/LISEZMOI.md`).
- Les **notifications** de révision et les **sons**.
- Le **partage d'images** depuis la galerie : Android doit d'abord mettre à jour l'appli installée.

## Idées pour plus tard

- Poser une question en langage naturel à une IA sur ses infos (jamais sur les infos cachées).
- Importer depuis d'autres applis (Keep, Samsung Notes, Obsidian).
- Mise à jour de l'APK : augmenter `versionCode` dans `android/app/build.gradle`, puis signer avec la même clé dans Android Studio.
