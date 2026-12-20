# MIXAGE — Table de mixage DJ virtuelle (TypeScript / React / Web Audio)

Application web complète de DJing, 100 % locale dans le navigateur (aucun backend), pensée pour être utilisée
sur smartphone comme sur ordinateur. Importez vos propres morceaux (MP3, WAV, AAC, M4A, OGG, FLAC…),
chargez-en un sur chaque deck et mixez avec une vraie chaîne de traitement audio temps réel.

> **Aucune persistance** : fichiers, file d'attente, réglages, hot cues, boucles et historique restent
> uniquement en mémoire. Recharger la page remet intégralement la table à zéro (aucun `localStorage`,
> `sessionStorage`, cookie ou service worker n'est utilisé).

---

## 1. Démarrage rapide (Bun)

```powershell
bun install
bun run dev
```

Ouvrez ensuite `http://localhost:5173` sur l'ordinateur.

### Ouvrir sur votre téléphone

Les **AudioWorklet** (moteur de lecture, Master Tempo, Auto-Tune, FX) exigent un **contexte sécurisé**
(HTTPS ou localhost). Une page `http://192.168.x.x:5173` ne fonctionnera donc pas sur téléphone.

```powershell
bun run dev:https
```

1. Le téléphone et l'ordinateur doivent être sur le même Wi-Fi.
2. Autorisez Bun/Node dans le pare-feu Windows si demandé (port 5173).
3. Sur le téléphone, ouvrez l'adresse HTTPS affichée (ex. `https://192.168.1.20:5173`), puis acceptez
   l'avertissement du certificat auto-signé (« Avancé » → « Continuer »).
4. L'indicateur **AUDIO ON** s'allume (bleu) au premier toucher. Si l'audio reste bloqué, touchez **AUDIO OFF**.

Alternative : `bun run build` produit un dossier `dist/` statique (chemins relatifs) à héberger sur
n'importe quel serveur HTTPS ou à servir via `bun run preview` (localhost).

### Déploiement GitHub Pages

Le site est publié sur la branche `gh-pages` du dépôt :
**https://maxence-villet.github.io/Mix-Age/**

```powershell
bun run deploy
```

Cette commande compile le projet (`tsc` + Vite) puis publie le contenu de `dist/` sur la branche `gh-pages`
avec `gh-pages` (fichier `.nojekyll` inclus). Le build utilise des chemins relatifs (`base: './'`), ce qui
permet au site de fonctionner aussi bien à la racine que sous `/Mix-Age/`.

---

## 2. Fonctionnalités

### Import & file d'attente
- Import multiple depuis le stockage du téléphone ou de l'ordinateur (bouton **Importer** ou glisser-déposer).
- Formats : MP3, WAV, AAC, M4A, OGG, Opus, FLAC, WebM, AIFF selon la prise en charge du navigateur.
- Pour chaque morceau : nom, durée, taille, **BPM détecté**, **tonalité détectée**, statut
  (En attente / Analyse… / En lecture / En pause / Terminé / Erreur), waveform analysée.
- **Prévisualisation** réelle avant chargement (lecteur audio dédié avec barre de progression).
- **Réorganisation par glisser-déposer** (poignée ⋮⋮, tactile et souris), suppression, vidage de la file.
- Chargement sur le deck A ou B, gestion des erreurs de format/décodage (statut « Erreur » + message).

### Deux decks indépendants (A / B)
- **PLAY/PAUSE, CUE** (comportement CDJ : en lecture → retour au CUE + pause ; à l'arrêt → place le CUE et joue
  tant que le bouton est maintenu), **STOP**, **↺ CUE** (retour au point CUE), **⏮ DÉBUT**.
- Affichage **temps écoulé / restant / total**, compteur **BAR · BEAT** basé sur la beatgrid.
- **Waveform interactive** calculée depuis le fichier : forme d'onde, progression, tête de lecture, grille de
  beats/mesures, zone de boucle, point CUE, hot cues, zoom ×1 à ×16, navigation tactile (glisser pour se déplacer).
- **Jog Wheel circulaire** réellement fonctionnel :
  - **Mode VINYL** : poser le doigt arrête le plateau, glisser scratche (avant/arrière, vitesse signée),
    relâcher relance le moteur ;
  - **Mode CDJ** : en lecture = pitch bend progressif, à l'arrêt = recherche dans le morceau ;
  - rotation visuelle du plateau, anneau de progression, marqueurs CUE / hot cues / boucle.

### Tempo, pitch & beatmatching
- **Pitch fader** vertical et plages **±6 / ±10 / ±16 / ±100 %** appliqués réellement à la vitesse de lecture.
- **MASTER TEMPO** : étirement temporel **WSOLA** temps réel (la vitesse change, la hauteur est conservée).
- **SYNC** : aligne le tempo et la phase sur l'autre deck (maintien automatique du tempo si l'autre deck change).
- **Pitch bend − / +**, **NUDGE** depuis le panneau Beatmatch, BPM effectif en temps réel.
- **Saisie manuelle du BPM**, correction **÷2 / ×2**, **QUANTIZE** pour caler boucles et hot cues.
- **Indicateur de décalage rythmique** (phase A/B), Δ BPM, BPM des deux decks.

