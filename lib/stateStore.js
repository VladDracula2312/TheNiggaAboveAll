/**
 * Dual-mode State Store:
 *  - Upstash Redis / Vercel KV REST API (recommended on Vercel serverless)
 *  - Local in-memory fallback (used by server.js / tests / zero-config local dev)
 */
const fs = require('fs');
const path = require('path');

// Static require guarantees Vercel's bundler always ships data/questions.json with api/*.js
const BUNDLED_QUESTIONS = require('../data/questions.json');

const KEY_PREFIX = process.env.REDIS_KEY_PREFIX || 'qsmdn:';
const META_KEY = `${KEY_PREFIX}meta`;
const PLAYERS_KEY = `${KEY_PREFIX}players`;
const SUBMISSIONS_KEY = `${KEY_PREFIX}submissions`;
const QUESTIONS_KEY = `${KEY_PREFIX}questions`;

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function getRedisCredentials() {
  const url = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '').trim().replace(/\/$/, '');
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '').trim();
  if (url && token) return { url, token };
  return null;
}

function parseHashArray(raw) {
  const map = {};
  if (!raw) return map;
  if (Array.isArray(raw)) {
    for (let i = 0; i < raw.length; i += 2) {
      const k = raw[i];
      const v = raw[i + 1];
      if (k !== undefined && v !== undefined && v !== null) {
        try {
          map[k] = typeof v === 'string' ? JSON.parse(v) : v;
        } catch (e) {
          // ignore malformed entry
        }
      }
    }
    return map;
  }
  if (typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw)) {
      if (v === undefined || v === null) continue;
      try {
        map[k] = typeof v === 'string' ? JSON.parse(v) : v;
      } catch (e) {
        // ignore malformed entry
      }
    }
  }
  return map;
}

function loadInitialQuestionsFromFileOrBundle(questionsFilePath) {
  if (questionsFilePath) {
    try {
      const resolved = path.resolve(questionsFilePath);
      if (fs.existsSync(resolved)) {
        const parsed = JSON.parse(fs.readFileSync(resolved, 'utf8'));
        if (parsed && Array.isArray(parsed.questions)) return parsed;
      } else {
        fs.mkdirSync(path.dirname(resolved), { recursive: true });
        fs.writeFileSync(resolved, JSON.stringify(BUNDLED_QUESTIONS, null, 2) + '\n', 'utf8');
      }
    } catch (err) {
      console.error('[Store] Error leyendo QUESTIONS_FILE, usando banco incluido:', err.message);
    }
  }
  return clone(BUNDLED_QUESTIONS);
}

