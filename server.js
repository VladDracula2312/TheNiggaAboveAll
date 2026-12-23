require('dotenv').config();

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');
const os = require('os');

const { createStateStore } = require('./lib/stateStore');
const { createGameEngine } = require('./lib/gameEngine');
const { createGameApiHandler } = require('./api/game');

const app = express();
const server = http.createServer(app);

// Environment Configuration
const PORT = Number(process.env.PORT) || 3000;
const NODE_ENV = process.env.NODE_ENV || 'production';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Vlad2026';

const QUESTIONS_FILE = process.env.QUESTIONS_FILE
  ? path.resolve(process.env.QUESTIONS_FILE)
  : path.join(__dirname, 'data', 'questions.json');

const store = createStateStore({
  questionsFile: QUESTIONS_FILE,
  allowDiskWrite: true
});

const engine = createGameEngine({
  store,
  adminPassword: ADMIN_PASSWORD
});

// CORS setup
const rawAllowedOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map(s => s.trim().replace(/\/$/, ''))
  : ['*'];
const isWildcardCors = rawAllowedOrigins.includes('*');

const io = new Server(server, {
  cors: {
    origin: (origin, callback) => {
      if (!origin || isWildcardCors || rawAllowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(null, true);
    },
    methods: ['GET', 'POST'],
    credentials: true
  }
});

// Security Headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

app.use(express.json({ limit: '200kb' }));

// Versioned HTML pages so browsers always load fresh JS/CSS after deploys
const ASSET_VERSION = Date.now().toString(36);
const PAGE_ROUTES = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/play': 'team.html',
  '/jugar': 'team.html',
  '/team': 'team.html',
  '/team.html': 'team.html',
  '/display': 'display.html',
  '/display.html': 'display.html',
  '/admin': 'admin.html',
  '/admin.html': 'admin.html'
};

