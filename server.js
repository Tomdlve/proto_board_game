const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

// ============================================================================
// DONNÉES DU JEU (issues du document récapitulatif "The Lost Thread")
// ============================================================================

const CHARACTERS = {
  paladine: {
    id: 'paladine',
    name: 'La Paladine',
    color: '#ffe600',
    desc: 'Jeune et naïve, rêve de devenir chevalière du Roi. Mentorée par le Bourrin.',
    hp: 12,
    range: 1,
    attackStat: 'force',
    stats: { force: 3, defense: 3, vitesse: 2, magie: 1 },
    moral: { charisme: 3, courage: 4, intelligence: 2 }
  },
  guerisseuse: {
    id: 'guerisseuse',
    name: 'La Guérisseuse',
    color: '#ff99e6',
    desc: 'A cherché un remède jusqu’à frôler la nécromancie pour sauver sa bien-aimée.',
    hp: 10,
    range: 2,
    attackStat: 'magie',
    canHeal: true,
    stats: { force: 1, defense: 2, vitesse: 2, magie: 4 },
    moral: { charisme: 3, courage: 2, intelligence: 4 }
  },
  filou: {
    id: 'filou',
    name: 'Le Filou',
    color: '#ff9933',
    desc: 'Orphelin et grand frère dévoué, vole pour survivre. Méfiant envers les autres.',
    hp: 10,
    range: 1,
    attackStat: 'force',
    stats: { force: 2, defense: 2, vitesse: 4, magie: 1 },
    moral: { charisme: 3, courage: 2, intelligence: 3 }
  },
  bourrin: {
    id: 'bourrin',
    name: 'Le Bourrin',
    color: '#3366ff',
    desc: 'Ancien ami du Roi, exilé et forgeron. Spécialiste des armes lourdes.',
    hp: 14,
    range: 1,
    attackStat: 'force',
    stats: { force: 4, defense: 3, vitesse: 1, magie: 0 },
    moral: { charisme: 1, courage: 4, intelligence: 1 }
  },
  archer: {
    id: 'archer',
    name: "L'Archer",
    color: '#2ecc71',
    desc: 'Natif de la région, issu d’un peuple marginalisé qu’il veut aider.',
    hp: 11,
    range: 3,
    attackStat: 'force',
    stats: { force: 3, defense: 2, vitesse: 3, magie: 1 },
    moral: { charisme: 2, courage: 3, intelligence: 3 }
  },
  mage: {
    id: 'mage',
    name: 'Le Mage',
    color: '#9b59b6',
    desc: 'Prodige rongé par le deuil après un sort raté qui a coûté la vie à sa famille.',
    hp: 9,
    range: 3,
    attackStat: 'magie',
    stats: { force: 1, defense: 1, vitesse: 2, magie: 4 },
    moral: { charisme: 2, courage: 2, intelligence: 4 }
  }
};

const EQUIPMENTS = {
  hache: { id: 'hache', name: 'Hache lourde', bonusText: '+2 Force', bonus: { force: 2 } },
  bouclier: { id: 'bouclier', name: 'Bouclier du Roi', bonusText: '+2 Défense', bonus: { defense: 2 } },
  bottes: { id: 'bottes', name: 'Bottes légères', bonusText: '+2 Vitesse', bonus: { vitesse: 2 } },
  baton: { id: 'baton', name: 'Bâton runique', bonusText: '+2 Magie', bonus: { magie: 2 } },
  cape: { id: 'cape', name: 'Cape de diplomate', bonusText: '+2 Charisme, +1 Défense', bonus: { charisme: 2, defense: 1 } },
  grimoire: { id: 'grimoire', name: 'Grimoire ancien', bonusText: '+2 Intelligence, +1 Magie', bonus: { intelligence: 2, magie: 1 } }
};

const FREE_SEARCH_LOOT = [
  { name: 'Potion de soin (+3 PV)', heal: 3 },
  { name: 'Pierre à aiguiser (+1 Force)', bonus: { force: 1 } },
  { name: 'Écu de fortune (+1 Défense)', bonus: { defense: 1 } },
  { name: 'Sandales souples (+1 Vitesse)', bonus: { vitesse: 1 } },
  { name: 'Cristal mineur (+1 Magie)', bonus: { magie: 1 } }
];

// ============================================================================
// ÉTAT DE LA PARTIE
// ============================================================================

function createInitialState() {
  return {
    phase: 'lobby', // lobby | setup | role_reveal | tile_event | playing | gameover
    traitorMode: true,
    traitorPlayerId: null,
    tileNumber: 1,
    tileName: 'Tuile 1 — La Clairière silencieuse',
    gridSize: 10,
    reputation: 0, // Invisible pendant la partie, révélée à la fin
    round: 1,
    activePlayerIndex: 0,
    setupPlayerIndex: 0,
    revealPlayerIndex: 0,
    players: [],
    enemies: [],
    npcs: [],
    searchSpot: null,
    exploreSpot: { x: 8, y: 9 },
    phoneScreen: null, // Écran partagé sur le téléphone (événement, dialogue, attaque, etc.)
    lastDice: { value: null, context: '', by: '', total: null, statName: '' },
    pendingAction: null, // { type: 'move'|'attack'|'search', playerId, maxSteps, targetId, suggestedDamage, isFreeMove }
    log: [],
    fresque: [], // Chronique des moments clés pour la fresque de fin
    victory: null
  };
}

let state = createInitialState();

