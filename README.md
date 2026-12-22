# Signal

[Signal](https://signal-app.fr/) est un fil de veille tech en français pour les comités de direction. Chaque fiche présente l’annonce, l’éditeur, la date et, quand la source la précise, l’heure de Paris. Le décryptage présente les faits, explique ce qu’ils changent concrètement pour les personnes concernées et indique quel point vérifier avant de décider. Les douze rubriques couvrent les faits, l’acteur, le secteur, les objectifs, la technologie, les bénéfices, le SI, les métiers, l’historique, la stratégie, les limites et la synthèse. Le paragraphe « Ce que ça change » reste visible, avec un bouton pour ouvrir les approfondissements en une fois. Le collecteur contrôle chaque rubrique supplémentaire indépendamment. Si des informations manquent, il conserve les rubriques étayées sans inventer de chiffres.

Dans Profil, « Un problème ou une idée ? » permet de signaler un bug ou de proposer une amélioration, même en mode invité sur le site connecté. Seuls les comptes administrateurs autorisés voient « Messages reçus ».

Sur mobile, le bandeau reste fixe. En haut du fil, tirer le contenu vers le bas puis relâcher pour actualiser les données sans recharger la page. En mode local, seules les fiches embarquées sont disponibles.

Le fil propose des carrousels, une recherche, des filtres, des liens partageables, des mentions J’aime et des favoris. Le mode invité stocke les choix sur l’appareil. Après connexion avec un compte Microsoft EPITA, les favoris sont privés et synchronisés par Supabase. L’import des choix invités est facultatif.

Le thème suit celui de l’appareil jusqu’au premier choix manuel. Le navigateur mémorise le thème et le tri « Plus aimées d’abord ». Ce tri conserve les articles sans vote à la suite et respecte l’ordre éditorial à égalité. La rubrique « Les plus aimées » affiche uniquement les articles ayant reçu au moins une mention. Dans Explorer, les actualités dont le titre contient les mots cherchés passent avant celles qui ne les contiennent que dans le résumé ou le décryptage. Elles sont classées selon le nombre de mots trouvés dans le titre, puis selon les J’aime si ce tri est actif.

La fonction Supabase `signal_like_counts()` renvoie les totaux cumulés par actualité, sans identifiant de compte. Chaque compte apporte au maximum une voix, y compris si plusieurs sources ont été regroupées. Les mentions des invités participent après import. Le classement visible est actualisé à chaque modification du lecteur connecté et toutes les minutes.

## Publication

Vercel construit le site à partir de `main`. Le guide de configuration couvre les comptes, la connexion Microsoft EPITA et le fil connecté. Après la mise en service initiale, chaque nouvelle fiche arrive directement en base. En production, Vercel partage le cache du fil public pendant une minute et celui du relevé des sources pendant cinq minutes. Le fil s’actualise toutes les deux minutes tant que l’onglet est visible, ainsi qu’au retour sur l’onglet et lors d’une actualisation manuelle. Aucune publication de contenu ne nécessite de commit ou de nouveau build. [Guide Supabase](supabase/README.md)

Un serveur dédié lance la collecte toutes les deux heures. Le workflow [Veille Signal](.github/workflows/veille.yml) sert de secours : il vérifie toutes les vingt minutes la table `signal_runs` et collecte seulement si aucune collecte n’a réussi depuis trois heures, quelle que soit la machine. Les lancements manuels et les modifications du collecteur sur main déclenchent également la collecte. Sans le secret GitHub `SUPABASE_DB_URL`, le workflow signale une erreur. Les délais et quotas de GitHub Actions s’appliquent. Pour publier des corrections sans lancer un nouveau lot, le préfixe de commit `[archives]` active `python collect.py --archives-only` sur les push concernés. Cette synchronisation n’est jamais enregistrée comme une collecte réussie.

## Collecte et contrôle

Les huit connecteurs initiaux de `collect.py`, le registre `sources.tsv` et les comptes de `watch.py` sont inscrits dans la table `sources`. Désactiver une ligne en base interrompt son suivi. Les relevés des sources restent disponibles en base pour le suivi du collecteur. Un flux accessible peut être ancien, partiel ou limité à des extraits. Google Scholar ne dispose ici d’aucun flux configuré. Le lecteur de publications publiques de X suspend les requêtes en cas de refus ou de limitation. Aucun accès payant ou authentifié à ces sources.

- Les articles horodatés sont sélectionnés sur les dernières 24 heures. Les publications sans heure restent datées au jour et sont admises aujourd’hui et hier à Paris. Les signaux de découverte ne suffisent pas à dater un article. Les liens, dates et visuels viennent des publications.
- Le classement utilise le type de source, le sujet et des indices d’impact, avec une pénalité pour les contenus spéculatifs et les publications en série. Les tendances de popularité ne donnent aucun bonus. Jusqu’à huit candidats par cycle sont examinés. Aucun nouvel article n’est commencé après 22 minutes, durée que la variable `COLLECTE_MINUTES` permet d’ajuster sur une machine plus lente. Les rubriques marketing, promotions et mises à jour mineures sont filtrées par règles puis par le modèle.
- Une URL déjà connue est exclue. Les titres et extraits sont rapprochés des fiches de la semaine et de la collecte courante. Les rapprochements sémantiques de Qwen et les concordances d’entités et d’événements servent à réunir plusieurs liens. Seules des couvertures concordantes de médias distincts sans reprise détectée sont signalées comme telles. Ce contrôle repose sur des extraits et peut manquer des reprises ou rapprocher deux annonces distinctes.
- Qwen3 1.7B Q8 et llama.cpp tournent localement sur le processeur du runner. Deux contrôles distincts portent sur la carte courte et le décryptage. Si l’un échoue, son texte est écarté. Le titre d’origine est conservé si la carte courte échoue. Les analyses de contexte chiffrées dans `editorial/context.json` ont leurs propres liens datés. Les maintenir au fil des publications des organismes. Pour valider un nouveau décryptage, le collecteur exige des faits, un paragraphe d’analyse distinct et un point à vérifier. Le contrôle automatique évalue la fidélité à la source ainsi que la précision du raisonnement et de ses limites. Si le contrôle échoue, seuls les éléments disponibles de la fiche courte contrôlée, de la source et du contexte sont affichés. Les textes produits automatiquement peuvent contenir des erreurs.
- La migration 5 ajoute le dossier, la photo, les liens groupés, le classement et le relevé des sources. Les 15 fiches locales de `feed.js` et les compléments de `editorial/archive.json` complètent les analyses manquantes ou remplacent une analyse automatique quand l’identifiant et l’URL concordent. Les textes existants des dossiers archivés sont préservés. Un paragraphe `analyse` manquant est ajouté seulement si l’identifiant, l’URL et les faits archivés correspondent. Les autres anciens dossiers restent lisibles avec les informations déjà enregistrées. Les anciennes fiches regroupées restent accessibles par lien et dans les favoris.
- La photo provient des métadonnées de l’article sur des domaines autorisés. Le navigateur la demande directement à l’hébergeur sans transmettre de référent. En cas d’absence ou d’échec, la carte s’affiche sans visuel.

## Exécution locale

Ouvrir `index.html` pour voir la version invitée, ou utiliser Node.js 22+, `npm ci`, `npm run build` et `python3 -m http.server 8080 --directory dist`. Sans les deux variables publiques de Supabase, le build reste en mode local.

Avec Chrome installé (ou `CHROME_PATH` défini vers Chromium), `npm test` vérifie le décryptage, le défilement et l’actualisation tactiles, la connexion Microsoft EPITA simulée, l’import des favoris, leur persistance après rechargement et la déconnexion.

Avec Python 3.12 sur Ubuntu x64 ou Windows x64 (installer `tzdata` sous Windows), lancer les commandes depuis la racine.

```sh
python3 -m pip install -r requirements.txt
python3 -m unittest discover -s tests
python3 collect.py --preview
python3 collect.py --limit 1
python3 collect.py
```

Le mode aperçu lit les flux sans lancer le modèle ni écrire. Sans URI de base, les deux dernières commandes modifient uniquement le fichier local `feed.js`. Régénérer alors l’import avec `python3 supabase/import_feed.py`. Avec `SUPABASE_DB_URL`, installer `psycopg[binary]==3.3.5` et utiliser une **base de test** pour les essais.

La première génération télécharge [Qwen](https://huggingface.co/Qwen/Qwen3-1.7B-GGUF) (1,83 Go) et [llama.cpp](https://github.com/ggml-org/llama.cpp/releases/tag/b13377) dans `.runtime/` et vérifie leurs empreintes SHA-256. Un seul collecteur peut utiliser le port local 18764 à la fois.
