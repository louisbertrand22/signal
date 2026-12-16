# Signal sur Supabase

Le site et le collecteur utilisent encore `feed.js`. Cette préparation est destinée à un projet Supabase neuf. Le dépôt ne contient aucun identifiant de connexion.

## Initialisation dans le SQL Editor

Une seule personne exécute les fichiers suivants, dans cet ordre, avec le rôle postgres. Pour chaque migration, exécuter le fichier entier une seule fois. Si vous choisissez le déploiement par Supabase CLI, appliquez les deux migrations avec la CLI à la place des étapes 1 et 2.

1. [Créer les tables, les règles RLS, la vue et le déclencheur Auth](migrations/20261216000100_signal.sql).
2. [Enregistrer les cinq flux actifs](migrations/20261216000200_sources.sql).
3. Récupérer la dernière version de main et exécuter `python supabase/import_feed.py` depuis la racine du dépôt. Ouvrir le fichier [import_feed.sql](import_feed.sql) ainsi actualisé et exécuter son contenu dans le SQL Editor. La version fournie contient les 13 cartes du 16 décembre 2026. Vérifier les fichiers SQL générés avant exécution.
4. Vérifier les résultats avec les requêtes ci-dessous. Sur la base initiale, on attend 13 cartes, 0 en attente, 5 sources actives. Les autres éditeurs sont conservés comme sources historiques.
5. Sur une base de test, lancer [les tests des permissions](tests/access.sql) en une seule fois. Le script crée deux comptes de test dans une transaction annulée à la fin.

```sql
select count(*) as cartes, count(*) filter (where pending) as a_relire
from public.signal_feed;
select count(*) as flux_actifs from public.sources where enabled;
select * from public.signal_feed where not pending order by date desc, id limit 20;
```

L’import est transactionnel. Il ajoute les cartes manquantes, ignore les identifiants et URL déjà présents et préserve les corrections faites en base. Il ne synchronise ni les modifications ni les suppressions de cartes existantes. Lors du basculement, refaire un import depuis main et rapprocher les corrections intervenues entre les deux imports.

## Contrat pour le développement

| Objet | Usage |
| --- | --- |
| `auth.users` | Supabase Auth gère les identités et les mots de passe. |
| `profiles` | Créé à l’inscription ou pour les comptes existants. Seul le propriétaire peut lire son profil et modifier `display_name` ou `preferred_role` (CEO par défaut, DSI possible). |
| `sources` | Éditeur, URL de collecte et activation. Les URL sont publiques et doivent rester sans secret. |
| `articles` | Identifiant texte de la carte, éditeur, URL unique, date et catégorie ai, models, cloud ou cyber. |
| `ai_analysis` | Une synthèse par article, titre, impacts, modèle facultatif, indicateurs de génération et de relecture. |
| `signal_feed` | Vue publique au format du fil, avec les clés CEO et DSI. Filtrer sur `pending = false` pour le fil principal et `true` pour « À relire ». Les deux vues sont accessibles publiquement comme dans la maquette. |
| `likes` et `bookmarks` | Actions privées et uniques par utilisateur et par carte. Envoyer seulement `article_id` à l’insertion. La base utilise l’identité de la session. Supprimer par `article_id` pour annuler. |

Les rôles CEO et DSI déterminent le texte affiché. L’écriture éditoriale et la validation sont réservées au serveur ou à l’administration SQL. La suppression d’un utilisateur supprime son profil et ses interactions. La suppression d’un article supprime son analyse et les interactions associées.

## Raccordement à venir

Utiliser la clé publiable et la session Supabase Auth dans le client. Conserver toute clé secrète exclusivement côté serveur, par exemple dans les secrets GitHub Actions du collecteur. Le site Vercel sert des fichiers statiques publics.

À la première connexion, proposer de rattacher les données locales de ce navigateur au compte choisi. La clé `signal-veille-v1` contient `role`, `liked` et `saved`. Les identifiants texte sont conservés pour permettre la fusion. Vérifier les insertions avant d’effacer les valeurs locales. L’import SQL ne peut pas lire le stockage des appareils.
