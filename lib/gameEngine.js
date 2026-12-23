/**
 * Core Game Engine — ¿Quién sabe más del Nigga?
 * Deterministic, stateless-friendly engine shared by Socket.IO (server.js)
 * and Vercel Serverless HTTP API (api/game.js).
 */
const crypto = require('crypto');
const validator = require('../utils/validator');

const PLAYER_COLORS = [
  '#38bdf8', '#a855f7', '#f97316', '#10b981',
  '#ec4899', '#eab308', '#06b6d4', '#ef4444',
  '#84cc16', '#6366f1', '#14b8a6', '#f43f5e'
];

const LETTERS = ['A', 'B', 'C', 'D'];
const DEFAULT_TIME_LIMIT = 25;
const MAX_QUESTIONS = 50;

function pickPlayerColor(existingPlayers) {
  const used = new Set(Object.values(existingPlayers || {}).map(p => p.color));
  const available = PLAYER_COLORS.filter(c => !used.has(c));
  if (available.length > 0) return available[0];
  const idx = Object.keys(existingPlayers || {}).length % PLAYER_COLORS.length;
  return PLAYER_COLORS[idx];
}

function defaultMeta(questionsData) {
  const firstQ = questionsData && questionsData.questions && questionsData.questions[0];
  const duration = Number(firstQ && firstQ.timeLimit) || Number(questionsData && questionsData.defaultTimeLimit) || DEFAULT_TIME_LIMIT;
  return {
    currentQuestionIndex: 0,
    questionState: 'idle', // 'idle' | 'running' | 'paused' | 'ended'
    timer: {
      duration,
      remaining: duration,
      isRunning: false,
      startTime: null,
      endTime: null
    },
    showLeaderboard: false,
    gameFinished: false,
    revision: 1
  };
}

function normalizeQuestionEntry(raw, fallbackTimeLimit) {
  if (!raw || typeof raw !== 'object') {
    return { error: 'Datos de pregunta inválidos.' };
  }

  const statement = validator.cleanMultiline(raw.statement, 400);
  if (statement.length < 3) {
    return { error: 'El enunciado es obligatorio (mínimo 3 caracteres).' };
  }

  if (!Array.isArray(raw.options) || raw.options.length < 4) {
    return { error: 'Debes completar las 4 opciones (A, B, C y D).' };
  }

  const options = raw.options.slice(0, 4).map(opt =>
    validator.cleanString(String(opt || ''), 160).replace(/^[A-D]\)\s*/i, '')
  );
  if (options.some(o => !o)) {
    return { error: 'Debes completar las 4 opciones (A, B, C y D).' };
  }

  const correctOption = validator.normalizeOption(raw.correctOption);
  if (!correctOption) {
    return { error: 'Marca cuál opción es la correcta (A, B, C o D).' };
  }

  let timeLimit = Number(raw.timeLimit);
  if (!Number.isFinite(timeLimit) || timeLimit <= 0) {
    timeLimit = Number(fallbackTimeLimit) || DEFAULT_TIME_LIMIT;
  }
  timeLimit = Math.round(Math.max(5, Math.min(120, timeLimit)));

  return {
    question: {
      statement,
      options,
      correctOption,
      timeLimit
    }
  };
}

function renumberQuestions(questionsObj) {
  questionsObj.questions.forEach((q, idx) => {
    q.number = idx + 1;
    q.title = `Pregunta ${idx + 1}`;
  });
}

