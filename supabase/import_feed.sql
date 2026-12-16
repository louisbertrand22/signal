begin;
set local standard_conforming_strings = on;

insert into public.sources (publisher) values ('OpenAI') on conflict do nothing;
with added as (
  insert into public.articles (id, publisher, url, topic, published_on, published_at)
  values ('620dd4cd8a62a45fc010', 'OpenAI', 'https://openai.com/business/customer-stories/brex-daybreak-security-reviews', 'ai', '2026-12-16', null)
  on conflict do nothing
  returning id
)
insert into public.ai_analysis (article_id, title, summary, impact_ceo, impact_dsi, generated, reviewed, meaning, impact_board, ai_checked)
select id, 'Comment Brex teste Daybreak pour accélérer les revues de sécurité', 'Brex teste Daybreak dans la sécurité des applications. Le Head of Trust partage ce que les ingénieurs ont appris sur la priorisation des alertes lors des premières revues.', 'Quel est l''objectif principal des revues de sécurité pour notre entreprise ?', 'Comment évaluer la fiabilité de Daybreak dans un environnement complexe ?', true, false, 'L’équipe évalue quelles alertes de sécurité examiner en priorité.', 'Mesurer le temps de tri gagné et le nombre d’alertes importantes manquées.', false from added;

insert into public.sources (publisher) values ('OpenAI') on conflict do nothing;
with added as (
  insert into public.articles (id, publisher, url, topic, published_on, published_at)
  values ('b9e09e746230010f2793', 'OpenAI', 'https://openai.com/business/customer-stories/deutsche-telekom-iaw', 'ai', '2026-12-16', null)
  on conflict do nothing
  returning id
)
insert into public.ai_analysis (article_id, title, summary, impact_ceo, impact_dsi, generated, reviewed, meaning, impact_board, ai_checked)
select id, 'Deutsche Telekom traduit les appels en temps réel', 'OpenAI décrit comment Deutsche Telekom a utilisé ses modèles et Codex pour intégrer la traduction en direct aux appels téléphoniques.', 'Quel serait le gain de temps pour nos équipes de support en utilisant cette fonctionnalité ?', 'Comment vérifier la fiabilité de la traduction dans des environnements de communication bruyants ?', true, true, 'Deux interlocuteurs peuvent échanger dans leur langue pendant un appel téléphonique.', 'Comparer le coût par appel traduit à celui du recours à un interprète.', false from added;

insert into public.sources (publisher) values ('AWS') on conflict do nothing;
with added as (
  insert into public.articles (id, publisher, url, topic, published_on, published_at)
  values ('5c98ca0221c1bb3d9010', 'AWS', 'https://aws.amazon.com/about-aws/whats-new/2026/12/aws-healthomics-s3-requester-pays/', 'cloud', '2026-12-15', '2026-12-15T22:56:00+00:00')
  on conflict do nothing
  returning id
)
insert into public.ai_analysis (article_id, title, summary, impact_ceo, impact_dsi, generated, reviewed, meaning, impact_board, ai_checked)
select id, 'AWS HealthOmics lit directement les données S3 en mode Requester Pays', 'AWS permet aux clients de HealthOmics de lire les données partagées depuis un espace S3 configuré en mode Requester Pays sans les copier au préalable.', 'Les économies de stockage compensent-elles les frais de lecture facturés à notre entreprise ?', 'Comment suivre les frais d’accès aux données partagées par projet dans notre compte AWS ?', true, true, 'Le détenteur des données peut laisser le coût des lectures à l’équipe qui les consulte.', 'Affecter les frais de lecture aux projets et les comparer au coût d’une copie locale.', false from added;

insert into public.sources (publisher) values ('Microsoft Security') on conflict do nothing;
with added as (
  insert into public.articles (id, publisher, url, topic, published_on, published_at)
  values ('ff54bb598a14b0133036', 'Microsoft Security', 'https://www.microsoft.com/en-us/security/blog/2026/12/15/microsoft-named-an-overall-leader-in-the-kuppingercole-analysts-leadership-compass-ai-spm-2026/', 'cyber', '2026-12-15', '2026-12-15T19:15:00+00:00')
  on conflict do nothing
  returning id
)
insert into public.ai_analysis (article_id, title, summary, impact_ceo, impact_dsi, generated, reviewed, meaning, impact_board, ai_checked)
select id, 'Sécurité de l’IA, Microsoft figure parmi les leaders de KuppingerCole', 'Microsoft annonce sa présence parmi les leaders du classement 2026 de KuppingerCole sur les outils de gestion de la sécurité des systèmes d’IA.', 'Quel est l''avantage de l''approche Microsoft pour la sécurité des données sensibles dans les environnements cloud ?', 'Comment évaluer la sécurité des identités et des agents dans un environnement d''IA complexe ?', true, true, 'Ce classement fournit un repère pour sélectionner des outils à tester sur les usages IA de l’entreprise.', 'Identifier les fonctions déjà couvertes par les licences de sécurité existantes.', false from added;