function addLog(text) {
  const time = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  state.log.unshift(`[${time}] ${text}`);
  if (state.log.length > 40) state.log.pop();
}

function addFresque(title, detail) {
  state.fresque.push({ tile: state.tileNumber, title, detail });
}

function getEffectiveStats(player) {
  const char = CHARACTERS[player.charId];
  if (!char) return null;
  const stats = { ...char.stats };
  const moral = { ...char.moral };
  const applyBonus = (bonus) => {
    if (!bonus) return;
    for (const [k, v] of Object.entries(bonus)) {
      if (k in stats) stats[k] += v;
      if (k in moral) moral[k] += v;
    }
  };
  if (player.equipmentId && EQUIPMENTS[player.equipmentId]) {
    applyBonus(EQUIPMENTS[player.equipmentId].bonus);
  }
  for (const item of player.inventory) {
    applyBonus(item.bonus);
  }
  return { stats, moral, range: char.range, attackStat: char.attackStat, canHeal: !!char.canHeal };
}

function manhattan(a, b) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function getActivePlayer() {
  return state.players[state.activePlayerIndex] || null;
}

function startPlayerTurn(index) {
  if (state.players.length === 0) return;
  // Trouver le prochain joueur vivant
  let tries = 0;
  let idx = index % state.players.length;
  while (state.players[idx].hp <= 0 && tries < state.players.length) {
    idx = (idx + 1) % state.players.length;
    tries++;
  }
  if (tries >= state.players.length) {
    triggerGameOver(false, 'Tous les aventuriers sont tombés au combat...');
    return;
  }
  state.activePlayerIndex = idx;
  const p = state.players[idx];
  p.actionsLeft = 2;
  p.freeMoveLeft = 1;
  state.pendingAction = null;
  state.phoneScreen = { type: 'tile_hub' };
  addLog(`C'est au tour de ${p.name} (${CHARACTERS[p.charId].name}).`);
}

function runEnemiesTurn() {
  const aliveEnemies = state.enemies.filter(e => e.hp > 0);
  if (aliveEnemies.length === 0) return;
  addLog(`--- Tour des ennemis (Manche ${state.round}) ---`);
  for (const enemy of aliveEnemies) {
    const alivePlayers = state.players.filter(p => p.hp > 0);
    if (alivePlayers.length === 0) break;
    // Trouver le joueur le plus proche
    alivePlayers.sort((a, b) => manhattan(enemy, a) - manhattan(enemy, b));
    const target = alivePlayers[0];
    const dist = manhattan(enemy, target);
    if (dist > 1) {
      // Se rapprocher de 2 cases max
      let steps = Math.min(2, dist - 1);
      while (steps > 0) {
        if (enemy.x < target.x) enemy.x++;
        else if (enemy.x > target.x) enemy.x--;
        else if (enemy.y < target.y) enemy.y++;
        else if (enemy.y > target.y) enemy.y--;
        steps--;
      }
      addLog(`${enemy.name} se rapproche de ${target.name}.`);
    }
    if (manhattan(enemy, target) <= 1) {
      const eff = getEffectiveStats(target);
      const roll = Math.floor(Math.random() * 4) + 1; // dé ennemi 1-4
      const raw = enemy.attack + roll;
      const dmg = Math.max(1, raw - eff.stats.defense);
      target.hp = Math.max(0, target.hp - dmg);
      addLog(`${enemy.name} attaque ${target.name} ! (${raw} - Déf ${eff.stats.defense} = ${dmg} dégâts, PV restants: ${target.hp}/${target.maxHp})`);
      if (target.hp === 0) {
        addLog(`💀 ${target.name} est inconscient !`);
      }
    }
  }
  if (state.players.every(p => p.hp <= 0)) {
    triggerGameOver(false, 'Le groupe a été vaincu par les forces du Mal.');
  }
}

function setupTile1() {
  state.tileNumber = 1;
  state.tileName = 'Tuile 1 — La Clairière silencieuse';
  state.phase = 'tile_event';
  state.players.forEach((p, idx) => {
    p.x = 0;
    p.y = 0;
    p.subSlot = idx;
  });
  state.enemies = [
    { id: 'e1', name: 'Ennemi 1 (Éclaireur corrompu)', hp: 7, maxHp: 7, attack: 3, defense: 1, x: 9, y: 0 },
    { id: 'e2', name: 'Ennemi 2 (Brigand)', hp: 8, maxHp: 8, attack: 3, defense: 2, x: 3, y: 8 }
  ];
  state.npcs = [
    { id: 'marchand', name: 'Marchand', x: 1, y: 4, talked: false, mood: 'neutre' }
  ];
  state.searchSpot = { x: 5, y: 5, searched: false, label: 'Objet spécial (Clairière)' };
  state.exploreSpot = { x: 8, y: 9 };
  state.phoneScreen = {
    type: 'event_choice',
    title: 'La Clairière silencieuse',
    text: 'Vous arrivez dans une clairière un peu trop silencieuse.',
    choices: [
      { id: 't1_bold', label: "Vous explorez la clairière, pas besoin d'être parano." },
      { id: 't1_stealth', label: "On n'est jamais trop prudent, vous préférez essayer d'être discret." }
    ]
  };
  addLog('Début de la Tuile 1 : La Clairière silencieuse.');
}

