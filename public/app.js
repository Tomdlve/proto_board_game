(() => {
  const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  let ws = null;

  let clientId = null;
  let myPlayerIds = [];
  let characters = {};
  let equipments = {};
  let gameState = null;

  // UI locale
  let inspectedPlayerId = null;
  let lastActivePlayerId = null;
  let setupTargetPlayerId = null;
  let revealRoleOpen = false;

  // Éléments DOM
  const elGuideMain = document.getElementById('guideMain');
  const elTurnPills = document.getElementById('turnPills');
  const elBoard = document.getElementById('board');
  const elDiceFace = document.getElementById('diceFace');
  const elDiceInfo = document.getElementById('diceInfo');
  const btnRollMove = document.getElementById('btnRollMove');
  const btnRollSearchFree = document.getElementById('btnRollSearchFree');
  const btnReset = document.getElementById('btnReset');

  const elCardPlayerName = document.getElementById('cardPlayerName');
  const elPlayerSwatches = document.getElementById('playerSwatches');
  const elCardSub = document.getElementById('cardSub');
  const elStatHp = document.getElementById('statHp');
  const elStatVitesse = document.getElementById('statVitesse');
  const elStatForce = document.getElementById('statForce');
  const elStatDefense = document.getElementById('statDefense');
  const elStatMagie = document.getElementById('statMagie');
  const elStatRange = document.getElementById('statRange');
  const elStatMoral = document.getElementById('statMoral');
  const elCardEquip = document.getElementById('cardEquip');
  const elCardTurnActions = document.getElementById('cardTurnActions');
  const elPhoneContent = document.getElementById('phoneContent');

  function send(payload) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  function connect() {
    ws = new WebSocket(`${wsProto}//${location.host}`);
    ws.onclose = () => {
      elGuideMain.textContent = 'Déconnecté, reconnexion...';
      setTimeout(connect, 1500);
    };
    ws.onmessage = (evt) => {
      const msg = JSON.parse(evt.data);
      if (msg.type === 'state') {
        clientId = msg.clientId;
        myPlayerIds = msg.myPlayerIds || [];
        characters = msg.characters || {};
        equipments = msg.equipments || {};
        gameState = msg.state;
        if (gameState.phase === 'lobby' && gameState.players.length === 0) {
          inspectedPlayerId = null;
          lastActivePlayerId = null;
          setupTargetPlayerId = null;
          revealRoleOpen = false;
        }
        renderAll();
      }
    };
  }

  function manhattan(a, b) {
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  }

  function getActivePlayer() {
    if (!gameState || !gameState.players.length) return null;
    return gameState.players[gameState.activePlayerIndex] || null;
  }

  function isMyTurn() {
    const active = getActivePlayer();
    return !!(active && myPlayerIds.includes(active.id));
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ==========================================================================
  // RENDU GLOBAL + BANDEAU GUIDE ("QUOI FAIRE MAINTENANT ?")
  // ==========================================================================

  function renderGuide() {
    const active = getActivePlayer();
    const screen = gameState.phoneScreen;

    if (gameState.phase === 'lobby') {
      elGuideMain.textContent = !myPlayerIds.length
        ? '👉 Entre ton pseudo dans le téléphone à droite.'
        : '👉 Ajoute les joueurs puis clique sur Suivant dans le téléphone.';
      return;
    }

    if (gameState.phase === 'setup') {
      const curSetup = gameState.players[gameState.setupPlayerIndex];
      if (curSetup) {
        const mine = myPlayerIds.includes(curSetup.id);
        elGuideMain.textContent = mine
          ? `👉 ${curSetup.name} : choisis ta classe et ton équipement à droite.`
          : `⏳ ${curSetup.name} choisit son personnage...`;
      }
      return;
    }

    if (gameState.phase === 'role_reveal') {
      const curRev = gameState.players[gameState.revealPlayerIndex];
      if (curRev) {
        const mine = myPlayerIds.includes(curRev.id);
        elGuideMain.textContent = mine
          ? `📱 Passe le téléphone à ${curRev.name} pour voir son rôle secret.`
          : `📱 ${curRev.name} consulte son rôle secret...`;
      }
      return;
    }

    if (gameState.phase === 'tile_event') {
      elGuideMain.textContent = '👉 Lis l’événement dans le téléphone et fais un choix.';
      return;
    }

    if (gameState.phase === 'gameover') {
      elGuideMain.textContent = gameState.victory
        ? '🎉 Victoire ! Voir la fresque à droite.'
        : '💀 Défaite ! Voir le bilan à droite.';
      return;
    }

    // Phase PLAYING
    if (!active) return;

    if (!isMyTurn()) {
      elGuideMain.textContent = `⏳ Tour de ${active.name}...`;
      return;
    }

    if (gameState.pendingAction && gameState.pendingAction.type === 'move') {
      elGuideMain.textContent = `📍 Clique une case bleue (max ${gameState.pendingAction.maxSteps} cases).`;
    } else if (screen && screen.type === 'attack_roll') {
      elGuideMain.textContent = `⚔️ Lance ton dé d'attaque dans le téléphone.`;
    } else if (screen && screen.type === 'attack_defense_roll') {
      elGuideMain.textContent = `🛡️ Lance le dé de défense de ${screen.targetName} dans le téléphone.`;
    } else if (screen && screen.type === 'attack_input') {
      elGuideMain.textContent = `⚔️ Entre les dégâts infligés dans le téléphone.`;
    } else if (screen && screen.type === 'npc_who') {
      elGuideMain.textContent = `💬 Choisis qui parle à ${screen.npcName} dans le téléphone.`;
    } else if (screen && screen.type === 'npc_dialogue') {
      elGuideMain.textContent = `💬 Réponds à ${screen.npcName} dans le téléphone.`;
    } else if (screen && screen.type === 'info_message') {
      elGuideMain.textContent = `📱 Clique sur "Continuer" dans le téléphone.`;
    } else if (screen && screen.type === 'next_tile_guide') {
      elGuideMain.textContent = `🧭 Passe à la tuile suivante dans le téléphone.`;
    } else if (active.actionsLeft === 0 && active.freeMoveLeft === 0) {
      elGuideMain.textContent = `✅ Tour fini pour ${active.name} : clique sur "Terminer le tour →".`;
    } else {
      elGuideMain.textContent = `👉 À toi (${active.name}) : déplace-toi, fouille, attaque ou interagis.`;
    }
  }

  function renderTurnPills() {
    const active = getActivePlayer();
    if (gameState.phase !== 'playing' || !active) {
      elTurnPills.innerHTML = `<span class="pill">${gameState.phase === 'gameover' ? 'Partie terminée' : 'Préparation'}</span>`;
      return;
    }
    elTurnPills.innerHTML = `
      <span class="pill highlight">Tour : ${escapeHtml(active.name)}</span>
      <span class="pill ${active.freeMoveLeft > 0 ? '' : 'empty'}">Dépl. gratuit : ${active.freeMoveLeft}/1</span>
      <span class="pill ${active.actionsLeft > 0 ? '' : 'empty'}">Actions : ${active.actionsLeft}/2</span>
    `;
  }

  function renderAll() {
    if (!gameState) return;

    renderGuide();
    renderTurnPills();
    renderBoard();
    renderDice();
    renderPlayerCard();
    renderPhone();
  }

  // ==========================================================================
  // PLATEAU 10x10
  // ==========================================================================

  function renderBoard() {
    const size = gameState.gridSize || 10;
    const active = getActivePlayer();
    const eff = active?.effective;
    const canAct = gameState.phase === 'playing' && isMyTurn() && active;
    const pendingMove = canAct && gameState.pendingAction && gameState.pendingAction.type === 'move';

    elBoard.innerHTML = '';

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const cell = document.createElement('div');
        cell.className = 'cell';

        // Case Explorer
        if (gameState.exploreSpot && gameState.exploreSpot.x === x && gameState.exploreSpot.y === y) {
          cell.classList.add('explore-cell');
          cell.title = 'Case Explorer : déplace-toi ici puis clique "Explorer" sur le téléphone';
        }

        // Case Fouille spéciale (?)
        if (gameState.searchSpot && gameState.searchSpot.x === x && gameState.searchSpot.y === y) {
          cell.classList.add('search-cell');
          if (gameState.searchSpot.searched) {
            cell.classList.add('search-done', 'completed-cell');
          } else if (canAct && active.actionsLeft > 0 && manhattan(active, { x, y }) <= 1) {
            cell.classList.add('interactable-cell');
            cell.style.cursor = 'pointer';
            cell.title = 'Objet spécial : cliquer pour fouiller (1 action, dé pair)';
            cell.addEventListener('click', () => {
              if (!pendingMove) send({ type: 'roll_dice', mode: 'search_special' });
            });
          }
          const q = document.createElement('span');
          q.textContent = '?';
          cell.appendChild(q);
        }

        // Cases accessibles pendant un déplacement
        if (pendingMove && active) {
          const dist = manhattan(active, { x, y });
          if (dist > 0 && dist <= gameState.pendingAction.maxSteps) {
            cell.classList.add('reachable');
            cell.title = `Cliquer pour déplacer ici (${dist} case(s))`;
            cell.addEventListener('click', () => {
              send({ type: 'move_to', x, y });
            });
          }
        }

        // Pions des joueurs
        for (const p of gameState.players) {
          if (p.x === x && p.y === y && (gameState.phase === 'playing' || gameState.phase === 'tile_event' || gameState.phase === 'gameover')) {
            const tok = document.createElement('div');
            tok.className = 'token';
            if (active && active.id === p.id && gameState.phase === 'playing') tok.classList.add('active-token');
            if (p.hp <= 0) tok.classList.add('dead-token');
            tok.style.background = characters[p.charId]?.color || '#ccc';
            tok.textContent = p.name.slice(0, 1).toUpperCase();
            tok.title = `${p.name} (${characters[p.charId]?.name || '?'}) — PV ${p.hp}/${p.maxHp}`;
            tok.addEventListener('click', (e) => {
              e.stopPropagation();
              inspectedPlayerId = p.id;
              renderPlayerCard();
            });
            cell.appendChild(tok);
          }
        }

        // Ennemis (vivants ou vaincus -> croix sur la case)
        for (const en of gameState.enemies) {
          if (en.x === x && en.y === y) {
            if (en.hp <= 0) {
              cell.classList.add('completed-cell');
              cell.title = `${en.name} — Vaincu`;
              continue;
            }
            const inRange = canAct && active.actionsLeft > 0 && eff && manhattan(active, en) <= eff.range;
            if (inRange && !pendingMove) cell.classList.add('attackable-cell');

            const tok = document.createElement('div');
            tok.className = 'token enemy-token' + (en.isBoss ? ' boss-token' : '');
            tok.textContent = en.isBoss ? `B:${en.hp}` : `E:${en.hp}`;
            tok.title = `${en.name} — ${en.hp}/${en.maxHp} PV. ${inRange ? 'Cliquer pour attaquer !' : 'Approche-toi pour attaquer.'}`;
            tok.addEventListener('click', (e) => {
              e.stopPropagation();
              if (!canAct || gameState.pendingAction) return;
              if (active.actionsLeft <= 0) return;
              if (inRange) {
                send({ type: 'roll_dice', mode: 'attack', targetType: 'enemy', targetId: en.id });
              } else {
                alert(`Trop loin ! Portée de ${characters[active.charId].name} : ${eff.range} case(s) (distance : ${manhattan(active, en)}). Déplace-toi d'abord avec le dé.`);
              }
            });
            cell.appendChild(tok);
          }
        }

        // PNJ (complété -> croix sur la case)
        for (const npc of gameState.npcs) {
          if (npc.x === x && npc.y === y) {
            if (npc.talked) {
              cell.classList.add('completed-cell');
            }
            const near = canAct && active.actionsLeft > 0 && !npc.talked && manhattan(active, npc) <= 1;
            if (near && !pendingMove) cell.classList.add('interactable-cell');

            const tok = document.createElement('div');
            tok.className = 'token npc-token' + (npc.talked ? ' dead-token' : '');
            tok.textContent = 'PNJ';
            tok.title = npc.talked
              ? `${npc.name} — Déjà rencontré (interaction unique).`
              : `${npc.name} — ${near ? 'Cliquer pour lui parler !' : 'Approche-toi (distance <= 1) pour lui parler.'}`;
            tok.addEventListener('click', (e) => {
              e.stopPropagation();
              if (npc.talked || !canAct || pendingMove || active.actionsLeft <= 0) return;
              if (near) {
                send({ type: 'interact_npc', npcId: npc.id });
              } else {
                alert(`Approche-toi de ${npc.name} (case adjacente) pour lui parler.`);
              }
            });
            cell.appendChild(tok);
          }
        }

        elBoard.appendChild(cell);
      }
    }
  }

  // ==========================================================================
  // DÉ PHYSIQUE
  // ==========================================================================

  function renderDice() {
    const d = gameState.lastDice;
    elDiceFace.textContent = d && d.value !== null ? d.value : '-';
    if (d && d.value !== null) {
      elDiceInfo.innerHTML = d.statName
        ? `<strong>${escapeHtml(d.context)}</strong><br/>${d.value} + ${escapeHtml(d.statName)} = <strong>${d.total}</strong>`
        : `<strong>${escapeHtml(d.context)}</strong><br/>Résultat : <strong>${d.value}</strong>`;
    } else {
      elDiceInfo.textContent = 'Lance le dé pour te déplacer ou attaquer.';
    }

    const active = getActivePlayer();
    const canAct = gameState.phase === 'playing' && isMyTurn() && active && !gameState.pendingAction;
    if (active && active.freeMoveLeft > 0) {
      btnRollMove.textContent = '🎲 Se déplacer (Gratuit)';
      btnRollMove.className = 'btn-yellow';
      btnRollMove.disabled = !canAct;
    } else if (active && active.actionsLeft > 0) {
      btnRollMove.textContent = '🎲 Se déplacer (1 action)';
      btnRollMove.className = 'btn-light';
      btnRollMove.disabled = !canAct;
    } else {
      btnRollMove.textContent = '🎲 Plus de déplacement';
      btnRollMove.className = 'btn-light';
      btnRollMove.disabled = true;
    }
    btnRollSearchFree.disabled = !(canAct && active && active.actionsLeft > 0);
  }

  // ==========================================================================
  // FICHE JOUEUR (NFC / STATS)
  // ==========================================================================

  function renderPlayerCard() {
    const players = gameState.players;
    const active = getActivePlayer();
    if (active && active.id !== lastActivePlayerId) {
      lastActivePlayerId = active.id;
      inspectedPlayerId = active.id;
    }
    if (!inspectedPlayerId || !players.find(p => p.id === inspectedPlayerId)) {
      inspectedPlayerId = active ? active.id : (players[0]?.id || null);
    }
    const p = players.find(pl => pl.id === inspectedPlayerId);

    elPlayerSwatches.innerHTML = '';
    for (const pl of players) {
      const sw = document.createElement('div');
      sw.className = 'swatch' + (p && pl.id === p.id ? ' selected' : '');
      sw.style.background = characters[pl.charId]?.color || '#ccc';
      sw.title = `Voir la fiche de ${pl.name}`;
      sw.addEventListener('click', () => {
        inspectedPlayerId = pl.id;
        renderPlayerCard();
      });
      elPlayerSwatches.appendChild(sw);
    }

    if (!p) {
      elCardPlayerName.textContent = 'Aucun joueur';
      elCardSub.textContent = 'Rejoins la partie dans le téléphone →';
      elStatHp.textContent = '-';
      elStatVitesse.textContent = '-';
      elStatForce.textContent = '-';
      elStatDefense.textContent = '-';
      elStatMagie.textContent = '-';
      elStatRange.textContent = '-';
      elStatMoral.textContent = '-';
      elCardEquip.textContent = 'Équipement : —';
      elCardTurnActions.innerHTML = '';
      return;
    }

    const char = characters[p.charId];
    const eff = p.effective;
    elCardPlayerName.textContent = p.name + (myPlayerIds.includes(p.id) ? ' (Toi)' : '');
    elCardSub.textContent = char ? `${char.name} — Attaque avec ${char.attackStat}` : 'Classe non choisie';

    if (eff) {
      elStatHp.textContent = `${p.hp}/${p.maxHp}`;
      elStatVitesse.textContent = eff.stats.vitesse;
      elStatForce.textContent = eff.stats.force;
      elStatDefense.textContent = eff.stats.defense;
      elStatMagie.textContent = eff.stats.magie;
      elStatRange.textContent = `${eff.range} case${eff.range > 1 ? 's' : ''}`;
      elStatMoral.textContent = `${eff.moral.charisme} / ${eff.moral.courage} / ${eff.moral.intelligence}`;
    } else {
      elStatHp.textContent = '-';
      elStatVitesse.textContent = '-';
      elStatForce.textContent = '-';
      elStatDefense.textContent = '-';
      elStatMagie.textContent = '-';
      elStatRange.textContent = '-';
      elStatMoral.textContent = '-';
    }

    const eqNames = [];
    if (p.equipmentId && equipments[p.equipmentId]) {
      eqNames.push(`${equipments[p.equipmentId].name} (${equipments[p.equipmentId].bonusText})`);
    }
    for (const item of p.inventory) eqNames.push(item.name);
    elCardEquip.textContent = 'Équipement : ' + (eqNames.length ? eqNames.join(', ') : 'Aucun');

    elCardTurnActions.innerHTML = '';
    if (gameState.phase === 'playing' && active && isMyTurn()) {
      if (gameState.pendingAction && gameState.pendingAction.type === 'move') {
        const cancel = document.createElement('button');
        cancel.className = 'btn-red';
        cancel.textContent = '✕ Annuler le déplacement';
        cancel.onclick = () => send({ type: 'cancel_pending' });
        elCardTurnActions.appendChild(cancel);
      } else {
        if (active.effective?.canHeal && active.actionsLeft > 0) {
          const healTargets = gameState.players.filter(pl => pl.hp > 0 && pl.hp < pl.maxHp && manhattan(active, pl) <= active.effective.range);
          for (const ht of healTargets) {
            const b = document.createElement('button');
            b.className = 'btn-light';
            b.textContent = `💚 Soigner ${ht.name} (+4 PV, 1 action)`;
            b.onclick = () => send({ type: 'heal_ally', targetPlayerId: ht.id });
            elCardTurnActions.appendChild(b);
          }
        }
        const btnEnd = document.createElement('button');
        const turnDone = active.actionsLeft === 0 && active.freeMoveLeft === 0;
        btnEnd.className = turnDone ? 'btn-green' : 'btn-blue';
        btnEnd.textContent = `Terminer le tour de ${active.name} →`;
        btnEnd.onclick = () => send({ type: 'end_turn' });
        elCardTurnActions.appendChild(btnEnd);
      }
    }
  }

  // ==========================================================================
  // ENCART TÉLÉPHONE (APPLICATION COMPAGNON)
  // ==========================================================================

  function renderPhone() {
    elPhoneContent.innerHTML = '';

    // 1. LOBBY
    if (gameState.phase === 'lobby') {
      const hasJoined = myPlayerIds.length > 0;
      elPhoneContent.innerHTML = `
        <h3 class="phone-title">1. Créer la table</h3>
        <div class="phone-hint">
          Ouvre plusieurs onglets (ou appareils sur le même Wi-Fi) pour jouer ensemble, ou ajoute un perso local pour tester seul.
        </div>
        ${!hasJoined ? `
          <div class="input-row">
            <input id="inputName" type="text" placeholder="Ton pseudo..." value="Joueur ${gameState.players.length + 1}" />
            <button id="btnJoin" class="btn-yellow">Rejoindre</button>
          </div>
        ` : `<div class="muted">✅ Tu es connecté à la table.</div>`}
        <div>
          <strong>Joueurs prêts (${gameState.players.length}/6) :</strong>
          <ul style="margin:6px 0;padding-left:18px;">
            ${gameState.players.map(p => `<li>${escapeHtml(p.name)} ${myPlayerIds.includes(p.id) ? '<strong>(toi)</strong>' : ''}</li>`).join('') || '<li class="muted">Aucun joueur pour le moment</li>'}
          </ul>
        </div>
        <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
          <input id="chkTraitor" type="checkbox" ${gameState.traitorMode ? 'checked' : ''} />
          <span>Mode <strong>Traître secret</strong> (dès 2 joueurs)</span>
        </label>
        <button id="btnAddLocal" class="btn-light">+ Ajouter un perso local (test solo)</button>
        <div class="phone-spacer"></div>
        <button id="btnStartSetup" class="btn-green" ${gameState.players.length === 0 ? 'disabled' : ''}>Suivant : Choisir classes →</button>
      `;

      const btnJoin = document.getElementById('btnJoin');
      if (btnJoin) {
        btnJoin.onclick = () => send({ type: 'join', name: document.getElementById('inputName').value });
      }
      document.getElementById('chkTraitor').onchange = (e) => send({ type: 'toggle_traitor_mode', enabled: e.target.checked });
      document.getElementById('btnAddLocal').onclick = () => send({ type: 'add_local_player' });
      document.getElementById('btnStartSetup').onclick = () => send({ type: 'start_setup' });
      return;
    }

    // 2. PHASE SETUP (CHOIX DE CLASSE & ÉQUIPEMENT)
    if (gameState.phase === 'setup') {
      const cur = gameState.players[gameState.setupPlayerIndex];
      if (!cur) return;
      const isMine = myPlayerIds.includes(cur.id);
      const takenChars = new Set(gameState.players.filter(p => p.id !== cur.id && p.charId).map(p => p.charId));

      if (!isMine) {
        elPhoneContent.innerHTML = `
          <h3 class="phone-title">2. Classe & Équipement</h3>
          <p class="phone-text"><strong>${escapeHtml(cur.name)}</strong> choisit son personnage et son équipement (${gameState.setupPlayerIndex + 1}/${gameState.players.length})...</p>
        `;
        return;
      }

      const charsHtml = Object.values(characters).map(c => {
        const isSel = cur.charId === c.id;
        const isTaken = takenChars.has(c.id);
        return `<button class="setup-option ${isSel ? 'selected' : ''}" data-char="${c.id}" ${isTaken ? 'disabled' : ''}>
          <span class="dot" style="background:${c.color}"></span> ${escapeHtml(c.name)}<br/>
          <span class="muted">F:${c.stats.force} D:${c.stats.defense} V:${c.stats.vitesse} M:${c.stats.magie}</span>
        </button>`;
      }).join('');

      const equipsHtml = Object.values(equipments).map(eq => {
        const isSel = cur.equipmentId === eq.id;
        return `<button class="setup-option ${isSel ? 'selected' : ''}" data-eq="${eq.id}">
          ${escapeHtml(eq.name)}<br/>
          <span class="muted">${escapeHtml(eq.bonusText)}</span>
        </button>`;
      }).join('');

      const isLast = gameState.setupPlayerIndex + 1 >= gameState.players.length;
      const nextPlayer = gameState.players[gameState.setupPlayerIndex + 1];

      elPhoneContent.innerHTML = `
        <h3 class="phone-title">Choix de ${escapeHtml(cur.name)} (${gameState.setupPlayerIndex + 1}/${gameState.players.length})</h3>
        <div class="muted"><strong>A.</strong> Choisis ton personnage :</div>
        <div class="setup-grid">${charsHtml}</div>
        ${cur.charId ? `<div class="phone-hint">${escapeHtml(characters[cur.charId].desc)}</div>` : ''}
        <div class="muted"><strong>B.</strong> Choisis ton équipement (modifie tes stats) :</div>
        <div class="setup-grid">${equipsHtml}</div>
        <div class="phone-spacer"></div>
        <button id="btnReady" class="btn-green" ${!(cur.charId && cur.equipmentId) ? 'disabled' : ''}>
          ${isLast ? 'Valider et lancer la partie →' : `Valider (suivant : ${escapeHtml(nextPlayer.name)}) →`}
        </button>
      `;

      elPhoneContent.querySelectorAll('[data-char]').forEach(b => {
        b.onclick = () => {
          inspectedPlayerId = cur.id;
          send({ type: 'select_setup', playerId: cur.id, charId: b.dataset.char, ready: false });
        };
      });
      elPhoneContent.querySelectorAll('[data-eq]').forEach(b => {
        b.onclick = () => {
          inspectedPlayerId = cur.id;
          send({ type: 'select_setup', playerId: cur.id, equipmentId: b.dataset.eq, ready: false });
        };
      });
      document.getElementById('btnReady').onclick = () => {
        send({ type: 'select_setup', playerId: cur.id, ready: true });
      };
      return;
    }

    // 3. RÉVÉLATION DU RÔLE SECRET (1 TÉLÉPHONE PARTAGÉ -> 1 JOUEUR À LA FOIS)
    if (gameState.phase === 'role_reveal') {
      const pending = gameState.players[gameState.revealPlayerIndex];
      if (!pending) return;
      const isMine = myPlayerIds.includes(pending.id);
      const isLast = gameState.revealPlayerIndex + 1 >= gameState.players.length;
      const nextPlayer = gameState.players[gameState.revealPlayerIndex + 1];

      const holderBar = `
        <div class="phone-holder-bar">
          <span>📱 Passe le téléphone à <strong>${escapeHtml(pending.name)}</strong> (${gameState.revealPlayerIndex + 1}/${gameState.players.length})</span>
        </div>
      `;

      if (!isMine) {
        elPhoneContent.innerHTML = `
          ${holderBar}
          <h3 class="phone-title">Rôle secret</h3>
          <p class="phone-text"><strong>${escapeHtml(pending.name)}</strong> est en train de regarder son rôle secret sur le téléphone...</p>
          <div class="phone-hint">Ne regarde pas son écran !</div>
        `;
        return;
      }

      const isTraitor = pending.isTraitorSecret;
      elPhoneContent.innerHTML = `
        ${holderBar}
        <h3 class="phone-title">Message secret — ${escapeHtml(pending.name)}</h3>
        <p class="phone-text">Un membre de la Guilde te parle à l'écart avant le départ... Assure-toi que personne ne regarde l'écran.</p>
        ${!revealRoleOpen ? `
          <button id="btnRevealRole" class="btn-yellow">👁️ Je suis ${escapeHtml(pending.name)}, voir mon rôle</button>
        ` : `
          <div class="secret-box ${isTraitor ? 'traitor' : ''}">
            ${isTraitor
              ? `<strong>🗡️ TU ES LE TRAÎTRE !</strong><br/><br/>Sabote discrètement le groupe (tu peux même tricher en entrant moins de dégâts lors de tes attaques !).`
              : `<strong>🛡️ TU ES LOYAL !</strong><br/><br/>Coopère pour vaincre le Mal, mais garde un œil sur tes alliés...`}
          </div>
          <div class="phone-spacer"></div>
          <button id="btnConfirmRole" class="btn-green">
            ${isLast ? "J'ai compris, commencer la partie →" : `Cacher et passer le téléphone à ${escapeHtml(nextPlayer.name)} →`}
          </button>
        `}
      `;

      const btnRev = document.getElementById('btnRevealRole');
      if (btnRev) btnRev.onclick = () => { revealRoleOpen = true; renderPhone(); };
      const btnConf = document.getElementById('btnConfirmRole');
      if (btnConf) btnConf.onclick = () => {
        revealRoleOpen = false;
        send({ type: 'confirm_role', playerId: pending.id });
      };
      return;
    }

    // 4. ÉVÉNEMENTS DE TUILE
    const screen = gameState.phoneScreen;
    if (gameState.phase === 'tile_event' && screen) {
      if (screen.type === 'event_choice') {
        elPhoneContent.innerHTML = `
          <h3 class="phone-title">${escapeHtml(screen.title || 'Événement')}</h3>
          <p class="phone-text">${escapeHtml(screen.text)}</p>
          <div class="phone-hint">Discutez ensemble puis cliquez sur le choix du groupe :</div>
          <div class="phone-spacer"></div>
          ${screen.choices.map(c => `<button class="phone-choice-btn" data-choice="${c.id}">${escapeHtml(c.label)}</button>`).join('')}
        `;
        elPhoneContent.querySelectorAll('[data-choice]').forEach(b => {
          b.onclick = () => send({ type: 'event_choice', choiceId: b.dataset.choice });
        });
        return;
      }
      if (screen.type === 'event_next') {
        elPhoneContent.innerHTML = `
          <p class="phone-text" style="font-size:17px;">${escapeHtml(screen.text)}</p>
          <div class="phone-spacer"></div>
          <button id="btnEventNext" class="btn-blue">Next →</button>
        `;
        document.getElementById('btnEventNext').onclick = () => send({ type: 'event_next' });
        return;
      }
    }

    // 5. ÉCRANS EN COURS DE PARTIE (PLAYING)
    if (gameState.phase === 'playing') {
      const active = getActivePlayer();
      const canAct = isMyTurn() && active;

      // Étape 1/3 combat : lancer le dé d'attaque du joueur
      if (screen && screen.type === 'attack_roll') {
        elPhoneContent.innerHTML = `
          <h3 class="phone-title">⚔️ 1/3 — Attaque sur ${escapeHtml(screen.targetName)}</h3>
          <div class="phone-hint">
            Ta stat d'attaque : <strong>${escapeHtml(screen.statKey)} (${screen.statVal})</strong><br/>
            Cible : <strong>${escapeHtml(screen.targetName)}</strong> (PV : ${screen.targetHp}, Déf : ${screen.targetDef})
          </div>
          <p class="phone-text">Lance d'abord ton dé d'attaque :</p>
          <div class="phone-spacer"></div>
          ${canAct ? `
            <button id="btnRollAtk" class="btn-yellow">⚔️ Lancer mon dé d'attaque</button>
            <button id="btnCancelAtk" class="btn-light">Annuler</button>
          ` : `<p class="muted">En attente du jet d'attaque...</p>`}
        `;
        const btnAtk = document.getElementById('btnRollAtk');
        if (btnAtk) btnAtk.onclick = () => { btnAtk.disabled = true; send({ type: 'roll_attack' }); };
        const btnCan = document.getElementById('btnCancelAtk');
        if (btnCan) btnCan.onclick = () => send({ type: 'cancel_pending' });
        return;
      }

      // Étape 2/3 combat : lancer le dé de défense de la cible
      if (screen && screen.type === 'attack_defense_roll') {
        elPhoneContent.innerHTML = `
          <h3 class="phone-title">🛡️ 2/3 — Défense de ${escapeHtml(screen.targetName)}</h3>
          <div class="phone-hint">
            <strong>Ton attaque :</strong> Dé (${screen.attackRoll}) + ${escapeHtml(screen.statKey)} (${screen.statVal}) = <strong>${screen.attackTotal}</strong><br/>
            Défense de base de ${escapeHtml(screen.targetName)} : <strong>${screen.targetDef}</strong> (PV : ${screen.targetHp})
          </div>
          <p class="phone-text">Lance maintenant le dé de défense de ${escapeHtml(screen.targetName)} :</p>
          <div class="phone-spacer"></div>
          ${canAct ? `
            <button id="btnRollDef" class="btn-yellow">🛡️ Lancer le dé de défense</button>
            <button id="btnCancelAtk" class="btn-light">Annuler</button>
          ` : `<p class="muted">En attente du jet de défense...</p>`}
        `;
        const btnDef = document.getElementById('btnRollDef');
        if (btnDef) btnDef.onclick = () => { btnDef.disabled = true; send({ type: 'roll_defense' }); };
        const btnCan = document.getElementById('btnCancelAtk');
        if (btnCan) btnCan.onclick = () => send({ type: 'cancel_pending' });
        return;
      }

      // Étape 3/3 combat : saisie manuelle des dégâts
      if (screen && screen.type === 'attack_input') {
        elPhoneContent.innerHTML = `
          <h3 class="phone-title">⚔️ 3/3 — Dégâts sur ${escapeHtml(screen.targetName)}</h3>
          <div class="phone-hint">
            <strong>Attaque :</strong> ${screen.attackRoll} + ${escapeHtml(screen.statKey)} ${screen.statVal} = <strong>${screen.attackTotal}</strong><br/>
            <strong>Défense :</strong> ${screen.defRoll} + Déf ${screen.targetDef} = <strong>${screen.defenseTotal}</strong><br/>
            <strong>Dégâts calculés :</strong> max(0, ${screen.attackTotal} - ${screen.defenseTotal}) = <strong>${screen.suggestedDamage}</strong>
          </div>
          <p class="muted">Entre la valeur totale infligée (le Traître peut tricher en mettant moins !) :</p>
          ${canAct ? `
            <div class="input-row">
              <input id="inputDmg" type="number" min="0" max="30" value="${screen.suggestedDamage}" />
              <button id="btnSubmitDmg" class="btn-yellow">Infliger</button>
            </div>
            <button id="btnCancelAtk" class="btn-light">Annuler</button>
          ` : `<p class="muted">En attente de la saisie des dégâts...</p>`}
        `;
        const btnSub = document.getElementById('btnSubmitDmg');
        if (btnSub) btnSub.onclick = () => send({ type: 'submit_damage', damage: document.getElementById('inputDmg').value });
        const btnCan = document.getElementById('btnCancelAtk');
        if (btnCan) btnCan.onclick = () => send({ type: 'cancel_pending' });
        return;
      }

      // Sélection : qui interagit avec le PNJ ?
      if (screen && screen.type === 'npc_who') {
        const alivePlayers = gameState.players.filter(p => p.hp > 0);
        elPhoneContent.innerHTML = `
          <h3 class="phone-title">💬 ${escapeHtml(screen.npcName)}</h3>
          <p class="phone-text">Qui interagit avec <strong>${escapeHtml(screen.npcName)}</strong> ?</p>
          ${canAct ? alivePlayers.map(pl => `
            <button class="entity-card" data-npc-actor="${pl.id}">
              <span><span class="dot" style="background:${characters[pl.charId]?.color || '#ccc'}"></span> ${escapeHtml(pl.name)} (${escapeHtml(characters[pl.charId]?.name || '')})</span>
              <span class="hp-badge">Choisir</span>
            </button>
          `).join('') : `<p class="muted">En attente du choix du personnage...</p>`}
          <div class="phone-spacer"></div>
          ${canAct ? `<button id="btnBackHub" class="btn-light">← Retour</button>` : ''}
        `;
        elPhoneContent.querySelectorAll('[data-npc-actor]').forEach(b => {
          b.onclick = () => send({ type: 'select_npc_actor', npcId: screen.npcId, actorPlayerId: b.dataset.npcActor });
        });
        const btnBack = document.getElementById('btnBackHub');
        if (btnBack) btnBack.onclick = () => send({ type: 'close_phone_info' });
        return;
      }

      // Dialogue PNJ
      if (screen && screen.type === 'npc_dialogue') {
        elPhoneContent.innerHTML = `
          <h3 class="phone-title">💬 ${escapeHtml(screen.npcName)}</h3>
          <div class="muted">Personnage en train de parler : <strong>${escapeHtml(screen.actorName || '')}</strong></div>
          <p class="phone-text">${escapeHtml(screen.text)}</p>
          <div class="phone-spacer"></div>
          ${canAct ? screen.choices.map(c => `<button class="phone-choice-btn" data-npc-choice="${c.id}">${escapeHtml(c.label)}</button>`).join('') : `<p class="muted">En attente de la réponse...</p>`}
          ${canAct ? `<button id="btnBackHub" class="btn-light">← Retour</button>` : ''}
        `;
        elPhoneContent.querySelectorAll('[data-npc-choice]').forEach(b => {
          b.onclick = () => send({ type: 'npc_choice', npcId: screen.npcId, actorPlayerId: screen.actorPlayerId, choiceId: b.dataset.npcChoice });
        });
        const btnBack = document.getElementById('btnBackHub');
        if (btnBack) btnBack.onclick = () => send({ type: 'close_phone_info' });
        return;
      }

      // Info après fouille / dialogue
      if (screen && screen.type === 'info_message') {
        elPhoneContent.innerHTML = `
          <h3 class="phone-title">${escapeHtml(screen.title)}</h3>
          <p class="phone-text">${escapeHtml(screen.text)}</p>
          <div class="phone-spacer"></div>
          <button id="btnCloseInfo" class="btn-blue">Continuer →</button>
        `;
        document.getElementById('btnCloseInfo').onclick = () => send({ type: 'close_phone_info' });
        return;
      }

      // Guide prochaine tuile
      if (screen && screen.type === 'next_tile_guide') {
        elPhoneContent.innerHTML = `
          <h3 class="phone-title">🧭 Prochaine tuile</h3>
          <p class="phone-text">${escapeHtml(screen.text)}</p>
          <div class="phone-spacer"></div>
          <button id="btnGoTile2" class="btn-green">Passer à la Tuile 2 (Boss) →</button>
          <button id="btnFinishEarly" class="btn-light">Terminer le proto ici (Fresque)</button>
        `;
        document.getElementById('btnGoTile2').onclick = () => send({ type: 'go_tile_2' });
        document.getElementById('btnFinishEarly').onclick = () => send({ type: 'finish_proto_early' });
        return;
      }

      // HUB DE LA TUILE (PNJ, Ennemis, Objet spécial ?, PvP sur Tuile 2, Explorer)
      const eff = active?.effective;
      const onExplore = active && gameState.exploreSpot && active.x === gameState.exploreSpot.x && active.y === gameState.exploreSpot.y;
      const nearSearch = active && gameState.searchSpot && !gameState.searchSpot.searched && manhattan(active, gameState.searchSpot) <= 1;

      const npcsHtml = gameState.npcs.map(npc => {
        if (npc.talked) {
          return `<div class="entity-card dead">
            <span>${escapeHtml(npc.name)}</span>
            <span class="hp-badge">Fait</span>
          </div>`;
        }
        const dist = active ? manhattan(active, npc) : 99;
        const ok = canAct && active.actionsLeft > 0 && dist <= 1;
        return `<button class="entity-card ${ok ? 'ready-card' : ''}" data-npc="${npc.id}" ${ok ? '' : 'disabled'}>
          <span>
            ${escapeHtml(npc.name)}
            <span class="entity-sub">${ok ? 'Cliquer pour parler (1 action, unique)' : `Approche-toi à 1 case (actuellement à ${dist})`}</span>
          </span>
          <span class="hp-badge">${ok ? '💬 Parler' : `Dist ${dist}`}</span>
        </button>`;
      }).join('');

      const enemiesHtml = gameState.enemies.map(en => {
        if (en.hp <= 0) {
          return `<div class="entity-card dead">
            <span>${escapeHtml(en.name)}</span>
            <span class="dead-badge">Mort</span>
          </div>`;
        }
        const dist = active ? manhattan(active, en) : 99;
        const inRange = eff && dist <= eff.range;
        const ok = canAct && active.actionsLeft > 0 && inRange;
        return `<button class="entity-card ${ok ? 'attack-ready' : ''}" data-enemy="${en.id}" ${ok ? '' : 'disabled'}>
          <span>
            ${escapeHtml(en.name)}
            <span class="entity-sub">${ok ? `À portée ! Attaquer (Déf ennemi: ${en.defense || 1})` : `Trop loin (dist ${dist}, portée ${eff?.range || 1})`}</span>
          </span>
          <span class="hp-badge">❤️ ${en.hp}/${en.maxHp}</span>
        </button>`;
      }).join('');

      const searchHtml = gameState.searchSpot ? `
        <button class="entity-card ${gameState.searchSpot.searched ? 'dead' : (canAct && active.actionsLeft > 0 && nearSearch ? 'ready-card' : '')}" id="btnSearchSpot" ${canAct && active.actionsLeft > 0 && nearSearch ? '' : 'disabled'}>
          <span>
            ? ${escapeHtml(gameState.searchSpot.label)}
            <span class="entity-sub">${gameState.searchSpot.searched ? 'Objet spécial récupéré' : (nearSearch ? 'Cliquer pour fouiller (dé pair = objet spécial)' : `Approche-toi du ? (dist ${active ? manhattan(active, gameState.searchSpot) : '?'})`)}</span>
          </span>
          <span class="hp-badge">${gameState.searchSpot.searched ? 'Fait' : (nearSearch ? '✨ Fouiller' : 'Loin')}</span>
        </button>
      ` : '';

      // Sur la Tuile 2 (Boss final), les joueurs peuvent s'attaquer entre eux !
      let pvpHtml = '';
      if (gameState.tileNumber >= 2 && active) {
        const others = gameState.players.filter(p => p.id !== active.id);
        if (others.length) {
          pvpHtml = `<div class="muted" style="margin-top:4px;">⚔️ Combat entre joueurs (Tuile finale) :</div>` + others.map(pl => {
            if (pl.hp <= 0) {
              return `<div class="entity-card dead"><span>${escapeHtml(pl.name)}</span><span class="dead-badge">KO</span></div>`;
            }
            const dist = manhattan(active, pl);
            const inRange = eff && dist <= eff.range;
            const ok = canAct && active.actionsLeft > 0 && inRange;
            return `<button class="entity-card ${ok ? 'attack-ready' : ''}" data-pvp="${pl.id}" ${ok ? '' : 'disabled'}>
              <span>
                <span class="dot" style="background:${characters[pl.charId]?.color || '#ccc'}"></span> ${escapeHtml(pl.name)}
                <span class="entity-sub">${ok ? 'À portée ! Cliquer pour attaquer ce joueur' : `Trop loin (dist ${dist}, portée ${eff?.range || 1})`}</span>
              </span>
              <span class="hp-badge">❤️ ${pl.hp}/${pl.maxHp}</span>
            </button>`;
          }).join('');
        }
      }

      elPhoneContent.innerHTML = `
        ${npcsHtml}
        ${enemiesHtml}
        ${searchHtml}
        ${pvpHtml}
        <div class="phone-spacer"></div>
        <button id="btnExplore" class="btn-green" ${canAct && active.actionsLeft > 0 && onExplore ? '' : 'disabled'}>
          ${onExplore ? '🧭 Explorer la prochaine tuile !' : 'Explorer (va sur la case grise EXP)'}
        </button>
      `;

      elPhoneContent.querySelectorAll('[data-npc]').forEach(b => {
        b.onclick = () => send({ type: 'interact_npc', npcId: b.dataset.npc });
      });
      elPhoneContent.querySelectorAll('[data-enemy]').forEach(b => {
        b.onclick = () => send({ type: 'roll_dice', mode: 'attack', targetType: 'enemy', targetId: b.dataset.enemy });
      });
      elPhoneContent.querySelectorAll('[data-pvp]').forEach(b => {
        b.onclick = () => send({ type: 'roll_dice', mode: 'attack', targetType: 'player', targetId: b.dataset.pvp });
      });
      const btnSearch = document.getElementById('btnSearchSpot');
      if (btnSearch) btnSearch.onclick = () => send({ type: 'roll_dice', mode: 'search_special' });
      document.getElementById('btnExplore').onclick = () => send({ type: 'explore_tile' });
      return;
    }

    // 6. FIN DE PARTIE — FRESQUE DE LA PARTIE
    if (gameState.phase === 'gameover') {
      const traitor = gameState.players.find(p => p.id === gameState.traitorPlayerId);
      const fresqueHtml = gameState.fresque.map(f => `
        <div class="fresque-item">
          <strong>[Tuile ${f.tile}] ${escapeHtml(f.title)}</strong><br/>
          <span>${escapeHtml(f.detail)}</span>
        </div>
      `).join('');

      elPhoneContent.innerHTML = `
        <h3 class="phone-title">🖼️ Fresque de la partie</h3>
        <p class="phone-text"><strong>${gameState.victory ? 'Victoire !' : 'Défaite...'}</strong><br/>${escapeHtml(gameState.phoneScreen?.summary || '')}</p>
        <div class="secret-box">
          <strong>Réputation invisible finale :</strong> ${gameState.reputation >= 0 ? '+' : ''}${gameState.reputation}<br/>
          <strong>Traître :</strong> ${traitor ? `${escapeHtml(traitor.name)} (${escapeHtml(characters[traitor.charId]?.name || '')})` : 'Aucun'}
        </div>
        <div style="display:flex;flex-direction:column;gap:6px;">
          ${fresqueHtml}
        </div>
        <div class="phone-spacer"></div>
        <button id="btnReplay" class="btn-green">↻ Rejouer une partie</button>
      `;
      document.getElementById('btnReplay').onclick = () => send({ type: 'reset_game' });
    }
  }

  // Boutons globaux
  btnRollMove.onclick = () => {
    const active = getActivePlayer();
    if (!active) return;
    if (active.freeMoveLeft > 0) send({ type: 'roll_dice', mode: 'move_free' });
    else if (active.actionsLeft > 0) send({ type: 'roll_dice', mode: 'move_action' });
  };
  btnRollSearchFree.onclick = () => send({ type: 'roll_dice', mode: 'search_free' });
  btnReset.onclick = () => {
    if (confirm('Réinitialiser la partie pour tout le monde ?')) {
      send({ type: 'reset_game' });
    }
  };

  connect();
})();
