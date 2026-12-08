# Robot Google de NeuroSpace

Le robot tourne dans **ton** compte Google, gratuitement, même quand l'appli est fermée.
Toutes les 10 minutes, si quelque chose a changé dans NeuroSpace, il met à jour dans ton Drive :

- **NeuroSpace - ma mémoire.txt** : la copie lisible que Claude consulte ;
- **NeuroSpace - sauvegarde.json** : la sauvegarde complète, pour restaurer (⚙ › Ne rien perdre) ;
- le dossier **NeuroSpace - images** : une copie de tes images.

Les infos cachées restent chiffrées partout : le robot ne peut pas les lire.

## Avant de commencer

Dans NeuroSpace, la **copie Google Drive** doit être activée (⚙ › Copie Google Drive), et l'appli doit être à jour (v0.12 ou plus) : c'est elle qui crée les deux fichiers que le robot met à jour.

## Installation (5 minutes, plutôt sur le PC)

1. Va sur [script.google.com](https://script.google.com) avec ton compte Google, puis **Nouveau projet**.
2. En haut à gauche, renomme le projet **NeuroSpace robot**.
3. Efface le contenu de `Code.gs` et colle tout le fichier [`neurospace-robot.gs`](neurospace-robot.gs). Enregistre (💾).
4. Roue dentée **Paramètres du projet** (à gauche) → coche **Afficher le fichier manifeste « appsscript.json » dans l'éditeur**.
5. Reviens dans l'**Éditeur** (`< >` à gauche), ouvre `appsscript.json`, efface tout et colle le fichier [`appsscript.json`](appsscript.json). Enregistre.
6. En haut, choisis la fonction **installer** puis **Exécuter**.
7. Google demande l'autorisation → **Examiner les autorisations** → ton compte.
   Comme c'est ton propre script, Google affiche « Google n'a pas validé cette application » :
   **Paramètres avancés** → **Accéder à NeuroSpace robot (non sécurisé)** → **Autoriser**.
8. Le journal affiche « Robot installé ». C'est fini.

## Bon à savoir

- Le robot lit Firebase avec ton compte Google : il ne lit **une seule** info par passage tant que rien n'a changé, pour rester dans l'offre gratuite.
- Chaque nuit vers 4 h, il relit tout et range le dossier d'images.
- Pour l'arrêter : fonction **desinstaller** → Exécuter.
- En cas de pépin sur les images : fonction **restaurerImages** → Exécuter. Elle remet dans NeuroSpace les images qui y manquent, sans rien écraser.
