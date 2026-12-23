/**
 * Dual-Transport Client Config:
 *  - Mode 'socketio' (local Express server or external BACKEND_URL): real WebSockets via Socket.IO
 *  - Mode 'http' (native Vercel Serverless): /api/game REST polling + smooth local timer interpolation
 */
(function () {
  function createClient() {
    const listeners = new Map();
    let mode = 'pending';
    let backendUrl = '';
    let apiBase = '/api/game';
    let storageMode = 'memory';
    let realSocket = null;
    let emitQueue = [];
    let connected = false;

    // HTTP polling state
    let pollTimer = null;
    let tickTimer = null;
    let pollInFlight = false;
    let lastRevision = -1;
    let lastStateSig = '';
    let lastState = null;
    let clockOffset = 0;
    let lastEmittedSecond = null;
    let adminPassword = '';
    let expiredPollTriggered = false;

    function fire(event, ...args) {
      const list = listeners.get(event);
      if (!list) return;
      list.slice().forEach((fn) => {
        try {
          fn(...args);
        } catch (err) {
          console.error(`[GameClient] Listener error on "${event}":`, err);
        }
      });
    }

    function computeStateSig(state) {
      if (!state) return '';
      return [
        state.revision,
        state.questionState,
        state.currentQuestionIndex,
        state.showLeaderboard ? 1 : 0,
        state.gameFinished ? 1 : 0,
        (state.players || []).length,
        (state.submissions || []).length,
        (state.answeredPlayerIds || []).length
      ].join('|');
    }

    function applyHttpState(state, justExpired) {
      if (!state) return;
      if (typeof state.serverNow === 'number') {
        clockOffset = state.serverNow - Date.now();
      }
      const prevQuestionState = lastState ? lastState.questionState : null;
      const sig = computeStateSig(state);
      const changed = sig !== lastStateSig || state.revision !== lastRevision;

      lastState = state;
      if (state.questionState === 'running') {
        expiredPollTriggered = false;
      }

      if (changed) {
        lastStateSig = sig;
        lastRevision = state.revision;
        fire('state_update', state);
      }

      if (justExpired || (prevQuestionState === 'running' && state.questionState === 'ended')) {
        lastEmittedSecond = 0;
        fire('timer_tick', { remaining: 0 });
        fire('question_time_up');
      }
    }

    function scheduleNextPoll() {
      if (pollTimer) clearTimeout(pollTimer);
      const delay = (lastState && lastState.questionState === 'running') ? 450 : 850;
      pollTimer = setTimeout(() => {
        pollOnce();
      }, delay);
    }

    async function pollOnce() {
      if (mode !== 'http' || pollInFlight) return;
      pollInFlight = true;
      try {
        if (adminPassword) {
          const res = await fetch(`${apiBase}?action=admin_state&_=${Date.now()}`, {
            cache: 'no-store',
            headers: { 'x-admin-password': adminPassword }
          });
          if (res.ok) {
            const data = await res.json();
            if (!connected) {
              connected = true;
              client.connected = true;
              fire('connect');
            }
            if (data.state) applyHttpState(data.state, data.justExpired);
            if (data.questionsData) fire('questions_data', data.questionsData);
            if (data.adminSubmissions) fire('admin_submissions', data.adminSubmissions);
            return;
          }
          if (res.status === 401) {
            adminPassword = '';
          }
        }

        const res = await fetch(`${apiBase}?action=state&_=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!connected) {
          connected = true;
          client.connected = true;
          fire('connect');
        }
        if (data.state) applyHttpState(data.state, data.justExpired);
      } catch (err) {
        if (connected) {
          connected = false;
          client.connected = false;
          fire('disconnect');
        }
      } finally {
        pollInFlight = false;
        scheduleNextPoll();
      }
    }

    function startHttpLoop() {
      connected = true;
      client.connected = true;
      fire('connect');
      pollOnce();

      if (tickTimer) clearInterval(tickTimer);
      tickTimer = setInterval(() => {
        if (!lastState || lastState.questionState !== 'running' || !lastState.timer || !lastState.timer.endTime) {
          lastEmittedSecond = null;
          return;
        }
        const nowServer = Date.now() + clockOffset;
        const remaining = Math.max(0, Math.ceil((lastState.timer.endTime - nowServer) / 1000));
        if (remaining !== lastEmittedSecond) {
          lastEmittedSecond = remaining;
          fire('timer_tick', { remaining });
        }
        if (remaining === 0 && !expiredPollTriggered) {
          expiredPollTriggered = true;
          pollOnce();
        }
      }, 200);
    }

    async function httpEmit(event, payload, ack, timeoutMs) {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const t = controller ? setTimeout(() => controller.abort(), timeoutMs || 8000) : null;
      try {
        const headers = { 'Content-Type': 'application/json' };
        if (payload && payload.adminPassword) {
          headers['x-admin-password'] = payload.adminPassword;
        } else if (adminPassword) {
          headers['x-admin-password'] = adminPassword;
        }

        const res = await fetch(apiBase, {
          method: 'POST',
          headers,
          cache: 'no-store',
          signal: controller ? controller.signal : undefined,
          body: JSON.stringify({ event, payload: payload || {} })
        });
        const data = await res.json().catch(() => ({ ok: false, error: 'Respuesta inválida del servidor.' }));

        if (!connected) {
          connected = true;
          client.connected = true;
          fire('connect');
        }

        // Map HTTP API response to event emitter callbacks matching Socket.IO contract
        if (event === 'player_join') {
          if (data.ok) {
            fire('player_join_success', { player: data.player, reconnected: data.reconnected });
          } else {
            fire('player_join_error', { error: data.error || 'No se pudo ingresar.' });
          }
        } else if (event === 'submit_answer') {
          if (data.ok) {
            fire('submission_confirmed', {
              order: data.order,
              elapsedMs: data.elapsedMs,
              option: data.option,
              autoEnded: data.autoEnded
            });
            if (data.autoEnded) fire('question_time_up');
          } else {
            fire('submission_error', { message: data.error || 'Error al enviar respuesta.', error: data.error });
          }
        } else if (event === 'admin_login') {
          if (data.ok) {
            adminPassword = (payload && payload.password) || adminPassword;
            fire('admin_login_success', { ok: true });
          } else {
            adminPassword = '';
            fire('admin_login_error', { error: data.error || 'Contraseña incorrecta.' });
          }
        } else if (event === 'admin_stop_timer' && data.ok) {
          fire('question_time_up');
        } else if ((event === 'admin_start_question' || event === 'admin_next_question') && data.ok && data.state && data.state.questionState === 'running') {
          fire('question_started', {
            question: data.state.currentQuestion,
            questionIndex: data.state.currentQuestionIndex
          });
        }

        if (data.state) applyHttpState(data.state, false);
        if (data.questionsData) fire('questions_data', data.questionsData);
        if (data.adminSubmissions) fire('admin_submissions', data.adminSubmissions);

        if (typeof ack === 'function') ack(null, data);
      } catch (err) {
        const isAbort = err && err.name === 'AbortError';
        const errObj = { ok: false, error: isAbort ? 'Tiempo de espera agotado.' : 'Sin conexión con el servidor.' };
        if (event === 'player_join') fire('player_join_error', errObj);
        else if (event === 'submit_answer') fire('submission_error', { message: errObj.error });
        else if (event === 'admin_login') fire('admin_login_error', errObj);
        if (typeof ack === 'function') ack(err || new Error(errObj.error), errObj);
      } finally {
        if (t) clearTimeout(t);
      }
    }

    function attachSocketIO(targetUrl) {
      if (typeof window.io !== 'function') {
        console.warn('[GameClient] socket.io-client no disponible, usando modo HTTP.');
        mode = 'http';
        client.mode = 'http';
        startHttpLoop();
        flushQueue();
        return;
      }

      realSocket = window.io(targetUrl || window.location.origin, {
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionAttempts: 50,
        reconnectionDelay: 1000
      });

      realSocket.on('connect', () => {
        connected = true;
        client.connected = true;
        fire('connect');
      });

      realSocket.on('disconnect', () => {
        connected = false;
        client.connected = false;
        fire('disconnect');
      });

      realSocket.on('connect_error', (err) => {
        console.warn('[GameClient] Error de conexión Socket.IO:', err.message);
      });

      // Mirror all registered events except connect/disconnect (handled above)
      for (const [ev, list] of listeners.entries()) {
        if (ev === 'connect' || ev === 'disconnect') continue;
        list.forEach((fn) => realSocket.on(ev, fn));
      }

      flushQueue();
    }

    function flushQueue() {
      const pending = emitQueue.slice();
      emitQueue = [];
      pending.forEach((item) => {
        dispatchEmit(item.event, item.payload, item.ack, item.timeoutMs);
      });
    }

    function dispatchEmit(event, payload, ack, timeoutMs) {
      if (mode === 'socketio' && realSocket) {
        if (timeoutMs && typeof realSocket.timeout === 'function' && typeof ack === 'function') {
          realSocket.timeout(timeoutMs).emit(event, payload, ack);
        } else if (typeof ack === 'function') {
          realSocket.emit(event, payload, ack);
        } else {
          realSocket.emit(event, payload);
        }
        return;
      }
      if (mode === 'http') {
        httpEmit(event, payload, ack, timeoutMs);
        return;
      }
      emitQueue.push({ event, payload, ack, timeoutMs });
    }

    const client = {
      connected: false,
      mode: 'pending',
      storageMode: 'memory',

      on(event, fn) {
        if (!listeners.has(event)) listeners.set(event, []);
        listeners.get(event).push(fn);
        if (realSocket && event !== 'connect' && event !== 'disconnect') {
          realSocket.on(event, fn);
        }
        return client;
      },

      off(event, fn) {
        const list = listeners.get(event);
        if (list) {
          const idx = list.indexOf(fn);
          if (idx >= 0) list.splice(idx, 1);
        }
        if (realSocket) realSocket.off(event, fn);
        return client;
      },

      emit(event, payload, ack) {
        dispatchEmit(event, payload, ack, 0);
        return client;
      },

      timeout(ms) {
        return {
          emit(event, payload, ack) {
            dispatchEmit(event, payload, ack, ms);
          }
        };
      },

      getServerNow() {
        return Date.now() + clockOffset;
      },

      setAdminPassword(pwd) {
        adminPassword = pwd || '';
      }
    };

    // Bootstrap transport mode from /api/config
    (async function init() {
      try {
        const res = await fetch('/api/config', { cache: 'no-store' });
        if (res.ok) {
          const cfg = await res.json();
          backendUrl = (cfg.backendUrl || '').trim().replace(/\/$/, '');
          apiBase = cfg.apiBase || '/api/game';
          storageMode = cfg.storageMode || 'memory';
          mode = cfg.mode === 'http' ? 'http' : 'socketio';
        } else {
          mode = 'http';
        }
      } catch (e) {
        mode = 'http';
      }

      client.mode = mode;
      client.storageMode = storageMode;
      window.GAME_CONFIG.mode = mode;
      window.GAME_CONFIG.storageMode = storageMode;
      window.GAME_CONFIG.backendUrl = backendUrl;
      fire('config_ready', { mode, storageMode, backendUrl });

      if (mode === 'socketio') {
        attachSocketIO(backendUrl || window.location.origin);
      } else {
        startHttpLoop();
        flushQueue();
      }
    })();

    return client;
  }

  let sharedClient = null;
  const configObj = {
    mode: 'pending',
    storageMode: 'memory',
    backendUrl: '',
    getSocket() {
      if (!sharedClient) {
        sharedClient = createClient();
      }
      return sharedClient;
    }
  };

  window.GAME_CONFIG = configObj;
  window.QQSI_CONFIG = configObj;
})();
