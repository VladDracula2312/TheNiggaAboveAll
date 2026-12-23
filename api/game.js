/**
 * Vercel Serverless Function — HTTP API for Dual-Transport Game Engine
 * Supports GET (?action=state | ?action=admin_state) and POST ({ event, payload }).
 * Backed by Upstash Redis / Vercel KV when configured, or in-memory fallback.
 */
const { createStateStore } = require('../lib/stateStore');
const { createGameEngine } = require('../lib/gameEngine');

function readBody(req) {
  if (req.body && typeof req.body === 'object') {
    return Promise.resolve(req.body);
  }
  if (typeof req.body === 'string') {
    try {
      return Promise.resolve(JSON.parse(req.body));
    } catch (e) {
      return Promise.resolve({});
    }
  }
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 200000) req.destroy();
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (e) {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function getClientIp(req) {
  const fwd = req.headers && (req.headers['x-forwarded-for'] || req.headers['x-real-ip']);
  if (fwd) return String(fwd).split(',')[0].trim();
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function createGameApiHandler(sharedEngine) {
  let engineInstance = sharedEngine || null;

  function getEngine() {
    if (!engineInstance) {
      const store = createStateStore();
      engineInstance = createGameEngine({
        store,
        adminPassword: process.env.ADMIN_PASSWORD || 'Vlad2026'
      });
    }
    return engineInstance;
  }

  return async function handleGameApi(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-admin-password');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');

    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }

    const engine = getEngine();

    try {
      if (req.method === 'GET') {
        const parsedUrl = new URL(req.url || '/api/game', 'http://localhost');
        const action = parsedUrl.searchParams.get('action') || 'state';

        if (action === 'admin_state') {
          const pwd = req.headers['x-admin-password'] || '';
          if (!engine.isValidAdminPassword(String(pwd))) {
            return res.status(401).json({ ok: false, error: 'No autorizado.' });
          }
          const snap = await engine.getAdminSnapshot();
          const state = { ...snap.publicState };
          delete state._justExpired;
          return res.status(200).json({
            ok: true,
            state,
            questionsData: snap.questionsData,
            adminSubmissions: snap.adminSubmissions
          });
        }

        const state = await engine.getPublicState();
        const justExpired = Boolean(state._justExpired);
        delete state._justExpired;
        return res.status(200).json({ ok: true, state, justExpired });
      }

      if (req.method === 'POST') {
        const body = await readBody(req);
        const event = body && typeof body.event === 'string' ? body.event : '';
        const payload = (body && body.payload && typeof body.payload === 'object') ? body.payload : {};
        const clientIp = getClientIp(req);
        const adminPwd = payload.adminPassword || req.headers['x-admin-password'] || '';

        let result;
        switch (event) {
          case 'player_join':
            result = await engine.playerJoin(payload, clientIp);
            break;
          case 'player_leave':
            result = await engine.playerLeave(payload);
            delete result.adminSubmissions;
            break;
          case 'submit_answer':
            result = await engine.submitAnswer(payload);
            delete result.adminSubmissions;
            break;
          case 'admin_login':
            result = await engine.adminLogin(payload.password || adminPwd, clientIp);
            break;
          case 'admin_select_question':
            result = await engine.adminSelectQuestion(adminPwd, payload.questionIndex);
            break;
          case 'admin_start_question':
            result = await engine.adminStartQuestion(adminPwd, payload.questionIndex);
            break;
          case 'admin_pause_timer':
            result = await engine.adminPauseResume(adminPwd);
            break;
          case 'admin_stop_timer':
            result = await engine.adminStopQuestion(adminPwd);
            break;
          case 'admin_next_question':
            result = await engine.adminNextQuestion(adminPwd, { autoStart: payload.autoStart !== false });
            break;
          case 'admin_toggle_results':
            result = await engine.adminToggleLeaderboard(adminPwd, payload.showLeaderboard);
            break;
          case 'admin_finish_game':
            result = await engine.adminFinishGame(adminPwd);
            break;
          case 'admin_kick_player':
            result = await engine.adminKickPlayer(adminPwd, payload.playerId);
            break;
          case 'admin_reset_game':
            result = await engine.adminResetGame(adminPwd, { keepPlayers: Boolean(payload.keepPlayers) });
            break;
          case 'admin_question_save':
            result = await engine.adminSaveQuestion(adminPwd, {
              questionIndex: payload.questionIndex,
              question: payload.question
            });
            break;
          case 'admin_question_delete':
            result = await engine.adminDeleteQuestion(adminPwd, payload.questionIndex);
            break;
          default:
            return res.status(400).json({ ok: false, error: `Evento no soportado: ${event}` });
        }

        const statusCode = result && result.ok === false && result.error === 'No autorizado.' ? 401 : 200;
        return res.status(statusCode).json(result);
      }

      return res.status(405).json({ ok: false, error: 'Método no permitido.' });
    } catch (err) {
      console.error('[API /api/game Error]:', err.message);
      return res.status(500).json({
        ok: false,
        error: 'Error interno del servidor al procesar el juego.'
      });
    }
  };
}

const defaultHandler = createGameApiHandler();
defaultHandler.createGameApiHandler = createGameApiHandler;

module.exports = defaultHandler;
