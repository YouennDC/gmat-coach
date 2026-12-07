# Fiches méthode — Quant et Data Insights

Source : notes de révision transmises par un ami, vérifiées, corrigées et reformulées. Exemples originaux (aucun énoncé officiel). Contenu des questions et noms de notions en anglais dans l'appli ; ces fiches sont en français.

Chaque fiche : **Quand** (comment reconnaître la question) · **Méthode** · **Exemple** · **Piège**.

---

## F01 · Puissances
**Quand** : exposants négatifs, fractions, produits de puissances.
**Méthode** :
- a^m × a^n = a^(m+n) ; a^m / a^n = a^(m−n) ; (a^m)^n = a^(m×n)
- (ab)^n = a^n × b^n ; (a/b)^n = a^n / b^n
- a^(−n) = 1 / a^n ; (1/a)^(−n) = a^n ; a^0 = 1 (a ≠ 0)
- (a+b)² = a² + 2ab + b² ; (a−b)² = a² − 2ab + b² ; (a+b)(a−b) = a² − b²
**Exemple** : (1/3)^(−2) = 3² = 9.
**Piège** : (a+b)² ≠ a² + b².

## F02 · Pair / impair (even / odd)
**Quand** : on demande si une expression avec des entiers inconnus est paire ou impaire (« must be even »).
**Méthode** :
- Somme : pair + pair = pair ; pair + impair = impair ; impair + impair = pair
- Produit : un seul facteur pair suffit pour un produit pair ; impair × impair = impair
- Puissance (exposant entier ≥ 1) : la parité de la base est conservée
**Exemple** : si n est impair, n² + n = impair + impair = pair.
**Piège** : exposant 0 : pair^0 = 1, impair. Vérifier aussi les cas négatifs et zéro (0 est pair).

## F03 · Nombre de diviseurs positifs
**Quand** : « how many positive divisors / factors does n have? ».
**Méthode** :
1. Décomposer en facteurs premiers : n = p^a × q^b × r^c
2. Nombre de diviseurs = (a+1)(b+1)(c+1)
**Exemple** : 360 = 2³ × 3² × 5 → 4 × 3 × 2 = 24 diviseurs.
**Piège** : un nombre a un nombre impair de diviseurs seulement si c'est un carré parfait (tous les exposants pairs). Un nombre premier a exactement 2 diviseurs.

## F04 · PGCD (HCF / GCD) et PPCM (LCM)
**Quand** : plus grand diviseur commun, plus petit multiple commun, ou deux événements périodiques qui coïncident à nouveau.
**Méthode** (décomposer chaque nombre) :
- PGCD : les premiers communs à tous, avec le **plus petit** exposant
- PPCM : tous les premiers présents, avec le **plus grand** exposant
- Pour deux nombres : PGCD × PPCM = a × b
**Exemple** : 18 = 2 × 3² et 30 = 2 × 3 × 5 → PGCD = 2 × 3 = 6 ; PPCM = 2 × 3² × 5 = 90.
**Piège** : contrôle d'ordre de grandeur : PGCD ≤ le plus petit nombre ; PPCM ≥ le plus grand.

## F05 · Deux restes différents (système)
**Quand** : « n divided by 4 leaves 1, divided by 7 leaves 3 ».
**Méthode** : lister les candidats de la plus grande des deux suites et tester l'autre condition. Toutes les solutions : première solution + k × PPCM des diviseurs.
**Exemple** : 7k + 3 → 3, 10, **17** ; 17 ÷ 4 reste 1 ✓. Solutions : 17 + 28k.
**Piège** : partir de la suite au plus grand diviseur, elle avance plus vite.

## F06 · Même reste pour plusieurs diviseurs
**Quand** : « leaves the same remainder r when divided by a, b and c ».
**Méthode** : x = k × PPCM(diviseurs) + r.
**Exemple** : plus petit entier supérieur à 2 qui laisse 2 quand on le divise par 4, 6 et 9 : PPCM = 36 → 38.
**Piège** : « x is 5 less than the LCM » : x = PPCM − 5, donc le reste par chaque diviseur d est d − 5 (si d > 5). Ex. diviseur 8 → reste 3.

## F07 · Reste d'une somme ou d'un produit
**Quand** : reste de la division d'une somme ou d'un produit de grands nombres (factorielles, puissances).
**Méthode** : on peut remplacer chaque terme par son reste, puis additionner ou multiplier les restes (et reprendre le reste du résultat).
**Exemple** : (14! + 50) ÷ 11 : 14! contient 11 → reste 0 ; 50 = 44 + 6 → reste **6**.
**Piège** : un reste est toujours compris entre 0 et diviseur − 1 ; un reste négatif se corrige en ajoutant le diviseur.

## F08 · Changer de diviseur
**Quand** : le reste est donné pour un diviseur et demandé pour un autre.
**Méthode** : écrire x = D₁ × p + r, puis diviser chaque morceau par D₂.
**Exemple** : x ÷ 90 reste 47 ; x ÷ 30 ? x = 90p + 47 ; 90p est divisible par 30 → reste = 47 − 30 = **17**.
**Piège** : si D₂ est un **multiple** de D₁, le reste n'est pas déterminé. x = 30p + 7 divisé par 60 : 7 si p pair, 37 si p impair.

