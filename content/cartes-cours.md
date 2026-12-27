# Cartes de cours — Quant, Data Insights et Verbal

Notions des chapitres de cours des trois livres (OG 2024-2025, Quantitative Review et Verbal Review 2025-2026), entièrement reformulées. Exemples originaux : aucun énoncé, exemple ni explication officiels ne sont repris. « Source » indique où relire le cours complet.

Même format que les fiches méthode : **Quand** · **Méthode** · **Exemple** · **Piège** · **Source**.

---

## C01 · Valeur absolue et distance
**Quand** : |x|, |x − a|, ou une distance sur la droite des nombres.
**Méthode** :
- |x − a| est la distance entre x et a
- |x − a| = d → x = a + d ou x = a − d
- |x − a| < d → x entre a − d et a + d ; |x − a| > d → x à l'extérieur
**Exemple** : |x − 3| = 5 → x = 8 ou x = −2.
**Piège** : oublier la seconde solution ; si d est négatif, il n'y en a aucune.
**Source** : OG et QRv, § 3.1 (1)

## C02 · Traduire un énoncé en équation
**Quand** : un problème en mots, avec « more than », « less than », « of », « is ».
**Méthode** :
1. Nommer l'inconnue, avec son unité
2. Traduire phrase par phrase : « of » → ×, « is » → =, « per » → ÷
3. Vérifier que l'on répond bien à ce qui est demandé (x, ou 2x + 1 ?)
**Exemple** : « 4 less than twice n is 10 » → 2n − 4 = 10 → n = 7.
**Piège** : « 4 less than n » s'écrit n − 4, pas 4 − n.
**Source** : OG et QRv, § 3.2 (1)

## C03 · Deux équations, deux inconnues
**Quand** : deux relations linéaires entre x et y.
**Méthode** :
- Substitution : isoler une inconnue et la remplacer dans l'autre équation
- Combinaison : multiplier pour obtenir le même coefficient, puis additionner ou soustraire
- Équations multiples l'une de l'autre : une infinité de solutions ; contradictoires : aucune
**Exemple** : x + y = 10 et x − y = 4 → 2x = 14 → x = 7, y = 3.
**Piège** : en Data Sufficiency, deux équations ne suffisent pas si la seconde est un multiple de la première.
**Source** : OG et QRv, § 3.2 (2)

## C04 · Équation du second degré
**Quand** : x² apparaît, ou un produit égal à 0.
**Méthode** :
1. Tout ramener d'un côté, 0 de l'autre
2. Factoriser : x² + bx + c = (x + p)(x + q) avec p + q = b et p × q = c
3. Sinon, x = (−b ± √(b² − 4ac)) / 2a ; si b² − 4ac < 0, aucune solution réelle
**Exemple** : x² − 5x + 6 = 0 → (x − 2)(x − 3) = 0 → x = 2 ou x = 3.
**Piège** : diviser par x fait perdre la solution x = 0. Factoriser à la place.
**Source** : OG et QRv, § 3.2 (3)

## C05 · Inégalités
**Quand** : <, >, ≤, ≥ avec une inconnue.
**Méthode** :
- Isoler l'inconnue comme dans une équation
- Multiplier ou diviser par un nombre **négatif** inverse le sens
- On peut additionner deux inégalités de même sens, jamais les soustraire
**Exemple** : −2x < 6 → x > −3.
**Piège** : multiplier par une variable dont le signe est inconnu. Séparer les cas positif et négatif.
**Source** : OG et QRv, § 3.2 (4)

