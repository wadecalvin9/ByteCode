const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function loadJwtSecret() {
  if (process.env.JWT_SECRET) {
    return process.env.JWT_SECRET;
  }
  const dbDir = path.dirname(process.env.DB_PATH || './data/bytecode.db');
  const secretPath = path.join(dbDir, '.jwt_secret');
  try {
    if (fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretPath, generated, { mode: 0o600 });
    return generated;
  } catch (err) {
    console.warn('[AUTH] Failed to persist JWT secret, using ephemeral secret:', err.message);
    return crypto.randomBytes(32).toString('hex');
  }
}

const JWT_SECRET = loadJwtSecret();

/**
 * Middleware: Verify JWT token for dashboard operators
 */
function verifyToken(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Access denied. No token provided.' });
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.operator = decoded;
    next();
  } catch (err) {
    return res.status(403).json({ error: 'Invalid or expired token.' });
  }
}

/**
 * Generate a JWT token for an operator
 */
function generateToken(operator) {
  return jwt.sign(
    { id: operator.id, username: operator.username },
    JWT_SECRET,
    { expiresIn: '24h' }
  );
}

function verifyJwtToken(token) {
  return jwt.verify(token, JWT_SECRET);
}

module.exports = { verifyToken, generateToken, verifyJwtToken };