### EQ, filtre & mixage
- **EQ 3 bandes** par deck (HIGH / MID / LOW, −26 dB à +6 dB) avec **KILL** par bande (coupure réelle de la bande).
- **Filtre** passe-bas / passe-haut résonant (bypass au centre), **GAIN** d'entrée.
- **Fader de voie** + **VU-mètre LED stéréo** + bus **CUE** (PFL pré-fader) par deck.
- **Crossfader** avec **courbe réglable** (fondu → cut scratch), **CUT A / CUT B**, recentrage.
- **Master** : volume, **MUTE**, VU-mètre stéréo, **LED CLIP**, limiteur de sécurité.
- **Casque / pré-écoute** : bouton CUE par voie, mix **CUE / MASTER**, volume casque, **SPLIT CUE**
  (casque à gauche, master à droite).
- **MASTER PLAY/PAUSE**, **PANIC** (coupe immédiatement decks, effets et Auto-Tune), **RESET**, plein écran.

### Boucles (Auto-Loop & manuelles)
- **AUTO LOOP** 1/2, 1, 2, 4, 8, 16, 32 temps, quantifié sur la grille (bouton QUANT).
- **IN / OUT** (boucle manuelle), **RELOOP**, **EXIT**, **◀ LOOP / LOOP ▶** (déplacement), **÷2 / ×2**,
  molette **LONGUEUR** pour ajuster en temps.
- Bouclage **sans coupure** : fondu enchaîné au point de boucle (pré-roll), testé à ±0,03 d'amplitude.

### Hot Cues
- **8 hot cues** colorés par deck : appui = poser/rappeler, **appui long (600 ms) ou clic droit = effacer**,
  bouton **EFFACER** global, affichage sur la waveform et sur le jog.

### Effets (13 effets réels, interface en 3 zones)
ECHO, DELAY, REVERB, FLANGER, PHASER, CHORUS, BEAT REPEAT, ROLL, LOOP ROLL, TRANS, NOISE, HIGH-PASS, LOW-PASS.
- Chaque effet expose **4 paramètres réels** `P1..P4` (temps/durée, résonance/décroissance, tonalité, modulation/gate…)
  en plus de l'**INTENSITÉ** et du **NIVEAU**.
- **Deux panneaux bordés de 6 knobs** (DECK A / DECK B) affichent l'effet sélectionné, chacun avec son toggle ON/OFF
  rectangulaire à indicateur bleu ; un clic sur un knob choisit le paramètre piloté par les deux **faders DECK A / B**.
- **Sélecteur de banque `< 0 >`** : 3 banques de pads (0 TIME/MOD, 1 BEAT/TEXTURE, 2 FILTER/LOOPS).
- **Grille 2×6 de pads déclencheurs** (rangée A / rangée B) avec nom de l'effet et sous-label MIDI (C1…F1, C2…F2) :
  appui court = verrouiller / arrêter, appui long = maintenir (momentané) ; les pads LOOP activent l'auto-loop du deck.
- Chaque deck possède sa propre chaîne d'effets : deux effets différents peuvent tourner simultanément sur A et B.
- Beat Repeat / Roll / Loop Roll : capture puis bouclage avec fondu (pré-roll), décroissance, tonalité et gate par tranche ;
  Trans : gate rythmique avec tonalité et lissage ; Noise : bruit filtré (couleur, balayage, largeur stéréo, coupe-bas) ;
  Echo/Delay : LFO de modulation ; Reverb : pré-délai et coupe-bas ; HP/LP : pente 2/4 pôles et modulation.

