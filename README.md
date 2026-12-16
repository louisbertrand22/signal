# signal
AURA TECH NEWS

[Activer Supabase](supabase/README.md) — configuration GitHub et Vercel, import automatique du fil et tests des droits d’accès.

[Ouvrir Signal](https://signal-chi-plum.vercel.app/). Vercel déploie automatiquement chaque push sur la branche `main` en production.

Ouvrir `index.html` avec `feed.js` dans le même dossier pour le mode local. Sur Vercel, `npm run build` produit le site dans `dist/`. Avec les variables Supabase configurées, la connexion par e-mail permet de retrouver son angle CEO ou DSI, ses likes et ses favoris sur plusieurs appareils.

## Veille automatisée

Le workflow **Veille Signal** s’exécute à la minute 17 toutes les six heures UTC, manuellement depuis Actions ou après une modification du collecteur sur main. Par défaut, il écrit les nouvelles fiches dans `feed.js` et pousse sur main. Avec le secret `SUPABASE_DB_URL`, il écrit les cartes directement en base. Les minutes Actions et le cache dépendent des quotas du dépôt.

Les sources sont les flux officiels OpenAI, Google DeepMind, AWS et Microsoft Security ainsi que la page publique des modèles Anthropic. Le collecteur sélectionne au maximum une nouveauté par source et par cycle parmi les six publications les plus récentes des 60 derniers jours. Il déduplique par URL. Deux articles différents sur le même événement peuvent apparaître. Les annonces modèles sont identifiées par la source et des mots-clés.

Qwen3 1.7B Q8 fonctionne sur CPU via llama.cpp. Il reçoit uniquement le titre, le fournisseur et l’extrait public. Le code fournit le lien et la date. Les cartes apparaissent automatiquement dans « À relire » après des contrôles de format et de langue. Cet onglet public apparaît dès qu’une carte attend une relecture. Après vérification, corriger la fiche puis passer `reviewed` à `true` dans la table `ai_analysis` en mode connecté ou dans `feed.js` en mode local. Une source indisponible produit un avertissement et les anciennes cartes restent disponibles.

## Exécution locale

Utiliser Python 3.12 sur Ubuntu x64 ou Windows x64, depuis la racine du dépôt. Aucune clé API à configurer.

```sh
python collect.py --preview
python collect.py --limit 1
python collect.py
```

La première commande teste les flux seuls. Les suivantes génèrent respectivement une carte au maximum ou un cycle complet. Le premier traitement télécharge le [modèle Qwen](https://huggingface.co/Qwen/Qwen3-1.7B-GGUF) de 1,83 Go et [llama.cpp](https://github.com/ggml-org/llama.cpp/releases/tag/b13377) dans `.runtime/` et vérifie leurs empreintes SHA-256. Le serveur local écoute sur 127.0.0.1:18764 pendant le traitement. Lancer un seul collecteur à la fois.