function setupTile2() {
  state.tileNumber = 2;
  state.tileName = "Tuile 2 — L'Autel corrompu (Final proto)";
  state.phase = 'tile_event';
  state.players.forEach((p) => {
    p.x = 0;
    p.y = 0;
    if (p.hp > 0) p.hp = Math.min(p.maxHp, p.hp + 3); // Petit repos entre tuiles
  });
  state.enemies = [
    { id: 'boss', name: 'Ombre de la Guilde (Boss)', hp: 14, maxHp: 14, attack: 4, defense: 3, x: 7, y: 5, isBoss: true },
    { id: 'e3', name: 'Acolyte corrompu', hp: 6, maxHp: 6, attack: 3, defense: 2, x: 5, y: 2 }
  ];
  state.npcs = [
    { id: 'ermite', name: 'Vieil Archiviste', x: 2, y: 6, talked: false, mood: state.reputation >= 0 ? 'amical' : 'mefiant' }
  ];
  state.searchSpot = { x: 4, y: 8, searched: false, label: 'Objet spécial (Relique scellée)' };
  state.exploreSpot = { x: 9, y: 9 };

  const repText = state.reputation >= 1
    ? "Votre réputation d'aventuriers honorables vous précède : l'Archiviste semble prêt à vous aider face à l'Ombre."
    : state.reputation <= -1
      ? "Des rumeurs sombres courent sur vos actes dans la clairière... L'Ombre ricane en sentant la discorde parmi vous."
      : "Un vent glacial balaie l'autel. Une silhouette encapuchonnée issue de la Guilde bloque le passage.";

  state.phoneScreen = {
    type: 'event_choice',
    title: "L'Autel corrompu",
    text: repText,
    choices: [
      { id: 't2_confront', label: "Défier l'Ombre frontalement (+Courage)" },
      { id: 't2_inspect', label: "Observer les runes autour de l'autel (+Prudence)" }
    ]
  };
  addLog("Arrivée sur la Tuile 2 : L'Autel corrompu (+3 PV récupérés).");
}

function triggerGameOver(victory, summary) {
  state.phase = 'gameover';
  state.victory = victory;
  state.pendingAction = null;
  state.phoneScreen = {
    type: 'gameover',
    victory,
    summary
  };
  addFresque(victory ? 'Victoire' : 'Défaite', summary);
  addLog(`FIN DE PARTIE : ${summary}`);
}

// ============================================================================
// GESTION DES ACTIONS CLIENTS
// ============================================================================