### Auto-Tune (correction de hauteur réelle)
- **Détection de la fondamentale** en temps réel (algorithme YIN sur signal décimé à ~12 kHz).
- **Quantification vers la gamme** choisie : tonalité (12 notes) + **majeure / mineure**, bouton
  « ♪ tonalité du morceau » pour reprendre la tonalité détectée à l'import.
- **FORCE** de correction (0–100 %), **VITESSE** de correction (lissage 10 ms → 300 ms).
- **Pitch-shifting granulaire à deux têtes** dans un AudioWorklet dédié (ce n'est ni un filtre, ni un
  changement de vitesse) ; affichage note détectée, écart en cents, note cible, correction appliquée.
- Activable indépendamment sur A et B, avec fondu anti-clic à l'activation/désactivation.

### Didacticiel interactif (opt-in)
- **Masqué par défaut** : s'ouvre via le bouton **DIDACTICIEL / GUIDE** de la barre supérieure (aucune persistance).
- **Trois parcours guidés** :
  - *30 S* : transformer les 30 premières secondes (0–30 s) de la version Standard en version Aurora
    (repérage du point de bascule dans la fenêtre 0–30 s, calage, coupe/swap court avec FX bref) ;
  - *COMPLET* : transformer toute la musique Standard en version Aurora (intro/montée, break, préparation
    EQ + FX, drop swap / echo-out, gestion des niveaux, déroulé jusqu'à l'outro d'Aurora) ;
  - *PIRATE → KOREAN* : transition douce entre `Pirate Drop.mp3` et `Korean.mp3` (niveaux, tempos +
    MASTER TEMPO, repérage sortie/entrée, fondu progressif 3,2 s sur courbe FONDU avec échange de basses,
    filtre passe-haut qui s'ouvre sur Korean et queue d'écho sur Pirate Drop, sortie propre).
- **Démo finale après chaque tutoriel** : l'écran de fin propose « ▶ DÉMO : … » pour rejouer réellement
  ce qui a été appris : les **30 premières secondes** (0–30 s) pour le parcours *30 S*, le **morceau complet**
  de Standard jusqu'à la fin d'Aurora pour *COMPLET*, et **tout Pirate Drop puis Korean jusqu'à la fin**
  pour *PIRATE → KOREAN*. Un compteur de position A/B et un bouton **ARRÊTER LA DÉMO** permettent de
  suivre ou d'interrompre la lecture ; fermer le guide coupe aussi la démo en cours.
- **Critères de validation en direct** sur l'état réel des decks (morceaux chargés, hot cue posé,
  tempos alignés, crossfader, FX, niveaux) ; bouton **Démo / Auto-apply** à chaque étape pour appliquer
  les repères suggérés et écouter un aperçu.
- **Spotlight non bloquant** : voile sombre découpé autour des seuls contrôles utiles (`pointer-events: none`),
  le reste de la table reste manipulable ; panneau réductible, au-dessus de la navigation mobile.
- **Repères suggérés** calés sur la grille de mesures (presets pour les versions de référence, sinon
  fractions proportionnelles du morceau).
- **Gestion audio tolérante** : tente de charger `public/song/mirai_soundworks-rave-sakura-408921.mp3`
  et `…-aurora-mix-409208.mp3` ; si un fichier manque, bascule sur les morceaux chargés sur A/B ou
  importés localement (**＋ FICHIERS LOCAUX**), avec message explicite.
- **Avertissement pédagogique** intégré : versions proches au même thème vocal → privilégier repérage
  sur temps fort, coupe/swap court, EQ et FX bref plutôt qu'un fondu linéaire long.

### Design & ergonomie
- Interface ultra-minimaliste dark inspirée des plugins audio / kits de percussions DAW : palette **charcoal-black mat**
  (`#0b0c0e`, `#121316`, `#17191d…`), **bordures hairline 1 px**, **accent unique bleu électrique `#2f7bff`** réservé aux
  indicateurs/toggles, typographie géométrique majuscule à faible contraste, valeurs en monospace.
- **Knobs rotatifs** à cap radial-gradient subtil, graduations externes et marqueur clair ; **faders** à rail fin et
  curseur rectangulaire ; **jog wheels** circulaires sans texture skeuomorphique.