function createGameEngine({ store, adminPassword }) {
  const ADMIN_PASSWORD = String(adminPassword || process.env.ADMIN_PASSWORD || 'Vlad2026');

  function isValidAdminPassword(pwd) {
    if (!pwd || typeof pwd !== 'string') return false;
    return validator.cleanString(pwd, 120) === ADMIN_PASSWORD;
  }

  function getQuestionsObj(rawAll) {
    const base = rawAll && rawAll.customQuestions ? rawAll.customQuestions : store.getDefaultQuestions();
    if (!base || !Array.isArray(base.questions)) {
      return { title: '¿Quién sabe más del Nigga?', hostName: 'Vlad Preciado', defaultTimeLimit: DEFAULT_TIME_LIMIT, questions: [] };
    }
    return base;
  }

  function ensureMeta(rawAll, questionsObj) {
    if (rawAll && rawAll.meta && typeof rawAll.meta === 'object') {
      const m = rawAll.meta;
      const maxIdx = Math.max(0, questionsObj.questions.length - 1);
      if (!validator.isValidNumber(m.currentQuestionIndex, 0, maxIdx)) {
        m.currentQuestionIndex = Math.min(Math.max(0, Number(m.currentQuestionIndex) || 0), maxIdx);
      }
      if (!['idle', 'running', 'paused', 'ended'].includes(m.questionState)) {
        m.questionState = 'idle';
      }
      if (!m.timer || typeof m.timer !== 'object') {
        const d = getQuestionTimeLimit(questionsObj, m.currentQuestionIndex);
        m.timer = { duration: d, remaining: d, isRunning: false, startTime: null, endTime: null };
      }
      m.showLeaderboard = Boolean(m.showLeaderboard);
      m.gameFinished = Boolean(m.gameFinished);
      m.revision = Number(m.revision) || 1;
      return m;
    }
    return defaultMeta(questionsObj);
  }

  function getQuestionTimeLimit(questionsObj, qIndex) {
    const q = questionsObj.questions[qIndex];
    return Number(q && q.timeLimit) || Number(questionsObj.defaultTimeLimit) || DEFAULT_TIME_LIMIT;
  }

  async function syncTimerIfExpired(meta) {
    const now = Date.now();
    if (meta.questionState === 'running' && meta.timer && meta.timer.endTime) {
      const remainingMs = meta.timer.endTime - now;
      if (remainingMs <= 0) {
        meta.questionState = 'ended';
        meta.timer.remaining = 0;
        meta.timer.isRunning = false;
        meta.revision = (meta.revision || 1) + 1;
        await store.setMeta(meta);
        return true;
      }
      meta.timer.remaining = Math.max(0, Math.ceil(remainingMs / 1000));
    }
    return false;
  }

  function buildComputedSnapshot(meta, playersMap, submissionsMap, questionsObj) {
    const now = Date.now();
    const questions = questionsObj.questions || [];
    const currentIdx = meta.currentQuestionIndex;
    const currentQ = questions[currentIdx] || null;
    const revealCurrent = meta.questionState === 'ended' || meta.gameFinished === true;

    // Live remaining calculation without mutating stored meta
    let liveRemaining = meta.timer ? Number(meta.timer.remaining) || 0 : DEFAULT_TIME_LIMIT;
    if (meta.questionState === 'running' && meta.timer && meta.timer.endTime) {
      liveRemaining = Math.max(0, Math.ceil((meta.timer.endTime - now) / 1000));
    }

    // Group submissions by questionIndex
    const byQuestion = {};
    for (const [key, sub] of Object.entries(submissionsMap || {})) {
      if (!sub || typeof sub !== 'object') continue;
      const sep = key.indexOf(':');
      const qIdx = sep >= 0 ? Number(key.slice(0, sep)) : Number(sub.questionIndex);
      if (!Number.isInteger(qIdx) || qIdx < 0) continue;
      if (!byQuestion[qIdx]) byQuestion[qIdx] = [];
      byQuestion[qIdx].push({ ...sub, questionIndex: qIdx });
    }

    // Accumulators per player
    const stats = {};
    for (const [pid, player] of Object.entries(playersMap || {})) {
      stats[pid] = {
        score: 0,
        correctCount: 0,
        answeredCount: 0,
        streak: 0
      };
    }

    const gradedCurrentSubmissions = [];
    const adminCurrentSubmissions = [];
    const optionDistribution = { A: 0, B: 0, C: 0, D: 0 };
    const answeredPlayerIds = [];
    const playedQuestionIndices = [];

    for (let qIdx = 0; qIdx < questions.length; qIdx++) {
      const q = questions[qIdx];
      const subs = byQuestion[qIdx] || [];
      if (subs.length > 0) playedQuestionIndices.push(qIdx);

      subs.sort((a, b) => {
        if ((a.elapsedMs || 0) !== (b.elapsedMs || 0)) return (a.elapsedMs || 0) - (b.elapsedMs || 0);
        if ((a.submittedAt || 0) !== (b.submittedAt || 0)) return (a.submittedAt || 0) - (b.submittedAt || 0);
        return String(a.playerId).localeCompare(String(b.playerId));
      });

      const correctKey = validator.normalizeOption(q.correctOption);
      const timeLimitMs = (Number(q.timeLimit) || Number(questionsObj.defaultTimeLimit) || DEFAULT_TIME_LIMIT) * 1000;
      const isRevealed = (qIdx !== currentIdx) || revealCurrent;
      const answeredThisQ = new Set();

      subs.forEach((sub, idx) => {
        const order = idx + 1;
        const opt = validator.normalizeOption(sub.option);
        const correct = opt !== null && opt === correctKey;
        const elapsedMs = Math.max(0, Number(sub.elapsedMs) || 0);
        const basePoints = correct ? 500 : 0;
        const speedRatio = Math.max(0, Math.min(1, 1 - elapsedMs / timeLimitMs));
        const bonusPoints = correct ? Math.round(500 * speedRatio) : 0;
        const totalPoints = basePoints + bonusPoints;

        const playerObj = playersMap[sub.playerId];
        const playerName = (playerObj && playerObj.name) || sub.playerName || 'Jugador';
        const color = (playerObj && playerObj.color) || sub.color || '#38bdf8';

        answeredThisQ.add(sub.playerId);

        if (isRevealed && stats[sub.playerId]) {
          stats[sub.playerId].answeredCount += 1;
          if (correct) {
            stats[sub.playerId].score += totalPoints;
            stats[sub.playerId].correctCount += 1;
            stats[sub.playerId].streak += 1;
          } else {
            stats[sub.playerId].streak = 0;
          }
        }

        if (qIdx === currentIdx) {
          answeredPlayerIds.push(sub.playerId);
          if (opt && optionDistribution[opt] !== undefined) {
            optionDistribution[opt] += 1;
          }

          const fullSub = {
            playerId: sub.playerId,
            playerName,
            color,
            order,
            elapsedMs,
            submittedAt: sub.submittedAt,
            option: opt,
            correct,
            basePoints,
            bonusPoints,
            totalPoints
          };
          adminCurrentSubmissions.push(fullSub);
          gradedCurrentSubmissions.push(fullSub);
        }
      });

      // Reset streak for players who did not answer a revealed/ended question
      if (isRevealed && (qIdx < currentIdx || meta.questionState === 'ended' || meta.gameFinished)) {
        const shouldBreakStreak = subs.length > 0 || (qIdx === currentIdx && revealCurrent);
        if (shouldBreakStreak) {
          for (const pid of Object.keys(stats)) {
            if (!answeredThisQ.has(pid)) {
              stats[pid].streak = 0;
            }
          }
        }
      }
    }

    // Build sorted players list (score desc, correctCount desc, joinedAt asc)
    const players = Object.values(playersMap || {}).map((p) => {
      const st = stats[p.id] || { score: 0, correctCount: 0, answeredCount: 0, streak: 0 };
      return {
        id: p.id,
        name: p.name,
        color: p.color,
        joinedAt: p.joinedAt || 0,
        score: st.score,
        correctCount: st.correctCount,
        answeredCount: st.answeredCount,
        streak: st.streak
      };
    });

    players.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
      if (a.joinedAt !== b.joinedAt) return a.joinedAt - b.joinedAt;
      return a.name.localeCompare(b.name);
    });

    // Public question payload (strip correctOption unless ended/finished)
    let publicQuestion = null;
    if (currentQ && meta.questionState !== 'idle') {
      publicQuestion = {
        id: currentQ.id,
        number: currentQ.number || currentIdx + 1,
        title: currentQ.title || `Pregunta ${currentIdx + 1}`,
        statement: currentQ.statement,
        options: currentQ.options,
        timeLimit: Number(currentQ.timeLimit) || Number(questionsObj.defaultTimeLimit) || DEFAULT_TIME_LIMIT
      };
      if (revealCurrent) {
        publicQuestion.correctOption = validator.normalizeOption(currentQ.correctOption);
      }
    }

    // Public submissions payload (strip option & scoring during running/paused)
    let publicSubmissions = [];
    if (meta.questionState === 'running' || meta.questionState === 'paused') {
      publicSubmissions = gradedCurrentSubmissions.map((s) => ({
        playerId: s.playerId,
        playerName: s.playerName,
        color: s.color,
        order: s.order,
        elapsedMs: s.elapsedMs
      }));
    } else if (revealCurrent) {
      publicSubmissions = gradedCurrentSubmissions;
    }

    const publicState = {
      title: questionsObj.title || '¿Quién sabe más del Nigga?',
      hostName: questionsObj.hostName || 'Vlad Preciado',
      totalQuestions: questions.length,
      currentQuestionIndex: currentIdx,
      questionState: meta.questionState,
      timer: {
        duration: meta.timer ? meta.timer.duration : DEFAULT_TIME_LIMIT,
        remaining: liveRemaining,
        isRunning: meta.questionState === 'running',
        startTime: meta.timer ? meta.timer.startTime : null,
        endTime: meta.timer ? meta.timer.endTime : null
      },
      serverNow: now,
      showLeaderboard: meta.showLeaderboard,
      gameFinished: meta.gameFinished,
      revision: meta.revision,
      currentQuestion: publicQuestion,
      players,
      answeredPlayerIds,
      playedQuestionIndices,
      submissions: publicSubmissions,
      optionDistribution: revealCurrent ? optionDistribution : null,
      storageMode: store.getStorageMode()
    };

    return {
      publicState,
      adminSubmissions: adminCurrentSubmissions,
      questionsData: questionsObj
    };
  }

  async function loadAndSync() {
    const rawAll = await store.readAll();
    const questionsObj = getQuestionsObj(rawAll);
    const meta = ensureMeta(rawAll, questionsObj);
    const justExpired = await syncTimerIfExpired(meta);
    return {
      meta,
      playersMap: rawAll.playersMap || {},
      submissionsMap: rawAll.submissionsMap || {},
      questionsObj,
      justExpired
    };
  }

  function countSubmissionsForQuestion(submissionsMap, qIndex) {
    const prefix = `${qIndex}:`;
    const answered = new Set();
    for (const key of Object.keys(submissionsMap || {})) {
      if (key.startsWith(prefix)) {
        answered.add(key.slice(prefix.length));
      }
    }
    return answered;
  }

  async function getPublicState() {
    const { meta, playersMap, submissionsMap, questionsObj, justExpired } = await loadAndSync();
    const { publicState } = buildComputedSnapshot(meta, playersMap, submissionsMap, questionsObj);
    publicState._justExpired = justExpired;
    return publicState;
  }

  async function getAdminSnapshot() {
    const { meta, playersMap, submissionsMap, questionsObj, justExpired } = await loadAndSync();
    const snap = buildComputedSnapshot(meta, playersMap, submissionsMap, questionsObj);
    snap.publicState._justExpired = justExpired;
    return snap;
  }

  function stripInternalFlag(state) {
    const out = { ...state };
    delete out._justExpired;
    return out;
  }

  async function adminLogin(password, clientIp = 'local') {
    if (!validator.checkRateLimit(`admin_${clientIp}`, 8, 15000)) {
      return { ok: false, error: 'Demasiados intentos. Espera 15 segundos.' };
    }
    if (!isValidAdminPassword(password)) {
      return { ok: false, error: 'Contraseña de moderador incorrecta.' };
    }
    const snap = await getAdminSnapshot();
    return {
      ok: true,
      state: stripInternalFlag(snap.publicState),
      questionsData: snap.questionsData,
      adminSubmissions: snap.adminSubmissions
    };
  }

  async function playerJoin(payload = {}, clientIp = 'local') {
    if (!validator.checkRateLimit(`join_${clientIp}`, 15, 15000)) {
      return { ok: false, error: 'Demasiados intentos. Espera unos segundos.' };
    }

    const { meta, playersMap, submissionsMap, questionsObj } = await loadAndSync();
    const check = validator.validateNickname(payload.nickname);
    if (!check.ok) {
      return { ok: false, error: check.error };
    }
    const nickname = check.nickname;
    const requestedId = validator.isValidPlayerId(payload.playerId) ? payload.playerId.trim() : null;
    const lowerNick = nickname.toLowerCase();

    // Check existing player reconnect by playerId
    if (requestedId && playersMap[requestedId]) {
      const collision = Object.values(playersMap).find(
        p => p.id !== requestedId && p.name.toLowerCase() === lowerNick
      );
      if (collision) {
        return { ok: false, error: 'Ese nombre ya está en uso. Elige otro.' };
      }
      const existing = playersMap[requestedId];
      const updated = {
        ...existing,
        name: nickname
      };
      playersMap[requestedId] = updated;
      await store.setPlayer(requestedId, updated);
      meta.revision += 1;
      await store.setMeta(meta);
      const snap = buildComputedSnapshot(meta, playersMap, submissionsMap, questionsObj);
      return {
        ok: true,
        player: updated,
        reconnected: true,
        state: snap.publicState
      };
    }

    // New player: ensure nickname isn't already taken (case-insensitive)
    const duplicate = Object.values(playersMap).find(p => p.name.toLowerCase() === lowerNick);
    if (duplicate) {
      return { ok: false, error: 'Ese nombre ya está en uso. Elige otro.' };
    }

    const playerId = `p_${crypto.randomBytes(6).toString('hex')}`;
    const newPlayer = {
      id: playerId,
      name: nickname,
      color: pickPlayerColor(playersMap),
      joinedAt: Date.now()
    };

    playersMap[playerId] = newPlayer;
    await store.setPlayer(playerId, newPlayer);
    meta.revision += 1;
    await store.setMeta(meta);

    const snap = buildComputedSnapshot(meta, playersMap, submissionsMap, questionsObj);
    return {
      ok: true,
      player: newPlayer,
      reconnected: false,
      state: snap.publicState
    };
  }

  async function playerLeave(payload = {}) {
    const playerId = validator.isValidPlayerId(payload.playerId) ? payload.playerId.trim() : null;
    if (!playerId) return { ok: false, error: 'ID inválido.' };

    const { meta, playersMap, submissionsMap, questionsObj } = await loadAndSync();
    if (!playersMap[playerId]) {
      const snap = buildComputedSnapshot(meta, playersMap, submissionsMap, questionsObj);
      return { ok: true, state: snap.publicState };
    }

    delete playersMap[playerId];
    await store.deletePlayer(playerId);

    // If all remaining players answered the running question, close it automatically
    let autoEnded = false;
    if (meta.questionState === 'running') {
      const remainingIds = Object.keys(playersMap);
      const answered = countSubmissionsForQuestion(submissionsMap, meta.currentQuestionIndex);
      if (remainingIds.length > 0 && remainingIds.every(id => answered.has(id))) {
        meta.questionState = 'ended';
        meta.timer.isRunning = false;
        meta.timer.remaining = Math.max(0, Math.ceil(((meta.timer.endTime || Date.now()) - Date.now()) / 1000));
        autoEnded = true;
      }
    }

    meta.revision += 1;
    await store.setMeta(meta);
    const snap = buildComputedSnapshot(meta, playersMap, submissionsMap, questionsObj);
    return { ok: true, autoEnded, state: snap.publicState, adminSubmissions: snap.adminSubmissions };
  }

  async function submitAnswer(payload = {}) {
    const playerId = validator.isValidPlayerId(payload.playerId) ? payload.playerId.trim() : null;
    const option = validator.normalizeOption(payload.option);
    if (!playerId) return { ok: false, error: 'Primero ingresa con tu nombre.' };
    if (!option) return { ok: false, error: 'Selecciona una opción válida (A, B, C o D).' };

    const { meta, playersMap, questionsObj } = await loadAndSync();
    if (meta.questionState !== 'running') {
      return { ok: false, error: 'La pregunta no está activa en este momento.' };
    }
    if (meta.timer && meta.timer.endTime && Date.now() >= meta.timer.endTime) {
      return { ok: false, error: 'Se acabó el tiempo para responder.' };
    }
    const player = playersMap[playerId];
    if (!player) {
      return { ok: false, error: 'No estás registrado en la sala. Vuelve a ingresar tu nombre.' };
    }

    const qIndex = meta.currentQuestionIndex;
    const now = Date.now();
    const elapsedMs = Math.max(0, now - (meta.timer.startTime || now));
    const subKey = `${qIndex}:${playerId}`;
    const subRecord = {
      questionIndex: qIndex,
      playerId,
      playerName: player.name,
      color: player.color,
      option,
      submittedAt: now,
      elapsedMs
    };

    const inserted = await store.setSubmissionIfAbsent(subKey, subRecord);
    if (!inserted) {
      return { ok: false, error: 'Ya enviaste tu respuesta para esta pregunta.' };
    }

    // Re-read fresh snapshot for accurate order & auto-close check
    const fresh = await store.readAll();
    const freshPlayers = fresh.playersMap || {};
    const freshSubs = fresh.submissionsMap || {};
    const activePlayerIds = Object.keys(freshPlayers);
    const answered = countSubmissionsForQuestion(freshSubs, qIndex);

    let autoEnded = false;
    if (activePlayerIds.length > 0 && activePlayerIds.every(id => answered.has(id))) {
      meta.questionState = 'ended';
      meta.timer.isRunning = false;
      meta.timer.remaining = Math.max(0, Math.ceil(((meta.timer.endTime || Date.now()) - Date.now()) / 1000));
      autoEnded = true;
    }

    meta.revision += 1;
    await store.setMeta(meta);

    const snap = buildComputedSnapshot(meta, freshPlayers, freshSubs, getQuestionsObj(fresh));
    const mySub = snap.adminSubmissions.find(s => s.playerId === playerId);

    return {
      ok: true,
      order: mySub ? mySub.order : answered.size,
      elapsedMs: mySub ? mySub.elapsedMs : elapsedMs,
      option,
      autoEnded,
      state: snap.publicState,
      adminSubmissions: snap.adminSubmissions
    };
  }

  async function adminSelectQuestion(password, questionIndex) {
    if (!isValidAdminPassword(password)) return { ok: false, error: 'No autorizado.' };
    const { meta, playersMap, submissionsMap, questionsObj } = await loadAndSync();
    const idx = Number(questionIndex);
    if (!validator.isValidNumber(idx, 0, questionsObj.questions.length - 1)) {
      return { ok: false, error: 'Índice de pregunta inválido.' };
    }

    const duration = getQuestionTimeLimit(questionsObj, idx);
    meta.currentQuestionIndex = idx;
    meta.questionState = 'idle';
    meta.showLeaderboard = false;
    meta.gameFinished = false;
    meta.timer = {
      duration,
      remaining: duration,
      isRunning: false,
      startTime: null,
      endTime: null
    };
    meta.revision += 1;
    await store.setMeta(meta);

    const snap = buildComputedSnapshot(meta, playersMap, submissionsMap, questionsObj);
    return {
      ok: true,
      state: snap.publicState,
      questionsData: snap.questionsData,
      adminSubmissions: snap.adminSubmissions
    };
  }

  async function adminStartQuestion(password, optionalQuestionIndex) {
    if (!isValidAdminPassword(password)) return { ok: false, error: 'No autorizado.' };
    const { meta, playersMap, submissionsMap, questionsObj } = await loadAndSync();
    if (!questionsObj.questions.length) {
      return { ok: false, error: 'No hay preguntas cargadas.' };
    }

    let idx = meta.currentQuestionIndex;
    if (optionalQuestionIndex !== undefined && optionalQuestionIndex !== null) {
      const parsed = Number(optionalQuestionIndex);
      if (!validator.isValidNumber(parsed, 0, questionsObj.questions.length - 1)) {
        return { ok: false, error: 'Índice de pregunta inválido.' };
      }
      idx = parsed;
    }

    // Clear previous submissions for this question when launching/re-launching
    const shouldClear = !(idx === meta.currentQuestionIndex && meta.questionState === 'paused');
    if (shouldClear) {
      await store.deleteSubmissionsForQuestion(idx);
      const prefix = `${idx}:`;
      for (const k of Object.keys(submissionsMap)) {
        if (k.startsWith(prefix)) delete submissionsMap[k];
      }
    }

    const now = Date.now();
    const duration = getQuestionTimeLimit(questionsObj, idx);
    const remaining = shouldClear ? duration : Math.max(1, meta.timer.remaining || duration);

    meta.currentQuestionIndex = idx;
    meta.questionState = 'running';
    meta.showLeaderboard = false;
    meta.gameFinished = false;
    meta.timer = {
      duration,
      remaining,
      isRunning: true,
      startTime: shouldClear ? now : (now - (duration - remaining) * 1000),
      endTime: now + remaining * 1000
    };
    meta.revision += 1;
    await store.setMeta(meta);

    const snap = buildComputedSnapshot(meta, playersMap, submissionsMap, questionsObj);
    return {
      ok: true,
      state: snap.publicState,
      questionsData: snap.questionsData,
      adminSubmissions: snap.adminSubmissions
    };
  }

  async function adminPauseResume(password) {
    if (!isValidAdminPassword(password)) return { ok: false, error: 'No autorizado.' };
    const { meta, playersMap, submissionsMap, questionsObj } = await loadAndSync();
    const now = Date.now();

    if (meta.questionState === 'running') {
      const remaining = meta.timer.endTime
        ? Math.max(1, Math.ceil((meta.timer.endTime - now) / 1000))
        : (meta.timer.remaining || 1);
      meta.questionState = 'paused';
      meta.timer.isRunning = false;
      meta.timer.remaining = remaining;
      meta.timer.endTime = null;
    } else if (meta.questionState === 'paused') {
      const remaining = Math.max(1, meta.timer.remaining || 1);
      meta.questionState = 'running';
      meta.timer.isRunning = true;
      meta.timer.startTime = now - Math.max(0, (meta.timer.duration - remaining)) * 1000;
      meta.timer.endTime = now + remaining * 1000;
    } else {
      return { ok: false, error: 'La pregunta no está corriendo ni en pausa.' };
    }

    meta.revision += 1;
    await store.setMeta(meta);

    const snap = buildComputedSnapshot(meta, playersMap, submissionsMap, questionsObj);
    return {
      ok: true,
      state: snap.publicState,
      questionsData: snap.questionsData,
      adminSubmissions: snap.adminSubmissions
    };
  }

  async function adminStopQuestion(password) {
    if (!isValidAdminPassword(password)) return { ok: false, error: 'No autorizado.' };
    const { meta, playersMap, submissionsMap, questionsObj } = await loadAndSync();
    const now = Date.now();

    if (meta.questionState === 'running' && meta.timer.endTime) {
      meta.timer.remaining = Math.max(0, Math.ceil((meta.timer.endTime - now) / 1000));
    }
    meta.questionState = 'ended';
    meta.timer.isRunning = false;
    meta.timer.endTime = null;
    meta.revision += 1;
    await store.setMeta(meta);

    const snap = buildComputedSnapshot(meta, playersMap, submissionsMap, questionsObj);
    return {
      ok: true,
      state: snap.publicState,
      questionsData: snap.questionsData,
      adminSubmissions: snap.adminSubmissions
    };
  }

  async function adminNextQuestion(password, options = {}) {
    if (!isValidAdminPassword(password)) return { ok: false, error: 'No autorizado.' };
    const autoStart = options.autoStart !== false;
    const { meta, playersMap, submissionsMap, questionsObj } = await loadAndSync();

    if (meta.currentQuestionIndex >= questionsObj.questions.length - 1) {
      return { ok: false, isLast: true, error: 'Ya estás en la última pregunta.' };
    }

    const nextIdx = meta.currentQuestionIndex + 1;
    if (autoStart) {
      return adminStartQuestion(password, nextIdx);
    }
    return adminSelectQuestion(password, nextIdx);
  }

  async function adminToggleLeaderboard(password, showLeaderboard) {
    if (!isValidAdminPassword(password)) return { ok: false, error: 'No autorizado.' };
    const { meta, playersMap, submissionsMap, questionsObj } = await loadAndSync();

    const nextVal = showLeaderboard !== undefined ? Boolean(showLeaderboard) : !meta.showLeaderboard;
    meta.showLeaderboard = nextVal;
    if (!nextVal) {
      meta.gameFinished = false;
    }
    meta.revision += 1;
    await store.setMeta(meta);

    const snap = buildComputedSnapshot(meta, playersMap, submissionsMap, questionsObj);
    return {
      ok: true,
      state: snap.publicState,
      questionsData: snap.questionsData,
      adminSubmissions: snap.adminSubmissions
    };
  }

  async function adminFinishGame(password) {
    if (!isValidAdminPassword(password)) return { ok: false, error: 'No autorizado.' };
    const { meta, playersMap, submissionsMap, questionsObj } = await loadAndSync();

    meta.questionState = 'ended';
    meta.timer.isRunning = false;
    meta.timer.endTime = null;
    meta.gameFinished = true;
    meta.showLeaderboard = true;
    meta.revision += 1;
    await store.setMeta(meta);

    const snap = buildComputedSnapshot(meta, playersMap, submissionsMap, questionsObj);
    return {
      ok: true,
      state: snap.publicState,
      questionsData: snap.questionsData,
      adminSubmissions: snap.adminSubmissions
    };
  }

  async function adminKickPlayer(password, playerId) {
    if (!isValidAdminPassword(password)) return { ok: false, error: 'No autorizado.' };
    if (!validator.isValidPlayerId(playerId)) return { ok: false, error: 'ID de jugador inválido.' };

    const { meta, playersMap, submissionsMap, questionsObj } = await loadAndSync();
    if (!playersMap[playerId]) {
      return { ok: false, error: 'El jugador ya no está en la sala.' };
    }

    const kickedName = playersMap[playerId].name;
    delete playersMap[playerId];
    await store.deletePlayer(playerId);

    let autoEnded = false;
    if (meta.questionState === 'running') {
      const remainingIds = Object.keys(playersMap);
      const answered = countSubmissionsForQuestion(submissionsMap, meta.currentQuestionIndex);
      if (remainingIds.length > 0 && remainingIds.every(id => answered.has(id))) {
        meta.questionState = 'ended';
        meta.timer.isRunning = false;
        meta.timer.remaining = Math.max(0, Math.ceil(((meta.timer.endTime || Date.now()) - Date.now()) / 1000));
        autoEnded = true;
      }
    }

    meta.revision += 1;
    await store.setMeta(meta);

    const snap = buildComputedSnapshot(meta, playersMap, submissionsMap, questionsObj);
    return {
      ok: true,
      kickedPlayerId: playerId,
      kickedName,
      autoEnded,
      state: snap.publicState,
      questionsData: snap.questionsData,
      adminSubmissions: snap.adminSubmissions
    };
  }

  async function adminResetGame(password, options = {}) {
    if (!isValidAdminPassword(password)) return { ok: false, error: 'No autorizado.' };
    const keepPlayers = Boolean(options.keepPlayers);
    const { meta, playersMap, questionsObj } = await loadAndSync();

    await store.clearSubmissions();
    let nextPlayers = playersMap;
    if (!keepPlayers) {
      await store.clearPlayers();
      nextPlayers = {};
    }

    const duration = getQuestionTimeLimit(questionsObj, 0);
    const nextMeta = {
      currentQuestionIndex: 0,
      questionState: 'idle',
      timer: {
        duration,
        remaining: duration,
        isRunning: false,
        startTime: null,
        endTime: null
      },
      showLeaderboard: false,
      gameFinished: false,
      revision: (meta.revision || 1) + 1
    };
    await store.setMeta(nextMeta);

    const snap = buildComputedSnapshot(nextMeta, nextPlayers, {}, questionsObj);
    return {
      ok: true,
      keepPlayers,
      state: snap.publicState,
      questionsData: snap.questionsData,
      adminSubmissions: snap.adminSubmissions
    };
  }

  async function adminSaveQuestion(password, { questionIndex, question } = {}) {
    if (!isValidAdminPassword(password)) return { ok: false, error: 'No autorizado.' };
    const { meta, playersMap, submissionsMap, questionsObj } = await loadAndSync();

    const isNew = questionIndex === null || questionIndex === undefined;
    const idx = Number(questionIndex);
    if (!isNew && !validator.isValidNumber(idx, 0, questionsObj.questions.length - 1)) {
      return { ok: false, error: 'La pregunta ya no existe.' };
    }
    if (!isNew && idx === meta.currentQuestionIndex && (meta.questionState === 'running' || meta.questionState === 'paused')) {
      return { ok: false, error: 'No puedes editar la pregunta mientras está en curso. Termínala primero.' };
    }
    if (isNew && questionsObj.questions.length >= MAX_QUESTIONS) {
      return { ok: false, error: `Límite máximo alcanzado (${MAX_QUESTIONS} preguntas).` };
    }

    const normalized = normalizeQuestionEntry(question, questionsObj.defaultTimeLimit);
    if (normalized.error) {
      return { ok: false, error: normalized.error };
    }

    let savedIdx;
    if (isNew) {
      normalized.question.id = `q-${Date.now().toString(36)}`;
      questionsObj.questions.push(normalized.question);
      savedIdx = questionsObj.questions.length - 1;
    } else {
      savedIdx = idx;
      normalized.question.id = questionsObj.questions[idx].id || `q-${Date.now().toString(36)}`;
      questionsObj.questions[idx] = normalized.question;
    }

    renumberQuestions(questionsObj);
    const persistRes = await store.saveQuestionsBank(questionsObj);

    if (meta.currentQuestionIndex === savedIdx && meta.questionState === 'idle') {
      meta.timer.duration = questionsObj.questions[savedIdx].timeLimit;
      meta.timer.remaining = meta.timer.duration;
    }
    meta.revision += 1;
    await store.setMeta(meta);

    const snap = buildComputedSnapshot(meta, playersMap, submissionsMap, questionsObj);
    return {
      ok: true,
      questionIndex: savedIdx,
      saved: persistRes.saved,
      warning: persistRes.warning || null,
      state: snap.publicState,
      questionsData: snap.questionsData,
      adminSubmissions: snap.adminSubmissions
    };
  }

  async function adminDeleteQuestion(password, questionIndex) {
    if (!isValidAdminPassword(password)) return { ok: false, error: 'No autorizado.' };
    const { meta, playersMap, submissionsMap, questionsObj } = await loadAndSync();
    const idx = Number(questionIndex);

    if (!validator.isValidNumber(idx, 0, questionsObj.questions.length - 1)) {
      return { ok: false, error: 'La pregunta ya no existe.' };
    }
    if (questionsObj.questions.length <= 1) {
      return { ok: false, error: 'Debe quedar al menos una pregunta.' };
    }
    if (idx === meta.currentQuestionIndex && (meta.questionState === 'running' || meta.questionState === 'paused')) {
      return { ok: false, error: 'No puedes eliminar la pregunta mientras está en curso. Termínala primero.' };
    }

    questionsObj.questions.splice(idx, 1);
    renumberQuestions(questionsObj);

    // Shift submission keys so history stays aligned with questions
    const reindexedSubs = {};
    for (const [key, sub] of Object.entries(submissionsMap)) {
      const sep = key.indexOf(':');
      if (sep < 0) continue;
      const qIdx = Number(key.slice(0, sep));
      const pid = key.slice(sep + 1);
      if (qIdx === idx) continue;
      const nextQIdx = qIdx > idx ? qIdx - 1 : qIdx;
      reindexedSubs[`${nextQIdx}:${pid}`] = { ...sub, questionIndex: nextQIdx };
    }

    await store.replaceAllSubmissions(reindexedSubs);
    const persistRes = await store.saveQuestionsBank(questionsObj);

    if (meta.currentQuestionIndex === idx) {
      meta.currentQuestionIndex = Math.min(idx, questionsObj.questions.length - 1);
      meta.questionState = 'idle';
      meta.timer.duration = getQuestionTimeLimit(questionsObj, meta.currentQuestionIndex);
      meta.timer.remaining = meta.timer.duration;
      meta.timer.isRunning = false;
      meta.timer.startTime = null;
      meta.timer.endTime = null;
    } else if (meta.currentQuestionIndex > idx) {
      meta.currentQuestionIndex -= 1;
    }

    meta.revision += 1;
    await store.setMeta(meta);

    const snap = buildComputedSnapshot(meta, playersMap, reindexedSubs, questionsObj);
    return {
      ok: true,
      saved: persistRes.saved,
      warning: persistRes.warning || null,
      state: snap.publicState,
      questionsData: snap.questionsData,
      adminSubmissions: snap.adminSubmissions
    };
  }

  return {
    LETTERS,
    DEFAULT_TIME_LIMIT,
    isValidAdminPassword,
    getPublicState,
    getAdminSnapshot,
    adminLogin,
    playerJoin,
    playerLeave,
    submitAnswer,
    adminSelectQuestion,
    adminStartQuestion,
    adminPauseResume,
    adminStopQuestion,
    adminNextQuestion,
    adminToggleLeaderboard,
    adminFinishGame,
    adminKickPlayer,
    adminResetGame,
    adminSaveQuestion,
    adminDeleteQuestion
  };
}

module.exports = {
  createGameEngine,
  PLAYER_COLORS,
  LETTERS,
  DEFAULT_TIME_LIMIT
};
