// End-to-End Test Suite — ¿Quién sabe más del Nigga?
// Tests BOTH Socket.IO real-time server mode AND Vercel Serverless HTTP (/api/game) mode.
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const fs = require('fs');
const os = require('os');
const assert = require('assert');
const { io } = require('socket.io-client');

const PORT = Number(process.env.TEST_PORT) || 3999;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const ADMIN_PW = 'testpw';

let serverProc = null;
const sockets = [];
const QUESTIONS_TMP = path.join(os.tmpdir(), `qsmdn-questions-test-${process.pid}.json`);
fs.copyFileSync(path.join(__dirname, 'data', 'questions.json'), QUESTIONS_TMP);
const readBankFile = () => JSON.parse(fs.readFileSync(QUESTIONS_TMP, 'utf8'));

const wait = (ms) => new Promise(r => setTimeout(r, ms));
const ok = (msg) => console.log(`✓ ${msg}`);

function startServer() {
  return new Promise((resolve, reject) => {
    serverProc = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
      env: {
        ...process.env,
        PORT: String(PORT),
        ADMIN_PASSWORD: ADMIN_PW,
        NODE_ENV: 'test',
        QUESTIONS_FILE: QUESTIONS_TMP,
        UPSTASH_REDIS_REST_URL: '',
        UPSTASH_REDIS_REST_TOKEN: '',
        KV_REST_API_URL: '',
        KV_REST_API_TOKEN: ''
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let stderr = '';
    serverProc.stderr.on('data', d => { stderr += d; });
    serverProc.on('exit', code => {
      if (code) reject(new Error(`Server exited with code ${code}: ${stderr}`));
    });

    const deadline = Date.now() + 10000;
    const ping = () => {
      http.get(`${BASE_URL}/api/config`, res => { res.resume(); resolve(); })
        .on('error', () => (Date.now() > deadline ? reject(new Error('Server did not start in time')) : setTimeout(ping, 120)));
    };
    ping();
  });
}

function connect() {
  const s = io(BASE_URL, { transports: ['websocket'], forceNew: true });
  s.lastState = null;
  s.bank = null;
  s.adminSubs = null;
  s.on('state_update', st => { s.lastState = st; });
  s.on('questions_data', d => { s.bank = d; });
  s.on('admin_submissions', list => { s.adminSubs = list; });
  sockets.push(s);
  return new Promise((resolve, reject) => {
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });
}

function once(socket, event, timeout = 3000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Timeout waiting for "${event}"`)), timeout);
    socket.once(event, data => { clearTimeout(t); resolve(data); });
  });
}

async function waitState(observer, predicate, label, timeout = 3000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (observer.lastState && predicate(observer.lastState)) return observer.lastState;
    await wait(25);
  }
  throw new Error(`State condition not reached: ${label}`);
}

function httpGet(urlPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.get(`${BASE_URL}${urlPath}`, { headers }, (res) => {
      let raw = '';
      res.on('data', c => { raw += c; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: raw }));
    });
    req.on('error', reject);
  });
}

function httpPostJson(urlPath, data, headers = {}) {
  const payload = JSON.stringify(data);
  return new Promise((resolve, reject) => {
    const req = http.request(`${BASE_URL}${urlPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        ...headers
      }
    }, (res) => {
      let raw = '';
      res.on('data', c => { raw += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(raw); } catch (e) {}
        resolve({ status: res.statusCode, headers: res.headers, body: raw, json });
      });
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

async function run() {
  console.log('=== PRUEBAS END-TO-END: ¿Quién sabe más del Nigga? ===');
  await startServer();
  ok(`Servidor de prueba activo en ${BASE_URL}`);

  // 0. Static routes & config
  for (const route of ['/', '/play', '/display', '/admin', '/api/config']) {
    const r = await httpGet(route);
    assert.strictEqual(r.status, 200, `${route} debe responder 200`);
  }
  ok('Rutas HTTP /, /play, /display, /admin y /api/config responden 200');

  // Verify 20 continuous questions in bank
  const initialBank = readBankFile();
  assert.strictEqual(initialBank.questions.length, 20, 'El banco debe tener exactamente 20 preguntas');
  initialBank.questions.forEach((q, i) => {
    assert.strictEqual(q.number, i + 1);
    assert.strictEqual(q.options.length, 4);
    assert.ok(['A', 'B', 'C', 'D'].includes(q.correctOption));
  });
  ok('Banco de 20 preguntas continuas verificado (4 opciones + correcta A–D)');

  // --- PART A: Socket.IO Mode ---
  const observer = await connect();
  const admin = await connect();
  const p1 = await connect();
  const p2 = await connect();

  await waitState(observer, s => s.totalQuestions === 20, 'estado inicial 20 preguntas');
  assert.strictEqual(observer.lastState.currentQuestion, null);

  // Admin auth
  admin.emit('admin_login', { password: 'wrong' });
  await once(admin, 'admin_login_error');
  admin.emit('admin_login', { password: ADMIN_PW });
  await once(admin, 'admin_login_success');
  await wait(() => admin.bank).catch(() => {});
  const deadlineBank = Date.now() + 2000;
  while (!admin.bank && Date.now() < deadlineBank) await wait(20);
  assert.strictEqual(admin.bank.questions.length, 20);
  ok('Socket.IO admin_login rechaza clave inválida y entrega 20 preguntas al moderador');

  // Player nickname validation (empty, 17 chars, 16 chars, duplicate, reconnect)
  p1.emit('player_join', { nickname: '   ' });
  await once(p1, 'player_join_error');

  p1.emit('player_join', { nickname: '12345678901234567' }); // 17 chars
  const err17 = await once(p1, 'player_join_error');
  assert.ok(/16/.test(err17.error));

  p1.emit('player_join', { nickname: '1234567890123456' }); // exact 16 chars
  const j1 = await once(p1, 'player_join_success');
  assert.strictEqual(j1.player.name, '1234567890123456');
  const p1Id = j1.player.id;

  // Duplicate case-insensitive rejected
  p2.emit('player_join', { nickname: '1234567890123456' });
  await once(p2, 'player_join_error');

  // Valid second player
  p2.emit('player_join', { nickname: 'VladFan' });
  const j2 = await once(p2, 'player_join_success');
  const p2Id = j2.player.id;

  // Reconnect with same playerId keeps count = 2
  p1.emit('player_join', { nickname: '1234567890123456', playerId: p1Id });
  const reconn = await once(p1, 'player_join_success');
  assert.strictEqual(reconn.reconnected, true);
  assert.strictEqual(reconn.player.id, p1Id);
  await waitState(observer, s => s.players.length === 2, '2 jugadores conectados');
  ok('Validación de apodo: vacío y 17 chars rechazados, 16 chars aceptado, duplicado rechazado y reconexión OK');

  // Launch Q1 (correctOption: 'A')
  admin.emit('admin_start_question', { adminPassword: ADMIN_PW });
  const running = await waitState(observer, s => s.questionState === 'running', 'pregunta 1 en curso');
  assert.strictEqual(running.currentQuestion.correctOption, undefined, 'correctOption oculta mientras corre');
  assert.strictEqual(running.currentQuestion.options.length, 4);

  // Submit answers: p1 correct ('A'), p2 wrong ('B') -> must auto-end!
  p1.emit('submit_answer', { playerId: p1Id, option: 'A' });
  const sub1 = await once(p1, 'submission_confirmed');
  assert.strictEqual(sub1.order, 1);

  // Verify no spoiler after p1 answered before p2 answers
  const mid = await waitState(observer, s => s.submissions.length === 1, '1 respuesta recibida');
  assert.strictEqual(mid.submissions[0].option, undefined, 'opción oculta al público mientras corre');
  assert.strictEqual(mid.submissions[0].correct, undefined, 'acierto oculto al público mientras corre');

  // Duplicate answer rejected
  p1.emit('submit_answer', { playerId: p1Id, option: 'B' });
  await once(p1, 'submission_error');

  p2.emit('submit_answer', { playerId: p2Id, option: 'B' });
  const sub2 = await once(p2, 'submission_confirmed');
  assert.strictEqual(sub2.autoEnded, true);

  const ended = await waitState(observer, s => s.questionState === 'ended', 'cierre automático al responder todos');
  assert.strictEqual(ended.currentQuestion.correctOption, 'A', 'clave A revelada al terminar');
  assert.deepStrictEqual(ended.optionDistribution, { A: 1, B: 1, C: 0, D: 0 });
  const p1End = ended.players.find(p => p.id === p1Id);
  const p2End = ended.players.find(p => p.id === p2Id);
  assert.ok(p1End.score >= 500 && p1End.score <= 1000, `score p1=${p1End.score} en [500,1000]`);
  assert.strictEqual(p2End.score, 0);
  assert.strictEqual(p1End.correctCount, 1);
  assert.strictEqual(p1End.streak, 1);
  ok('Anti-spoiler, cierre automático, distribución de votos y puntaje por velocidad (500–1000) verificados');

  // Advance continuously & jump to Q20 -> Final Podium
  admin.emit('admin_next_question', { adminPassword: ADMIN_PW, autoStart: true });
  await waitState(observer, s => s.currentQuestionIndex === 1 && s.questionState === 'running', 'Q2 lanzada');
  admin.emit('admin_stop_timer', { adminPassword: ADMIN_PW });
  await waitState(observer, s => s.questionState === 'ended', 'Q2 detenida');

  admin.emit('admin_select_question', { adminPassword: ADMIN_PW, questionIndex: 19 });
  await waitState(observer, s => s.currentQuestionIndex === 19, 'Q20 seleccionada');
  admin.emit('admin_finish_game', { adminPassword: ADMIN_PW });
  const finished = await waitState(observer, s => s.gameFinished === true && s.showLeaderboard === true, 'podio final activo');
  assert.strictEqual(finished.players[0].id, p1Id);
  ok('Flujo continuo Q1 -> Q2 -> Q20 -> Podio Final OK');

  // Kick player & Soft/Hard Reset
  admin.emit('admin_kick_player', { adminPassword: ADMIN_PW, playerId: p2Id });
  await waitState(observer, s => s.players.length === 1, 'jugador expulsado');
  admin.emit('admin_reset_game', { adminPassword: ADMIN_PW, keepPlayers: true });
  const softReset = await waitState(observer, s => s.questionState === 'idle' && !s.gameFinished, 'reinicio suave');
  assert.strictEqual(softReset.players.length, 1);
  assert.strictEqual(softReset.players[0].score, 0);

  admin.emit('admin_reset_game', { adminPassword: ADMIN_PW, keepPlayers: false });
  const hardReset = await waitState(observer, s => s.players.length === 0, 'reinicio completo');
  assert.strictEqual(hardReset.currentQuestionIndex, 0);
  ok('Expulsión de jugador, reinicio de puntajes y reinicio completo OK');

  // Question CRUD
  const createRes = await admin.timeout(3000).emitWithAck('admin_question_save', {
    adminPassword: ADMIN_PW,
    questionIndex: null,
    question: {
      statement: '¿Pregunta extra de prueba?',
      options: ['Uno', 'Dos', 'Tres', 'Cuatro'],
      correctOption: 'C',
      timeLimit: 20
    }
  });
  assert.strictEqual(createRes.ok, true);
  assert.strictEqual(readBankFile().questions.length, 21);

  const editRes = await admin.timeout(3000).emitWithAck('admin_question_save', {
    adminPassword: ADMIN_PW,
    questionIndex: 20,
    question: {
      statement: '¿Pregunta extra editada?',
      options: ['Uno', 'Dos', 'Tres', 'Cuatro'],
      correctOption: 'D',
      timeLimit: 30
    }
  });
  assert.strictEqual(editRes.ok, true);
  assert.strictEqual(readBankFile().questions[20].correctOption, 'D');

  // Locked edit while running rejected
  admin.emit('admin_start_question', { adminPassword: ADMIN_PW, questionIndex: 20 });
  await waitState(observer, s => s.currentQuestionIndex === 20 && s.questionState === 'running', 'Q21 en curso');
  const lockedEdit = await admin.timeout(3000).emitWithAck('admin_question_save', {
    adminPassword: ADMIN_PW,
    questionIndex: 20,
    question: { statement: 'Bloqueado', options: ['1', '2', '3', '4'], correctOption: 'A' }
  });
  assert.strictEqual(lockedEdit.ok, false);
  admin.emit('admin_stop_timer', { adminPassword: ADMIN_PW });
  await waitState(observer, s => s.questionState === 'ended', 'Q21 detenida');

  const delRes = await admin.timeout(3000).emitWithAck('admin_question_delete', {
    adminPassword: ADMIN_PW,
    questionIndex: 20
  });
  assert.strictEqual(delRes.ok, true);
  assert.strictEqual(readBankFile().questions.length, 20);
  ok('CRUD de preguntas (crear, editar, bloquear en curso y eliminar) OK');

  // --- PART B: Vercel Serverless HTTP Mode (/api/game) ---
  const stRes = await httpGet('/api/game?action=state');
  assert.strictEqual(stRes.status, 200);
  assert.ok(/no-store/i.test(stRes.headers['cache-control'] || ''), 'Cache-Control no-store requerido en /api/game');

  await httpPostJson('/api/game', { event: 'admin_reset_game', payload: { adminPassword: ADMIN_PW, keepPlayers: false } });

  const badNick = await httpPostJson('/api/game', { event: 'player_join', payload: { nickname: 'ABCDEFGHIJKLMNOPQ' } });
  assert.strictEqual(badNick.json.ok, false);

  const okNick1 = await httpPostJson('/api/game', { event: 'player_join', payload: { nickname: 'ABCDEFGHIJKLMNOP' } }); // 16 chars
  assert.strictEqual(okNick1.json.ok, true);
  const okNick2 = await httpPostJson('/api/game', { event: 'player_join', payload: { nickname: 'Invitado2' } });
  assert.strictEqual(okNick2.json.ok, true);

  const unauthStart = await httpPostJson('/api/game', { event: 'admin_start_question', payload: { adminPassword: 'bad' } });
  assert.strictEqual(unauthStart.status, 401);

  const startHttp = await httpPostJson('/api/game', { event: 'admin_start_question', payload: { adminPassword: ADMIN_PW, questionIndex: 0 } });
  assert.strictEqual(startHttp.json.ok, true);
  assert.strictEqual(startHttp.json.state.currentQuestion.correctOption, undefined);

  const ans1 = await httpPostJson('/api/game', { event: 'submit_answer', payload: { playerId: okNick1.json.player.id, option: 'A' } });
  assert.strictEqual(ans1.json.ok, true);
  assert.strictEqual(ans1.json.adminSubmissions, undefined, 'no filtrar adminSubmissions en respuesta pública');

  const ans2 = await httpPostJson('/api/game', { event: 'submit_answer', payload: { playerId: okNick2.json.player.id, option: 'C' } });
  assert.strictEqual(ans2.json.ok, true);
  assert.strictEqual(ans2.json.autoEnded, true);
  assert.strictEqual(ans2.json.state.questionState, 'ended');
  assert.strictEqual(ans2.json.state.currentQuestion.correctOption, 'A');
  assert.deepStrictEqual(ans2.json.state.optionDistribution, { A: 1, B: 0, C: 1, D: 0 });

  const finishHttp = await httpPostJson('/api/game', { event: 'admin_finish_game', payload: { adminPassword: ADMIN_PW } });
  assert.strictEqual(finishHttp.json.state.gameFinished, true);

  const resetHttp = await httpPostJson('/api/game', { event: 'admin_reset_game', payload: { adminPassword: ADMIN_PW, keepPlayers: false } });
  assert.strictEqual(resetHttp.json.state.players.length, 0);
  ok('Modo Serverless HTTP (/api/game) para Vercel verificado al 100%');
}

function cleanup() {
  sockets.forEach(s => s.close());
  if (serverProc && !serverProc.killed) serverProc.kill();
  try { fs.unlinkSync(QUESTIONS_TMP); } catch (e) {}
}

run()
  .then(() => {
    console.log('\n=== TODAS LAS PRUEBAS PASARON ===');
    cleanup();
    process.exit(0);
  })
  .catch(err => {
    console.error('\n✗ FALLO:', err.stack || err.message);
    cleanup();
    process.exit(1);
  });