insert into public.sources (publisher) values ('OpenAI') on conflict do nothing;
with added as (
  insert into public.articles (id, publisher, url, topic, published_on, published_at)
  values ('e86aae62215a24bc76a7', 'OpenAI', 'https://openai.com/index/dynamic-weird-machine-programming', 'cyber', '2026-12-15', '2026-12-15T18:00:00+00:00')
  on conflict do nothing
  returning id
)
insert into public.ai_analysis (article_id, title, summary, impact_ceo, impact_dsi, generated, reviewed, meaning, impact_board, ai_checked)
select id, 'OpenAI étudie une faille HTTP/2 dans NGINX', 'OpenAI décrit une étude menée avec GPT-6 Cyber sur une vulnérabilité de NGINX et ses conséquences possibles.', 'Quels services clients dépendent de cette infrastructure et quel serait le coût d’une interruption ?', 'Quelles versions de NGINX utilisons-nous et quelles recommandations de l’éditeur s’appliquent à notre parc ?', true, true, 'Les équipes qui utilisent NGINX doivent déterminer si les configurations étudiées concernent leurs services.', 'Chiffrer le coût d’une interruption et identifier les applications à traiter en priorité.', false from added;

insert into public.sources (publisher) values ('Google DeepMind') on conflict do nothing;
with added as (
  insert into public.articles (id, publisher, url, topic, published_on, published_at)
  values ('6aa745407325e8c679d1', 'Google DeepMind', 'https://blog.google/innovation-and-ai/models-and-research/google-labs/introducing-lyria-4/', 'models', '2026-12-15', '2026-12-15T18:00:00+00:00')
  on conflict do nothing
  returning id
)
insert into public.ai_analysis (article_id, title, summary, impact_ceo, impact_dsi, generated, reviewed, meaning, impact_board, ai_checked)
select id, 'Lyria 4 arrive dans Google Flow Music', 'Google annonce des fonctions de retouche audio, de séparation de pistes et de traduction des paroles dans Flow Music.', 'Quel temps peut-on gagner sur les adaptations multilingues de nos campagnes ?', 'Comment évaluer la qualité des pistes séparées avant leur intégration dans nos outils de montage ?', true, true, 'Une équipe créative peut retravailler une piste ou adapter des paroles sans reprendre tout le morceau.', 'Comparer le coût par version localisée, en incluant la vérification des droits.', false from added;

insert into public.sources (publisher) values ('Google DeepMind') on conflict do nothing;
with added as (
  insert into public.articles (id, publisher, url, topic, published_on, published_at)
  values ('b56d6877563cbbc3d76b', 'Google DeepMind', 'https://blog.google/innovation-and-ai/models-and-research/google-deepmind/lyria-4/', 'models', '2026-12-15', '2026-12-15T18:00:00+00:00')
  on conflict do nothing
  returning id
)
insert into public.ai_analysis (article_id, title, summary, impact_ceo, impact_dsi, generated, reviewed, meaning, impact_board, ai_checked)
select id, 'Google présente Lyria 4 pour retoucher des morceaux de musique', 'Google DeepMind annonce que son modèle musical permet de modifier des passages précis d’une composition.', 'Combien de temps nos équipes créatives pourraient-elles gagner sur les retouches des bandes-son publicitaires ?', 'Peut-on réimporter les passages modifiés dans nos outils de montage en conservant la synchronisation avec la vidéo ?', true, true, 'Un monteur peut cibler un passage à modifier et garder le reste de la composition.', 'Mesurer le temps de retouche et le nombre de reprises avant validation.', false from added;

insert into public.sources (publisher) values ('Google DeepMind') on conflict do nothing;
with added as (
  insert into public.articles (id, publisher, url, topic, published_on, published_at)
  values ('d479c9a88cf521215d7c', 'Google DeepMind', 'https://blog.google/innovation-and-ai/models-and-research/google-deepmind/gemini-4-accelerating-science/', 'models', '2026-12-15', '2026-12-15T17:30:00+00:00')
  on conflict do nothing
  returning id
)
insert into public.ai_analysis (article_id, title, summary, impact_ceo, impact_dsi, generated, reviewed, meaning, impact_board, ai_checked)
select id, 'Comment Gemini 4 accélère la recherche scientifique', 'Gemini 4 et Google Antigravity accélèrent la découverte dans les domaines de la physique quantique, de la biologie protéique et des simulations scientifiques.', 'Quel est l''impact de Gemini 4 sur les délais de recherche pour nos projets scientifiques ?', 'Comment évaluer l''efficacité des simulations en environnement de recherche complexe ?', true, false, 'Les chercheurs peuvent s’appuyer sur ces outils pour explorer des hypothèses avant de les tester.', 'Comparer les coûts de calcul et de validation par hypothèse étudiée.', false from added;