function handleAction(clientId, msg) {
  const { type } = msg;

  if (type === 'reset_game') {
    state = createInitialState();
    broadcastState();
    return;
  }

  if (type === 'join') {
    const name = (msg.name || '').trim().slice(0, 18) || `Joueur ${state.players.length + 1}`;
    const existing = state.players.find(p => p.ownerClientId === clientId && !p.isLocalBot);
    if (existing) {
      existing.name = name;
    } else if (state.phase === 'lobby' && state.players.length < 5) {
      ensurePlayerForClient(clientId, name);
    }
    broadcastState();
    return;
  }

  if (type === 'add_local_player') {
    if (state.phase !== 'lobby' || state.players.length >= 5) return;
    const id = 'p_' + crypto.randomBytes(3).toString('hex');
    state.players.push({
      id,
      ownerClientId: clientId,
      isLocalBot: true,
      name: `Perso ${state.players.length + 1}`,
      charId: null,
      equipmentId: null,
      ready: false,
      roleSeen: false,
      hp: 10,
      maxHp: 10,
      x: 0,
      y: 0,
      actionsLeft: 2,
      freeMoveLeft: 1,
      inventory: []
    });
    addLog(`Perso local ajouté (total: ${state.players.length}).`);
    broadcastState();
    return;
  }

  if (type === 'toggle_traitor_mode') {
    if (state.phase !== 'lobby') return;
    state.traitorMode = !!msg.enabled;
    broadcastState();
    return;
  }

  if (type === 'start_setup') {
    if (state.phase !== 'lobby' || state.players.length === 0) return;
    state.phase = 'setup';
    state.setupPlayerIndex = 0;
    addLog(`Phase de préparation : passez le téléphone à ${state.players[0].name}.`);
    broadcastState();
    return;
  }

  if (type === 'select_setup') {
    if (state.phase !== 'setup') return;
    const currentSetupPlayer = state.players[state.setupPlayerIndex];
    if (!currentSetupPlayer || currentSetupPlayer.id !== msg.playerId) return;
    const player = currentSetupPlayer;
    if (msg.charId && CHARACTERS[msg.charId]) {
      const taken = state.players.find(p => p.id !== player.id && p.charId === msg.charId);
      if (!taken) {
        player.charId = msg.charId;
        player.hp = CHARACTERS[msg.charId].hp;
        player.maxHp = CHARACTERS[msg.charId].hp;
      }
    }
    if (msg.equipmentId && EQUIPMENTS[msg.equipmentId]) {
      player.equipmentId = msg.equipmentId;
    }
    if (msg.ready === true && player.charId && player.equipmentId) {
      player.ready = true;
      state.setupPlayerIndex += 1;
      if (state.setupPlayerIndex >= state.players.length) {
        if (state.traitorMode && state.players.length >= 3) {
          const idx = Math.floor(Math.random() * state.players.length);
          state.traitorPlayerId = state.players[idx].id;
          state.phase = 'role_reveal';
          state.revealPlayerIndex = 0;
          addLog(`Rôles secrets : passez le téléphone à ${state.players[0].name}.`);
        } else {
          state.traitorPlayerId = null;
          setupTile1();
        }
      } else {
        addLog(`Passez le téléphone à ${state.players[state.setupPlayerIndex].name} pour choisir son perso.`);
      }
    }
    broadcastState();
    return;
  }

  if (type === 'confirm_role') {
    if (state.phase !== 'role_reveal') return;
    const currentRevealPlayer = state.players[state.revealPlayerIndex];
    if (!currentRevealPlayer || currentRevealPlayer.id !== msg.playerId) return;
    currentRevealPlayer.roleSeen = true;
    state.revealPlayerIndex += 1;
    if (state.revealPlayerIndex >= state.players.length) {
      setupTile1();
    } else {
      addLog(`Passez le téléphone à ${state.players[state.revealPlayerIndex].name} pour voir son rôle.`);
    }
    broadcastState();
    return;
  }

  if (type === 'event_choice') {
    if (state.phase !== 'tile_event') return;
    const choiceId = msg.choiceId;
    if (choiceId === 't1_bold') {
      state.reputation += 1;
      // Embuscade : les ennemis sont plus proches !
      state.enemies[0].x = 4; state.enemies[0].y = 1;
      state.enemies[1].x = 2; state.enemies[1].y = 4;
      addFresque('La Clairière', "Le groupe a exploré sans crainte et s'est fait surprendre par une embuscade.");
      addLog("Choix : Explorer sans parano -> Embuscade ! Les ennemis surgissent tout près.");
      state.phoneScreen = {
        type: 'event_next',
        text: 'Mince, des ennemis surgissent de derrière les arbres !'
      };
    } else if (choiceId === 't1_stealth') {
      state.reputation += 0;
      addFresque('La Clairière', 'Le groupe a avancé prudemment et a repéré les ennemis à distance.');
      addLog('Choix : Rester discret -> Vous repérez les ennemis à distance.');
      state.phoneScreen = {
        type: 'event_next',
        text: 'Votre prudence paie : vous repérez deux ennemis au loin avant qu’ils ne vous voient.'
      };
    } else if (choiceId === 't2_confront') {
      state.reputation += 1;
      addFresque("L'Autel corrompu", "Les aventuriers ont défié l'Ombre de la Guilde à visage découvert.");
      state.phoneScreen = {
        type: 'event_next',
        text: "L'Ombre de la Guilde lève son épée noire ! Le combat final commence."
      };
    } else if (choiceId === 't2_inspect') {
      // L'Acolyte commence affaibli
      if (state.enemies[1]) state.enemies[1].hp = 4;
      addFresque("L'Autel corrompu", "En étudiant les runes, le groupe a affaibli la garde de l'Ombre.");
      state.phoneScreen = {
        type: 'event_next',
        text: "Vous repérez une faille dans les runes ! L'Acolyte commence affaibli (4 PV)."
      };
    }
    broadcastState();
    return;
  }

  if (type === 'event_next') {
    if (state.phase !== 'tile_event') return;
    state.phase = 'playing';
    startPlayerTurn(0);
    broadcastState();
    return;
  }

  // Actions pendant le tour de jeu
  if (state.phase === 'playing') {
    const active = getActivePlayer();
    if (!active) return;

    if (type === 'roll_dice') {
      const mode = msg.mode || 'free'; // 'move_free' | 'move_action' | 'attack' | 'search' | 'free'
      const eff = getEffectiveStats(active);
      const roll = Math.floor(Math.random() * 6) + 1;

      if (mode === 'move_free' || mode === 'move_action') {
        const isFree = mode === 'move_free';
        if (isFree && active.freeMoveLeft <= 0) return;
        if (!isFree && active.actionsLeft <= 0) return;
        const total = roll + eff.stats.vitesse;
        state.lastDice = { value: roll, context: 'Déplacement', by: active.name, total, statName: `Vitesse (${eff.stats.vitesse})` };
        state.pendingAction = { type: 'move', playerId: active.id, maxSteps: total, isFreeMove: isFree };
        addLog(`${active.name} lance le dé pour se déplacer : ${roll} + Vitesse ${eff.stats.vitesse} = ${total} cases max.`);
      } else if (mode === 'attack') {
        if (state.pendingAction) return;
        if (active.actionsLeft <= 0 || !msg.targetId) return;
        const targetType = msg.targetType === 'player' ? 'player' : 'enemy';
        let target = null;
        let targetDef = 0;
        if (targetType === 'enemy') {
          target = state.enemies.find(e => e.id === msg.targetId && e.hp > 0);
          if (!target) return;
          targetDef = target.defense || 1;
        } else {
          if (state.tileNumber < 2) return;
          target = state.players.find(p => p.id === msg.targetId && p.id !== active.id && p.hp > 0);
          if (!target) return;
          targetDef = getEffectiveStats(target).stats.defense;
        }
        if (manhattan(active, target) > eff.range) return;
        const statKey = eff.attackStat;
        const statVal = eff.stats[statKey];
        state.pendingAction = {
          type: 'attack_wait_atk',
          playerId: active.id,
          targetType,
          targetId: target.id,
          targetName: target.name,
          targetHp: target.hp,
          targetDef,
          statKey,
          statVal
        };
        state.phoneScreen = {
          type: 'attack_roll',
          targetType,
          targetId: target.id,
          targetName: target.name,
          targetHp: target.hp,
          targetDef,
          statKey,
          statVal
        };
        addLog(`${active.name} vise ${target.name}. Lancez le dé d'attaque !`);
      } else if (mode === 'search_free') {
        if (active.actionsLeft <= 0) return;
        active.actionsLeft -= 1;
        const success = roll % 2 === 0;
        state.lastDice = { value: roll, context: 'Fouille', by: active.name, total: roll, statName: success ? 'Pair ✓' : 'Impair ✗' };
        if (success) {
          const loot = FREE_SEARCH_LOOT[Math.floor(Math.random() * FREE_SEARCH_LOOT.length)];
          if (loot.heal) {
            active.hp = Math.min(active.maxHp, active.hp + loot.heal);
          } else {
            active.inventory.push(loot);
          }
          addLog(`🔍 ${active.name} fait une fouille (Dé ${roll}, pair !) et trouve : ${loot.name}.`);
          state.phoneScreen = {
            type: 'info_message',
            title: 'Fouille réussie ! (Dé pair)',
            text: `Résultat du dé : ${roll} (nombre pair).\nVous trouvez : ${loot.name} !`
          };
        } else {
          addLog(`🔍 ${active.name} fouille les environs (Dé ${roll}, impair) mais ne trouve rien.`);
          state.phoneScreen = {
            type: 'info_message',
            title: 'Fouille ratée (Dé impair)',
            text: `Résultat du dé : ${roll} (nombre impair).\nVous ne trouvez rien d'intéressant.`
          };
        }
      } else if (mode === 'search_special') {
        if (active.actionsLeft <= 0 || !state.searchSpot || state.searchSpot.searched) return;
        if (manhattan(active, state.searchSpot) > 1) return;
        active.actionsLeft -= 1;
        const success = roll % 2 === 0;
        state.lastDice = { value: roll, context: 'Fouille spéciale', by: active.name, total: roll, statName: success ? 'Pair ✓' : 'Impair ✗' };
        if (success) {
          state.searchSpot.searched = true;
          const foundItem = state.tileNumber === 1
            ? { name: 'Dague enchantée (+2 Force)', bonus: { force: 2 } }
            : { name: 'Sceau de Lumière (+2 Force, +2 Défense)', bonus: { force: 2, defense: 2 } };
          active.inventory.push(foundItem);
          addLog(`✨ ${active.name} récupère l'objet spécial (Dé ${roll}, pair) : ${foundItem.name} !`);
          addFresque('Objet spécial trouvé', `${active.name} a découvert : ${foundItem.name}.`);
          state.phoneScreen = {
            type: 'info_message',
            title: '✨ Objet spécial trouvé !',
            text: `Résultat du dé : ${roll} (nombre pair).\nVous récupérez l'objet spécial de la tuile : ${foundItem.name} !`
          };
        } else {
          addLog(`🔍 ${active.name} tente de récupérer l'objet spécial (Dé ${roll}, impair) : échec, vous pourrez réessayer.`);
          state.phoneScreen = {
            type: 'info_message',
            title: 'Objet spécial encore scellé',
            text: `Résultat du dé : ${roll} (nombre impair).\nL'objet spécial résiste, mais la case ? reste disponible.`
          };
        }
      } else {
        state.lastDice = { value: roll, context: 'Jet libre', by: active.name, total: roll, statName: '' };
        addLog(`${active.name} lance le dé : ${roll}.`);
      }
      broadcastState();
      return;
    }

    if (type === 'move_to') {
      if (!state.pendingAction || state.pendingAction.type !== 'move') return;
      const { x, y } = msg;
      if (x < 0 || x >= state.gridSize || y < 0 || y >= state.gridSize) return;
      const dist = manhattan(active, { x, y });
      if (dist > state.pendingAction.maxSteps || dist === 0) return;
      active.x = x;
      active.y = y;
      if (state.pendingAction.isFreeMove) active.freeMoveLeft -= 1;
      else active.actionsLeft -= 1;
      addLog(`${active.name} se déplace en (${x + 1}, ${y + 1}) [${dist} case(s)].`);
      state.pendingAction = null;
      broadcastState();
      return;
    }

    if (type === 'cancel_pending') {
      state.pendingAction = null;
      state.phoneScreen = { type: 'tile_hub' };
      broadcastState();
      return;
    }

    if (type === 'roll_attack') {
      if (!state.pendingAction || state.pendingAction.type !== 'attack_wait_atk') return;
      const pa = state.pendingAction;
      const atkRoll = Math.floor(Math.random() * 6) + 1;
      const attackTotal = atkRoll + pa.statVal;
      state.lastDice = { value: atkRoll, context: `Attaque sur ${pa.targetName}`, by: active.name, total: attackTotal, statName: `${pa.statKey} (${pa.statVal})` };
      state.pendingAction = {
        ...pa,
        type: 'attack_wait_def',
        attackRoll: atkRoll,
        attackTotal
      };
      state.phoneScreen = {
        type: 'attack_defense_roll',
        targetType: pa.targetType,
        targetId: pa.targetId,
        targetName: pa.targetName,
        targetHp: pa.targetHp,
        targetDef: pa.targetDef,
        attackRoll: atkRoll,
        statKey: pa.statKey,
        statVal: pa.statVal,
        attackTotal
      };
      addLog(`⚔️ ${active.name} lance son dé d'attaque : ${atkRoll} + ${pa.statKey} ${pa.statVal} = ${attackTotal}.`);
      broadcastState();
      return;
    }

    if (type === 'roll_defense') {
      if (!state.pendingAction || state.pendingAction.type !== 'attack_wait_def') return;
      const pa = state.pendingAction;
      const defRoll = Math.floor(Math.random() * 6) + 1;
      const defenseTotal = defRoll + pa.targetDef;
      const suggestedDamage = Math.max(0, pa.attackTotal - defenseTotal);
      state.lastDice = { value: defRoll, context: `Défense de ${pa.targetName}`, by: pa.targetName, total: defenseTotal, statName: `Défense (${pa.targetDef})` };
      state.pendingAction = {
        ...pa,
        type: 'attack_input',
        defRoll,
        defenseTotal,
        suggestedDamage
      };
      state.phoneScreen = {
        type: 'attack_input',
        targetType: pa.targetType,
        targetId: pa.targetId,
        targetName: pa.targetName,
        targetHp: pa.targetHp,
        attackRoll: pa.attackRoll,
        statKey: pa.statKey,
        statVal: pa.statVal,
        attackTotal: pa.attackTotal,
        defRoll,
        targetDef: pa.targetDef,
        defenseTotal,
        suggestedDamage
      };
      addLog(`🛡️ Défense de ${pa.targetName} : Dé ${defRoll} + Déf ${pa.targetDef} = ${defenseTotal} -> Dégâts calculés : ${suggestedDamage}.`);
      broadcastState();
      return;
    }

    if (type === 'submit_damage') {
      if (!state.pendingAction || state.pendingAction.type !== 'attack_input') return;
      const pa = state.pendingAction;
      const target = pa.targetType === 'player'
        ? state.players.find(p => p.id === pa.targetId)
        : state.enemies.find(e => e.id === pa.targetId);
      if (!target) return;
      const dmg = Math.max(0, Math.min(30, parseInt(msg.damage, 10) || 0));
      target.hp = Math.max(0, target.hp - dmg);
      active.actionsLeft -= 1;
      const cheated = dmg !== pa.suggestedDamage;
      addLog(`⚔️ ${active.name} inflige ${dmg} dégâts à ${target.name} ! (PV restants: ${target.hp}/${target.maxHp})`);
      if (pa.targetType === 'player') {
        addFresque('Combat entre alliés !', `${active.name} a attaqué ${target.name} (${dmg} dégâts) !`);
      }
      if (cheated) {
        addFresque('Manipulation secrète', `${active.name} a déclaré ${dmg} dégâts au lieu de ${pa.suggestedDamage} contre ${target.name} !`);
      }
      if (target.hp === 0) {
        addLog(`☠️ ${target.name} est vaincu !`);
        if (target.isBoss) {
          triggerGameOver(true, "L'Ombre de la Guilde est vaincue ! Le royaume est sauvé... pour l'instant.");
          broadcastState();
          return;
        }
        if (state.players.every(p => p.hp <= 0)) {
          triggerGameOver(false, 'Tous les aventuriers sont tombés au combat...');
          broadcastState();
          return;
        }
      }
      state.pendingAction = null;
      state.phoneScreen = { type: 'tile_hub' };
      broadcastState();
      return;
    }

    if (type === 'interact_npc') {
      if (active.actionsLeft <= 0) return;
      const npc = state.npcs.find(n => n.id === msg.npcId);
      if (!npc || npc.talked) return;
      if (manhattan(active, npc) > 1) return;
      state.phoneScreen = {
        type: 'npc_who',
        npcId: npc.id,
        npcName: npc.name
      };
      broadcastState();
      return;
    }

    if (type === 'select_npc_actor') {
      if (active.actionsLeft <= 0) return;
      const npc = state.npcs.find(n => n.id === msg.npcId);
      const actor = state.players.find(p => p.id === msg.actorPlayerId && p.hp > 0);
      if (!npc || npc.talked || !actor) return;
      if (npc.id === 'marchand') {
        state.phoneScreen = {
          type: 'npc_dialogue',
          npcId: npc.id,
          npcName: npc.name,
          actorPlayerId: actor.id,
          actorName: actor.name,
          text: `« Halte ${actor.name} ! La forêt est dangereuse. Je peux vous aider… si vous savez y faire. »`,
          choices: [
            { id: 'merch_talk', label: 'Négocier poliment (jet Charisme -> +1 Défense)' },
            { id: 'merch_heal', label: 'Demander un baume de soin (+4 PV)' },
            { id: 'merch_steal', label: 'Le menacer / lui voler une lame (+2 Force, réputation -)' }
          ]
        };
      } else if (npc.id === 'ermite') {
        state.phoneScreen = {
          type: 'npc_dialogue',
          npcId: npc.id,
          npcName: npc.name,
          actorPlayerId: actor.id,
          actorName: actor.name,
          text: npc.mood === 'amical'
            ? `« ${actor.name}, votre réputation vous précède. Prenez cette bénédiction contre l'Ombre ! »`
            : `« ${actor.name}, je ne vous fais pas confiance... Prouvez vos intentions ! »`,
          choices: [
            { id: 'ermite_bless', label: 'Accepter son aide (+2 Magie / +3 PV)' },
            { id: 'ermite_info', label: 'Lui demander un indice sur la corruption' }
          ]
        };
      }
      broadcastState();
      return;
    }

    if (type === 'npc_choice') {
      if (active.actionsLeft <= 0) return;
      const npc = state.npcs.find(n => n.id === msg.npcId);
      if (!npc || npc.talked) return;
      const actor = state.players.find(p => p.id === msg.actorPlayerId && p.hp > 0) || active;
      active.actionsLeft -= 1;
      npc.talked = true;
      const eff = getEffectiveStats(actor);
      if (msg.choiceId === 'merch_talk') {
        const roll = Math.floor(Math.random() * 6) + 1;
        const total = roll + eff.moral.charisme;
        state.lastDice = { value: roll, context: 'Négociation', by: actor.name, total, statName: `Charisme (${eff.moral.charisme})` };
        state.reputation += 1;
        if (total >= 5) {
          actor.inventory.push({ name: 'Talisman du Marchand (+1 Défense)', bonus: { defense: 1 } });
          addLog(`🤝 ${actor.name} négocie avec le Marchand (${total} >= 5) et reçoit un Talisman (+1 Défense).`);
          addFresque('Le Marchand', `${actor.name} a gagné la confiance du marchand.`);
          state.phoneScreen = { type: 'info_message', title: 'Marchand ravi', text: `Jet de Charisme réussi (${total}) ! Il offre à ${actor.name} un Talisman (+1 Défense).` };
        } else {
          addLog(`🤝 ${actor.name} tente de négocier (${total} < 5), le marchand reste prudent.`);
          state.phoneScreen = { type: 'info_message', title: 'Marchand hésitant', text: `Jet de Charisme (${total}) un peu juste, mais il apprécie la politesse de ${actor.name}.` };
        }
      } else if (msg.choiceId === 'merch_heal') {
        actor.hp = Math.min(actor.maxHp, actor.hp + 4);
        addLog(`🧪 ${actor.name} reçoit un baume du Marchand (+4 PV -> ${actor.hp}/${actor.maxHp}).`);
        state.phoneScreen = { type: 'info_message', title: 'Soin reçu', text: `${actor.name} récupère 4 PV (${actor.hp}/${actor.maxHp}).` };
      } else if (msg.choiceId === 'merch_steal') {
        state.reputation -= 2;
        actor.inventory.push({ name: 'Lame volée (+2 Force)', bonus: { force: 2 } });
        addLog(`🗡️ ${actor.name} intimide le Marchand et repart avec une Lame (+2 Force) !`);
        addFresque('Acte sombre', `${actor.name} a volé le marchand de la clairière.`);
        state.phoneScreen = { type: 'info_message', title: 'Lame récupérée', text: `${actor.name} obtient +2 Force. Le marchand s'enfuit en jurant de prévenir la région...` };
      } else if (msg.choiceId === 'ermite_bless') {
        actor.hp = Math.min(actor.maxHp, actor.hp + 3);
        actor.inventory.push({ name: "Bénédiction de l'Archiviste (+2 Magie)", bonus: { magie: 2 } });
        state.reputation += 1;
        addLog(`✨ L'Archiviste bénit ${actor.name} (+3 PV, +2 Magie).`);
        state.phoneScreen = { type: 'info_message', title: 'Bénédiction', text: `${actor.name} récupère 3 PV et gagne +2 Magie pour le combat final !` };
      } else if (msg.choiceId === 'ermite_info') {
        const hint = state.traitorPlayerId
          ? "« Méfiez-vous... l'un de vous porte la marque secrète de la Guilde corrompue ! »"
          : "« Aucun traître parmi vous cette fois, votre union sera votre force. »";
        addLog(`📜 L'Archiviste murmure un secret à ${actor.name}.`);
        state.phoneScreen = { type: 'info_message', title: "Secret de l'Archiviste", text: hint };
      }
      broadcastState();
      return;
    }

    if (type === 'heal_ally') {
      const eff = getEffectiveStats(active);
      if (!eff.canHeal || active.actionsLeft <= 0) return;
      const target = state.players.find(p => p.id === msg.targetPlayerId && p.hp > 0);
      if (!target) return;
      if (manhattan(active, target) > eff.range) return;
      active.actionsLeft -= 1;
      target.hp = Math.min(target.maxHp, target.hp + 4);
      addLog(`💚 ${active.name} soigne ${target.name} (+4 PV -> ${target.hp}/${target.maxHp}).`);
      broadcastState();
      return;
    }

    if (type === 'explore_tile') {
      if (active.actionsLeft <= 0) return;
      if (active.x !== state.exploreSpot.x || active.y !== state.exploreSpot.y) return;
      active.actionsLeft -= 1;
      if (state.tileNumber === 1) {
        addLog(`🧭 ${active.name} déclenche l'exploration vers la prochaine tuile !`);
        state.phoneScreen = {
          type: 'next_tile_guide',
          text: "Donne les indications pour la prochaine tuile : placez la Tuile 2 (L'Autel corrompu) contre le bord sud-est du plateau !"
        };
      } else {
        triggerGameOver(true, "Vous avez traversé l'Autel et percé le mystère du plateau (fin du prototype) !");
      }
      broadcastState();
      return;
    }

    if (type === 'go_tile_2') {
      setupTile2();
      broadcastState();
      return;
    }

    if (type === 'finish_proto_early') {
      triggerGameOver(true, "Fin du prototype atteinte après la Tuile 1 !");
      broadcastState();
      return;
    }

    if (type === 'close_phone_info') {
      state.phoneScreen = { type: 'tile_hub' };
      broadcastState();
      return;
    }

    if (type === 'end_turn') {
      const nextIdx = state.activePlayerIndex + 1;
      if (nextIdx >= state.players.length) {
        runEnemiesTurn();
        if (state.phase === 'playing') {
          state.round += 1;
          startPlayerTurn(0);
        }
      } else {
        startPlayerTurn(nextIdx);
      }
      broadcastState();
      return;
    }
  }
}