## C06 · Fonctions
**Quand** : f(x), ou un symbole inventé défini par une formule.
**Méthode** :
- Remplacer **chaque** x par l'entrée, entre parenthèses
- f(g(x)) : calculer d'abord l'intérieur
- Domaine : entrées permises (pas de division par 0 ni de racine d'un négatif) ; image : sorties possibles
**Exemple** : f(x) = x² − 3x → f(−2) = 4 + 6 = 10.
**Piège** : f(a + b) n'est pas f(a) + f(b) en général.
**Source** : OG et QRv, § 3.2 (5)

## C07 · Droites et pente
**Quand** : plan (x, y), droite, pente ou « intercept ».
**Méthode** :
- Pente = variation de y ÷ variation de x
- y = mx + b : m est la pente, b l'ordonnée à l'origine
- « x-intercept » : poser y = 0 ; « y-intercept » : poser x = 0
- Point commun de deux droites : solution du système
**Exemple** : par (1, 2) et (4, 11) : pente = 9 ÷ 3 = 3, donc y = 3x − 1.
**Piège** : une droite verticale n'a pas de pente ; une horizontale a une pente de 0.
**Source** : OG et QRv, § 3.2 (6)

## C08 · Rapports et proportions
**Quand** : « ratio of a to b », « for every », recette, échelle.
**Méthode** :
- Rapport a:b → quantités a × k et b × k ; total = (a + b) × k
- Trouver k avec la quantité connue, puis en déduire le reste
- Deux rapports égaux : produit en croix
**Exemple** : 3:5 et 40 au total → k = 5 → 15 et 25.
**Piège** : 3:5 veut dire 3/8 du total, pas 3/5.
**Source** : OG et QRv, § 3.3 (1)

## C09 · Variation en pourcentage
**Quand** : « percent increase / decrease », « percent greater than ».
**Méthode** :
- Variation = (nouveau − ancien) ÷ **ancien**
- +p % : multiplier par 1 + p/100 ; −p % : par 1 − p/100
- Variations successives : multiplier les coefficients
**Exemple** : +20 % puis −20 % → 1,2 × 0,8 = 0,96, soit −4 %.
**Piège** : « 150 % of » (× 1,5) n'est pas « 150 % greater than » (× 2,5).
**Source** : OG et QRv, § 3.3 (3) et (5)

## C10 · Profit et intérêts
**Quand** : cost, revenue, markup, simple ou compound interest.
**Méthode** :
- Profit = revenus − coûts
- Intérêt simple : capital × taux × durée
- Intérêt composé : valeur finale = capital × (1 + r/n)^(n × t), avec n périodes par an
**Exemple** : 1 000 à 10 % pendant 2 ans : simple → 1 200 ; composé annuel → 1 210.
**Piège** : une marge sur le coût n'est pas une marge sur le prix de vente. Repérer la base.
**Source** : OG et QRv, § 3.3 (5)

## C11 · Vitesse moyenne
**Quand** : distance, temps, vitesse, trajet en plusieurs parties.
**Méthode** :
- Distance = vitesse × temps
- Vitesse moyenne = distance **totale** ÷ temps **total**
- Sens opposés : additionner les vitesses ; même sens : les soustraire
**Exemple** : 60 km à 30 km/h puis 60 km à 60 km/h → 120 ÷ 3 = 40 km/h.
**Piège** : faire la moyenne des deux vitesses (45). Convertir aussi les minutes en heures.
**Source** : OG et QRv, § 3.3 (6)

## C12 · Travail à plusieurs
**Quand** : machines, robinets ou personnes qui travaillent ensemble.
**Méthode** :
- Débit = 1 ÷ temps seul
- Ensemble : additionner les débits, puis temps = 1 ÷ débit total
- Pour deux : temps = ab ÷ (a + b)
**Exemple** : 6 h et 3 h → 18 ÷ 9 = 2 h ensemble.
**Piège** : additionner les temps. Contrôle : ensemble, c'est plus court que le plus rapide seul.
**Source** : OG et QRv, § 3.3 (6)

## C13 · Moyenne, médiane, mode, étendue
**Quand** : mean, median, mode, range d'une liste.
**Méthode** :
- Somme = moyenne × nombre de valeurs (souvent la clé)
- Médiane : **trier**, puis valeur du milieu, ou moyenne des deux du milieu
- Mode : valeur la plus fréquente ; étendue : maximum − minimum
**Exemple** : 2, 9, 4, 5 → triés 2, 4, 5, 9 : médiane 4,5 ; moyenne 5 ; étendue 7.
**Piège** : prendre le milieu d'une liste non triée.
**Source** : OG et QRv, § 3.4 (1)

## C14 · Écart type
**Quand** : « standard deviation », dispersion, comparaison de deux listes.
**Méthode** :
- Il mesure l'éloignement des valeurs par rapport à la moyenne : comparer d'abord à l'œil
- Ajouter une constante à tout : inchangé ; multiplier tout par k : multiplié par |k|
- Il vaut 0 seulement si toutes les valeurs sont égales
**Exemple** : 1, 5, 9 et 11, 15, 19 : même écart type.
**Piège** : une même étendue ne garantit pas le même écart type.
**Source** : OG et QRv, § 3.4 (1)

## C15 · Ensembles qui se recoupent
**Quand** : « both », « neither », deux groupes.
**Méthode** :
- Total = A + B − les deux + aucun
- Avec des oui/non croisés, faire un tableau 2 × 2 et le compléter
**Exemple** : 50 personnes, 30 thé, 25 café, 5 aucun → les deux = 30 + 25 + 5 − 50 = 10.
**Piège** : « thé » comprend ceux qui prennent aussi du café ; « thé seulement » non.
**Source** : OG et QRv, § 3.4 (2)

## C16 · Compter : ordre ou pas
**Quand** : « how many ways », codes, équipes, rangements.
**Méthode** :
- Choix successifs : multiplier le nombre d'options
- n objets en file : n!
- k parmi n avec ordre : n! ÷ (n − k)! ; sans ordre : diviser encore par k!
**Exemple** : 5 personnes : président et adjoint → 5 × 4 = 20 ; équipe de 2 → 10.
**Piège** : une équipe {A, B} est la même que {B, A}. Se demander si l'ordre change le résultat.
**Source** : OG et QRv, § 3.4 (3)

## C17 · Probabilités
**Quand** : « probability that », tirages, « at least one ».
**Méthode** :
- Cas favorables ÷ cas possibles, s'ils sont équiprobables
- A **et** B indépendants : P(A) × P(B)
- A **ou** B : P(A) + P(B) − P(A et B)
- « Au moins un » : 1 − P(aucun)
**Exemple** : au moins un pile en 3 lancers → 1 − 1/8 = 7/8.
**Piège** : sans remise, la seconde probabilité change.
**Source** : OG et QRv, § 3.4 (4)

## C18 · Estimer
**Quand** : « approximately », « closest to », options très écartées.
**Méthode** :
1. Lire les options avant de calculer
2. Arrondir à des nombres faciles, dans des sens qui se compensent
3. Si deux options restent proches, affiner
**Exemple** : 397 × 51 ≈ 400 × 50 = 20 000 (exact : 20 247).
**Piège** : arrondir le numérateur vers le haut et le dénominateur vers le bas : les deux erreurs s'ajoutent.
**Source** : OG et QRv, § 3.4 (5)

## C19 · Suites et sommes
**Quand** : terme de rang n, somme d'entiers régulièrement espacés.
**Méthode** :
- Écrire les 3 ou 4 premiers termes pour voir la règle
- Écart constant d : terme n = premier + (n − 1) × d
- Somme de termes régulièrement espacés = nombre de termes × (premier + dernier) ÷ 2
**Exemple** : 1 + 2 + … + 20 = 20 × 21 ÷ 2 = 210.
**Piège** : de a à b inclus, il y a b − a + 1 entiers.
**Source** : OG et QRv, § 3.4 (6)

## C20 · Data Sufficiency : la routine
**Quand** : une question suivie des énoncés (1) et (2).
**Méthode** :
1. Reformuler la question : quelle valeur, ou oui/non ?
2. Tester (1) seul, puis (2) seul **en oubliant** (1)
3. Les réunir seulement si aucun ne suffit seul
4. A : (1) seul ; B : (2) seul ; C : les deux ensemble ; D : chacun seul ; E : jamais
**Exemple** : « x est-il positif ? » (1) x² = 9 → 3 ou −3 : insuffisant.
**Piège** : un « non » certain suffit aussi. On cherche une réponse unique, pas un « oui ».
**Source** : OG, § 6.2 (5)

## C21 · Types de données
**Quand** : on demande si une moyenne, une médiane ou un rapport a un sens.
**Méthode** :
- Nominales (couleurs, noms) : mode seulement
- Ordinales (faible, moyen, fort) : mode et médiane
- Quantitatives : aussi moyenne, étendue et écart type
- Le rapport « deux fois plus » n'a de sens que si 0 signifie « rien »
**Exemple** : 20 °C n'est pas « deux fois plus chaud » que 10 °C.
**Piège** : un code postal ou un numéro de dossier est un nombre, mais pas une quantité.
**Source** : OG, § 5.1

## C22 · Lire un graphique
**Quand** : toute question avec un graphique.
**Méthode** :
1. Titre, légende, axes et **unités** avant la question
2. L'axe commence-t-il à 0 ? L'échelle est-elle régulière ?
3. Lire la valeur, puis seulement calculer
**Exemple** : axe « en milliers », barre à 45 → 45 000.
**Piège** : comparer les hauteurs des barres quand l'axe ne part pas de 0.
**Source** : OG, § 5.2 (3) et § 6.2 (3)

## C23 · Barres, histogramme, courbe, nuage
**Quand** : il faut choisir comment lire chaque type de graphique.
**Méthode** :
- Barres : une valeur par catégorie ; empilées : une part se lit par **différence**
- Histogramme : chaque barre est un intervalle de valeurs, sa hauteur un effectif
- Courbe : évolution dans le temps ; la pente montre la vitesse du changement
- Nuage : un point par cas ; regarder la tendance d'ensemble
**Exemple** : barre empilée de 20 à 50 → cette part vaut 30.
**Piège** : dans un histogramme, on ne connaît pas les valeurs exactes à l'intérieur d'un intervalle.
**Source** : OG, § 5.2 (3)

## C24 · Diagrammes qualitatifs
**Quand** : réseau, arbre, organigramme de décision ou planning.
**Méthode** :
- Réseau : un nœud est un élément, un trait une relation ; suivre le sens des flèches
- Arbre : multiplier les probabilités **le long** d'une branche, additionner **entre** branches
- Organigramme : partir du début et suivre chaque décision, une flèche arrière fait répéter
- Gantt : une barre va du début à la fin d'une tâche ; chevauchement = tâches simultanées
**Exemple** : branche à 0,5 puis 0,4 → 0,5 × 0,4 = 0,2.
**Piège** : lire une flèche à sens unique dans les deux sens.
**Source** : OG, § 5.2 (2)

## C25 · Distributions et corrélation
**Quand** : forme d'une distribution, ou lien entre deux variables.
**Méthode** :
- Distribution symétrique : moyenne et médiane proches ; valeurs extrêmes hautes : moyenne tirée vers le haut
- Corrélation positive : les deux montent ensemble ; négative : l'une monte quand l'autre baisse
- Points serrés autour d'une ligne : lien fort ; dispersés : lien faible
**Exemple** : 1, 2, 3, 4, 40 → médiane 3, moyenne 10.
**Piège** : une corrélation ne prouve pas une cause.
**Source** : OG, § 5.3

## C26 · Table Analysis
**Quand** : un tableau triable et trois affirmations.
**Méthode** :
1. Lire le titre, les unités et la condition exacte à juger
2. Pour chaque affirmation, trier selon la colonne utile
3. Compter ou comparer, puis passer à la suivante
**Exemple** : « la médiane dépasse 50 » → trier la colonne et regarder la ligne du milieu.
**Piège** : une seule erreur sur les trois lignes et la question est perdue.
**Source** : OG, § 6.2 (2)

## C27 · Multi-Source Reasoning
**Quand** : deux ou trois onglets et trois questions.
**Méthode** :
1. Survoler chaque onglet : que contient-il, dans quelle unité ?
2. Lire la question et choisir les onglets utiles
3. Combiner les sources et chercher leurs contradictions
**Exemple** : un onglet fixe un plafond de 500 €, un autre liste des frais de 520 € → règle non respectée.
**Piège** : répondre avec ses connaissances au lieu des onglets.
**Source** : OG, § 6.2 (1)

## C28 · Two-Part Analysis
**Quand** : un tableau de réponses avec deux colonnes à cocher.
**Méthode** :
1. Écrire ce que chaque colonne demande
2. Relier les deux par une équation ou une contrainte
3. Tester les options à partir de la colonne la plus contrainte
**Exemple** : x + y = 12 et x = 2y → y = 4, x = 8.
**Piège** : la même option peut être juste dans les deux colonnes ; il faut les deux pour marquer.
**Source** : OG, § 6.2 (4)

## C29 · Anatomie d'un argument
**Quand** : début de toute question de Critical Reasoning.
**Méthode** :
1. Trouver la conclusion : « donc quoi ? » (therefore, thus, so)
2. Trouver les prémisses : « pourquoi ? » (because, since, given that)
3. Repérer l'écart entre les deux : c'est là que se joue la question
**Exemple** : « Les ventes ont doublé, donc la publicité a marché » : la conclusion parle d'une cause, la prémisse seulement d'un chiffre.
**Piège** : une conclusion intermédiaire en soutient une autre : ce n'est pas la conclusion principale.
**Source** : VRv, § 3.1 (1) ; OG, § 7.1

## C30 · Hypothèse nécessaire ou suffisante
**Quand** : « assumption on which the argument depends », ou « if assumed, allows the conclusion ».
**Méthode** :
- Nécessaire : la **nier** fait s'effondrer l'argument
- Suffisante : l'ajouter rend la conclusion certaine
**Exemple** : « Il pleut, donc Léa prendra le bus. » Nécessaire : un bus circule aujourd'hui.
**Piège** : une option trop forte (« always », « only ») est rarement nécessaire.
**Source** : VRv, § 3.1 (1) ; OG, § 7.1

## C31 · Renforcer ou affaiblir
**Quand** : « most strengthens », « most weakens », « casts doubt ».
**Méthode** :
1. Isoler la conclusion et l'écart avec les prémisses
2. Chercher l'option qui comble cet écart, ou qui l'élargit
3. Prendre chaque option pour vraie et mesurer son effet sur la conclusion
**Exemple** : « Le parc attire plus de monde grâce à son café. » Affaiblit : l'entrée est devenue gratuite le même mois.
**Piège** : choisir l'effet inverse de celui demandé. Relire la question avant de valider.
**Source** : VRv, § 3.2 (1) et § 4.2 (2) ; OG, § 7.2

## C32 · Cause ou coïncidence
**Quand** : deux faits vont ensemble et l'argument en tire une cause.
**Méthode** : tester quatre explications de rechange :
- La cause est inversée
- Un troisième facteur cause les deux
- C'est un hasard
- Une autre cause explique l'effet
**Exemple** : glaces et coups de soleil augmentent ensemble : le soleil explique les deux.
**Piège** : « après » ne veut pas dire « à cause de ».
**Source** : VRv, § 3.2 (3) ; OG, § 7.2

## C33 · Échantillons et généralisations
**Quand** : sondage, étude, prédiction à partir de cas observés.
**Méthode** :
- L'échantillon ressemble-t-il à la population ?
- Est-il assez grand ?
- La conclusion est-elle plus précise que les données ne le permettent ?
**Exemple** : interroger des clients d'une salle de sport sur l'exercice ne dit rien de toute la ville.
**Piège** : un grand échantillon biaisé reste biaisé.
**Source** : VRv, § 3.2 (2) ; OG, § 7.2

## C34 · Analogies
**Quand** : « ce qui a marché pour X marchera pour Y ».
**Méthode** :
- Trouver le point commun qui compte **pour la conclusion**
- Renforcer : une ressemblance pertinente de plus ; affaiblir : une différence pertinente
**Exemple** : un tarif réussi dans une ville touristique échoue peut-être dans une ville sans touristes.
**Piège** : une différence sans rapport avec la conclusion n'affaiblit rien.
**Source** : VRv, § 3.2 (4) ; OG, § 7.2

## C35 · Si… alors
**Quand** : « if », « only if », « unless ».
**Méthode** :
- « Si A, alors B » équivaut à « si non B, alors non A »
- « A only if B » signifie « si A, alors B »
- « A unless B » signifie « si non B, alors A »
**Exemple** : « Si le badge est actif, la porte s'ouvre. » La porte reste fermée → le badge n'est pas actif.
**Piège** : « si B, alors A » et « si non A, alors non B » ne sont pas prouvés.
**Source** : VRv, § 3.3 (2) et (3) ; OG, § 7.3

## C36 · Tous, la plupart, certains
**Quand** : all, most, some, none dans un passage ou une option.
**Méthode** :
- « All » : 100 % ; « most » : plus de la moitié ; « some » : au moins un ; « none » : zéro
- « Certains A sont B » équivaut à « certains B sont A »
- « Tous les A sont B » ne dit pas que tous les B sont A
**Exemple** : la plupart des membres nagent et la plupart courent → au moins un fait les deux.
**Piège** : « some » n'exclut pas « all ».
**Source** : VRv, § 3.3 (5) et (6) ; OG, § 7.3

## C37 · Reading Comprehension : lire pour la structure
**Quand** : début de chaque passage.
**Méthode** :
1. Par paragraphe, noter en 5 mots son **rôle** (thèse, objection, exemple…)
2. Repérer les pivots : however, but, yet, in contrast
3. Formuler l'idée principale et le ton de l'auteur avant les questions
**Exemple** : « théorie ancienne → problème → théorie nouvelle » : le but est de présenter un changement d'explication.
**Piège** : mémoriser les détails. Il suffit de savoir où les retrouver.
**Source** : VRv, § 3.1 et § 4.2 (1) ; OG, § 7.1

## C38 · Idée principale et détail
**Quand** : « primary purpose », « main idea », ou « according to the passage ».
**Méthode** :
- Idée principale : elle couvre **tout** le passage, ni un seul paragraphe ni plus que le texte
- Détail : retrouver la phrase ; la bonne option la reformule
**Exemple** : trois paragraphes sur une espèce et un seul sur son alimentation → un titre sur l'alimentation est trop étroit.
**Piège** : une option vraie, tirée du texte, mais qui n'est qu'un détail.
**Source** : VRv, § 4.2 (1)

## C39 · Inférence
**Quand** : « can be inferred », « implies », « most strongly supported ».
**Méthode** :
1. Chercher ce que le texte **soutient** sans le dire
2. Préférer une option prudente (some, may, at least one)
3. Montrer du doigt la phrase qui la justifie
**Exemple** : « Seuls 2 des 10 sites ont rouvert » → la plupart des sites sont encore fermés.
**Piège** : une option plausible dans la vie réelle, mais sans appui dans le texte.
**Source** : VRv, § 4.2 (1) et § 3.3 (4)

## C40 · Application et évaluation
**Quand** : « most similar to », « the author would likely », ou le rôle d'une phrase.
**Méthode** :
- Application : résumer le principe du passage, puis chercher l'option qui a la même **structure**
- Évaluation : se demander à quoi sert la phrase (appuyer, nuancer, contredire, illustrer)
**Exemple** : « réduire un prix pour vendre plus d'accessoires » ressemble à « offrir l'imprimante pour vendre l'encre ».
**Piège** : écarter une option parce que son sujet n'est pas celui du passage.
**Source** : VRv, § 4.2 (1)

## C41 · Paradoxe et plan
**Quand** : « resolve the discrepancy », ou un plan pour atteindre un but.
**Méthode** :
- Paradoxe : garder les **deux** faits vrais et trouver ce qui les rend compatibles
- Plan : identifier le but, puis vérifier que l'action est possible, suffisante et sans effet contraire
**Exemple** : moins d'accidents mais plus de blessés : chaque accident implique maintenant plus de passagers.
**Piège** : une option qui explique un seul des deux faits.
**Source** : VRv, § 3.1 (2) et § 4.2 (2) ; OG, § 7.1

## C42 · Gérer le temps
**Quand** : séance chronométrée ou examen blanc.
**Méthode** :
- Repères : Quant ≈ 2 min 08, Verbal ≈ 1 min 57, Data Insights ≈ 2 min 15 par question
- Au-delà de 3 min : éliminer, choisir, marquer et avancer
- Garder 2 à 3 min pour revoir ; 3 réponses modifiables au plus par section
**Exemple** : Quant, 21 questions en 45 min : après 7 questions, il doit rester 30 min.
**Piège** : ne pas finir la section coûte plus cher qu'une erreur.
**Source** : OG, § 2.5 et § 2.6