insert into public.sources (publisher) values ('Siemens') on conflict do nothing;
with added as (
  insert into public.articles (id, publisher, url, topic, published_on, published_at)
  values ('mendix', 'Siemens', 'https://news.siemens.com/lt-lt/siemens-mendix-headless/', 'ai', '2026-12-15', null)
  on conflict do nothing
  returning id
)
insert into public.ai_analysis (article_id, title, summary, impact_ceo, impact_dsi, generated, reviewed, meaning, impact_board, ai_checked)
select id, 'Siemens ouvre Mendix aux agents de code', 'Les équipes pourront créer et modifier des applications Mendix via leurs outils d’IA habituels. La bêta publique est annoncée pour le 18 décembre.', 'Si vos équipes métiers créent déjà leurs propres applications, testez ce que cela change sur les délais de livraison et le coût de maintenance.', 'Sur un projet pilote, vérifiez que les applis créées par des agents passent par vos revues de code, tests et validations de mise en production.', false, false, 'Le développement d’applications métier pourrait passer en partie par les assistants de code déjà utilisés en interne.', 'Suivre sur un pilote le coût de maintenance et le temps de revue des changements proposés.', false from added;

insert into public.sources (publisher) values ('Microsoft Security') on conflict do nothing;
with added as (
  insert into public.articles (id, publisher, url, topic, published_on, published_at)
  values ('dbe3e58ab6846be2558e', 'Microsoft Security', 'https://www.microsoft.com/en-us/security/blog/2026/12/14/agentic-offensive-framework-used-software-supply-chain-attack-affecting-hundreds/', 'cyber', '2026-12-14', '2026-12-14T18:45:07+00:00')
  on conflict do nothing
  returning id
)
insert into public.ai_analysis (article_id, title, summary, impact_ceo, impact_dsi, generated, reviewed, meaning, impact_board, ai_checked)
select id, 'Microsoft analyse une attaque via la chaîne d’approvisionnement logicielle', 'Microsoft Security relève des indices d’utilisation d’agents IA dans une attaque diffusée par le mécanisme de mise à jour d’un logiciel de diagnostic.', 'Quels fournisseurs de logiciels pourraient interrompre nos activités critiques en cas d’incident ?', 'Pour quels logiciels pouvons-nous retracer les mises à jour installées sur chaque poste ?', true, true, 'Une mise à jour fournie par un prestataire peut exposer plusieurs entreprises clientes à la fois.', 'Estimer le coût de remise en service si un outil commun doit être isolé.', false from added;

insert into public.sources (publisher) values ('OpenAI') on conflict do nothing;
with added as (
  insert into public.articles (id, publisher, url, topic, published_on, published_at)
  values ('astra', 'OpenAI', 'https://help.openai.com/en/articles/9624314-model-release-notes', 'models', '2026-12-11', null)
  on conflict do nothing
  returning id
)
insert into public.ai_analysis (article_id, title, summary, impact_ceo, impact_dsi, generated, reviewed, meaning, impact_board, ai_checked)
select id, 'GPT‑6.3 Astra arrive dans l’API OpenAI', 'OpenAI annonce la disponibilité d’un modèle destiné aux tâches complexes de programmation, d’analyse et de recherche.', 'Mesurez le temps de relecture et de correction sur un processus coûteux avant d’augmenter votre budget IA.', 'Rejouez vos cas de test sur les deux versions et comparez la précision, le temps de réponse et le coût par résultat validé.', false, false, 'Les équipes utilisant l’API peuvent comparer ce modèle à celui qui traite déjà leurs dossiers complexes.', 'Mesurer le coût par dossier validé, en comptant les nouvelles tentatives et la relecture.', false from added;

