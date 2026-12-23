// Vercel Serverless Function — exposes transport mode & backend configuration
const { getRedisCredentials } = require('../lib/stateStore');

module.exports = (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const backendUrl = (process.env.BACKEND_URL || '').trim().replace(/\/$/, '');
  const hasRedis = Boolean(getRedisCredentials());

  if (backendUrl) {
    return res.status(200).json({
      status: 'ok',
      mode: 'socketio',
      backendUrl,
      storageMode: 'server'
    });
  }

  return res.status(200).json({
    status: 'ok',
    mode: 'http',
    backendUrl: '',
    apiBase: '/api/game',
    storageMode: hasRedis ? 'redis' : 'memory'
  });
};