function ensurePlayerForClient(clientId, name) {
  const id = 'p_' + crypto.randomBytes(3).toString('hex');
  state.players.push({
    id,
    ownerClientId: clientId,
    isLocalBot: false,
    name: name || `Joueur ${state.players.length + 1}`,
    charId: null,
    equipmentId: null,
    ready: false,
    roleSeen: false,
    hp: 10,
    maxHp: 10,
    x: 0,
    y: 0,
    actionsLeft: 2,
    freeMoveLeft: 1,
    inventory: []
  });
  addLog(`${name || 'Un joueur'} a rejoint la table.`);
}

// ============================================================================
// SERVEUR HTTP + WEBSOCKET RFC 6455 PUR NODE.JS (ZÉRO DÉPENDANCE)
// ============================================================================

const clients = new Map(); // clientId -> { socket, buffer }

function sendWsText(socket, text) {
  if (socket.destroyed) return;
  const payload = Buffer.from(text, 'utf8');
  let header;
  if (payload.length < 126) {
    header = Buffer.from([0x81, payload.length]);
  } else if (payload.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(payload.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(payload.length), 2);
  }
  try {
    socket.write(Buffer.concat([header, payload]));
  } catch (_) {}
}

function parseWsFrames(client, chunk) {
  client.buffer = Buffer.concat([client.buffer, chunk]);
  const messages = [];
  while (client.buffer.length >= 2) {
    const firstByte = client.buffer[0];
    const secondByte = client.buffer[1];
    const opcode = firstByte & 0x0f;
    const masked = (secondByte & 0x80) !== 0;
    let payloadLen = secondByte & 0x7f;
    let offset = 2;

    if (payloadLen === 126) {
      if (client.buffer.length < 4) break;
      payloadLen = client.buffer.readUInt16BE(2);
      offset = 4;
    } else if (payloadLen === 127) {
      if (client.buffer.length < 10) break;
      payloadLen = Number(client.buffer.readBigUInt64BE(2));
      offset = 10;
    }

    const maskLen = masked ? 4 : 0;
    if (client.buffer.length < offset + maskLen + payloadLen) break;

    let payload = client.buffer.subarray(offset + maskLen, offset + maskLen + payloadLen);
    if (masked) {
      const mask = client.buffer.subarray(offset, offset + 4);
      const unmasked = Buffer.alloc(payloadLen);
      for (let i = 0; i < payloadLen; i++) {
        unmasked[i] = payload[i] ^ mask[i % 4];
      }
      payload = unmasked;
    }

    client.buffer = client.buffer.subarray(offset + maskLen + payloadLen);

    if (opcode === 0x8) {
      // Close frame
      client.socket.end();
      break;
    } else if (opcode === 0x9) {
      // Ping -> Pong
      client.socket.write(Buffer.from([0x8a, 0x00]));
    } else if (opcode === 0x1) {
      messages.push(payload.toString('utf8'));
    }
  }
  return messages;
}

