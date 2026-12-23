// Display View (Projector / TV) — ¿Quién sabe más del Nigga?
document.addEventListener('DOMContentLoaded', () => {
  const socket = window.GAME_CONFIG.getSocket();
  const LETTERS = ['A', 'B', 'C', 'D'];
  const OPT_CLASSES = ['opt-a', 'opt-b', 'opt-c', 'opt-d'];
  const SHAPE_KEYS = ['shapeA', 'shapeB', 'shapeC', 'shapeD'];
  const RING_LENGTH = 2 * Math.PI * 27;
  const $ = (id) => document.getElementById(id);

  // DOM refs
  const timerContainer = $('timerContainer');
  const timerArc = $('timerArc');
  const timerText = $('timerText');
  const headerProgress = $('headerProgress');
  const headerPlayersCount = $('headerPlayersCount');

  const lobbyScreen = $('lobbyScreen');
  const joinUrlValue = $('joinUrlValue');
  const lobbyPlayersBadge = $('lobbyPlayersBadge');
  const lobbyPlayersGrid = $('lobbyPlayersGrid');

  const questionScreen = $('questionScreen');
  const questionRibbon = $('questionRibbon');
  const questionAnsweredPill = $('questionAnsweredPill');
  const questionStatement = $('questionStatement');
  const questionOptionsGrid = $('questionOptionsGrid');
  const questionStatusIndicator = $('questionStatusIndicator');
  const questionResultsBreakdown = $('questionResultsBreakdown');
  const questionPointsGrid = $('questionPointsGrid');

  const resultsScreen = $('resultsScreen');
  const confettiLayer = $('confettiLayer');
  const resultsEyebrow = $('resultsEyebrow');
  const resultsTitle = $('resultsTitle');
  const podiumStage = $('podiumStage');
  const leaderboardList = $('leaderboardList');
  const liveSubmissionsList = $('liveSubmissionsList');

  if (window.Icons) {
    const fSlot = $('footerUsersIconSlot');
    const tSlot = $('trophyIconSlot');
    const jSlot = $('joinIconSlot');
    if (fSlot) fSlot.innerHTML = Icons.users('w-4 h-4');
    if (tSlot) tSlot.innerHTML = Icons.trophy('w-4 h-4');
    if (jSlot) jSlot.innerHTML = `${Icons.link('w-4 h-4')} Entra en`;
  }

  // Show dynamic join URL so guests can type it right from the projector
  if (joinUrlValue) {
    joinUrlValue.textContent = `${window.location.host}/play`;
  }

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
    submissions: [],
    optionDistribution: null
  };
  let timerDuration = 25;
  let fanfarePlayed = false;

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatTime(seconds) {
    const s = Math.max(0, Number(seconds) || 0);
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  const SoundFX = {
    ctx: null,
    init() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
    },
    tone(freq, type = 'sine', dur = 0.16, gainVal = 0.12, delay = 0) {
      try {
        this.init();
        if (!this.ctx) return;
        if (this.ctx.state === 'suspended') this.ctx.resume();
        const start = this.ctx.currentTime + delay;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, start);
        g.gain.setValueAtTime(gainVal, start);
        g.gain.exponentialRampToValueAtTime(0.001, start + dur);
        osc.connect(g);
        g.connect(this.ctx.destination);
        osc.start(start);
        osc.stop(start + dur);
      } catch (e) {}
    },
    urgentTick() { this.tone(1050, 'triangle', 0.08, 0.1); },
    reveal() {
      this.tone(523.25, 'triangle', 0.14, 0.14, 0);
      this.tone(659.25, 'triangle', 0.18, 0.14, 0.1);
    },
    fanfare() {
      this.tone(523.25, 'triangle', 0.18, 0.16, 0);
      this.tone(659.25, 'triangle', 0.18, 0.16, 0.13);
      this.tone(783.99, 'triangle', 0.18, 0.16, 0.26);
      this.tone(1046.5, 'triangle', 0.5, 0.2, 0.4);
    }
  };

  function updateTimerRing(remaining) {
    if (!timerArc) return;
    const ratio = timerDuration > 0 ? Math.max(0, Math.min(1, remaining / timerDuration)) : 1;
    timerArc.style.strokeDashoffset = String(RING_LENGTH * (1 - ratio));
  }

  function buildConfetti() {
    if (!confettiLayer || confettiLayer.childElementCount > 0) return;
    const colors = ['#FFBD3E', '#38BDF8', '#E21B3C', '#10B981', '#A855F7', '#FFFFFF'];
    let html = '';
    for (let i = 0; i < 36; i++) {
      const left = (i * 2.8) % 100;
      const dur = 3.2 + (i % 5) * 0.55;
      const delay = (i % 7) * 0.35;
      const color = colors[i % colors.length];
      html += `<span class="confetti-piece" style="left:${left}%;background:${color};animation-duration:${dur}s;animation-delay:${delay}s;"></span>`;
    }
    confettiLayer.innerHTML = html;
  }

  socket.on('state_update', (state) => {
    if (!state) return;
    const prevState = currentState.questionState;
    currentState = state;

    if (prevState === 'running' && state.questionState === 'ended' && !state.gameFinished) {
      SoundFX.reveal();
    }
    if (state.gameFinished && !fanfarePlayed) {
      fanfarePlayed = true;
      SoundFX.fanfare();
    } else if (!state.gameFinished) {
      fanfarePlayed = false;
    }

    render();
  });

  socket.on('timer_tick', ({ remaining }) => {
    if (currentState.timer) currentState.timer.remaining = remaining;
    timerText.textContent = formatTime(remaining);
    updateTimerRing(remaining);
    if (remaining <= 5 && remaining > 0 && currentState.questionState === 'running') {
      timerContainer.classList.add('urgent');
      SoundFX.urgentTick();
    } else {
      timerContainer.classList.remove('urgent');
    }
  });

  socket.on('new_submission', () => {
    SoundFX.tone(660, 'sine', 0.08, 0.08);
  });

  function renderLobby(players) {
    lobbyPlayersBadge.textContent = `${players.length} ${players.length === 1 ? 'conectado' : 'conectados'}`;
    if (players.length === 0) {
      lobbyPlayersGrid.innerHTML = '<span class="empty-note" style="padding:12px 0;">Esperando que se unan los invitados…</span>';
      return;
    }
    lobbyPlayersGrid.innerHTML = players.map(p => `
      <div class="player-bubble">
        <span class="player-avatar" style="background:${p.color};">${escapeHtml(p.name.charAt(0).toUpperCase())}</span>
        <span class="player-bubble-name">${escapeHtml(p.name)}</span>
      </div>
    `).join('');
  }

  function renderQuestion(state) {
    const q = state.currentQuestion;
    if (!q) return;
    const totalQ = state.totalQuestions || 20;
    const qIdx = state.currentQuestionIndex || 0;
    const players = state.players || [];
    const answeredCount = (state.answeredPlayerIds || []).length;
    const isEnded = state.questionState === 'ended';
    const correctKey = isEnded && q.correctOption ? String(q.correctOption).toUpperCase() : null;
    const dist = (isEnded && state.optionDistribution) ? state.optionDistribution : null;
    const totalVotes = dist ? Object.values(dist).reduce((a, b) => a + b, 0) : 0;

    questionRibbon.textContent = `Pregunta ${qIdx + 1} de ${totalQ}`;
    questionAnsweredPill.textContent = `${answeredCount} / ${players.length} respondieron`;
    questionStatement.textContent = q.statement || '';

    questionOptionsGrid.innerHTML = (q.options || []).map((optText, idx) => {
      const letter = LETTERS[idx] || String(idx + 1);
      const isCorrect = correctKey === letter;
      const isDimmed = Boolean(correctKey && !isCorrect);
      const votes = dist ? (dist[letter] || 0) : 0;
      const pct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;
      const shapeSvg = window.Icons && Icons[SHAPE_KEYS[idx]] ? Icons[SHAPE_KEYS[idx]]('w-5 h-5') : letter;

      return `
        <div class="option-card ${OPT_CLASSES[idx] || 'opt-a'}${isCorrect ? ' is-correct' : ''}${isDimmed ? ' is-dimmed' : ''}">
          <div class="option-vote-bar" style="width:${dist ? pct : 0}%;"></div>
          <div class="option-shape">${shapeSvg}</div>
          <span class="option-text">${escapeHtml(optText)}</span>
          ${dist ? `
            <div class="option-meta-right">
              <span class="option-votes">${votes} (${pct}%)</span>
              ${isCorrect ? '<span class="option-tag">✓ Correcta</span>' : ''}
            </div>
          ` : ''}
        </div>
      `;
    }).join('');

    if (state.questionState === 'running') {
      questionStatusIndicator.textContent = 'Pregunta en curso — ¡Toca tu respuesta en el celular!';
      questionStatusIndicator.dataset.tone = 'active';
      questionResultsBreakdown.style.display = 'none';
    } else if (state.questionState === 'paused') {
      questionStatusIndicator.textContent = 'Tiempo en pausa';
      questionStatusIndicator.dataset.tone = 'warning';
      questionResultsBreakdown.style.display = 'none';
    } else {
      questionStatusIndicator.textContent = correctKey ? `Respuesta correcta: Opción ${correctKey}` : 'Tiempo finalizado';
      questionStatusIndicator.dataset.tone = 'success';
      const subs = state.submissions || [];
      if (subs.length > 0) {
        questionResultsBreakdown.style.display = 'block';
        const sorted = [...subs].sort((a, b) => {
          if (a.correct !== b.correct) return a.correct ? -1 : 1;
          if ((b.totalPoints || 0) !== (a.totalPoints || 0)) return (b.totalPoints || 0) - (a.totalPoints || 0);
          return (a.elapsedMs || 0) - (b.elapsedMs || 0);
        }).slice(0, 8);

        questionPointsGrid.innerHTML = sorted.map((sub, i) => {
          const secs = ((sub.elapsedMs || 0) / 1000).toFixed(1);
          const medal = sub.correct && window.Icons
            ? (i === 0 ? Icons.medal1('w-4 h-4') : (i === 1 ? Icons.medal2('w-4 h-4') : (i === 2 ? Icons.medal3('w-4 h-4') : '')))
            : '';
          return `
            <div class="result-card ${sub.correct ? 'is-correct' : 'is-wrong'}">
              <div class="result-top">
                <span class="result-rank">${medal}#${sub.order}</span>
                <span class="result-time">${secs}s</span>
              </div>
              <div class="result-team">
                <span class="team-dot" style="background:${sub.color || '#38bdf8'};"></span>
                <span>${escapeHtml(sub.playerName)}</span>
              </div>
              <div class="result-top">
                <span class="result-points">${sub.correct ? `+${sub.totalPoints} pts` : '0 pts'}</span>
                <span class="muted mono" style="font-size:11px;">Opción ${sub.option || '-'}</span>
              </div>
            </div>
          `;
        }).join('');
      } else {
        questionResultsBreakdown.style.display = 'none';
      }
    }
  }

  function renderResults(state) {
    const players = [...(state.players || [])];
    const totalQ = state.totalQuestions || 20;
    const isFinal = Boolean(state.gameFinished);

    resultsEyebrow.textContent = isFinal ? 'Podio final · Cumpleaños de Vlad Preciado' : `Tabla parcial · Tras pregunta ${(state.currentQuestionIndex || 0) + 1} / ${totalQ}`;
    resultsTitle.textContent = isFinal ? '¡Campeón de ¿Quién sabe más del Nigga?!' : 'Tabla de Posiciones';

    if (isFinal) {
      buildConfetti();
      confettiLayer.style.display = 'block';
    } else {
      confettiLayer.style.display = 'none';
    }

    if (isFinal && players.length > 0) {
      podiumStage.style.display = 'grid';
      const first = players[0] || null;
      const second = players[1] || null;
      const third = players[2] || null;

      const slotHtml = (player, place) => {
        if (!player) return '<div></div>';
        const crown = place === 1 && window.Icons ? `<div class="podium-crown">${Icons.crown('w-10 h-10')}</div>` : '';
        return `
          <div class="podium-col place-${place}">
            ${crown}
            <div class="podium-avatar" style="background:${player.color};">${escapeHtml(player.name.charAt(0).toUpperCase())}</div>
            <div class="podium-name">${escapeHtml(player.name)}</div>
            <div class="podium-pts">${player.score || 0} pts</div>
            <div class="podium-pedestal">
              <span class="rank-big">${place}º</span>
              <span class="hits-lbl">${player.correctCount || 0}/${totalQ} ok</span>
            </div>
          </div>
        `;
      };

      podiumStage.innerHTML = slotHtml(second, 2) + slotHtml(first, 1) + slotHtml(third, 3);
    } else {
      podiumStage.style.display = 'none';
    }

    const listPlayers = isFinal ? players.slice(3) : players;
    if (listPlayers.length === 0 && !isFinal) {
      leaderboardList.innerHTML = '<span class="empty-note">Aún no hay jugadores registrados.</span>';
      return;
    }

    leaderboardList.innerHTML = listPlayers.map((p, idx) => {
      const score = p.score || 0;
      const place = 1 + players.filter(x => (x.score || 0) > score).length;
      let medal = '';
      if (window.Icons) {
        if (place === 1) medal = Icons.medal1('w-6 h-6');
        else if (place === 2) medal = Icons.medal2('w-6 h-6');
        else if (place === 3) medal = Icons.medal3('w-6 h-6');
      }
      const streak = (p.streak >= 2 && window.Icons)
        ? `<span class="streak-badge">${Icons.flame('w-3 h-3')} x${p.streak}</span>`
        : '';
      return `
        <div class="lb-row${place === 1 ? ' is-first' : ''}" style="--i:${idx};">
          <span class="lb-place">${medal}${place}.º lugar</span>
          <span class="lb-team">
            <span class="team-dot" style="width:12px;height:12px;background:${p.color};"></span>
            <span class="lb-name-text">${escapeHtml(p.name)}</span>
            ${streak}
          </span>
          <span class="lb-score">${score}<small>pts</small></span>
        </div>
      `;
    }).join('');
  }

  function renderFooter(state) {
    const subs = state.submissions || [];
    if (subs.length === 0) {
      liveSubmissionsList.innerHTML = '<span class="muted" style="font-size:13px;">Esperando respuestas…</span>';
      return;
    }
    const isEnded = state.questionState === 'ended' || state.gameFinished;
    liveSubmissionsList.innerHTML = subs.slice(0, 12).map((sub) => {
      const secs = ((sub.elapsedMs || 0) / 1000).toFixed(1);
      const cls = isEnded ? (sub.correct ? ' is-correct' : ' is-wrong') : '';
      const badge = isEnded ? (sub.correct ? `${sub.order}.º +${sub.totalPoints}` : `${sub.order}.º ✕`) : `${sub.order}.º`;
      return `
        <div class="submission-pill${cls}">
          <span class="order">${badge}</span>
          <span>${escapeHtml(sub.playerName)}</span>
          <span class="secs">${secs}s</span>
        </div>
      `;
    }).join('');
  }

  function render() {
    const state = currentState;
    const players = state.players || [];
    const totalQ = state.totalQuestions || 20;
    const qIdx = state.currentQuestionIndex || 0;

    headerPlayersCount.textContent = `${players.length} ${players.length === 1 ? 'Jugador' : 'Jugadores'}`;
    if (state.gameFinished) {
      headerProgress.textContent = 'Podio Final';
    } else if (state.questionState === 'idle' && qIdx === 0 && (state.playedQuestionIndices || []).length === 0) {
      headerProgress.textContent = 'Sala de espera';
    } else {
      headerProgress.textContent = `Pregunta ${qIdx + 1} / ${totalQ}`;
    }

    if (state.timer) {
      timerDuration = state.timer.duration || timerDuration || 25;
      timerText.textContent = formatTime(state.timer.remaining);
      updateTimerRing(state.timer.remaining);
      timerContainer.classList.toggle('urgent', state.questionState === 'running' && state.timer.remaining <= 5 && state.timer.remaining > 0);
    }

    renderLobby(players);
    renderFooter(state);

    if (state.gameFinished || state.showLeaderboard) {
      lobbyScreen.style.display = 'none';
      questionScreen.style.display = 'none';
      resultsScreen.style.display = 'block';
      renderResults(state);
    } else if (state.questionState === 'idle' || !state.currentQuestion) {
      lobbyScreen.style.display = 'block';
      questionScreen.style.display = 'none';
      resultsScreen.style.display = 'none';
    } else {
      lobbyScreen.style.display = 'none';
      questionScreen.style.display = 'flex';
      resultsScreen.style.display = 'none';
      renderQuestion(state);
    }
  }

  render();
});