- **Zone FX en trois bandes horizontales** : deux panneaux bordés de 6 knobs, sélecteur de banque `< 0 >`, grille 2×6 de
  pads arrondis.
- **Smartphone 6,83" (412×915) prioritaire** : aucun débordement horizontal sur tous les onglets, cibles tactiles
  généreuses (pads ≈ 59×60 px, boutons ≥ 30 px, jog 248 px), navigation par 5 onglets (DECK A, DECK B, MIX, FILE, FX).
- **Ordinateur** : deux decks côte à côte, mixer central, dock inférieur (file, FX, Auto-Tune, aide) ; breakpoints
  intermédiaires 1024–1339 px pour garder les contrôles accessibles.

---

## 3. Architecture

```
src/
  main.tsx / App.tsx          point d'entrée React
  types.ts                    types partagés, constantes (couleurs, notes…)
  styles.css                  design minimaliste dark (hairline, accent bleu, responsive 412×915)
  audio/
    engine.ts                 AudioEngine : bus master, casque, limiteur, VU, crossfader
    DeckController.ts         chaîne complète d'un deck + transport/jog/cue/loop/EQ/params
    FxChain.ts                rack d'effets par deck (Web Audio + 3 worklets FX)
    analysis.ts               décodage hors-ligne, pics waveform, BPM + beatgrid, tonalité (FFT)
    decodeCache.ts            cache mémoire borné des buffers décodés (2 entrées mobile / 4 desktop)
  fx/fxDefs.ts                définition des 13 effets (4 paramètres p1..p4) et des 3 banques de pads (PAD_BANKS)
  state/store.ts              état Zustand + actions (aucune persistance)
  tutorial/
    assets.ts                 paires de référence (Sakura, Pirate/Korean), détection des fichiers locaux
    actions.ts                chargement/fallback, repères suggérés, démos auto-apply
    defs.ts                   trois parcours + critères de validation + démos finales
    types.ts                  types du didacticiel
  components/                 DJApp, TopBar, Deck, Waveform, JogWheel, Mixer, Crossfader,
                              EQSection, FXSection, LoopControls, HotCueControls, PitchControls,
                              TrackQueue, TrackLoader, AutoTunePanel, MasterOutput, BeatSyncPanel,
                              Knob, Fader, LevelMeter, HelpPanel, TutorialGuide, TutorialSpotlight
public/worklets/
  deck-source-processor.js    lecture, pitch, scratch, boucle sans clic, Master Tempo WSOLA
  auto-tune-processor.js      YIN + pitch-shifting granulaire
  fx-processor.js             beat repeat / roll / loop roll, trans, noise
tests/
  worklets.test.mjs           tests DSP Node (34 vérifications)
  e2e.mjs                     tests d'intégration Chrome headless (107 vérifications + captures)
  make-fixtures.mjs           génération des WAV de test
```

### Chaîne audio par deck

```
AudioWorklet source (lecture / pitch / WSOLA / boucle / scratch)
  → AudioWorklet Auto-Tune (YIN + pitch-shift)
  → Gain (trim)
  → EQ 3 bandes (séparation low/mid/high + gains de bande + kills)
  → Filtre LP/HP (dry/wet)
  → Chaîne FX (echo, delay, reverb, flanger, phaser, chorus, HP, LP, repeat, trans, noise)
  → ├→ CUE send (PFL pré-fader) → bus casque
    └→ Fader de voie → VU-mètre → crossfader → bus master
Bus master → volume master → VU-mètre/CLIP → limiteur → mute → pan → sortie
Bus casque → mix CUE/MASTER → volume casque → pan → sortie
```

