// Admin Control Panel — ¿Quién sabe más del Nigga?
document.addEventListener('DOMContentLoaded', () => {
  const socket = window.GAME_CONFIG.getSocket();
  const LETTERS = ['A', 'B', 'C', 'D'];
  const SESSION_PW_KEY = 'qsmdn_admin_password';
  const $ = (id) => document.getElementById(id);

  // Icons
  if (window.Icons) {
    $('screenIconSlot').innerHTML = Icons.screen('w-4 h-4');
    $('phoneIconSlot').innerHTML = Icons.smartphone('w-4 h-4');
    $('resetIconSlot').innerHTML = Icons.rotateCcw('w-3.5 h-3.5');
    $('plusIconSlot').innerHTML = Icons.plus('w-4 h-4');
    $('editIconSlot').innerHTML = Icons.pencil('w-4 h-4');
    $('trashIconSlot').innerHTML = Icons.trash('w-4 h-4');
    $('playIconSlot').innerHTML = Icons.play('w-4 h-4');
    $('pauseIconSlot').innerHTML = Icons.pause('w-4 h-4');
    $('stopIconSlot').innerHTML = Icons.stop('w-4 h-4');
  }

  // DOM refs
  const adminLoginModal = $('adminLoginModal');
  const adminLoginForm = $('adminLoginForm');
  const inputAdminPassword = $('inputAdminPassword');
  const adminLoginError = $('adminLoginError');
  const btnSubmitAdminAuth = $('btnSubmitAdminAuth');
  const btnLogoutAdmin = $('btnLogoutAdmin');

  const adminHeaderStatus = $('adminHeaderStatus');
  const storageWarnBadge = $('storageWarnBadge');
  const bankCount = $('bankCount');
  const questionsListContainer = $('questionsListContainer');

  const previewQNumber = $('previewQNumber');
  const previewQTime = $('previewQTime');
  const previewQStatement = $('previewQStatement');
  const previewQOptions = $('previewQOptions');
  const btnEditQuestion = $('btnEditQuestion');
  const btnDeleteQuestion = $('btnDeleteQuestion');
  const btnNewQuestion = $('btnNewQuestion');

  const adminTimerClock = $('adminTimerClock');
  const adminTimerStatus = $('adminTimerStatus');
  const btnLaunchQuestion = $('btnLaunchQuestion');
  const launchText = $('launchText');
  const btnPauseResume = $('btnPauseResume');
  const pauseResumeText = $('pauseResumeText');
  const btnStopQuestion = $('btnStopQuestion');
  const btnPrimaryNext = $('btnPrimaryNext');
  const primaryNextText = $('primaryNextText');

  const submissionsCounter = $('submissionsCounter');
  const submissionsQueueContainer = $('submissionsQueueContainer');
  const btnToggleLeaderboard = $('btnToggleLeaderboard');
  const toggleLeaderboardText = $('toggleLeaderboardText');
  const adminStandingsList = $('adminStandingsList');
  const btnResetGame = $('btnResetGame');

  // Editor DOM
  const editorModal = $('questionEditorModal');
  const editorForm = $('questionEditorForm');
  const editorTitle = $('editorTitle');
  const editorStatement = $('editorStatement');
  const editorTimeLimit = $('editorTimeLimit');
  const editorError = $('editorError');
  const btnSaveQuestion = $('btnSaveQuestion');

  // Confirm modal DOM
  const confirmModal = $('confirmModal');
  const confirmTitle = $('confirmTitle');
  const confirmDesc = $('confirmDesc');
  const confirmError = $('confirmError');
  const confirmActions = $('confirmActions');
  const adminToast = $('adminToast');

  let currentAdminPassword = sessionStorage.getItem(SESSION_PW_KEY) || '';
  let questionsData = null;
  let adminSubmissions = [];
  let editingIdx = null;
  let toastTimer = null;

  let currentState = {
    totalQuestions: 20,
    currentQuestionIndex: 0,
    questionState: 'idle',
    timer: { duration: 25, remaining: 25, isRunning: false },
    showLeaderboard: false,
    gameFinished: false,
    players: [],
    answeredPlayerIds: [],
    playedQuestionIndices: [],
    storageMode: 'memory'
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
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  function showToast(msg, isWarning = false) {
    adminToast.textContent = msg;
    adminToast.classList.toggle('is-warning', isWarning);
    adminToast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => adminToast.classList.remove('is-visible'), 3600);
  }

  function openConfirm({ title, message, buttons }) {
    confirmTitle.textContent = title;
    confirmDesc.textContent = message;
    confirmError.style.display = 'none';
    confirmActions.innerHTML = '';
    buttons.forEach((b) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = b.className || 'admin-ctrl-btn';
      btn.textContent = b.label;
      btn.addEventListener('click', () => b.onClick(btn));
      confirmActions.appendChild(btn);
    });
    confirmModal.style.display = 'flex';
  }

  function closeConfirm() {
    confirmModal.style.display = 'none';
  }

  // Auth flow
  if (currentAdminPassword) {
    socket.emit('admin_login', { password: currentAdminPassword });
  } else {
    adminLoginModal.style.display = 'flex';
  }

  adminLoginForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const pwd = inputAdminPassword.value.trim();
    if (!pwd) return;
    currentAdminPassword = pwd;
    adminLoginError.style.display = 'none';
    btnSubmitAdminAuth.disabled = true;
    btnSubmitAdminAuth.textContent = 'Verificando…';
    socket.emit('admin_login', { password: pwd });
  });

  btnLogoutAdmin.addEventListener('click', () => {
    sessionStorage.removeItem(SESSION_PW_KEY);
    currentAdminPassword = '';
    if (socket.setAdminPassword) socket.setAdminPassword('');
    window.location.reload();
  });

  socket.on('admin_login_success', () => {
    btnSubmitAdminAuth.disabled = false;
    btnSubmitAdminAuth.textContent = 'Entrar al panel';
    sessionStorage.setItem(SESSION_PW_KEY, currentAdminPassword);
    if (socket.setAdminPassword) socket.setAdminPassword(currentAdminPassword);
    adminLoginModal.style.display = 'none';
    inputAdminPassword.value = '';
  });

  socket.on('admin_login_error', (data) => {
    btnSubmitAdminAuth.disabled = false;
    btnSubmitAdminAuth.textContent = 'Entrar al panel';
    sessionStorage.removeItem(SESSION_PW_KEY);
    currentAdminPassword = '';
    if (socket.setAdminPassword) socket.setAdminPassword('');
    adminLoginModal.style.display = 'flex';
    adminLoginError.textContent = (data && data.error) || 'Contraseña incorrecta.';
    adminLoginError.style.display = 'block';
  });

  // Live data listeners
  socket.on('questions_data', (data) => {
    questionsData = data;
    renderQuestionsList();
    renderPreview();
    renderControls();
  });

  socket.on('admin_submissions', (list) => {
    adminSubmissions = Array.isArray(list) ? list : [];
    renderSubmissions();
  });

  socket.on('state_update', (state) => {
    if (!state) return;
    currentState = state;
    renderAll();
  });

  socket.on('timer_tick', ({ remaining }) => {
    if (currentState.timer) currentState.timer.remaining = remaining;
    adminTimerClock.textContent = formatTime(remaining);
  });

  socket.on('question_time_up', () => {
    adminTimerClock.textContent = '00:00';
    adminTimerStatus.textContent = 'Tiempo agotado';
    adminTimerStatus.style.color = 'var(--error)';
  });

  function isLocked(idx) {
    return currentState.currentQuestionIndex === idx &&
      (currentState.questionState === 'running' || currentState.questionState === 'paused');
  }

  function renderQuestionsList() {
    const list = (questionsData && questionsData.questions) || [];
    bankCount.textContent = `${list.length} preguntas`;
    const playedSet = new Set(currentState.playedQuestionIndices || []);
    const pencil = window.Icons ? Icons.pencil('w-3.5 h-3.5') : '✎';
    const trash = window.Icons ? Icons.trash('w-3.5 h-3.5') : '✕';

    questionsListContainer.innerHTML = list.map((q, idx) => {
      const active = idx === currentState.currentQuestionIndex;
      const played = playedSet.has(idx);
      const locked = isLocked(idx);
      return `
        <div class="q-row">
          <button type="button" class="q-item${active ? ' is-active' : ''}${played ? ' is-played' : ''}" data-select="${idx}">
            <span class="q-num">${played && !active ? '✓' : idx + 1}</span>
            <span class="q-label">${escapeHtml(q.statement)}</span>
          </button>
          <button type="button" class="q-act" data-edit="${idx}" ${locked ? 'disabled' : ''} aria-label="Editar pregunta ${idx + 1}">${pencil}</button>
          <button type="button" class="q-act is-danger" data-del="${idx}" ${locked ? 'disabled' : ''} aria-label="Eliminar pregunta ${idx + 1}">${trash}</button>
        </div>
      `;
    }).join('');

    questionsListContainer.querySelectorAll('[data-select]').forEach((btn) => {
      btn.addEventListener('click', () => {
        socket.emit('admin_select_question', {
          adminPassword: currentAdminPassword,
          questionIndex: Number(btn.dataset.select)
        });
      });
    });
    questionsListContainer.querySelectorAll('[data-edit]').forEach((btn) => {
      btn.addEventListener('click', () => openEditor(Number(btn.dataset.edit)));
    });
    questionsListContainer.querySelectorAll('[data-del]').forEach((btn) => {
      btn.addEventListener('click', () => askDeleteQuestion(Number(btn.dataset.del)));
    });
  }

  function renderPreview() {
    const list = (questionsData && questionsData.questions) || [];
    const idx = currentState.currentQuestionIndex || 0;
    const q = list[idx];
    const total = list.length || currentState.totalQuestions || 20;

    if (!q) {
      previewQNumber.textContent = `Pregunta ${idx + 1} / ${total}`;
      previewQStatement.textContent = 'Cargando banco de preguntas…';
      previewQOptions.innerHTML = '';
      return;
    }

    previewQNumber.textContent = `Pregunta ${idx + 1} / ${total}`;
    previewQTime.textContent = `${q.timeLimit || 25}s`;
    previewQStatement.textContent = q.statement || '';
    const correctKey = String(q.correctOption || '').toUpperCase();

    previewQOptions.innerHTML = (q.options || []).map((opt, i) => {
      const letter = LETTERS[i] || String(i + 1);
      const isOk = letter === correctKey;
      return `
        <div class="preview-opt${isOk ? ' is-correct' : ''}">
          <span class="preview-opt-letter">${letter})</span>
          <span>${escapeHtml(opt)}${isOk ? ' ✓' : ''}</span>
        </div>
      `;
    }).join('');

    const locked = isLocked(idx);
    btnEditQuestion.disabled = locked;
    btnDeleteQuestion.disabled = locked;
  }

  function renderControls() {
    const qIdx = currentState.currentQuestionIndex || 0;
    const total = (questionsData && questionsData.questions && questionsData.questions.length) || currentState.totalQuestions || 20;
    const qs = currentState.questionState;
    const isLast = qIdx >= total - 1;

    if (currentState.timer) {
      adminTimerClock.textContent = formatTime(currentState.timer.remaining);
    }

    if (currentState.gameFinished) {
      adminTimerStatus.textContent = 'Podio final en pantalla';
      adminTimerStatus.style.color = 'var(--podium)';
      btnLaunchQuestion.disabled = false;
      launchText.textContent = 'Relanzar';
      btnPauseResume.disabled = true;
      btnStopQuestion.disabled = true;
    } else if (qs === 'running') {
      adminTimerStatus.textContent = 'En curso';
      adminTimerStatus.style.color = 'var(--success)';
      btnLaunchQuestion.disabled = true;
      launchText.textContent = 'En curso';
      btnPauseResume.disabled = false;
      pauseResumeText.textContent = 'Pausar';
      btnStopQuestion.disabled = false;
    } else if (qs === 'paused') {
      adminTimerStatus.textContent = 'En pausa';
      adminTimerStatus.style.color = 'var(--warning)';
      btnLaunchQuestion.disabled = true;
      launchText.textContent = 'En pausa';
      btnPauseResume.disabled = false;
      pauseResumeText.textContent = 'Reanudar';
      btnStopQuestion.disabled = false;
    } else if (qs === 'ended') {
      adminTimerStatus.textContent = 'Finalizada — Respuesta revelada';
      adminTimerStatus.style.color = 'var(--error)';
      btnLaunchQuestion.disabled = false;
      launchText.textContent = 'Repetir';
      btnPauseResume.disabled = true;
      btnStopQuestion.disabled = true;
    } else {
      adminTimerStatus.textContent = 'En espera';
      adminTimerStatus.style.color = 'var(--accent-led)';
      btnLaunchQuestion.disabled = false;
      launchText.textContent = 'Iniciar';
      btnPauseResume.disabled = true;
      btnStopQuestion.disabled = true;
    }

    if (isLast) {
      primaryNextText.textContent = currentState.gameFinished ? 'Podio Final Activo' : 'Mostrar Podio Final';
      btnPrimaryNext.classList.remove('btn-glow-blue');
      btnPrimaryNext.classList.add('btn-glow-amber');
      btnPrimaryNext.disabled = Boolean(currentState.gameFinished);
    } else {
      primaryNextText.textContent = `Siguiente y lanzar (${qIdx + 2} / ${total}) →`;
      btnPrimaryNext.classList.add('btn-glow-blue');
      btnPrimaryNext.classList.remove('btn-glow-amber');
      btnPrimaryNext.disabled = false;
    }

    toggleLeaderboardText.textContent = currentState.showLeaderboard ? 'Ocultar ranking' : 'Proyectar ranking';
    btnToggleLeaderboard.classList.toggle('is-danger', Boolean(currentState.showLeaderboard));
  }

  function renderSubmissions() {
    const players = currentState.players || [];
    const list = adminSubmissions.length > 0 ? adminSubmissions : (currentState.submissions || []);
    const answered = (currentState.answeredPlayerIds || []).length;
    submissionsCounter.textContent = `${answered} / ${players.length}`;

    if (list.length === 0) {
      submissionsQueueContainer.innerHTML = '<span class="empty-note">Esperando respuestas de los jugadores…</span>';
      return;
    }

    const currentQ = questionsData && questionsData.questions && questionsData.questions[currentState.currentQuestionIndex];
    const correctKey = currentQ ? String(currentQ.correctOption || '').toUpperCase() : '';

    submissionsQueueContainer.innerHTML = list.map((sub) => {
      const secs = ((sub.elapsedMs || 0) / 1000).toFixed(1);
      const isOk = sub.correct === true;
      const isKo = sub.correct === false;
      const optLabel = sub.option ? `Opción ${sub.option}` : 'Recibida';
      const detail = sub.correct !== undefined
        ? `<div class="sub-detail" style="color:${isOk ? 'var(--success)' : 'var(--error)'};"><span>${optLabel} ${isOk ? '✓' : `✕ (clave ${correctKey})`}</span><span>${isOk ? `+${sub.totalPoints} pts` : '0 pts'}</span></div>`
        : '';

      return `
        <div class="sub-row${isOk ? ' is-correct' : isKo ? ' is-wrong' : ''}">
          <div class="sub-line">
            <span class="sub-left">
              <span class="sub-order">#${sub.order}</span>
              <span class="team-dot" style="background:${sub.color || '#38bdf8'};width:8px;height:8px;"></span>
              <span class="sub-name">${escapeHtml(sub.playerName)}</span>
            </span>
            <span class="sub-secs">${secs}s</span>
          </div>
          ${detail}
        </div>
      `;
    }).join('');
  }

  function renderPlayers() {
    const players = currentState.players || [];
    if (players.length === 0) {
      adminStandingsList.innerHTML = '<span class="empty-note">Aún no hay jugadores conectados.</span>';
      return;
    }
    const crossSvg = window.Icons ? Icons.cross('w-3.5 h-3.5') : '✕';

    adminStandingsList.innerHTML = players.map((p, i) => {
      const rank = 1 + players.filter(x => (x.score || 0) > (p.score || 0)).length;
      return `
        <div class="player-admin-row">
          <div class="player-admin-left">
            <span class="mono" style="font-size:11px;font-weight:800;color:var(--accent-led);width:22px;">#${rank}</span>
            <span class="team-dot" style="background:${p.color};"></span>
            <span class="player-admin-name">${escapeHtml(p.name)}</span>
          </div>
          <div class="player-admin-right">
            <span class="mono" style="font-size:12.5px;font-weight:800;">${p.score || 0}</span>
            <button type="button" class="kick-btn" data-kick="${escapeHtml(p.id)}" data-name="${escapeHtml(p.name)}" aria-label="Expulsar a ${escapeHtml(p.name)}" title="Expulsar">${crossSvg}</button>
          </div>
        </div>
      `;
    }).join('');

    adminStandingsList.querySelectorAll('[data-kick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = btn.dataset.kick;
        const pname = btn.dataset.name;
        openConfirm({
          title: `¿Expulsar a ${pname}?`,
          message: 'Saldrá de la sala y su nombre quedará libre si quiere volver a entrar.',
          buttons: [
            { label: 'Cancelar', onClick: closeConfirm },
            {
              label: 'Sí, expulsar',
              className: 'role-action-btn btn-danger',
              onClick: () => {
                socket.emit('admin_kick_player', { adminPassword: currentAdminPassword, playerId: pid });
                closeConfirm();
                showToast(`${pname} fue expulsado.`);
              }
            }
          ]
        });
      });
    });
  }

  function renderAll() {
    const total = currentState.totalQuestions || 20;
    const players = currentState.players || [];
    adminHeaderStatus.textContent = `Pregunta ${(currentState.currentQuestionIndex || 0) + 1} / ${total} · ${players.length} ${players.length === 1 ? 'jugador' : 'jugadores'}`;

    // Show storage badge when running HTTP serverless mode without Redis
    const showMemWarn = socket.mode === 'http' && currentState.storageMode === 'memory';
    storageWarnBadge.style.display = showMemWarn ? 'inline-flex' : 'none';

    renderQuestionsList();
    renderPreview();
    renderControls();
    renderSubmissions();
    renderPlayers();
  }

  // Controls
  btnLaunchQuestion.addEventListener('click', () => {
    socket.emit('admin_start_question', { adminPassword: currentAdminPassword });
  });

  btnPauseResume.addEventListener('click', () => {
    socket.emit('admin_pause_timer', { adminPassword: currentAdminPassword });
  });

  btnStopQuestion.addEventListener('click', () => {
    socket.emit('admin_stop_timer', { adminPassword: currentAdminPassword });
  });

  btnPrimaryNext.addEventListener('click', () => {
    const qIdx = currentState.currentQuestionIndex || 0;
    const total = (questionsData && questionsData.questions && questionsData.questions.length) || currentState.totalQuestions || 20;
    if (qIdx >= total - 1) {
      socket.emit('admin_finish_game', { adminPassword: currentAdminPassword });
      showToast('¡Podio final proyectado!');
    } else {
      socket.emit('admin_next_question', { adminPassword: currentAdminPassword, autoStart: true });
    }
  });

  btnToggleLeaderboard.addEventListener('click', () => {
    socket.emit('admin_toggle_results', { adminPassword: currentAdminPassword });
  });

  btnResetGame.addEventListener('click', () => {
    openConfirm({
      title: 'Reiniciar partida',
      message: 'Elige si quieres conservar a los jugadores conectados (solo borrar puntajes) o limpiar toda la sala.',
      buttons: [
        { label: 'Cancelar', onClick: closeConfirm },
        {
          label: 'Solo puntajes',
          className: 'role-action-btn btn-glow-blue',
          onClick: () => {
            socket.emit('admin_reset_game', { adminPassword: currentAdminPassword, keepPlayers: true });
            closeConfirm();
            showToast('Puntajes reiniciados (jugadores conservados).');
          }
        },
        {
          label: 'Sala completa',
          className: 'role-action-btn btn-danger',
          onClick: () => {
            socket.emit('admin_reset_game', { adminPassword: currentAdminPassword, keepPlayers: false });
            closeConfirm();
            showToast('Sala reiniciada por completo.');
          }
        }
      ]
    });
  });

  // Question editor CRUD
  function openEditor(idx) {
    if (!questionsData) return;
    if (idx !== null && isLocked(idx)) {
      return showToast('Termina la pregunta en curso antes de editarla.', true);
    }
    editingIdx = idx;
    const q = idx === null ? null : questionsData.questions[idx];
    editorTitle.textContent = idx === null ? 'Nueva pregunta' : `Editar pregunta ${idx + 1}`;
    editorStatement.value = q ? q.statement : '';
    editorTimeLimit.value = q ? (q.timeLimit || 25) : 25;
    LETTERS.forEach((l, i) => {
      $('editorOpt' + l).value = (q && q.options && q.options[i]) || '';
      $('editorCorrect' + l).checked = Boolean(q && String(q.correctOption || '').toUpperCase() === l);
    });
    editorError.style.display = 'none';
    editorModal.style.display = 'flex';
    setTimeout(() => editorStatement.focus(), 40);
  }

  function closeEditor() {
    editorModal.style.display = 'none';
    editingIdx = null;
  }

  btnNewQuestion.addEventListener('click', () => openEditor(null));
  btnEditQuestion.addEventListener('click', () => openEditor(currentState.currentQuestionIndex));
  $('btnCloseEditor').addEventListener('click', closeEditor);
  $('btnCancelEditor').addEventListener('click', closeEditor);

  editorForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const statement = editorStatement.value.trim();
    const options = LETTERS.map(l => $('editorOpt' + l).value.trim());
    const checked = editorForm.querySelector('input[name="editorCorrect"]:checked');
    const timeLimit = Number(editorTimeLimit.value) || 25;

    if (statement.length < 3) {
      editorError.textContent = 'Escribe el enunciado (mínimo 3 caracteres).';
      editorError.style.display = 'block';
      return;
    }
    if (options.some(o => !o)) {
      editorError.textContent = 'Completa las 4 opciones (A, B, C y D).';
      editorError.style.display = 'block';
      return;
    }
    if (!checked) {
      editorError.textContent = 'Marca cuál opción es la correcta.';
      editorError.style.display = 'block';
      return;
    }

    btnSaveQuestion.disabled = true;
    socket.timeout(6000).emit('admin_question_save', {
      adminPassword: currentAdminPassword,
      questionIndex: editingIdx,
      question: { statement, options, correctOption: checked.value, timeLimit }
    }, (err, res) => {
      btnSaveQuestion.disabled = false;
      if (err || !res || !res.ok) {
        editorError.textContent = err ? 'El servidor no respondió.' : ((res && res.error) || 'No se pudo guardar.');
        editorError.style.display = 'block';
        return;
      }
      closeEditor();
      showToast(res.warning || 'Pregunta guardada.', Boolean(res.warning));
    });
  });

  function askDeleteQuestion(idx) {
    if (!questionsData || !questionsData.questions[idx]) return;
    if (isLocked(idx)) return showToast('Termina la pregunta en curso antes de eliminarla.', true);
    const q = questionsData.questions[idx];
    openConfirm({
      title: `¿Eliminar pregunta ${idx + 1}?`,
      message: `"${q.statement.slice(0, 90)}"`,
      buttons: [
        { label: 'Cancelar', onClick: closeConfirm },
        {
          label: 'Sí, eliminar',
          className: 'role-action-btn btn-danger',
          onClick: () => {
            socket.timeout(6000).emit('admin_question_delete', {
              adminPassword: currentAdminPassword,
              questionIndex: idx
            }, (err, res) => {
              if (err || !res || !res.ok) {
                confirmError.textContent = err ? 'Error de conexión.' : ((res && res.error) || 'No se pudo eliminar.');
                confirmError.style.display = 'block';
                return;
              }
              closeConfirm();
              showToast('Pregunta eliminada.');
            });
          }
        }
      ]
    });
  }

  btnDeleteQuestion.addEventListener('click', () => askDeleteQuestion(currentState.currentQuestionIndex));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (confirmModal.style.display === 'flex') closeConfirm();
      else if (editorModal.style.display === 'flex') closeEditor();
    }
  });

  renderAll();
});
