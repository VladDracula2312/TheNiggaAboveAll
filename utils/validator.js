/**
 * Validation and Sanitization Module — ¿Quién sabe más del Nigga?
 */

const RATE_LIMIT_WINDOW_MS = 15000;
const MAX_AUTH_ATTEMPTS = 8;
const MAX_NICKNAME_LENGTH = 16;

const attemptsMap = new Map();

function cleanString(str, maxLen = 150) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/[\x00-\x1F\x7F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function cleanMultiline(str, maxLen = 400) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/\r\n?/g, '\n')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function checkRateLimit(key, limit = MAX_AUTH_ATTEMPTS, windowMs = RATE_LIMIT_WINDOW_MS) {
  const now = Date.now();
  const record = attemptsMap.get(key) || { count: 0, resetAt: now + windowMs };

  if (now > record.resetAt) {
    record.count = 1;
    record.resetAt = now + windowMs;
    attemptsMap.set(key, record);
    return true;
  }

  record.count++;
  attemptsMap.set(key, record);
  return record.count <= limit;
}

const cleanupInterval = setInterval(() => {
  const now = Date.now();
  for (const [key, record] of attemptsMap.entries()) {
    if (now > record.resetAt + 60000) {
      attemptsMap.delete(key);
    }
  }
}, 30000);
if (cleanupInterval && cleanupInterval.unref) {
  cleanupInterval.unref();
}

function validateNickname(raw) {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Escribe tu nombre para entrar.' };
  }
  const cleaned = raw
    .replace(/[\x00-\x1F\x7F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length === 0) {
    return { ok: false, error: 'Escribe tu nombre para entrar.' };
  }
  if (cleaned.length > MAX_NICKNAME_LENGTH || [...cleaned].length > MAX_NICKNAME_LENGTH) {
    return { ok: false, error: `El nombre puede tener máximo ${MAX_NICKNAME_LENGTH} caracteres.` };
  }
  return { ok: true, nickname: cleaned };
}

function isValidPlayerId(id) {
  if (typeof id !== 'string') return false;
  return /^[a-zA-Z0-9_-]{4,40}$/.test(id.trim());
}

function normalizeOption(opt) {
  if (typeof opt !== 'string') return null;
  const letter = opt.trim().toUpperCase();
  return ['A', 'B', 'C', 'D'].includes(letter) ? letter : null;
}

function isValidNumber(val, min = 0, max = 100) {
  if (typeof val !== 'number' || Number.isNaN(val) || !Number.isFinite(val)) return false;
  return val >= min && val <= max;
}

function sanitizePayload(payload) {
  if (!payload || typeof payload !== 'object') return {};
  const sanitized = {};
  for (const [key, value] of Object.entries(payload)) {
    if (typeof value === 'string') {
      sanitized[key] = cleanString(value, 200);
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      sanitized[key] = value;
    } else if (Array.isArray(value)) {
      sanitized[key] = value.slice(0, 50);
    }
  }
  return sanitized;
}

module.exports = {
  MAX_NICKNAME_LENGTH,
  cleanString,
  cleanMultiline,
  checkRateLimit,
  validateNickname,
  isValidPlayerId,
  normalizeOption,
  isValidNumber,
  sanitizePayload
};