function createRedisStore({ url, token, questionsFile }) {
  const defaultQuestions = loadInitialQuestionsFromFileOrBundle(questionsFile);

  async function command(...args) {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(args)
    });
    if (!res.ok) {
      throw new Error(`Redis REST HTTP ${res.status}`);
    }
    const data = await res.json();
    if (data.error) throw new Error(`Redis error: ${data.error}`);
    return data.result;
  }

  async function pipeline(commands) {
    const res = await fetch(`${url}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(commands)
    });
    if (!res.ok) {
      throw new Error(`Redis pipeline HTTP ${res.status}`);
    }
    const results = await res.json();
    return results.map((entry) => {
      if (entry && entry.error) throw new Error(`Redis pipeline error: ${entry.error}`);
      return entry ? entry.result : null;
    });
  }

  return {
    getStorageMode() {
      return 'redis';
    },

    getDefaultQuestions() {
      return clone(defaultQuestions);
    },

    async readAll() {
      const [metaRaw, playersRaw, subsRaw, questionsRaw] = await pipeline([
        ['GET', META_KEY],
        ['HGETALL', PLAYERS_KEY],
        ['HGETALL', SUBMISSIONS_KEY],
        ['GET', QUESTIONS_KEY]
      ]);

      let meta = null;
      if (metaRaw) {
        try { meta = JSON.parse(metaRaw); } catch (e) { meta = null; }
      }

      let customQuestions = null;
      if (questionsRaw) {
        try { customQuestions = JSON.parse(questionsRaw); } catch (e) { customQuestions = null; }
      }

      return {
        meta,
        playersMap: parseHashArray(playersRaw),
        submissionsMap: parseHashArray(subsRaw),
        customQuestions: (customQuestions && Array.isArray(customQuestions.questions)) ? customQuestions : null
      };
    },

    async setMeta(meta) {
      await command('SET', META_KEY, JSON.stringify(meta));
    },

    async setPlayer(playerId, playerObj) {
      await command('HSET', PLAYERS_KEY, playerId, JSON.stringify(playerObj));
    },

    async deletePlayer(playerId) {
      await command('HDEL', PLAYERS_KEY, playerId);
    },

    async setSubmissionIfAbsent(key, subObj) {
      const inserted = await command('HSETNX', SUBMISSIONS_KEY, key, JSON.stringify(subObj));
      return Number(inserted) === 1;
    },

    async deleteSubmissionsForQuestion(qIndex) {
      const subsRaw = await command('HGETALL', SUBMISSIONS_KEY);
      const map = parseHashArray(subsRaw);
      const prefix = `${qIndex}:`;
      const keysToDelete = Object.keys(map).filter(k => k.startsWith(prefix));
      if (keysToDelete.length > 0) {
        await command('HDEL', SUBMISSIONS_KEY, ...keysToDelete);
      }
    },

    async replaceAllSubmissions(newSubmissionsMap) {
      const entries = Object.entries(newSubmissionsMap || {});
      const cmds = [['DEL', SUBMISSIONS_KEY]];
      if (entries.length > 0) {
        const flat = [];
        for (const [k, v] of entries) {
          flat.push(k, JSON.stringify(v));
        }
        cmds.push(['HSET', SUBMISSIONS_KEY, ...flat]);
      }
      await pipeline(cmds);
    },

    async clearSubmissions() {
      await command('DEL', SUBMISSIONS_KEY);
    },

    async clearPlayers() {
      await command('DEL', PLAYERS_KEY);
    },

    async saveQuestionsBank(questionsObj) {
      await command('SET', QUESTIONS_KEY, JSON.stringify(questionsObj));
      return { saved: true, savedToDisk: false };
    }
  };
}

function createMemoryStore({ questionsFile, allowDiskWrite = true } = {}) {
  const resolvedFile = questionsFile ? path.resolve(questionsFile) : null;
  let meta = null;
  let playersMap = {};
  let submissionsMap = {};
  let questionsData = loadInitialQuestionsFromFileOrBundle(resolvedFile);

  return {
    getStorageMode() {
      return 'memory';
    },

    getDefaultQuestions() {
      return clone(questionsData);
    },

    async readAll() {
      return {
        meta: meta ? clone(meta) : null,
        playersMap: clone(playersMap),
        submissionsMap: clone(submissionsMap),
        customQuestions: clone(questionsData)
      };
    },

    async setMeta(nextMeta) {
      meta = clone(nextMeta);
    },

    async setPlayer(playerId, playerObj) {
      playersMap[playerId] = clone(playerObj);
    },

    async deletePlayer(playerId) {
      delete playersMap[playerId];
    },

    async setSubmissionIfAbsent(key, subObj) {
      if (Object.prototype.hasOwnProperty.call(submissionsMap, key)) {
        return false;
      }
      submissionsMap[key] = clone(subObj);
      return true;
    },

    async deleteSubmissionsForQuestion(qIndex) {
      const prefix = `${qIndex}:`;
      for (const k of Object.keys(submissionsMap)) {
        if (k.startsWith(prefix)) delete submissionsMap[k];
      }
    },

    async replaceAllSubmissions(newSubmissionsMap) {
      submissionsMap = clone(newSubmissionsMap || {});
    },

    async clearSubmissions() {
      submissionsMap = {};
    },

    async clearPlayers() {
      playersMap = {};
    },

    async saveQuestionsBank(questionsObj) {
      questionsData = clone(questionsObj);
      if (allowDiskWrite && resolvedFile) {
        try {
          const tmp = `${resolvedFile}.tmp`;
          fs.writeFileSync(tmp, JSON.stringify(questionsData, null, 2) + '\n', 'utf8');
          fs.renameSync(tmp, resolvedFile);
          return { saved: true, savedToDisk: true };
        } catch (err) {
          console.error('[Store] No se pudo guardar QUESTIONS_FILE:', err.message);
          return { saved: true, savedToDisk: false, warning: 'Guardado en memoria: no se pudo escribir el archivo.' };
        }
      }
      return { saved: true, savedToDisk: false };
    }
  };
}

function createStateStore(options = {}) {
  const forceMemory = options.forceMemory === true;
  const creds = forceMemory ? null : getRedisCredentials();
  const questionsFile = options.questionsFile !== undefined
    ? options.questionsFile
    : (process.env.QUESTIONS_FILE || null);

  if (creds) {
    return createRedisStore({ ...creds, questionsFile });
  }
  return createMemoryStore({
    questionsFile,
    allowDiskWrite: options.allowDiskWrite !== undefined ? options.allowDiskWrite : Boolean(questionsFile)
  });
}

module.exports = {
  createStateStore,
  getRedisCredentials,
  BUNDLED_QUESTIONS
};
