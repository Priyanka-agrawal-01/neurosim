const express = require('express');
const http = require('http');
const crypto = require('crypto');
const { Server } = require('socket.io');
const ioClient = require('socket.io-client');
const cors = require('cors');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const path = require('path');

// ─── Config (environment variables, with defaults for local development) ──

const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const PORT = process.env.PORT || 3001;
const PYTHON_URL = process.env.PYTHON_URL || 'http://127.0.0.1:5001';
const MONGO_URI = process.env.MONGODB_URI || process.env.MONGO_URL || 'mongodb://127.0.0.1:27017/neurosim';

if (IS_PRODUCTION && !process.env.JWT_SECRET) {
  console.error('❌ JWT_SECRET is not set. Set it to a long random string before running in production.');
  process.exit(1);
}
// Without JWT_SECRET, local logins last until the server restarts
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');

// The dashboard is served from this server, so production needs no cross-origin access.
// Locally it is allowed so that frontend/index.html also works when opened as a file.
const CORS_ORIGIN = process.env.CORS_ORIGIN || (IS_PRODUCTION ? false : '*');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: CORS_ORIGIN } });

app.use(cors({ origin: CORS_ORIGIN }));
app.use(express.json());
app.use(express.static(path.join(__dirname, '../frontend')));

// ─── MongoDB Connection ───────────────────────────────────────────────────

const mongoConnected = () => mongoose.connection.readyState === 1;

function connectToMongo() {
  mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 10000 })
    .then(() => console.log('✅ Connected to MongoDB'))
    .catch((err) => {
      console.log(`⚠️  MongoDB not connected (${err.message}) — accounts are off, demo login still works. Retrying...`);
      setTimeout(connectToMongo, 10000);
    });
}
connectToMongo();

const UserSchema = new mongoose.Schema({
  username: { type: String, unique: true, required: true },
  password: String,
  createdAt: { type: Date, default: Date.now },
});

const SessionSchema = new mongoose.Schema({
  userId: String,
  sessionId: String,
  startedAt: { type: Date, default: Date.now },
  endedAt: Date,
  duration: Number,
  blinkCount: Number,
  dominantState: String,
  focusScore: Number,
  stateDistribution: Object,
  commands: [String],
});

const User = mongoose.model('User', UserSchema);
const Session = mongoose.model('Session', SessionSchema);

// ─── Auth Middleware ──────────────────────────────────────────────────────

function auth(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'No token' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
}

// ─── Auth Routes ─────────────────────────────────────────────────────────

const signToken = (id, username, expiresIn) => jwt.sign({ id, username }, JWT_SECRET, { expiresIn });

// Registering and logging in need the database; a token is never issued without checking the password
function requireAccounts(req, res, next) {
  const { username, password } = req.body;
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
    return res.status(400).json({ error: 'Username and password required' });
  }
  if (!mongoConnected()) return res.status(503).json({ error: 'Accounts are unavailable right now — enter as demo user instead' });
  next();
}

app.post('/api/auth/register', requireAccounts, async (req, res) => {
  const { username, password } = req.body;
  try {
    const hash = await bcrypt.hash(password, 10);
    const user = await User.create({ username, password: hash });
    res.json({ token: signToken(user._id, username, '7d'), username });
  } catch (e) {
    if (e.code === 11000) return res.status(400).json({ error: 'Username already exists' });
    console.error('Register failed:', e.message);
    res.status(500).json({ error: 'Could not create the account, please try again' });
  }
});

app.post('/api/auth/login', requireAccounts, async (req, res) => {
  const { username, password } = req.body;
  try {
    const user = await User.findOne({ username });
    const ok = user && await bcrypt.compare(password, user.password);
    if (!ok) return res.status(400).json({ error: 'Invalid credentials' });
    res.json({ token: signToken(user._id, username, '7d'), username });
  } catch (e) {
    console.error('Login failed:', e.message);
    res.status(500).json({ error: 'Could not log in, please try again' });
  }
});

// Demo login (no password needed). Each one gets its own id so demo users don't share session history.
app.post('/api/auth/demo', (req, res) => {
  res.json({ token: signToken(`demo_${crypto.randomUUID()}`, 'demo_user', '1d'), username: 'demo_user' });
});

// ─── Session Routes ───────────────────────────────────────────────────────

app.post('/api/session/save', auth, async (req, res) => {
  if (!mongoConnected()) {
    return res.json({ saved: false, note: 'Demo mode — no DB' });
  }
  try {
    const { sessionId, duration, blinkCount, dominantState, focusScore, stateDistribution, commands } = req.body;
    const s = await Session.create({
      userId: req.user.id,
      sessionId, duration, blinkCount, dominantState,
      focusScore, stateDistribution, commands,
      endedAt: new Date(),
    });
    res.json({ saved: true, id: s._id });
  } catch {
    res.json({ saved: false, note: 'Error saving session' });
  }
});