## F09 · Reste d'une grande puissance
**Quand** : reste de aⁿ avec un exposant n trop grand pour calculer (2^300 ÷ 7).
**Méthode** : chercher une petite puissance de la base qui vaut **diviseur ± 1**, puis remplacer.
**Exemples** :
- 3^100 ÷ 8 : 3² = 9 = 8 + 1 → 3^100 = 9^50 ≡ 1^50 → reste **1**
- 2^41 ÷ 9 : 2³ = 8 = 9 − 1 → 2^41 = (2³)^13 × 2² ≡ (−1)^13 × 4 = −4 → −4 + 9 = **5**
- base trop grande : la remplacer d'abord par son reste (70 ÷ 17 → 2, donc 70^60 ≡ 2^60)
**Piège** : un résultat négatif se corrige en ajoutant le diviseur.

## F10 · Reste par 2ⁿ ou 5ⁿ
**Quand** : reste d'un très long nombre divisé par 4, 8, 16, 32, 25 ou 125.
**Méthode** : seuls les **n derniers chiffres** comptent (car 10ⁿ est divisible par 2ⁿ et 5ⁿ).
**Exemple** : 7 654 321 ÷ 8 (= 2³) : 321 ÷ 8 = 40 reste **1**.
**Piège** : 32 = 2⁵ → 5 derniers chiffres ; 25 = 5² → 2 derniers chiffres.

## F11 · Dernier chiffre d'un produit
**Quand** : « units digit » ou « last two digits » d'un produit de grands nombres.
**Méthode** : ne multiplier que les derniers chiffres, en ne gardant à chaque étape que le dernier chiffre.
**Exemple** : 47 × 83 × 26 : 7 × 3 = 21 → 1 ; 1 × 6 = **6**.
**Piège** : un facteur se terminant par 5 et un facteur pair → dernier chiffre 0. Pour les deux derniers chiffres, garder les deux derniers chiffres à chaque étape.

## F12 · Dernier chiffre d'une puissance (cycles)
**Quand** : « units digit of aⁿ » avec un grand exposant.
**Méthode** :
1. Garder le dernier chiffre de la base
2. Cycles : 2 → 2,4,8,6 · 3 → 3,9,7,1 · 7 → 7,9,3,1 · 8 → 8,4,2,6 · 4 → 4,6 · 9 → 9,1 · 0, 1, 5, 6 → fixes
3. Reste de l'exposant par 4 (taille du cycle) → position dans le cycle
**Exemple** : 37^82 : dernier chiffre 7 ; 82 ÷ 4 reste 2 → 2e du cycle → **9**.
**Piège** : reste 0 → prendre la **dernière** position du cycle (comme si le reste valait 4).

## F13 · Plus grande puissance qui divise n!
**Quand** : « greatest integer x such that kˣ is a factor of n! ».
**Méthode** (formule de Legendre) :
1. Nombre de facteurs p dans n! = ⌊n/p⌋ + ⌊n/p²⌋ + ⌊n/p³⌋ + …
2. Base composée k = p^a × q^b : pour **chaque** premier, ⌊compte / exposant⌋, puis prendre le **minimum**
**Exemple** : 12^x divise 30! ; 12 = 2² × 3.
- 2 : 15 + 7 + 3 + 1 = 26 → ⌊26/2⌋ = 13
- 3 : 10 + 3 + 1 = 14 → 14
- x = min(13, 14) = **13**
**Piège** : le facteur limitant n'est **pas toujours** le plus grand premier (ici c'est 2², pas 3). Toujours calculer chaque premier.

## F14 · Zéros finaux de n!
**Quand** : « how many zeros does n! end with? » (trailing zeros).
**Méthode** : nombre de zéros = nombre de facteurs 5 (les 2 sont toujours plus nombreux) = ⌊n/5⌋ + ⌊n/25⌋ + …
**Exemple** : 25! → 5 + 1 = **6** zéros.
**Piège** : 25, 50, 75, 100 apportent deux facteurs 5. Le « dernier chiffre non nul » d'une factorielle demande une méthode longue : à éviter, ou vérifier sur un petit cas.

## F15 · Fraction décimale finie ou périodique
**Quand** : « terminating decimal », « repeating decimal », ou quelle fraction a la plus longue période.
**Méthode** :
1. **Simplifier d'abord** la fraction
2. Finie si le dénominateur ne contient que des 2 et des 5 ; sinon périodique
**Exemple** : 21/120 = 7/40 et 40 = 2³ × 5 → finie (0,175).
**Piège** : ne pas juger avant simplification. La longueur de la période ne croît pas simplement avec le premier : 1/7 a une période de 6, 1/11 de 2, 1/13 de 6, 1/17 de 16.