insert into public.sources (publisher) values ('IBM') on conflict do nothing;
with added as (
  insert into public.articles (id, publisher, url, topic, published_on, published_at)
  values ('ibm-aws', 'IBM', 'https://fr.newsroom.ibm.com/IBM-et-AWS-lancent-un-nouveau-groupe-dedie-a-la-transformation-afin-daider-les-entreprises-a-deployer-a-grande-echelle-des-agents-dIA-certifies-et-a-se-preparer-aux-Quantum-Risks', 'cloud', '2026-12-09', null)
  on conflict do nothing
  returning id
)
insert into public.ai_analysis (article_id, title, summary, impact_ceo, impact_dsi, generated, reviewed, meaning, impact_board, ai_checked)
select id, 'IBM et AWS s’allient autour des agents d’IA', 'Le nouveau groupe commun accompagnera la modernisation de systèmes cœur de métier, le déploiement d’agents et la préparation aux risques post-quantiques.', 'Si une modernisation est prévue, demandez un premier projet chiffré sur un processus métier précis, avec un résultat mesurable.', 'Avant un pilote, cartographiez les accès de l’agent aux systèmes existants et clarifiez qui gère les incidents et les mises à jour.', false, false, 'Les entreprises ayant des systèmes historiques peuvent envisager un accompagnement commun pour leurs projets de modernisation.', 'Isoler les coûts de migration, d’exploitation et de sortie dans chaque proposition.', false from added;

insert into public.sources (publisher) values ('Zscaler') on conflict do nothing;
with added as (
  insert into public.articles (id, publisher, url, topic, published_on, published_at)
  values ('zscaler', 'Zscaler', 'https://ir.zscaler.com/news-releases/news-release-details/zscaler-unveils-new-innovations-secure-agentic-enterprise', 'cyber', '2026-12-09', null)
  on conflict do nothing
  returning id
)
insert into public.ai_analysis (article_id, title, summary, impact_ceo, impact_dsi, generated, reviewed, meaning, impact_board, ai_checked)
select id, 'Zscaler veut rendre les actions des agents IA traçables', 'L’éditeur présente des fonctions pour repérer les agents, contrôler leurs actions et reconstituer leur activité après un incident.', 'Pour les agents qui agissent sur des données clients, demandez qui peut rendre compte de leurs actions et intervenir si nécessaire.', 'Vérifiez sur un agent pilote si vos journaux permettent de relier chaque action à son identité, à l’outil utilisé et aux données consultées.', false, false, 'Les équipes de contrôle pourraient retracer les actions des agents lorsqu’ils accèdent aux outils de l’entreprise.', 'Comparer le temps d’investigation et le coût de conservation des journaux.', false from added;

insert into public.sources (publisher) values ('Google') on conflict do nothing;
with added as (
  insert into public.articles (id, publisher, url, topic, published_on, published_at)
  values ('gemini-live-4', 'Google', 'https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-4-live-gemini-4-live-translate/', 'models', '2026-12-02', null)
  on conflict do nothing
  returning id
)
insert into public.ai_analysis (article_id, title, summary, impact_ceo, impact_dsi, generated, reviewed, meaning, impact_board, ai_checked)
select id, 'Gemini 4 Live et Live Translate ciblent les échanges en temps réel', 'Google présente deux modèles audio, l’un dédié aux conversations et l’autre à la traduction en direct dans plus de 70 langues.', 'Pour un service client multilingue, mesurez combien de demandes peuvent être résolues dès le premier appel avec la traduction en direct.', 'Testez les délais de traduction et les erreurs sur les noms de produits, les montants et les numéros de commande dans vos langues prioritaires.', false, false, 'Un centre de contact pourrait traiter davantage de demandes multilingues pendant l’appel.', 'Mesurer le coût par demande résolue, y compris les appels transférés à un interprète.', false from added;

insert into public.sources (publisher) values ('Anthropic') on conflict do nothing;
with added as (
  insert into public.articles (id, publisher, url, topic, published_on, published_at)
  values ('claude-52', 'Anthropic', 'https://www.anthropic.com/claude-fable-and-mythos-5-2', 'models', '2026-11-09', null)
  on conflict do nothing
  returning id
)
insert into public.ai_analysis (article_id, title, summary, impact_ceo, impact_dsi, generated, reviewed, meaning, impact_board, ai_checked)
select id, 'Anthropic dévoile Claude Fable 5.2 et Mythos 5.2', 'Anthropic présente deux modèles pour les tâches complexes en programmation, en finance et en sciences.', 'Sur vos analyses financières récurrentes, comparez le temps gagné sur la préparation au temps passé à vérifier les chiffres.', 'Vérifiez les conditions d’accès de chaque modèle avant de choisir celui à tester sur des corrections de code déjà validées par votre équipe.', false, false, 'Les équipes peuvent évaluer les modèles sur des dossiers dont elles connaissent déjà la réponse attendue.', 'Comparer les coûts d’utilisation et de contrôle humain sur un même lot de dossiers.', false from added;
commit;
