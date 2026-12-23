// Player Mobile Client — ¿Quién sabe más del Nigga?
document.addEventListener('DOMContentLoaded', () => {
  const socket = window.GAME_CONFIG.getSocket();
  const LETTERS = ['A', 'B', 'C', 'D'];
  const STORAGE_ID = 'qsmdn_player_id';
  const STORAGE_NAME = 'qsmdn_player_name';
  const $ = (id) => document.getElementById(id);

  // Inject Kahoot shape icons
  if (window.Icons) {
    document.querySelectorAll('[data-icon]').forEach((el) => {
      const fn = Icons[el.dataset.icon];
      if (fn) el.innerHTML = fn('w-5 h-5');
    });
  }

  // DOM refs
  const topBar = $('topBar');
  const headerAvatar = $('headerAvatar');
  const headerName = $('headerName');
  const headerRank = $('headerRank');
  const headerScore = $('headerScore');
  const connDot = $('connDot');
  const btnOpenProfile = $('btnOpenProfile');

  const joinScreen = $('joinScreen');
  const joinForm = $('joinForm');
  const inputNickname = $('inputNickname');
  const nicknameCounter = $('nicknameCounter');
  const joinError = $('joinError');
  const btnJoinGame = $('btnJoinGame');

  const lobbyScreen = $('lobbyScreen');
  const lobbyAvatar = $('lobbyAvatar');
  const lobbyGreeting = $('lobbyGreeting');
  const lobbySub = $('lobbySub');
  const lobbyCount = $('lobbyCount');
  const lobbyPlayersChips = $('lobbyPlayersChips');

  const questionScreen = $('questionScreen');
  const qNumber = $('qNumber');
  const qTotal = $('qTotal');
  const qTimerPill = $('qTimerPill');
  const qTimerText = $('qTimerText');
  const qStatement = $('qStatement');
  const resultBanner = $('resultBanner');
  const rbIcon = $('rbIcon');
  const rbTitle = $('rbTitle');
  const rbSub = $('rbSub');
  const inlineMsg = $('inlineMsg');

  const finalScreen = $('finalScreen');
  const finalMedalIcon = $('finalMedalIcon');
  const finalRankText = $('finalRankText');
  const finalScore = $('finalScore');
  const finalCorrect = $('finalCorrect');
  const finalTopList = $('finalTopList');

  const positionsScreen = $('positionsScreen');
  const posSubtitle = $('posSubtitle');
  const positionsList = $('positionsList');

  const profileScreen = $('profileScreen');
  const profName = $('profName');
  const profScore = $('profScore');
  const profRank = $('profRank');
  const profCorrect = $('profCorrect');
  const profStreak = $('profStreak');
  const profConn = $('profConn');
  const btnLeaveGame = $('btnLeaveGame');

  const helpScreen = $('helpScreen');
  const tabBar = $('tabBar');

  // Client state
  let playerId = localStorage.getItem(STORAGE_ID) || null;
  let playerName = localStorage.getItem(STORAGE_NAME) || '';
  let isJoined = false;
  let autoJoining = false;
  let activeTab = 'play';
  let localPickedOption = null;
  let localPickedQIndex = null;
  let localOrder = null;
  let localElapsedMs = null;
  let submitting = false;
  let lastRevealedQKey = null;

  let currentState = {
    totalQuestions: 20,
    currentQuestionIndex: 0,
    questionState: 'idle',
    timer: { duration: 25, remaining: 25, isRunning: false },
    showLeaderboard: false,
    gameFinished: false,
    currentQuestion: null,
    players: [],
    answeredPlayerIds: [],
    submissions: []
  };

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatTime(sec) {
    const s = Math.max(0, Number(sec) || 0);
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function playTone(freq, dur = 0.14, type = 'sine', gainVal = 0.12) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      g.gain.setValueAtTime(gainVal, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + dur);
    } catch (e) {}
  }

  function vibrate(pattern) {
    if (navigator.vibrate) {
      try { navigator.vibrate(pattern); } catch (e) {}
    }
  }

  function showJoinMsg(text, isInfo = false) {
    if (!text) {
      joinError.classList.remove('is-visible', 'is-info');
      joinError.textContent = '';
      return;
    }
    joinError.textContent = text;
    joinError.classList.toggle('is-info', isInfo);
    joinError.classList.add('is-visible');
  }

  function showInlineMsg(text, isInfo = false) {
    if (!text) {
      inlineMsg.classList.remove('is-visible', 'is-info');
      inlineMsg.textContent = '';
      return;
    }
    inlineMsg.textContent = text;
    inlineMsg.classList.toggle('is-info', isInfo);
    inlineMsg.classList.add('is-visible');
  }

  function getMe() {
    if (!playerId) return null;
    return (currentState.players || []).find(p => p.id === playerId) || null;
  }

  function getMyRank() {
    const players = currentState.players || [];
    const idx = players.findIndex(p => p.id === playerId);
    if (idx < 0) return null;
    const score = players[idx].score || 0;
    return 1 + players.filter(p => (p.score || 0) > score).length;
  }

  function getMySubmission() {
    if (!playerId) return null;
    return (currentState.submissions || []).find(s => s.playerId === playerId) || null;
  }

  function hasAnsweredCurrent() {
    if (!playerId) return false;
    if (localPickedQIndex === currentState.currentQuestionIndex && localPickedOption) return true;
    return (currentState.answeredPlayerIds || []).includes(playerId);
  }

  function clearSession(reasonMsg) {
    localStorage.removeItem(STORAGE_ID);
    localStorage.removeItem(STORAGE_NAME);
    playerId = null;
    playerName = '';
    isJoined = false;
    autoJoining = false;
    localPickedOption = null;
    localPickedQIndex = null;
    localOrder = null;
    localElapsedMs = null;
    submitting = false;
    activeTab = 'play';
    showJoinMsg(reasonMsg || '', Boolean(reasonMsg));
    render();
  }

  // Character counter (max 16)
  function updateCounter() {
    const len = inputNickname.value.length;
    nicknameCounter.textContent = `${len}/16`;
    nicknameCounter.classList.toggle('is-full', len >= 16);
  }
  inputNickname.addEventListener('input', () => {
    if (inputNickname.value.length > 16) {
      inputNickname.value = inputNickname.value.slice(0, 16);
    }
    updateCounter();
    showJoinMsg('');
  });

  // Submit join
  joinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = inputNickname.value.replace(/\s+/g, ' ').trim();
    if (!raw) {
      showJoinMsg('Escribe tu nombre o apodo para entrar.');
      inputNickname.focus();
      return;
    }
    if (raw.length > 16 || [...raw].length > 16) {
      showJoinMsg('El nombre puede tener máximo 16 caracteres.');
      inputNickname.focus();
      return;
    }
    showJoinMsg('');
    btnJoinGame.disabled = true;
    btnJoinGame.textContent = 'Entrando…';
    socket.emit('player_join', { nickname: raw, playerId });
  });

  // Socket events
  socket.on('connect', () => {
    connDot.classList.remove('is-off');
    profConn.textContent = 'En línea';
    if (playerId && playerName && !isJoined && !autoJoining) {
      autoJoining = true;
      socket.emit('player_join', { nickname: playerName, playerId });
    }
  });

  socket.on('disconnect', () => {
    connDot.classList.add('is-off');
    profConn.textContent = 'Reconectando…';
  });

  socket.on('player_join_success', ({ player }) => {
    autoJoining = false;
    btnJoinGame.disabled = false;
    btnJoinGame.textContent = '¡Entrar al juego!';
    if (!player) return;
    playerId = player.id;
    playerName = player.name;
    isJoined = true;
    localStorage.setItem(STORAGE_ID, playerId);
    localStorage.setItem(STORAGE_NAME, playerName);
    playTone(587.33, 0.12, 'triangle');
    setTimeout(() => playTone(880, 0.18, 'triangle'), 90);
    render();
  });

  socket.on('player_join_error', (data) => {
    btnJoinGame.disabled = false;
    btnJoinGame.textContent = '¡Entrar al juego!';
    if (autoJoining) {
      autoJoining = false;
      clearSession('');
      return;
    }
    showJoinMsg((data && data.error) || 'No se pudo ingresar. Intenta con otro nombre.');
  });

  socket.on('player_kicked', ({ playerId: kickedId }) => {
    if (kickedId && kickedId === playerId) {
      clearSession('El moderador te sacó de la sala. Puedes volver a entrar con tu nombre.');
    }
  });

  socket.on('state_update', (state) => {
    if (!state) return;
    const prevIdx = currentState.currentQuestionIndex;
    currentState = state;

    // Reset local pick when moving to a different question
    if (prevIdx !== state.currentQuestionIndex || state.questionState === 'idle') {
      if (localPickedQIndex !== state.currentQuestionIndex) {
        localPickedOption = null;
        localPickedQIndex = null;
        localOrder = null;
        localElapsedMs = null;
        submitting = false;
        showInlineMsg('');
      }
    }

    // Detect if host reset room or kicked this player (only when already joined)
    if (isJoined && playerId && !autoJoining) {
      const stillIn = (state.players || []).some(p => p.id === playerId);
      if (!stillIn) {
        clearSession('La sala fue reiniciada. Ingresa tu apodo para volver a entrar.');
        return;
      }
    }

    // Feedback sound when a question ends & reveals grade
    if (state.questionState === 'ended') {
      const key = `${state.currentQuestionIndex}-ended`;
      if (lastRevealedQKey !== key) {
        lastRevealedQKey = key;
        const mySub = getMySubmission();
        if (mySub && mySub.correct === true) {
          playTone(523.25, 0.12, 'triangle');
          setTimeout(() => playTone(659.25, 0.12, 'triangle'), 100);
          setTimeout(() => playTone(783.99, 0.22, 'triangle'), 200);
          vibrate([40, 30, 60]);
        } else if (mySub && mySub.correct === false) {
          playTone(220, 0.26, 'sawtooth', 0.1);
          vibrate([120]);
        }
      }
    }

    render();
  });

  socket.on('timer_tick', ({ remaining }) => {
    if (currentState.timer) currentState.timer.remaining = remaining;
    if (qTimerText) qTimerText.textContent = formatTime(remaining);
    if (qTimerPill) qTimerPill.classList.toggle('urgent', remaining <= 5 && remaining > 0);
  });

  socket.on('submission_confirmed', ({ order, elapsedMs, option }) => {
    submitting = false;
    localOrder = order;
    localElapsedMs = elapsedMs;
    localPickedOption = option || localPickedOption;
    localPickedQIndex = currentState.currentQuestionIndex;
    showInlineMsg('');
    vibrate([35, 25, 45]);
    render();
  });

  socket.on('submission_error', (data) => {
    submitting = false;
    if (!hasAnsweredCurrent()) {
      localPickedOption = null;
      localPickedQIndex = null;
    }
    showInlineMsg((data && (data.message || data.error)) || 'No se pudo enviar tu respuesta.');
    render();
  });

  // Answer button clicks (1-tap submit Kahoot style!)
  LETTERS.forEach((letter) => {
    const btn = $('btnOpt' + letter);
    if (!btn) return;
    btn.addEventListener('click', () => {
      if (!isJoined || !playerId || submitting) return;
      if (currentState.questionState !== 'running') return;
      if (hasAnsweredCurrent()) return;

      submitting = true;
      localPickedOption = letter;
      localPickedQIndex = currentState.currentQuestionIndex;
      playTone(520, 0.08, 'sine');
      vibrate(25);
      showInlineMsg('');
      socket.emit('submit_answer', { playerId, option: letter });
      render();
    });
  });

  // Bottom tabs & header profile click
  document.querySelectorAll('.tab-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!isJoined) return;
      activeTab = btn.dataset.tab || 'play';
      render();
    });
  });

  btnOpenProfile.addEventListener('click', () => {
    if (!isJoined) return;
    activeTab = 'profile';
    render();
  });

  btnLeaveGame.addEventListener('click', () => {
    if (playerId) {
      socket.emit('player_leave', { playerId });
    }
    clearSession('');
  });

  // Restore saved nickname into input in case session expired
  if (playerName) {
    inputNickname.value = playerName.slice(0, 16);
    updateCounter();
  }

  function showOnly(el) {
    [joinScreen, lobbyScreen, questionScreen, finalScreen, positionsScreen, profileScreen, helpScreen].forEach((sec) => {
      if (sec) sec.style.display = 'none';
    });
    if (el) el.style.display = 'flex';
  }

  function updateTabs() {
    document.querySelectorAll('.tab-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === activeTab);
    });
  }

  function renderRankingList(container, limit) {
    const players = currentState.players || [];
    const shown = limit ? players.slice(0, limit) : players;
    if (shown.length === 0) {
      container.innerHTML = '<div style="text-align:center;color:#7C94B8;font-size:13px;padding:12px;">Aún no hay jugadores.</div>';
      return;
    }
    container.innerHTML = shown.map((p) => {
      const rank = 1 + players.filter(x => (x.score || 0) > (p.score || 0)).length;
      const isMe = p.id === playerId;
      return `
        <div class="pos-row${isMe ? ' is-me' : ''}${rank === 1 ? ' is-first' : ''}">
          <div class="pos-left">
            <span class="pos-rank">#${rank}</span>
            <span class="pos-dot" style="background:${p.color};"></span>
            <span class="pos-name">${escapeHtml(p.name)}${isMe ? ' (tú)' : ''}</span>
          </div>
          <span class="pos-score">${p.score || 0} pts</span>
        </div>
      `;
    }).join('');
  }

  function render() {
    if (!isJoined) {
      topBar.style.display = 'none';
      tabBar.style.display = 'none';
      showOnly(joinScreen);
      return;
    }

    const me = getMe();
    const myRank = getMyRank();
    const totalPlayers = (currentState.players || []).length;
    const totalQ = currentState.totalQuestions || 20;
    const qIdx = currentState.currentQuestionIndex || 0;

    topBar.style.display = 'flex';
    tabBar.style.display = 'flex';
    updateTabs();

    const displayName = (me && me.name) || playerName || 'Jugador';
    const initial = displayName.charAt(0).toUpperCase() || '?';
    headerAvatar.textContent = initial;
    headerAvatar.style.background = (me && me.color) || '#286EDD';
    headerName.textContent = displayName;
    headerScore.textContent = `${(me && me.score) || 0} pts`;
    headerRank.textContent = myRank ? `#${myRank} de ${totalPlayers}` : 'En sala';

    if (activeTab === 'positions') {
      posSubtitle.textContent = `Pregunta ${qIdx + 1}/${totalQ}`;
      renderRankingList(positionsList);
      showOnly(positionsScreen);
      return;
    }

    if (activeTab === 'profile') {
      profName.textContent = displayName;
      profScore.textContent = `${(me && me.score) || 0} pts`;
      profRank.textContent = myRank ? `#${myRank} de ${totalPlayers}` : '—';
      profCorrect.textContent = `${(me && me.correctCount) || 0} / ${totalQ}`;
      profStreak.textContent = (me && me.streak) ? `${me.streak} seguidas` : '0';
      profConn.textContent = socket.connected ? 'En línea' : 'Reconectando…';
      showOnly(profileScreen);
      return;
    }

    if (activeTab === 'help') {
      showOnly(helpScreen);
      return;
    }

    // Play tab
    if (currentState.gameFinished) {
      const rank = myRank || 1;
      if (window.Icons) {
        finalMedalIcon.innerHTML = rank === 1 ? Icons.crown('w-12 h-12') : (rank === 2 ? Icons.medal2('w-12 h-12') : (rank === 3 ? Icons.medal3('w-12 h-12') : Icons.trophy('w-12 h-12')));
      }
      finalRankText.textContent = rank === 1 ? '¡Eres el campeón #1!' : `¡Quedaste en #${rank}!`;
      finalScore.textContent = String((me && me.score) || 0);
      finalCorrect.textContent = `${(me && me.correctCount) || 0} / ${totalQ}`;
      renderRankingList(finalTopList, 5);
      showOnly(finalScreen);
      return;
    }

    if (currentState.questionState === 'idle' || currentState.showLeaderboard || !currentState.currentQuestion) {
      lobbyAvatar.textContent = initial;
      lobbyAvatar.style.background = (me && me.color) || '#286EDD';
      lobbyGreeting.textContent = `¡Ya estás dentro, ${displayName}!`;
      lobbySub.textContent = currentState.showLeaderboard
        ? 'Mira el ranking en la pantalla principal. La siguiente pregunta está por salir.'
        : 'Espera a que Vlad inicie la siguiente pregunta en pantalla.';
      lobbyCount.textContent = `${totalPlayers} ${totalPlayers === 1 ? 'jugador' : 'jugadores'} en la sala`;
      lobbyPlayersChips.innerHTML = (currentState.players || []).map(p => `
        <span class="mini-chip"><i style="background:${p.color};"></i>${escapeHtml(p.name)}</span>
      `).join('');
      showOnly(lobbyScreen);
      return;
    }

    // Active / Paused / Ended question
    const q = currentState.currentQuestion;
    const stateName = currentState.questionState;
    const rem = currentState.timer ? currentState.timer.remaining : 0;
    const mySub = getMySubmission();
    const answered = hasAnsweredCurrent() || Boolean(mySub);
    const chosen = (mySub && mySub.option) || (localPickedQIndex === qIdx ? localPickedOption : null);
    const correctLetter = q.correctOption ? String(q.correctOption).toUpperCase() : null;

    qNumber.textContent = String(qIdx + 1);
    qTotal.textContent = String(totalQ);
    qTimerText.textContent = stateName === 'ended' ? 'FIN' : formatTime(rem);
    qTimerPill.classList.toggle('urgent', stateName === 'running' && rem <= 5 && rem > 0);
    qStatement.textContent = q.statement || '';

    LETTERS.forEach((letter, i) => {
      const btn = $('btnOpt' + letter);
      const txt = $('textOpt' + letter);
      if (txt) txt.textContent = (q.options && q.options[i]) || `Opción ${letter}`;
      if (!btn) return;
      btn.classList.remove('is-picked', 'is-dimmed', 'is-correct', 'is-wrong');

      if (stateName === 'ended' && correctLetter) {
        if (letter === correctLetter) {
          btn.classList.add('is-correct');
        } else if (chosen === letter && mySub && mySub.correct === false) {
          btn.classList.add('is-wrong');
        } else {
          btn.classList.add('is-dimmed');
        }
        btn.disabled = true;
      } else if (answered) {
        if (chosen === letter) btn.classList.add('is-picked');
        else btn.classList.add('is-dimmed');
        btn.disabled = true;
      } else {
        btn.disabled = (stateName !== 'running') || submitting;
      }
    });

    // Result banner
    resultBanner.classList.remove('is-visible', 'is-sent', 'is-correct', 'is-wrong', 'is-miss');
    if (stateName === 'ended') {
      const correctIdx = correctLetter ? LETTERS.indexOf(correctLetter) : -1;
      const correctText = (correctIdx >= 0 && q.options && q.options[correctIdx]) ? `${correctLetter}) ${q.options[correctIdx]}` : (correctLetter || '');
      resultBanner.classList.add('is-visible');
      if (mySub && mySub.correct === true) {
        resultBanner.classList.add('is-correct');
        rbIcon.textContent = '✓';
        const streakTxt = (me && me.streak >= 2) ? ` · Racha x${me.streak}` : '';
        rbTitle.textContent = `¡CORRECTO! +${mySub.totalPoints} pts`;
        rbSub.textContent = `500 base + ${mySub.bonusPoints} por velocidad${streakTxt}`;
      } else if (mySub && mySub.correct === false) {
        resultBanner.classList.add('is-wrong');
        rbIcon.textContent = '✕';
        rbTitle.textContent = 'Incorrecto · +0 pts';
        rbSub.textContent = `La correcta era: ${correctText}`;
      } else {
        resultBanner.classList.add('is-miss');
        rbIcon.textContent = '!';
        rbTitle.textContent = 'Se acabó el tiempo';
        rbSub.textContent = `La correcta era: ${correctText}`;
      }
    } else if (stateName === 'paused') {
      resultBanner.classList.add('is-visible', 'is-miss');
      rbIcon.textContent = '⏸';
      rbTitle.textContent = 'Pregunta en pausa';
      rbSub.textContent = 'Espera a que Vlad reanude el cronómetro.';
    } else if (answered) {
      const secs = (mySub ? mySub.elapsedMs : localElapsedMs);
      const timeStr = typeof secs === 'number' ? ` en ${(secs / 1000).toFixed(1)}s` : '';
      const ordStr = (mySub ? mySub.order : localOrder);
      resultBanner.classList.add('is-visible', 'is-sent');
      rbIcon.textContent = ordStr ? String(ordStr) : '✓';
      rbTitle.textContent = submitting ? 'Enviando respuesta…' : `¡Opción ${chosen || ''} enviada${timeStr}!`;
      rbSub.textContent = 'Esperando a que los demás respondan o termine el tiempo…';
    }

    showOnly(questionScreen);
  }

  render();
});
