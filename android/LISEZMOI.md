# NeuroSpace pour Android : fabriquer l'APK avec Android Studio

Ce dossier est un projet Android Studio tout prêt. Il ne contient pas une copie de l'appli :
il ouvre **https://retrotiti.github.io/NeuroSpace/** en plein écran, sans barre d'adresse
(technique « Trusted Web Activity » de Google, qui utilise Chrome). Chaque mise à jour du site
arrive donc toute seule dans l'appli Android, sans refaire d'APK.

Déjà réglé dans le projet :

- nom **NeuroSpace**, identifiant `io.github.retrotiti.neurospace` ;
- icônes de l'appli (normale, adaptative, notification) et écran de démarrage noir ;
- barres du téléphone en noir ;
- **Partager → NeuroSpace** depuis les autres applis (texte, liens, images) ;
- raccourcis par appui long sur l'icône : Nouvelle, Dicter, Rechercher, Console
  (Android en permet 4, « Réviser » reste accessible dans l'appli) ;
- notifications (rappels de révision).

---

## Étape 1 : installer Android Studio (une seule fois)

1. Aller sur https://developer.android.com/studio et cliquer sur **Download Android Studio**.
2. Installer en laissant tous les choix par défaut.
3. Au premier lancement, l'assistant propose une installation **Standard** : la choisir,
   accepter les licences (**Accept** sur chaque ligne), puis **Finish**. Il télécharge
   le nécessaire (plusieurs minutes).

## Étape 2 : récupérer le projet

1. Sur https://github.com/Retrotiti/NeuroSpace, bouton vert **Code** → **Download ZIP**.
2. Décompresser le ZIP (clic droit → Extraire tout).
3. Dans Android Studio : **Open** (ou menu **File → Open**), puis choisir le dossier
   **`android`** qui se trouve dans `NeuroSpace-main`. Pas le dossier `NeuroSpace-main`
   lui-même : bien le sous-dossier `android`.
4. Si une fenêtre demande de faire confiance au projet : **Trust Project**.
5. Attendre que la barre en bas à droite ait fini (« Gradle sync »). La première fois,
   ça peut prendre 5 à 10 minutes.
   - S'il propose de mettre à jour un outil (« Android Gradle Plugin », « Upgrade ») :
     on peut accepter, ou cliquer sur **Don't remind me again**. Les deux marchent.
   - Si un message rouge apparaît, faire une capture d'écran et l'envoyer à Claude.

## Étape 3 : créer la clé et fabriquer l'APK signé

La clé de signature prouve que l'appli vient de toi. **Il faut la garder précieusement** :
sans elle, impossible d'installer une mise à jour par-dessus l'appli (il faudrait
désinstaller et reconnecter son compte).

1. Menu **Build → Generate Signed App Bundle or APK…**
   (selon la version : **Build → Generate Signed App Bundle / APK…**).
2. Choisir **APK**, puis **Next**.
3. Sous « Key store path », cliquer sur **Create new…** et remplir :
   - **Key store path** : cliquer sur l'icône dossier, aller dans **Documents**, créer un
     dossier `NeuroSpace-cle`, et nommer le fichier `neurospace.keystore`.
     Ne pas le mettre dans le dossier du projet.
   - **Password** et **Confirm** : un mot de passe (le même partout, c'est plus simple).
   - **Alias** : `neurospace`
   - **Password** (de la clé) : le même mot de passe.
   - **Validity (years)** : `50`
   - **First and Last Name** : ton nom (le reste peut rester vide).
   - **OK**.
4. Cocher **Remember passwords** si proposé, puis **Next**.
5. Choisir **release**, puis **Create** (ou **Finish**).
6. Quand c'est fini, une bulle « APK(s) generated successfully » apparaît en bas à droite :
   cliquer sur **locate**. Le fichier est `app-release.apk` (dans `android/app/release/`).

**À sauvegarder tout de suite** (clé USB + Google Drive par exemple) : le fichier
`neurospace.keystore` et une note avec le mot de passe et l'alias `neurospace`.

## Étape 4 : envoyer l'empreinte à Claude

Le téléphone n'affiche l'appli sans barre d'adresse que si le site
`retrotiti.github.io` « reconnaît » la clé. Claude a besoin de son empreinte SHA-256.

**Le plus simple :** envoyer le fichier `app-release.apk` à Claude dans la conversation.
Claude lit l'empreinte dedans. L'APK ne contient que la partie publique de la clé :
aucun risque.

**Autre façon :** dans Android Studio, onglet **Terminal** (en bas), coller cette ligne
puis Entrée, et taper le mot de passe :

- Windows :
  `& "C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe" -list -v -keystore "$HOME\Documents\NeuroSpace-cle\neurospace.keystore" -alias neurospace`
- Mac :
  `"/Applications/Android Studio.app/Contents/jbr/Contents/Home/bin/keytool" -list -v -keystore ~/Documents/NeuroSpace-cle/neurospace.keystore -alias neurospace`

Copier la ligne qui commence par **SHA256:** (une suite comme `AB:12:CD:…`) et l'envoyer
à Claude. Claude met alors à jour `.well-known/assetlinks.json` sur le site.

## Étape 5 : installer l'APK sur le téléphone

1. Envoyer `app-release.apk` sur le téléphone (par Google Drive, mail à soi-même ou câble USB).
2. Sur le téléphone, l'ouvrir. Android demande d'autoriser l'installation depuis cette appli
   (Drive, Mes fichiers…) : **Paramètres → Autoriser**, puis revenir et **Installer**.
   Si Play Protect affiche un avertissement : **Plus de détails → Installer quand même**.
3. Ouvrir NeuroSpace et se connecter avec le compte Google habituel : toutes les infos
   reviennent, elles sont dans le compte.
4. Une fois que tout marche, on peut supprimer l'ancienne icône NeuroSpace installée depuis
   Chrome (appui long → Désinstaller). Les données ne sont pas perdues.

Si une barre d'adresse apparaît en haut de l'appli, c'est que le lien avec le site n'est pas
encore reconnu : attendre quelques minutes après la mise à jour de `assetlinks.json`,
puis fermer et rouvrir l'appli. Sinon, prévenir Claude.

## Plus tard : faire une mise à jour de l'APK

Rarement utile, puisque le site se met à jour tout seul. Si besoin (nouveau raccourci,
nouvelle icône…), Claude modifie ce dossier et augmente `versionCode` dans
`app/build.gradle`. Ensuite, refaire l'étape 3 en choisissant **Choose existing…** avec
**la même clé** `neurospace.keystore`, puis installer le nouvel APK par-dessus l'ancien.

---

*Projet généré à partir du modèle officiel Bubblewrap de Google (androidbrowserhelper 2.8.0).
`twa-manifest.json` garde les réglages, pour pouvoir le régénérer.*
