# Règles de formatage pour le parser

> Spécification alignée sur `engine.js` (`parseScriptFromHtml`, `convertTextToInitials`), `index.html` et `mobile.html`.

---

## 1. Règles de formatage interprétées par le parser

### Format du fichier et structure HTML
- Seuls les fichiers **`.docx`** sont acceptés par l'import (`index.html`, `mobile.html`) et convertis en HTML via `mammoth.convertToHtml`.
- Hors blocs libres `@@ ... @@`, `parseScriptFromHtml` (`engine.js`) ne lit que les éléments `h1` à `h6`, `p` et `li` (les tableaux sont ignorés ; les retours à la ligne simples `Shift+Entrée` → `<br>` restent dans le même bloc). À l'intérieur d'un bloc libre `@@ ... @@`, la structure riche (multi-paragraphes, listes `ul`/`ol`, titres, citations, tableaux, `<hr>`, gras/italique) est conservée et assainie.
- Les paragraphes vides et caractères invisibles (`\u200B-\u200D`, `\uFEFF`) sont ignorés/supprimés ; les espaces insécables (`\u00A0`) sont normalisés en espaces simples.

### Titre / En-tête (`title`)
- Tout paragraphe placé **avant le premier Acte ou la première Scène** (`!firstSectionFound`) qui ne commence pas par `@` (ni par `#`, `##`, `H1`–`H6` ou mot-clé `ACTE`/`SCÈNE`) est classé en `title`.
- **Conséquence critique :** un document sans aucun Acte ni Scène (hors lignes `@`) est entièrement interprété comme titre (`0` personnage, `0` réplique).

### Événements & Blocs libres (`event`, préfixes `@` et `@@ ... @@`)
- **Événement simple (`@Texte`, 1 seul `@`) :** tout paragraphe commençant par un seul **`@`** (ex. `@Entrée de Bob`, `@NOIR`) crée un bandeau mauve simple sur 1 ligne (`.event-banner`), après suppression du `@` et des espaces qui suivent (un `@` seul sans texte est ignoré).
- **Bloc libre (`@@ ... @@`) :** isole prioritairement tout un passage brut (mono-paragraphe, multi-paragraphes, après `Shift+Entrée`, ou dans un conteneur `blockquote`/liste/tableau) sans le passer dans le parser théâtral. Préserve la mise en forme riche (gras, italique, souligné, listes à puces/numérotées, titres, citations, tableaux, retours à la ligne, MAJUSCULES…).
  - **Séparateur interne (`---` ou `<hr>` auto-formaté par Word) :** le premier séparateur (`---` seul sur sa ligne, `<hr>`, ou ligne `---` séparée par `Shift+Entrée`) découpe le bloc en deux :
    - ce qui est **au-dessus** reste visible sur le bandeau mauve (1 ou plusieurs lignes ; si rien n’est au-dessus, le libellé `Note` s’affiche par défaut) ;
    - ce qui est **en dessous** est masqué par défaut et dépliable au clic/tap dans une zone dédiée harmonisée (les éventuels `---`/`<hr>` suivants restent dans le contenu déplié).
  - **Sans séparateur (ou sans contenu sous `---`) :** tout le bloc reste visible sur le bandeau mauve, sans tiroir dépliable.
  - Si un `@@` ouvrant n’est pas refermé avant la fin du document, le bloc libre est clos automatiquement en fin de document.
