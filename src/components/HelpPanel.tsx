export function HelpPanel() {
  return (
    <section className="help-panel">
      <div className="section-label">AIDE & GUIDE RAPIDE</div>
      <div className="help-grid">
        <article className="help-card">
          <h3>1 · Importer & charger</h3>
          <p>
            Cliquez sur <strong>IMPORTER</strong> (ou glissez-déposez des fichiers) pour ajouter plusieurs morceaux. Le
            BPM, la tonalité et la waveform sont analysés localement. Prévisualisez avec ▶, puis chargez sur le deck A ou B.
            Pour réorganiser la file, faites glisser la poignée ⋮⋮.
          </p>
        </article>
        <article className="help-card">
          <h3>2 · Transport & Jog Wheel</h3>
          <p>
            <strong>PLAY/PAUSE</strong>, <strong>CUE</strong> (à l'arrêt : place le point CUE et joue tant que le bouton est
            maintenu ; en lecture : retour au CUE et pause), <strong>STOP</strong>, <strong>↺ CUE</strong>,{' '}
            <strong>⏮ DÉBUT</strong>.<br />
            <strong>Mode VINYL</strong> : poser le doigt sur le jog arrête le plateau, glisser scratche (avant/arrière).{' '}
            <strong>Mode CDJ</strong> : en lecture, glisser fait un pitch bend ; à l'arrêt, glisser cherche dans le morceau.
          </p>
        </article>
        <article className="help-card">
          <h3>3 · Tempo, pitch & SYNC</h3>
          <p>
            Le pitch fader applique réellement une variation de vitesse (±6/±10/±16/±100 %). Sans{' '}
            <strong>MASTER TEMPO</strong>, la hauteur varie avec la vitesse ; avec, un étirement temporel WSOLA conserve la
            hauteur. <strong>SYNC</strong> aligne tempo et phase sur l'autre deck. Les boutons <strong>BEND</strong> et{' '}
            <strong>NUDGE</strong> permettent de caler manuellement à l'oreille. Le BPM peut être saisi ou corrigé (÷2 / ×2).
          </p>
        </article>
        <article className="help-card">
          <h3>4 · Boucles & Hot Cues</h3>
          <p>
            <strong>AUTO LOOP</strong> : 1/2 à 32 temps (quantifié si QUANT est actif). <strong>IN / OUT</strong> pour une
            boucle manuelle, <strong>RELOOP</strong> pour la rappeler, <strong>◀ LOOP / LOOP ▶</strong> pour déplacer,{' '}
            <strong>÷2 / ×2</strong> et la molette <strong>LONGUEUR</strong> pour ajuster. Les 8 hot cues sont posés d'un
            appui à la position courante, rappelés instantanément, effacés par appui long (ou clic droit).
          </p>
        </article>
        <article className="help-card">
          <h3>5 · Mixage : EQ, filtre, FX</h3>
          <p>
            Chaque deck possède un EQ 3 bandes avec <strong>kill</strong> par bande, un filtre passe-bas/passe-haut, un gain,
            un fader de voie et un CUE PFL. Le crossfader (courbe réglable + cut A/B) et le master sont au centre.
            L'interface FX est organisée en trois zones : deux panneaux bordés de <strong>6 knobs</strong> (DECK A / DECK B :
            intensité, niveau, P1..P4), les <strong>faders DECK A / B</strong> liés au knob sélectionné, le sélecteur de banque{' '}
            <strong>{'< 0 >'}</strong> et une grille <strong>2×6 de pads</strong> (rangée A, rangée B). Appui court sur un pad
            = verrouiller / arrêter l'effet, appui long = maintenir ; les pads LOOP activent l'auto-loop. Les 13 effets
            (echo, delay, reverb, flanger, phaser, chorus, beat repeat, roll, loop roll, trans, noise, HP, LP) sont
            réels et assignables par deck. Si plusieurs effets de boucle (Beat Repeat / Roll / Loop Roll) sont activés
            sur un même deck, le Beat Repeat est prioritaire.
          </p>
        </article>
        <article className="help-card">
          <h3>6 · Auto-Tune</h3>
          <p>
            Détection de hauteur YIN + pitch-shifting granulaire en temps réel (AudioWorklet). Choisissez la tonalité et la
            gamme (majeure/mineure), réglez la <strong>force</strong> et la <strong>vitesse</strong> de correction. Actif sur
            une voix ou un instrument solo, l'effet est clairement audible. Ce n'est ni un filtre ni un changement de vitesse.
          </p>
        </article>
        <article className="help-card">
          <h3>7 · Pré-écoute / casque</h3>
          <p>
            Le bouton <strong>CUE</strong> de chaque voie envoie le signal pré-fader (PFL) au bus casque ; réglez CUE/MASTER
            et le volume casque. <strong>Limitation navigateur</strong> : impossible de router de façon fiable le casque vers
            une seconde sortie physique depuis la Web Audio API seule. Le bus casque est donc renvoyé dans la sortie
            principale ; activez <strong>SPLIT CUE</strong> pour écouter le casque à gauche et le master à droite.
          </p>
        </article>
        <article className="help-card">
          <h3>8 · Téléphone & confidentialité</h3>
          <p>
            Sur téléphone, ouvrez l'application en <strong>HTTPS</strong> (commande <code>bun run dev:https</code>, certificat
            auto-signé à accepter) ou sur localhost : les AudioWorklet exigent un contexte sécurisé. Aucune donnée n'est
            envoyée sur un serveur et rien n'est sauvegardé : au rechargement, morceaux, réglages et historique repartent à
            zéro. Les fichiers restent en mémoire le temps de la session.
          </p>
        </article>
      </div>
    </section>
  );
}
