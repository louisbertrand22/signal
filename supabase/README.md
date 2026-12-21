# Activer Supabase pour Signal

Utiliser le même projet Supabase pour le collecteur, les comptes et le fil. Les deux premières migrations correspondent à la version initiale de Signal. La troisième ajoute les heures de publication, le décryptage, le contrôle IA, les nouvelles sources et la diffusion des changements de `ai_analysis` dans la publication `supabase_realtime` lorsqu’elle existe.

## 1. Collecteur et initialisation automatique

Dans **Supabase → Connect**, copier l’URI PostgreSQL du **Session pooler**, port 5432. Remplacer le mot de passe dans l’URI en encodant ses caractères réservés. Le compte doit pouvoir créer les tables et le déclencheur sur auth.users. Utiliser exclusivement le stockage des secrets GitHub pour cette valeur administrative.

Dans [GitHub → Settings → Secrets and variables → Actions](https://github.com/louisbertrand22/signal/settings/secrets/actions), créer le secret de dépôt `SUPABASE_DB_URL` avec cette URI. Réserver les droits d’écriture du dépôt aux personnes habilitées à modifier le workflow qui utilise ce secret.

Lancer [Veille Signal → Run workflow → main](https://github.com/louisbertrand22/signal/actions/workflows/veille.yml) ou attendre le prochain cycle. La première exécution applique les migrations sur un projet vierge, initialise les sources et importe le dernier `feed.js`. Elle reconnaît également une installation qui possède déjà la vue Signal et conserve les corrections en base. Sur une installation existante, la version 2 du marqueur `signal_bootstrap` déclenche une seule fois la troisième migration et complète les champs absents des cartes dont le titre et le résumé sont inchangés. La version 1 évite de réimporter les cartes supprimées. Les scripts SQL fournis sont une alternative manuelle. Ne pas rejouer les migrations initiales après l'initialisation automatique. Les futures évolutions du schéma devront faire l’objet de migrations distinctes.

L’initialisation est transactionnelle et précède la génération. Vérifier dans le SQL Editor :

```sql
select count(*) as cartes, count(*) filter (where pending) as fiches_source from public.signal_feed;
select count(*) as flux_actifs from public.sources where enabled;
select * from public.signal_feed order by date desc, published_at desc nulls last, id limit 20;
```

Le premier import apporte 15 cartes et huit flux actifs sur une installation vierge. Le collecteur reconnaît les couples éditeur et URL définis dans `collect.py`. Désactiver un flux en passant `enabled` à false. Une erreur de connexion fait échouer le cycle pour éviter de créer deux versions divergentes du fil.

## 2. Application web

Dans **Supabase → Authentication → URL Configuration**, régler **Site URL** sur `https://www.signal-app.fr` pour que les redirections reviennent sur Signal.

Dans [Vercel → Signal → Settings → Environment Variables](https://vercel.com/louisbertrand22s-projects/signal/settings/environment-variables), ajouter les deux valeurs publiques pour Production, puis redéployer le dernier commit de main.

| Variable | Valeur |
| --- | --- |
| `SUPABASE_URL` | URL du projet, de la forme `https://REFERENCE.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Clé publique commençant par `sb_publishable_` dans Settings → API Keys |

Les deux valeurs sont intégrées au JavaScript public. Le build refuse une configuration partielle ou une clé secrète. Pour tester localement, définir ces variables dans le terminal, lancer `npm ci`, `npm run build` puis `python -m http.server 8080 --directory dist`. Sans ces variables le build génère la version locale.

## 3. Connexion Microsoft EPITA

1. Dans le tenant EPITA, inscrire Signal dans **Microsoft Entra ID → App registrations**. Sélectionner **Accounts in this organizational directory only (Single tenant)**. Si les droits d’inscription ou la politique de consentement du tenant l’exigent, demander l’intervention d’un administrateur EPITA. [Inscription d’une application Microsoft Entra](https://learn.microsoft.com/entra/identity-platform/quickstart-register-app)
2. Dans **Authentication** pour l’application Entra, ajouter une plateforme **Web**. Copier exactement l’URI fournie par **Supabase → Authentication → Providers → Azure**, de la forme `https://REFERENCE.supabase.co/auth/v1/callback`.
3. Dans le manifeste Entra, ajouter les claims facultatifs `email` et `xms_edov` au jeton d’identité et `xms_edov` au jeton d’accès. Supabase utilise `xms_edov` pour vérifier le domaine de l’adresse renvoyée par Microsoft. [Configuration des claims Azure dans Supabase](https://supabase.com/docs/guides/auth/social-sign-in/auth-azure#guarding-against-unverified-email-domains)
4. Dans **Certificates & secrets**, créer un secret client et noter sa date d’expiration. Dans **Supabase → Authentication → Providers → Azure**, renseigner l’**Application (client) ID**, la **valeur** du secret client et **Azure Tenant URL** avec `https://login.microsoftonline.com/<Directory (tenant) ID>`. Enregistrer et activer le fournisseur seulement avec l’identifiant du tenant EPITA. Conserver la valeur du secret dans Supabase.
5. Dans **Supabase → Authentication → URL Configuration**, autoriser le retour vers `https://www.signal-app.fr/` et, pour les essais locaux, `http://localhost:8080/`. Le bouton de Signal utilise le fournisseur Azure et demande le scope `email`.

Le tenant EPITA contrôle l’accès par Microsoft. Dans **Supabase → Authentication → Sign In / Providers**, désactiver le fournisseur **Email** et garder **Azure** activé pour que Microsoft soit le seul mode de connexion. Garder la création de nouveaux comptes autorisée pour le premier accès des utilisateurs Microsoft.

## 4. Vérifier le parcours

Enregistrer un article en mode invité. Ouvrir Profil, choisir « Continuer avec Microsoft EPITA » et vérifier le retour sur Signal avec un compte EPITA. Tester le refus avec un compte Microsoft personnel et vérifier que le fournisseur Email est désactivé. Dans **Mon compte**, le bouton d’import apparaît si le navigateur contient des likes ou favoris absents du compte. L’import ajoute les choix locaux de cet appareil, et conserve la copie invitée après déconnexion. Les modifications suivantes sont enregistrées en base. Tester depuis un second navigateur avec le même compte, puis avec un autre compte pour vérifier l’isolation.

Sur Vercel, le navigateur lit le fil public via `/api/signal-public`. La fonction utilise la clé publique existante. Le CDN conserve les réponses du fil pendant une minute et le relevé des sources pendant cinq minutes. L’onglet visible actualise le fil toutes les deux minutes. Les builds connectés hors Vercel lisent Supabase directement et gardent leur abonnement Realtime. Les favoris et les J’aime personnels continuent de passer par la session Supabase. En cas d’indisponibilité, le dernier fil affiché ou le fichier embarqué reste visible. Le fichier embarqué est une copie de secours datant du dernier déploiement.

Sur une base de test, [tests/access.sql](tests/access.sql) vérifie les permissions dans une transaction annulée. Pour un import manuel ultérieur, `python supabase/import_feed.py` produit `supabase/import_feed.sql` à partir des cartes de la branche courante. L’import ajoute les URL et identifiants absents.

## Signalements

Les versions 8 et 9 du collecteur ajoutent les signalements et leur catégorie (problème ou recommandation). Depuis Profil, invités et membres peuvent envoyer un texte de 2 000 caractères maximum. Les messages ne passent pas par le cache du fil. La fonction `signal_is_report_admin()` vérifie dans Supabase l’adresse confirmée et l’identité Microsoft correspondante avant de permettre la lecture. La liste des deux adresses autorisées se trouve dans la migration. Toute modification de cette liste sur une base existante nécessite une nouvelle migration. Vérifier les permissions avec [tests/reports.sql](tests/reports.sql) sur une base de test isolée.

La version 10 ajoute la table `signal_runs`, qui enregistre la date de chaque collecte réussie. Elle est réservée au collecteur. Le workflow GitHub la consulte pour savoir s’il doit prendre le relais. `python -m unittest tests/test_relais.py` contrôle aussi cette table sur une **base de test** quand `SIGNAL_TEST_DB_URL` est défini.

## Contrat pour le développement

| Objet | Usage |
| --- | --- |
| `auth.users` | Supabase Auth gère les identités et les mots de passe. |
| `profiles` | Créé à l’inscription ou pour les comptes existants. Seul le propriétaire peut lire son profil et modifier `display_name` ou `preferred_role` (CEO par défaut, DSI possible). |
| `sources` | Éditeur, URL de collecte et activation. Les URL sont publiques et doivent rester sans secret. |
| `articles` | Identifiant texte de la carte, éditeur, URL unique, date de Paris, heure facultative `published_at` et catégorie ai, models, cloud, cyber ou tech. |
| `ai_analysis` | Une synthèse par article, titre, impacts, modèle facultatif, indicateurs de génération et de relecture. |
| `signal_feed` | Vue publique au format du fil, avec les clés `meaning`, `CEO`, `board`, `DSI` et `ai_checked`. Le champ `pending` identifie les fiches qui affichent les informations de la source. La vue publique masque leurs résumés et impacts. |
| `likes` et `bookmarks` | Actions privées et uniques par utilisateur et par carte. Envoyer seulement `article_id` à l’insertion. La base utilise l’identité de la session. Supprimer par `article_id` pour annuler. |

Les trois angles de lecture sont présentés ensemble. Le champ historique `preferred_role` est conservé pour compatibilité. L’écriture éditoriale et la validation sont réservées au serveur ou à l’administration SQL. La suppression d’un utilisateur supprime son profil et ses interactions. La suppression d’un article supprime son analyse et les interactions associées.