function serializeStateForClient(clientId) {
  // On cache l'identité du traître aux autres joueurs jusqu'au gameover,
  // et on envoie à chaque client si ses propres personnages sont traîtres.
  const myPlayerIds = state.players.filter(p => p.ownerClientId === clientId).map(p => p.id);
  const publicState = {
    ...state,
    reputation: state.phase === 'gameover' ? state.reputation : null,
    traitorPlayerId: state.phase === 'gameover' ? state.traitorPlayerId : null,
    fresque: state.phase === 'gameover' ? state.fresque : [],
    players: state.players.map(p => ({
      ...p,
      effective: getEffectiveStats(p),
      isTraitorSecret: (p.ownerClientId === clientId || state.phase === 'gameover')
        ? (state.traitorPlayerId === p.id)
        : false
    }))
  };
  return JSON.stringify({
    type: 'state',
    clientId,
    myPlayerIds,
    characters: CHARACTERS,
    equipments: EQUIPMENTS,
    state: publicState
  });
}

function broadcastState() {
  for (const [cid, client] of clients.entries()) {
    sendWsText(client.socket, serializeStateForClient(cid));
  }
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8'
};

const server = http.createServer((req, res) => {
  const urlPath = req.url.split('?')[0];
  let filePath = path.join(PUBLIC_DIR, urlPath === '/' ? 'index.html' : urlPath);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(content);
  });
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }
  const accept = crypto
    .createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64');

  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );

  const clientId = 'c_' + crypto.randomBytes(4).toString('hex');
  const client = { socket, buffer: Buffer.alloc(0) };
  clients.set(clientId, client);

  // Envoyer l'état initial
  sendWsText(socket, serializeStateForClient(clientId));

  socket.on('data', (chunk) => {
    const msgs = parseWsFrames(client, chunk);
    for (const raw of msgs) {
      try {
        const parsed = JSON.parse(raw);
        handleAction(clientId, parsed);
      } catch (e) {
        console.error('WS JSON error:', e.message);
      }
    }
  });

  socket.on('close', () => {
    clients.delete(clientId);
  });
  socket.on('error', () => {
    clients.delete(clientId);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Prototype "The Lost Thread" lancé sur http://localhost:${PORT}`);
});