- **Prioritaire sur toutes les autres règles :** fonctionne avant le premier Acte/Scène (n'est pas classé en `title`), avant le premier personnage ou entre deux répliques.
- Ferme visuellement le bloc courant sans réinitialiser le personnage actif pour les paragraphes suivants ; reste exclu du TTS, du mode Play, du sélecteur de rôles et de la navigation. Déplier/replier un bloc libre ne déplace ni le focus actif ni le scroll.

### Actes (`act`)
Hors lignes `@`, un paragraphe est un Acte s'il respecte **au moins un** critère (les préfixes Markdown `#`/`##` sont prioritaires sur les balises `H1`–`H6`) :
- Commence par `#` (mais pas `##`, ex. `# Acte I`).
- Sinon (sans préfixe `##`) :
  - Style Word **Titre 1** (`<h1>`).
  - Style Word **Titre 2** (`<h2>`) contenant le mot exact `ACTE` (bornes de mot, insensible à la casse) et dont la 1re ligne ne commence pas par un titre de Scène.
  - Texte égal à `ACTE` ou commençant par `ACTE ` suivi d'un numéro (arabe/romain), d'un ordinal (`premier`, `unique`, `final`…) ou d'un séparateur (`:`, `-`, `—`, `–`, `.`).
- Chaque Acte reçoit une numérotation romaine automatique (`I`, `II`, `III`…) utilisée pour préfixer ses scènes dans le menu de navigation (`I · Scène 1`).

### Scènes (`scene`)
Hors lignes `@` et s'il n'est pas déjà un Acte, un paragraphe est une Scène s'il respecte **au moins un** critère :
- Commence par `##` (ex. `## Scène 1`, prioritaire même dans un `<h1>` ou avec le mot `ACTE`).
- Style Word **Titre 2** à **Titre 6** (`<h2>`–`<h6>`) non classé en Acte.
- Première ligne égale à `SCÈNE`/`SCENE` ou commençant par `SCÈNE `/`SCENE ` suivi d'un numéro (arabe/romain), d'un ordinal (`première`, `unique`, `finale`…) ou d'un séparateur (`:`, `-`, `—`, `–`, `.`).
- **Sous-titres (`Shift+Entrée`) :** la 1re ligne devient le titre principal (affiché dans le script et dans `#sceneSelect`) ; les lignes suivantes deviennent le sous-titre (affiché dans le texte sous le titre et en infobulle sur le menu de navigation).
- **Personnages de la scène :** chaque Acte/Scène liste automatiquement les rôles canoniques uniques qui interviennent jusqu'à la section suivante.

### Personnages (`character`)
Après la première section (`firstSectionFound`), hors `@`, un paragraphe est un Personnage si **toutes** ces conditions sont vraies :
- Il n'est pas une didascalie seule (`isItalicOnly`).
- Il contient du gras (`<strong>` ou `<b>`) et sa longueur brute est `< 500` caractères.
- Sa longueur visible (hors blocs `[=...]`) est **strictement `< 100` caractères**.
- Le nom affiché avant séparation fait **au moins 2 caractères**, est **100 % MAJUSCULES** et contient au moins une lettre majuscule (`A-Z`, accents ou `Œ`).
- Le texte en gras (hors `[=...]`, insensible à la casse) recouvre le nom ou est inclus dedans (`lowerBold.includes(lowerName) || lowerName.includes(lowerBold)`, ou couvre chaque terme séparé par `+`). La ponctuation finale du nom (`LAURENT.`) est nettoyée.
- **Indications sur la même ligne (`directions`) :**
  - Si un bloc en **italique** suit le premier bloc en gras sans aucun mot non gras entre les deux, la coupure se fait à cet italique (en conservant `(`, `[` ou `{` juste avant, ex. `**BOB** (*tout bas*)`).
  - Sinon, la coupure se fait à la première lettre minuscule (en conservant l'éventuelle initiale majuscule du même mot, ex. `(Michèle)`, et `(`, `[` ou `{` juste avant : `ABRAHAM à Sarah`, `ABRAHAM (à part)`).
- **Chœur / plusieurs rôles :** séparer les noms par `+` (ex. `ALICE + BOB`) pour qu'ils soient listés et reconnus individuellement dans le sélecteur de rôle.
- **Alias de personnage (`[=CIBLE]` ou `[=CIBLE1 + CIBLE2]`) :** affiche un alias ou un nom de groupe sans créer de nouveau rôle dans `#roleSelect` ni dans la liste de scène (ex. `L'INCONNU [=BOB] + ALICE`, `LA FRATERIE [=ALICE + BOB]`). Max 256 blocs `[=...]` par ligne ; les crochets imbriqués `[...[...]]` sont rejetés.

### Didascalies (`didascalie` bloc et inline)
- **Ligne seule :** aucun texte gras non vide, au moins un segment en italique (`<em>`/`<i>`, même fragmenté), et uniquement des espaces ou ponctuations tolérées hors italique. Affichée aussi bien avant le 1er personnage (`.section-intro-block`) qu'à l'intérieur d'un bloc réplique.
- **Dans une réplique (inline) :**
  - Les segments dans `<em>`/`<i>` sont affichés en italique et exclus de la synthèse vocale (TTS), du décompte de mots et de la conversion en initiales (avec insertion d'une pause `,` en TTS si la didascalie sépare deux segments parlés).
  - Les didascalies séparées uniquement par des espaces ou ponctuations légères (`,`, `;`, `:`, `-`, `—`, `–`, `.`) sont fusionnées ; les parenthèses/crochets/accolades appariés qui les encadrent (`(<em>il rit</em>)`) ainsi que la ponctuation collée juste après (`<em>il rit</em>,`) sont absorbés dans la didascalie.

### Notes de section (`note`), Répliques (`replique`) & Blocs muets
- **Avant le 1er personnage (`note`) :** tout texte normal (non italique) ou mixte placé après un Acte/Scène et avant le premier personnage est affiché comme note de section (hors TTS et hors navigation).
- **Après un personnage (`replique`) :** tout autre paragraphe après un premier personnage dans la section courante est rattaché à ce personnage (plusieurs paragraphes consécutifs possibles).
- **Passages en langue étrangère pour le TTS (`[en]...[/en]`) :** dans une réplique (inline ou sur plusieurs paragraphes d'un même personnage), encadrer un passage par un code langue ISO en minuscules (ex. `[en]...[/en]`, `[en-GB]...[/en-GB]`, `[es]...[/es]`, `[it]...[/it]`, `[de]...[/de]`) bascule automatiquement la synthèse vocale sur une voix de cette langue pour ce segment uniquement (les balises sont invisibles à l'écran, exclues des initiales et refermées automatiquement au changement de personnage/section si `[/xx]` est oublié).
- **Blocs sans texte parlé (`hasSpokenText`) :** un personnage n'ayant aucun texte hors didascalies reste affiché à l'écran, mais est ignoré par le compteur de répliques, la navigation (`ArrowUp`/`ArrowDown`/rôle) et l'AutoPlay.

### Initiales (mode `initials`)
- En mode Initiales, seules les parties parlées (`type === 'text'`) du rôle sélectionné sont converties en initiales (`convertTextToInitials`, règles `R8` → `R7` → `R6` → `R1..R5`). Les règles détaillées figurent dans [Regles parser pour initiales.txt](Regles%20parser%20pour%20initiales.txt).

### Fallback automatique « Théâtre classique / Project Gutenberg » (`classic-normalizer.js`)
- Si la première passe standard détecte au moins un Acte/Scène mais **0 personnage**, `parseScriptFromHtml` tente automatiquement une passe de pré-normalisation (`normalizeClassicTheaterHtml`) sans aucun impact sur les scripts déjà formatés :
  - **Personnage + réplique sur la même ligne :** détecte les en-têtes en MAJUSCULES (≥ 2 caractères) suivis d'un séparateur classique (`.--`, `.—`, `.–`, ` — `, ` : `) et d'une réplique, avec ou sans didascalie avant le séparateur (ex. `LE ROI.--Texte`, `SUFFOLK, s'avançant vers le roi.--Texte`, `GLOCESTER lit.--Texte`), et les découpe en bloc `character` + `replique` tout en préservant les didascalies italiques internes à la réplique.
  - **Didascalies seules entre parenthèses :** les paragraphes entiers entre parenthèses sans italique (ex. `(Fanfares.)`, `(Il sort.)`) ainsi que les mentions `FIN DU ... ACTE.` sont convertis en didascalies (exclus du TTS et des initiales).
  - **Notes de bas de page Gutenberg :** les paragraphes `Note N: (retour) ...` sont convertis en blocs libres dépliables (`@@ Note N / --- / ... @@`), masqués par défaut et exclus du TTS.

---

## 2. Limites actuelles connues du parser

- **Noms spéciaux :** un personnage d'une seule lettre (`A`) ou en casse mixte (`Mme DUPONT`, `Voix off`) n'est pas reconnu comme personnage ; à l'inverse, une courte réplique entièrement en gras et majuscules (`STOP !`) est interprétée comme un changement de personnage.
- **Indications tout en majuscules sans italique :** `ABRAHAM (À PART)` reste collé au nom du personnage faute de minuscule ou d'italique pour déclencher la séparation.
- **Ligne `@` ou bloc `@@ ... @@` avant le premier Acte/Scène :** classé en `event`, pas en `title`.
- **Document sans section :** sans au moins un Acte ou une Scène détectable, tout le texte (hors `@`) est classé en `title`.