app.get(Object.keys(PAGE_ROUTES), (req, res, next) => {
  fs.readFile(path.join(__dirname, 'public', PAGE_ROUTES[req.path]), 'utf8', (err, html) => {
    if (err) return next();
    const versioned = html.replace(/((?:src|href)=")(\/(?:js|css)\/[^"?#]+\.(?:js|css))"/g, `$1$2?v=${ASSET_VERSION}"`);
    res.setHeader('Cache-Control', 'no-cache');
    res.type('html').send(versioned);
  });
});

// Static assets
app.use(express.static(path.join(__dirname, 'public'), {
  maxAge: NODE_ENV === 'production' ? '1h' : '0',
  setHeaders: (res, filePath) => {
    if (/\.(html|js|css|json|svg)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  }
}));

// Config endpoint (Socket.IO mode on Express server)
app.get('/api/config', (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.json({
    status: 'ok',
    mode: 'socketio',
    backendUrl: (process.env.BACKEND_URL || '').trim().replace(/\/$/, ''),
    storageMode: store.getStorageMode()
  });
});

// Share exact same Vercel serverless HTTP endpoint for local/dual testing
const gameApiHandler = createGameApiHandler(engine);
app.all('/api/game', (req, res) => gameApiHandler(req, res));

// Broadcast helper
async function emitAll(extraSnap) {
  const snap = extraSnap && extraSnap.state
    ? extraSnap
    : await engine.getAdminSnapshot();

  const publicState = { ...(snap.state || snap.publicState) };
  delete publicState._justExpired;

  io.emit('state_update', publicState);
  if (snap.questionsData) {
    io.to('admins').emit('questions_data', snap.questionsData);
  }
  if (snap.adminSubmissions) {
    io.to('admins').emit('admin_submissions', snap.adminSubmissions);
  }
  return publicState;
}

// Central timer ticker for smooth Socket.IO broadcasts
let lastTickSecond = null;
const timerLoop = setInterval(async () => {
  try {
    const state = await engine.getPublicState();
    const justExpired = Boolean(state._justExpired);
    delete state._justExpired;

    if (justExpired) {
      lastTickSecond = null;
      io.emit('timer_tick', { remaining: 0 });
      io.emit('question_time_up');
      await emitAll();
      return;
    }

    if (state.questionState === 'running') {
      const rem = state.timer.remaining;
      if (rem !== lastTickSecond) {
        lastTickSecond = rem;
        io.emit('timer_tick', { remaining: rem });
      }
    } else {
      lastTickSecond = null;
    }
  } catch (err) {
    console.error('[Timer Loop Error]:', err.message);
  }
}, 500);
if (timerLoop.unref) timerLoop.unref();

// Socket.IO Real-Time Handlers
io.on('connection', (socket) => {
  const clientIp = (socket.handshake.headers['x-forwarded-for'] || socket.handshake.address || 'local')
    .toString()
    .split(',')[0]
    .trim();

  engine.getPublicState().then((state) => {
    delete state._justExpired;
    socket.emit('state_update', state);
  }).catch(() => {});

  // 1. Admin Auth
  socket.on('admin_login', async (data, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const res = await engine.adminLogin(data && data.password, clientIp);
    if (!res.ok) {
      socket.emit('admin_login_error', { error: res.error });
      return reply(res);
    }
    socket.join('admins');
    socket.emit('admin_login_success', { ok: true });
    socket.emit('questions_data', res.questionsData);
    socket.emit('admin_submissions', res.adminSubmissions);
    socket.emit('state_update', res.state);
    reply(res);
  });

  // 2. Player Join / Reconnect (1..16 chars, no password)
  socket.on('player_join', async (data, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const res = await engine.playerJoin(data || {}, clientIp);
    if (!res.ok) {
      socket.emit('player_join_error', { error: res.error });
      return reply(res);
    }
    socket.emit('player_join_success', { player: res.player, reconnected: res.reconnected });
    await emitAll();
    reply(res);
  });

  // 3. Player Leave
  socket.on('player_leave', async (data, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const res = await engine.playerLeave(data || {});
    if (res.autoEnded) {
      io.emit('question_time_up');
    }
    await emitAll();
    reply(res);
  });

  // 4. Submit Answer (auto-graded Kahoot style)
  socket.on('submit_answer', async (data, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const res = await engine.submitAnswer(data || {});
    if (!res.ok) {
      socket.emit('submission_error', { message: res.error, error: res.error });
      return reply(res);
    }
    socket.emit('submission_confirmed', {
      order: res.order,
      elapsedMs: res.elapsedMs,
      option: res.option,
      autoEnded: res.autoEnded
    });
    io.emit('new_submission', {
      order: res.order,
      elapsedMs: res.elapsedMs
    });
    if (res.autoEnded) {
      io.emit('question_time_up');
    }
    await emitAll();
    reply(res);
  });

  // 5. Admin Question Controls
  socket.on('admin_select_question', async (data, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const res = await engine.adminSelectQuestion(data && data.adminPassword, data && data.questionIndex);
    if (res.ok) {
      lastTickSecond = null;
      await emitAll(res);
    }
    reply(res);
  });

  socket.on('admin_start_question', async (data, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const res = await engine.adminStartQuestion(data && data.adminPassword, data && data.questionIndex);
    if (res.ok) {
      lastTickSecond = res.state.timer.remaining;
      await emitAll(res);
      io.emit('question_started', {
        question: res.state.currentQuestion,
        questionIndex: res.state.currentQuestionIndex
      });
    }
    reply(res);
  });

  socket.on('admin_pause_timer', async (data, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const res = await engine.adminPauseResume(data && data.adminPassword);
    if (res.ok) {
      lastTickSecond = res.state.timer.remaining;
      await emitAll(res);
    }
    reply(res);
  });

  socket.on('admin_stop_timer', async (data, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const res = await engine.adminStopQuestion(data && data.adminPassword);
    if (res.ok) {
      lastTickSecond = null;
      io.emit('timer_tick', { remaining: res.state.timer.remaining });
      io.emit('question_time_up');
      await emitAll(res);
    }
    reply(res);
  });

  socket.on('admin_next_question', async (data, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const res = await engine.adminNextQuestion(data && data.adminPassword, {
      autoStart: !(data && data.autoStart === false)
    });
    if (res.ok) {
      lastTickSecond = res.state.questionState === 'running' ? res.state.timer.remaining : null;
      await emitAll(res);
      if (res.state.questionState === 'running') {
        io.emit('question_started', {
          question: res.state.currentQuestion,
          questionIndex: res.state.currentQuestionIndex
        });
      }
    }
    reply(res);
  });

  socket.on('admin_toggle_results', async (data, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const res = await engine.adminToggleLeaderboard(data && data.adminPassword, data && data.showLeaderboard);
    if (res.ok) {
      await emitAll(res);
    }
    reply(res);
  });

  socket.on('admin_finish_game', async (data, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const res = await engine.adminFinishGame(data && data.adminPassword);
    if (res.ok) {
      lastTickSecond = null;
      await emitAll(res);
    }
    reply(res);
  });

  socket.on('admin_kick_player', async (data, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const res = await engine.adminKickPlayer(data && data.adminPassword, data && data.playerId);
    if (res.ok) {
      io.emit('player_kicked', { playerId: res.kickedPlayerId, name: res.kickedName });
      if (res.autoEnded) io.emit('question_time_up');
      await emitAll(res);
    }
    reply(res);
  });

  socket.on('admin_reset_game', async (data, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const res = await engine.adminResetGame(data && data.adminPassword, {
      keepPlayers: Boolean(data && data.keepPlayers)
    });
    if (res.ok) {
      lastTickSecond = null;
      await emitAll(res);
    }
    reply(res);
  });

  // 6. Question Bank CRUD
  socket.on('admin_question_save', async (data, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const res = await engine.adminSaveQuestion(data && data.adminPassword, {
      questionIndex: data && data.questionIndex,
      question: data && data.question
    });
    if (res.ok) {
      await emitAll(res);
    }
    reply(res);
  });

  socket.on('admin_question_delete', async (data, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const res = await engine.adminDeleteQuestion(data && data.adminPassword, data && data.questionIndex);
    if (res.ok) {
      await emitAll(res);
    }
    reply(res);
  });
});

// Express Error Handler
app.use((err, req, res, next) => {
  console.error('[Server Error]:', err.stack || err.message);
  res.status(500).json({
    error: 'Internal Server Error',
    message: NODE_ENV === 'development' ? err.message : 'Error interno del servidor.'
  });
});

function getLocalLanIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) return net.address;
    }
  }
  return 'localhost';
}

server.listen(PORT, '0.0.0.0', async () => {
  const snap = await engine.getAdminSnapshot().catch(() => null);
  const qCount = snap && snap.questionsData ? snap.questionsData.questions.length : 0;
  const lanIp = getLocalLanIp();
  console.log('====================================================');
  console.log('  ¿QUIÉN SABE MÁS DEL NIGGA? — VLAD PRECIADO');
  console.log(`  Local:    http://localhost:${PORT}`);
  console.log(`  Red LAN:  http://${lanIp}:${PORT}`);
  console.log(`  Jugar:    http://${lanIp}:${PORT}/play`);
  console.log(`  Pantalla: http://${lanIp}:${PORT}/display`);
  console.log(`  Admin:    http://${lanIp}:${PORT}/admin (clave: ${ADMIN_PASSWORD === 'Vlad2026' ? 'Vlad2026' : '[env]'})`);
  console.log(`  Preguntas cargadas: ${qCount} | Almacenamiento: ${store.getStorageMode()}`);
  console.log('====================================================');
});