Tous les changements de paramètres sont lissés (`setTargetAtTime`, fondus d'enveloppe dans les worklets)
pour éviter les clics. Les morceaux décodés ne sont pas dupliqués : un seul buffer vit dans le worklet du
deck, les fichiers restent des `File` légers dans la file ; le buffer est libéré au déchargement.
L'import décode une seule fois à la fréquence du contexte audio (`analyzeAudioFile` renvoie le buffer),
qui est placé dans un cache mémoire borné (`decodeCache.ts`) puis consommé une seule fois par le deck
(`takeDecoded`), sans ré-encodage ni copie supplémentaire.

### Performances et chauffe mobile
- **Décodage unique** : le morceau est décodé à la fréquence de sortie du `AudioContext` (44,1 kHz en général)
  pendant l'analyse ; le deck réutilise ce buffer au lieu de redécoder le fichier.
- **Analyse allégée** : mixage mono décimé à 22,05 kHz pour BPM/tonalité, 90 s max pour le BPM,
  96 trames FFT pour la tonalité (tables précalculées).
- **Chaînes FX dynamiques** : nœuds wet, délais, convolver et LFO débranchés quand l'effet est inactif
  (reconnexion différée ~130 ms pour éviter les clics) ; le filtre LP/HP est débranché au repos.
- **Auto-Tune en veille** : quand l'effet est désactivé, le worklet copie l'entrée sans traitement
  (détection YIN et pitch-shift à l'arrêt).
- **Rendu UI économe** : composants `memo` + sélecteurs Zustand ciblés, waveforms pré-rendues sur un
  canvas hors écran, rAF limité (~30 i/s) et arrêté sans lecture, VU-mètres throttlés (30–33 ms) avec
  extinction complète au silence, `devicePixelRatio` plafonné à 2.
- **Worklet source** : n'émet plus qu'un seul message `pos` à l'arrêt silencieux.

### Choix DSP notables
- **Master Tempo** : WSOLA (recherche de corrélation grossière + fine, trames 1024/recouvrement 512,
  fenêtre de Hann) ; repli en lecture directe hors de [0,45× ; 2,2×] ou pendant un scratch.
- **Scratch / jog** : vitesse signée transmise au worklet (interpolation Hermite cubique 4 points),
  arrêt du plateau par rampe de vitesse, enveloppe d'amplitude proportionnelle à la vitesse pour éviter
  toute composante continue à l'arrêt.
- **Boucles** : rebouclage avec fondu de 64 échantillons vers le pré-roll audio précédant le point IN.
- **Analyse BPM** : flux spectral (FFT 1024) → autocorrélation + recherche de phase → BPM et premier temps ;
  réglage manuel possible (saisie, ÷2, ×2).
- **Tonalité** : chroma par FFT + profils de Krumhansl-Schmuckler (majeur/mineur).

---

## 4. Limites techniques assumées

| Sujet | Limite | Ce qui est fait |
|---|---|---|
| **Sortie casque séparée** | La Web Audio API ne permet pas de router de façon fiable un second périphérique de sortie depuis un navigateur (pas d'accès générique aux sorties audio). | Bus casque réel (PFL pré-fader), mix CUE/MASTER, volume, et **SPLIT CUE** (CUE à gauche, MASTER à droite). Pour une écoute casque physique totalement séparée, il faut une interface audio + logiciel natif ou un routage système. |
| **Auto-Tune** | Qualité « effet » (granulaire) et non vocodeur de phase de qualité studio ; dépend du contenu (monophonique de préférence). | Détection YIN + pitch-shift réel en worklet, force/vitesse réglables, tonalité/gamme, affichage de la correction. |
| **HTTPS sur téléphone** | Les AudioWorklet sont interdits en HTTP non sécurisé (adresse IP distante). | `bun run dev:https` (certificat auto-signé à accepter), bannière explicative si le contexte n'est pas sécurisé. |
| **BPM automatique** | Ambiguïté demi-tempo / double-tempo possible selon les morceaux ; les intros sans rythme peuvent fausser la détection. | Confiance affichée, saisie manuelle + ÷2 / ×2, bouton SYNC qui refuse poliment si le BPM est inconnu. |
| **Formats** | OGG/Opus/FLAC ne sont pas décodés par tous les navigateurs (Safari notamment). | Message d'erreur clair par morceau (statut Erreur) sans bloquer les autres imports. |
| **Veille / onglet** | Les navigateurs mobiles peuvent suspendre le contexte audio en arrière-plan. | Réactivation au retour au premier plan (`visibilitychange` → `resume`) et au geste suivant. |
| **Master Tempo extrême** | Au-delà de ±100 % ou très lent, WSOLA n'est plus utilisé (lecture directe). | Mention dans l'aide ; plage normale ±6/10/16 % entièrement en WSOLA. |
| **Multi-effets de boucle** | Un seul Beat Repeat / Roll / Loop Roll audible par deck à la fois. | Priorité Beat Repeat > Roll > Loop Roll, indiqué dans l'aide. |
| **Chauffe mobile** | Un traitement audio temps réel + rendu d'interface consomment de l'énergie ; la charge dépend du téléphone et des effets actifs. | Optimisations listées ci-dessus : FX/filtre débranchés au repos, Auto-Tune en veille, cache de décodage, UI throttlée. |

---

## 5. Tests & qualité

```powershell
bun run typecheck       # TypeScript strict, aucune erreur
bun run test:worklets   # 34 tests DSP Node (worklets)
bun run test:e2e        # 107 tests navigateur Chrome headless + captures d'écran
bun run build           # tsc + build Vite de production
```

Couverture vérifiée automatiquement :
- **DSP** : lecture sample-accurate, pitch ×1,3 (572 Hz) vs Master Tempo WSOLA (440 Hz conservé, niveau stable),
  boucle confinée sans saut, scratch arrière (position qui recule), silence plateau tenu, Auto-Tune
  430 Hz → 440 Hz (A4), force 0 %, transparence désactivé, Beat Repeat corrélé à la période, Trans, Noise, gate 50 %,
  décroissance, tonalité (aigus atténués), lissage 200 ms, largeur bruit mono/stéréo, balayage + coupe-bas.
- **Navigateur** : import de 3 WAV et analyse (BPM 128/132/125, tonalité, 4096 pics), aperçu, glisser-déposer
  de la file, chargement A+B, lecture réelle avec niveaux audio mesurés (deck + master), crossfader souris +
  CUT (silence réel / son réel), bouton KILL, kills complets, filtre (baisse mesurée), fader de voie,
  Auto-Tune (détection 430 Hz, cible A4, audio conservé), SYNC (tempo + pitch), pitch +8 % (vitesse réelle
  mesurée ×1,08), Master Tempo, auto-loop 2 temps (confinement + rebouclage), ×2, IN/OUT, hot cues
  (pose, rappel, appui long, effacement), jog wheel (scratch), FX (panneaux 2×6 knobs, banque 0→1, pad Beat Repeat,
  toggle, knob glissé, fader lié, pad LOOP 2 réel, bruit audible en sortie master puis silence, 13 effets activables),
  PANIC, RESET, rechargement (état vierge + stockages navigateur vides), mobile 412×915 (6,83" : 5 onglets, aucun
  débordement horizontal, pads ≥ 44 px, jog 248 px, lecture réelle, pad ECHO tactile),
  didacticiel opt-in (masqué par défaut, 3 parcours dont Pirate Drop → Korean, avertissement, démos avec
  fallback local, spotlight non bloquant, hot cues posés, 6 étapes du parcours 30 s validées + démo finale
  complète avec progression et bouton Arrêter, mode réduit/fermé, panneau mobile au-dessus de la nav sans débordement),
  aucune erreur console/page.

> Pour que les démos « versions de référence » fonctionnent en ligne, les MP3 de `public/song/`
> (`mirai_soundworks-rave-sakura-408921.mp3`, `…-aurora-mix-409208.mp3`, `Pirate Drop.mp3`, `Korean.mp3`)
> doivent être présents dans le dépôt (ils sont copiés dans `dist/` par Vite). Sinon le didacticiel utilise
> automatiquement les morceaux importés/chargés par l'utilisateur.

---

## 6. Utilisation pour s'entraîner (ex. « Telephone »)

1. **Importer** le morceau depuis le téléphone (bouton Importer ou glisser-déposer).
2. Charger le morceau sur le **deck A** (bouton A). S'il s'agit d'un autre morceau à mélanger, le charger sur le **deck B**.
3. Régler le **BPM** si besoin (valeur détectée affichée ; saisie manuelle / ÷2 / ×2 dans la zone PITCH).
4. Lancer la lecture (PLAY ou MASTER PLAY). Utiliser **CUE** pour placer un point de départ, les **hot cues** pour
   sauter sur les sections (intro, couplet, refrain), l'**auto-loop** (4 ou 8 temps) pour prolonger une section.
5. Calez le second morceau à l'oreille avec le **pitch fader**, le **jog en mode CDJ** / **BEND** / **NUDGE**,
   en surveillant l'indicateur de phase ; ou utilisez **SYNC** pour comparer avec un calage manuel.
6. Mixez au **crossfader** (courbe réglable), jouez avec **EQ + kills + filtre**, ajoutez des **FX** et
   expérimentez l'**Auto-Tune** sur une voix ou un instrument solo.
