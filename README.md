# signal
AURA TECH NEWS

[Préparer Supabase](supabase/README.md) — migrations SQL, import du fil et tests des droits d’accès.

[Ouvrir Signal](https://signal-chi-plum.vercel.app/). Vercel déploie automatiquement chaque push sur la branche `main` en production.

Ouvrir `index.html` dans un navigateur avec `feed.js` dans le même dossier. Les favoris et le rôle sont propres au navigateur et à l’adresse de la page. Pour suivre la version distante depuis une copie locale, faire `git pull --ff-only` puis recharger la page.

## Veille automatisée

Le workflow **Veille Signal** s’exécute à la minute 17 toutes les six heures UTC, manuellement depuis Actions ou après une modification du collecteur sur main. Il écrit uniquement les nouvelles fiches dans `feed.js`. Les minutes Actions et le cache dépendent des quotas du dépôt. Le jeton intégré de GitHub Actions doit pouvoir pousser sur main.

Les sources sont les flux officiels OpenAI, Google DeepMind, AWS et Microsoft Security ainsi que la page publique des modèles Anthropic. Le collecteur sélectionne au maximum une nouveauté par source et par cycle parmi les six publications les plus récentes des 60 derniers jours. Il déduplique par URL. Deux articles différents sur le même événement peuvent apparaître. Les annonces modèles sont identifiées par la source et des mots-clés.

Qwen3 1.7B Q8 fonctionne sur CPU via llama.cpp. Il reçoit uniquement le titre, le fournisseur et l’extrait public. Le code fournit le lien et la date. Les cartes apparaissent automatiquement dans « À relire » après des contrôles de format et de langue. Cet onglet public apparaît dès qu’une carte attend une relecture. Pour la passer dans le fil principal, vérifier la source, corriger les champs dans `feed.js`, ajouter `"reviewed": true` à l’objet en conservant son identifiant et son URL puis enregistrer le changement sur main. Une source indisponible produit un avertissement et les anciennes cartes restent disponibles.

## Exécution locale

Utiliser Python 3.12 sur Ubuntu x64 ou Windows x64, depuis la racine du dépôt. Aucune clé API à configurer.

```sh
python collect.py --preview
python collect.py --limit 1
python collect.py
```

La première commande teste les flux seuls. Les suivantes génèrent respectivement une carte au maximum ou un cycle complet. Le premier traitement télécharge le [modèle Qwen](https://huggingface.co/Qwen/Qwen3-1.7B-GGUF) de 1,83 Go et [llama.cpp](https://github.com/ggml-org/llama.cpp/releases/tag/b13377) dans `.runtime/` et vérifie leurs empreintes SHA-256. Le serveur local écoute sur 127.0.0.1:18764 pendant le traitement. Lancer un seul collecteur à la fois.
