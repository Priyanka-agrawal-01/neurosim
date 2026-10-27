const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const ioClient = require('socket.io-client');
const cors = require('cors');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../frontend')));

const JWT_SECRET = 'neurosim-jwt-secret-2024';
const PYTHON_URL = 'http://localhost:5001';
const PORT = 3001;

// ─── MongoDB Connection ───────────────────────────────────────────────────

let mongoConnected = false;
const MONGO_URI = process.env.MONGODB_URI || process.env.MONGO_URL || 'mongodb://127.0.0.1:27017/neurosim';

mongoose.connect(MONGO_URI)
  .then(() => {
    mongoConnected = true;
    console.log('✅ Connected to MongoDB');
  })
  .catch((err) => {
    mongoConnected = false;
    console.log(`⚠️  MongoDB not connected (${err.message}) — running without DB (demo mode)`);
  });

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

app.post('/api/auth/register', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Username and password required' });

  if (!mongoConnected) {
    // Fallback to demo mode directly if MongoDB is not connected
    const token = jwt.sign({ id: 'demo', username }, JWT_SECRET, { expiresIn: '7d' });
    return res.json({ token, username });
  }

  try {
    const hash = await bcrypt.hash(password, 10);
    const user = await User.create({ username, password: hash });
    const token = jwt.sign({ id: user._id, username }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, username });
  } catch (e) {
    if (e.code === 11000) return res.status(400).json({ error: 'Username already exists' });
    const token = jwt.sign({ id: 'demo', username }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, username });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body;

  if (!mongoConnected) {
    // Fallback to demo mode directly if MongoDB is not connected
    const token = jwt.sign({ id: 'demo', username }, JWT_SECRET, { expiresIn: '7d' });
    return res.json({ token, username });
  }

  try {
    const user = await User.findOne({ username });
    if (!user) return res.status(400).json({ error: 'Invalid credentials' });
    const ok = await bcrypt.compare(password, user.password);
    if (!ok) return res.status(400).json({ error: 'Invalid credentials' });
    const token = jwt.sign({ id: user._id, username }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, username });
  } catch {
    const token = jwt.sign({ id: 'demo', username }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, username });
  }
});

// Demo login (no password needed)
app.post('/api/auth/demo', (req, res) => {
  const token = jwt.sign({ id: 'demo', username: 'demo_user' }, JWT_SECRET, { expiresIn: '1d' });
  res.json({ token, username: 'demo_user' });
});

// ─── Session Routes ───────────────────────────────────────────────────────

app.post('/api/session/save', auth, async (req, res) => {
  if (!mongoConnected) {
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
  if (!mongoConnected) {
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

const http2 = require('http');

// Forward the engine's JSON reply; a non-JSON reply (e.g. Flask's HTML error page) must not crash the server
function relayJson(r, res) {
  let data = '';
  r.on('data', c => data += c);
  r.on('end', () => {
    try {
      res.status(r.statusCode).json(JSON.parse(data));
    } catch {
      res.status(502).json({ error: 'Invalid response from Python engine', status: r.statusCode });
    }
  });
}

function proxyGet(path, res) {
  http2.get(`${PYTHON_URL}${path}`, (r) => relayJson(r, res))
    .on('error', () => res.json({ error: 'Python engine offline', hint: 'Run: python app.py in python-engine/' }));
}

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    engine: 'NeuroSim Node Backend v1.0',
    mongodb: mongoConnected ? 'connected' : 'disconnected'
  });
});
app.get('/api/eeg/snapshot', (req, res) => proxyGet('/api/eeg/snapshot', res));
app.get('/api/session/stats', (req, res) => proxyGet('/api/session/stats', res));
app.get('/api/blinks', (req, res) => proxyGet('/api/blinks', res));

app.post('/api/state', (req, res) => {
  const body = JSON.stringify(req.body);
  const options = {
    hostname: 'localhost', port: 5001, path: '/api/state',
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
  };
  const r = http2.request(options, (resp) => relayJson(resp, res));
  r.on('error', () => res.json({ error: 'Python engine offline' }));
  r.write(body); r.end();
});

// ─── Analytics Route ─────────────────────────────────────────────────────

app.get('/api/analytics', auth, async (req, res) => {
  if (!mongoConnected) {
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

// ─── WebSocket Bridge (relay Python → Frontend) ──────────────────────────

let pythonSocket = null;

function connectToPython() {
  try {
    pythonSocket = ioClient(PYTHON_URL, { transports: ['websocket'], reconnection: true, reconnectionDelay: 3000 });
    pythonSocket.on('connect', () => console.log('✅ Connected to Python engine'));
    pythonSocket.on('disconnect', () => console.log('⚠️  Python engine disconnected'));
    pythonSocket.on('eeg_data', (data) => io.emit('eeg_data', data));
    pythonSocket.on('blink_event', (data) => io.emit('blink_event', data));
    pythonSocket.on('state_updated', (data) => io.emit('state_updated', data));
  } catch (e) {
    console.log('Python engine not available yet — will retry');
  }
}

io.on('connection', (socket) => {
  console.log(`Frontend connected: ${socket.id}`);
  socket.on('start_stream', () => pythonSocket?.emit('start_stream'));
  socket.on('stop_stream', () => pythonSocket?.emit('stop_stream'));
  socket.on('set_state', (data) => pythonSocket?.emit('set_state', data));
  socket.on('disconnect', () => console.log(`Frontend disconnected: ${socket.id}`));
});

server.listen(PORT, () => {
  console.log(`🚀 NeuroSim Node.js backend on http://localhost:${PORT}`);
  setTimeout(connectToPython, 1000);
});
