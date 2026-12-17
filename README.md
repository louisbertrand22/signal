# Signal

[Signal](https://signal-chi-plum.vercel.app/) est un fil de veille tech en français pour les comités de direction. Chaque fiche présente l’annonce, l’éditeur, la date et, quand la source la précise, l’heure de Paris. Le décryptage distingue le fait annoncé, sa signification et les pistes d’action pour la stratégie, les finances, les opérations et l’informatique.

Le fil propose des carrousels, une recherche, des filtres, des liens partageables, des mentions J’aime et des favoris. Le mode invité stocke les choix sur l’appareil. Après connexion par Google ou e-mail, les favoris sont privés et synchronisés par Supabase. L’import des choix invités est facultatif.

## Publication

Vercel construit le site à partir de `main`. Pour activer les comptes et le fil connecté, suivre le [guide Supabase et Google](supabase/README.md). Après la mise en service initiale, chaque nouvelle fiche arrive directement en base. Le navigateur écoute Supabase Realtime et utilise une vérification par minute quand la connexion temps réel est indisponible. Aucune publication de contenu ne nécessite de commit ou de nouveau build.

Le workflow [Veille Signal](.github/workflows/veille.yml) s’exécute toutes les deux heures à la minute 17 UTC, sur demande et lors des modifications du collecteur sur main. Sans le secret GitHub `SUPABASE_DB_URL`, le workflow signale une erreur. Les délais et quotas de GitHub Actions s’appliquent.

## Collecte et contrôle

- Sources configurées dans `collect.py` et dans la table `sources` — OpenAI, Anthropic, Google DeepMind, AWS, Microsoft Security, Cloudflare, NVIDIA et Ars Technica.
- Le collecteur retient les publications des trois derniers jours, écarte les liens déjà présents et traite jusqu’à huit nouveautés par cycle. Il donne un premier tour à chaque éditeur avant d’utiliser les places restantes. Avant de rédiger une nouvelle fiche, le collecteur rapproche son titre et son extrait des fiches des sept derniers jours, y compris celles du même passage. Qwen compare les fiches les plus proches pour distinguer doublon et information nouvelle. En production, une URL reconnue comme doublon est rattachée à la fiche existante dans Supabase. Si le rapprochement reste incertain, la fiche reprend uniquement les informations de la source.
- Qwen3 1.7B Q8 utilise le titre, le fournisseur et un extrait public de 1 600 caractères au maximum. Le code fournit l’URL et la date. Les illustrations locales dans `images/` sont générées avec ImageGen et choisies par sujet.
- Un second passage du même modèle évalue la pertinence, la fidélité à l’extrait et l’utilité des impacts. Des contrôles de langue, de format et de chiffres complètent ce passage. Le modèle peut se tromper. Il ne recoupe pas les faits avec une autre source.
- Les articles hors sujet sont écartés. Le fil affiche les synthèses qui passent les contrôles (`ai_checked`). En cas de doute ou d’échec de la synthèse, la fiche affiche le titre d’origine, l’éditeur, la date et le lien. Les anciennes fiches récupèrent leur titre quand leur URL réapparaît dans une source. Si le titre est indisponible, la fiche indique « Lire la source ».

## Exécution locale

Ouvrir `index.html` pour voir la version invitée, ou utiliser Node.js 22+, `npm ci`, `npm run build` et `python3 -m http.server 8080 --directory dist`. Sans les deux variables publiques de Supabase, le build reste en mode local.

Avec Chrome installé, `npm test` vérifie la connexion Google simulée, l’import des favoris, leur persistance après rechargement et la déconnexion sans utiliser de compte réel.

Avec Python 3.12 sur Ubuntu x64 ou Windows x64 (installer `tzdata` sous Windows), lancer les commandes depuis la racine.

```sh
python3 -m unittest discover -s tests
python3 collect.py --preview
python3 collect.py --limit 1
python3 collect.py
```

Le mode aperçu lit les flux sans lancer le modèle ni écrire. Sans URI de base, les deux dernières commandes modifient uniquement le fichier local `feed.js`. Régénérer alors l’import avec `python3 supabase/import_feed.py`. Avec `SUPABASE_DB_URL`, installer `psycopg[binary]==3.3.5` et utiliser une **base de test** pour les essais.

La première génération télécharge [Qwen](https://huggingface.co/Qwen/Qwen3-1.7B-GGUF) (1,83 Go) et [llama.cpp](https://github.com/ggml-org/llama.cpp/releases/tag/b13377) dans `.runtime/` et vérifie leurs empreintes SHA-256. Un seul collecteur peut utiliser le port local 18764 à la fois.