app.get('/api/sessions', auth, async (req, res) => {
  if (!mongoConnected()) {
    return res.json({ sessions: [] });
  }
  try {
    const sessions = await Session.find({ userId: req.user.id }).sort({ startedAt: -1 }).limit(20);
    res.json({ sessions });
  } catch {
    res.json({ sessions: [] });
  }
});

// ─── Python Engine Proxy ─────────────────────────────────────────────────

// Forward a request to the engine and relay its JSON reply
const proxy = (path) => async (req, res) => {
  const url = new URL(path, PYTHON_URL);
  url.search = new URLSearchParams(req.query);
  const options = { method: req.method, signal: AbortSignal.timeout(10000) };
  if (req.method === 'POST') {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(req.body);
  }
  let reply;
  try {
    reply = await fetch(url, options);
  } catch {
    return res.status(503).json({ error: 'Python engine offline', hint: 'Run: python app.py in python-engine/' });
  }
  // A non-JSON reply (e.g. Flask's HTML error page) must not crash the server
  try {
    res.status(reply.status).json(await reply.json());
  } catch {
    res.status(502).json({ error: 'Invalid response from Python engine', status: reply.status });
  }
};

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    engine: 'NeuroSim Node Backend v1.0',
    mongodb: mongoConnected() ? 'connected' : 'disconnected'
  });
});
app.get('/api/eeg/snapshot', proxy('/api/eeg/snapshot'));
app.get('/api/session/stats', proxy('/api/session/stats'));
app.get('/api/blinks', proxy('/api/blinks'));
app.post('/api/state', proxy('/api/state'));

// ─── Analytics Route ─────────────────────────────────────────────────────

app.get('/api/analytics', auth, async (req, res) => {
  if (!mongoConnected()) {
    return res.json({ totalSessions: 0, avgFocusScore: 0, totalBlinks: 0, totalTime: 0 });
  }
  try {
    const sessions = await Session.find({ userId: req.user.id });
    const avgFocus = sessions.reduce((a, s) => a + (s.focusScore || 0), 0) / (sessions.length || 1);
    const totalBlinks = sessions.reduce((a, s) => a + (s.blinkCount || 0), 0);
    const totalTime = sessions.reduce((a, s) => a + (s.duration || 0), 0);
    res.json({ totalSessions: sessions.length, avgFocusScore: Math.round(avgFocus), totalBlinks, totalTime });
  } catch {
    res.json({ totalSessions: 0, avgFocusScore: 0, totalBlinks: 0, totalTime: 0 });
  }
});

// ─── WebSocket Bridge (one engine connection per visitor) ────────────────

io.on('connection', (socket) => {
  console.log(`Frontend connected: ${socket.id}`);

  // The engine keeps separate state per connection, so visitors can't affect each other
  const engine = ioClient(PYTHON_URL, { transports: ['websocket'], forceNew: true, reconnectionDelay: 3000 });
  let streaming = false;
  let state = null;

  engine.on('connect', () => {
    socket.emit('engine_status', { online: true });
    // The engine starts fresh after a reconnect, so restore what this visitor had
    if (state) engine.emit('set_state', { state });
    if (streaming) engine.emit('start_stream');
  });
  engine.on('disconnect', () => socket.emit('engine_status', { online: false }));
  engine.on('connect_error', () => socket.emit('engine_status', { online: false }));
  engine.on('eeg_data', (data) => socket.emit('eeg_data', data));
  engine.on('blink_event', (data) => socket.emit('blink_event', data));
  engine.on('state_updated', (data) => socket.emit('state_updated', data));

  // While the engine is offline only remember the request; the connect handler above sends it
  const send = (...args) => { if (engine.connected) engine.emit(...args); };

  socket.on('start_stream', () => { streaming = true; send('start_stream'); });
  socket.on('stop_stream', () => { streaming = false; send('stop_stream'); });
  socket.on('set_state', (data) => {
    if (typeof data?.state !== 'string') return;
    state = data.state;
    send('set_state', { state });
  });
  socket.on('disconnect', () => {
    engine.close();
    console.log(`Frontend disconnected: ${socket.id}`);
  });
});

server.listen(PORT, () => {
  console.log(`🚀 NeuroSim Node.js backend on http://localhost:${PORT} (engine: ${PYTHON_URL})`);
});

// Hosts stop containers with SIGTERM; close connections and exit instead of waiting to be killed
process.on('SIGTERM', () => io.close(() => process.exit(0)));
