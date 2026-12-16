# Activer Supabase pour Signal

Les deux migrations initiales ont été appliquées au projet Signal le 16 décembre 2026 et les 15 premières cartes ont été importées. Utiliser le même projet Supabase pour Vercel et pour le collecteur. Le premier lancement connecté du collecteur effectue un rattrapage des nouvelles cartes de `feed.js` en préservant les fiches déjà en base.

## 1. Collecteur et initialisation automatique

Dans **Supabase → Connect**, copier l’URI PostgreSQL du **Session pooler**, port 5432. Remplacer le mot de passe dans l’URI en encodant ses caractères réservés. Le compte doit pouvoir créer les tables et le déclencheur sur auth.users. Utiliser exclusivement le stockage des secrets GitHub pour cette valeur administrative.

Dans [GitHub → Settings → Secrets and variables → Actions](https://github.com/louisbertrand22/signal/settings/secrets/actions), créer le secret de dépôt `SUPABASE_DB_URL` avec cette URI. Réserver les droits d’écriture du dépôt aux personnes habilitées à modifier le workflow qui utilise ce secret.

Lancer [Veille Signal → Run workflow → main](https://github.com/louisbertrand22/signal/actions/workflows/veille.yml) ou attendre le prochain cycle. La première exécution applique les deux migrations initiales sur un projet vierge, initialise les sources et importe le dernier `feed.js`. Elle reconnaît également une installation qui possède déjà la vue Signal et conserve les corrections en base. Le marqueur `signal_bootstrap` évite de réimporter les cartes supprimées. Les scripts SQL fournis sont une alternative manuelle. Ne pas rejouer les migrations initiales après l'initialisation automatique. Les futures évolutions du schéma devront faire l’objet de migrations distinctes.

L’initialisation est transactionnelle et précède la génération. Vérifier dans le SQL Editor :

```sql
select count(*) as cartes, count(*) filter (where pending) as a_relire from public.signal_feed;
select count(*) as flux_actifs from public.sources where enabled;
select * from public.signal_feed where not pending order by date desc, id limit 20;
```

Le premier import apporte au moins 13 cartes et cinq flux actifs. Le collecteur reconnaît les couples éditeur et URL définis dans `collect.py`. Désactiver un flux en passant `enabled` à false. Une erreur de connexion fait échouer le cycle pour éviter de créer deux versions divergentes du fil.

## 2. Application web

Dans **Supabase → Authentication → URL Configuration**, régler **Site URL** sur `https://signal-chi-plum.vercel.app` pour que les liens de confirmation reviennent sur Signal. Conserver le fournisseur e-mail activé.

Dans [Vercel → Signal → Settings → Environment Variables](https://vercel.com/louisbertrand22s-projects/signal/settings/environment-variables), ajouter les deux valeurs publiques pour Production, puis redéployer le dernier commit de main.

| Variable | Valeur |
| --- | --- |
| `SUPABASE_URL` | URL du projet, de la forme `https://REFERENCE.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Clé publique commençant par `sb_publishable_` dans Settings → API Keys |

Les deux valeurs sont intégrées au JavaScript public. Le build refuse une configuration partielle ou une clé secrète. Pour tester localement, définir ces variables dans le terminal, lancer `npm ci`, `npm run build` puis `python -m http.server 8080 --directory dist`. Sans ces variables le build génère la version locale.

## 3. Vérifier le parcours

Créer un compte avec une adresse de test, confirmer l’e-mail puis se connecter. Dans **Mon compte**, le bouton d’import apparaît si le navigateur contient des likes ou favoris absents du compte. L’import ajoute les choix locaux de cet appareil, garde la préférence du compte et conserve la copie invitée après déconnexion. Les modifications suivantes sont enregistrées en base. Tester depuis un second navigateur avec le même compte, puis avec un autre compte pour vérifier l’isolation.

Le fil est rechargé à l’ouverture et au retour sur l’onglet. En cas d’indisponibilité, le dernier fil affiché ou le fichier embarqué reste visible et les écritures connectées sont suspendues. Le fichier embarqué est une copie de secours datant du dernier déploiement.

Sur une base de test, [tests/access.sql](tests/access.sql) vérifie les permissions dans une transaction annulée. Pour un import manuel ultérieur, `python supabase/import_feed.py` produit `supabase/import_feed.sql` à partir des cartes de la branche courante. L’import ajoute les URL et identifiants absents.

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