## F16 · Comparer deux fractions positives
**Quand** : classer des fractions, ou trouver laquelle est supérieure ou inférieure à une autre.
**Méthode** : produit en croix : a/b > c/d si a × d > b × c.
**Exemple** : 5/8 et 7/11 : 5 × 11 = 55 ; 8 × 7 = 56 → 5/8 < 7/11.
**Piège** : seulement si les dénominateurs sont positifs. Repères rapides : comparer d'abord à 1/2 ou à 1.

## F17 · Suites géométriques
**Quand** : « each term after the first is r times the preceding term ».
**Méthode** : tₙ = t₁ × r^(n−1). Repère : 2^10 = 1 024 ≈ 10³.
**Exemple** : t₁ = 1/4, r = 1/2 → t₆ = 1/4 × 1/32 = 1/128 ≈ 0,0078.
**Piège** : l'exposant est n − 1, pas n.

## F18 · Produit de deux intervalles
**Quand** : « if −3 < x < 2 and −1 < y < 5, which could be the value of xy? »
**Méthode** : calculer les 4 produits des bornes ; le plus petit et le plus grand donnent l'intervalle.
**Exemple** : (−3)(−1) = 3 ; (−3)(5) = −15 ; (2)(−1) = −2 ; (2)(5) = 10 → −15 < xy < 10.
**Piège** : inégalités strictes → les bornes elles-mêmes sont exclues. Avec des intervalles qui contiennent 0, 0 est atteignable.

## F19 · Combinaisons « au moins un »
**Quand** : choisir un groupe qui contient « at least one » élément d'une catégorie.
**Méthode** : total − cas où il n'y en a aucun. C(n, k) = n! / (k! (n−k)!).
**Exemple** : 3 personnes parmi 6 femmes et 4 hommes, au moins un homme : C(10,3) − C(6,3) = 120 − 20 = **100**.
**Piège** : combinaison (ordre sans importance) ≠ permutation (ordre compte).

## F20 · Mélanges (méthode des écarts)
**Quand** : deux solutions, alliages ou prix à mélanger pour obtenir une valeur cible ; « in what ratio ».
**Méthode** : écart de chaque ingrédient à la cible ; les quantités sont dans le rapport **inverse** des écarts.
**Exemple** : solutions à 20 % et 50 % pour obtenir 30 % : écarts 10 et 20 → 20 % : 50 % = 20 : 10 = **2 : 1**. Vérification : (2 × 20 + 1 × 50) / 3 = 30 ✓.
**Piège** : marche aussi pour des fractions (alliages, prix moyens) ; vérifier toujours avec la moyenne pondérée.

## F21 · Tableau produit (somme de toutes les cases)
**Quand** : chaque case = valeur de sa ligne × valeur de sa colonne.
**Méthode** : somme des cases = (somme des en-têtes de lignes) × (somme des en-têtes de colonnes).
**Exemple** : lignes 1, 2, 3 ; colonnes −1, 2 → 6 × 1 = **6**.
**Piège** : ne marche **que** pour un tableau de produits. Vérifier sur une case avant d'appliquer.

## F22 · Tableau de distances (plus court chemin)
**Quand** : un tableau donne la distance la plus courte entre chaque paire de lieux.
**Méthode** : un chemin de A à E peut passer par B sans détour si AB + BE = AE.
**Exemple** : AB = 3, BE = 4, AE = 7 → oui.
**Piège** : si AB + BE > AE, passer par B est un détour.

## F23 · Vocabulaire à décoder
**Quand** : l'énoncé utilise multiple of, factor of, divisible by, remainder, more than half.
- « 400 is a multiple of Q » → 400 = Q × k (Q divise 400)
- « 16 is a factor of Q » → Q / 16 est entier
- « m + n is a multiple of 7 » → m + n = 7k
- Reste r de la division par d : 0 ≤ r < d
- « More than half » exclut la moitié exacte ; « at least half » l'inclut

---

## Errata des notes d'origine (pour information)
- **Puissance de 2 dans F(3)/G(3)** (9! / 36 = 10 080) : la réponse est 2⁵ (les facteurs 2, 6 et 8 apportent 1 + 1 + 3), pas 2³.
- **« Prendre le plus grand premier »** pour x tel que k^x divise n! : faux en général (voir F13, 12^x dans 30!).
- **Fraction périodique « la plus longue »** : simplifier d'abord (13/390 = 1/30) ; la période ne dépend pas simplement de la taille du premier.
- **267 × 873 × 670 × 653 × 596** : je trouve 60 pour les deux derniers chiffres, pas 40 (à revérifier si j'ai mal lu).
- **Dernier chiffre non nul de 12!** : la réponse 6 est juste, mais la méthode utilisée est fragile.
- **Comparer 7/9** : 9/10 est **supérieur** à 7/9 (81 > 70) ; vérifier l'énoncé (« inférieure » ou « supérieure »).
- **PGCD** : « plus grande puissance commune » = le plus petit exposant de chaque premier commun.
- **Tableau** : la règle de la somme n'est valable que pour un tableau de produits.
- **Pair^0 = 1** (impair) : exception à la règle des puissances.
