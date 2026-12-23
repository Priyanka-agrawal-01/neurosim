# 🧠 NeuroSim — Brain-Computer Interface Simulator

> Control your computer with your mind. No hardware needed.

A full-stack simulated BCI system that generates real EEG brainwaves, detects eye blinks via webcam logic, classifies mental states using AI, and streams everything to a live React dashboard.

---

## 🏗️ Project Structure

```
neurosim/
├── python-engine/        ← EEG simulator + AI classifier + Flask API
│   ├── app.py            ← Main Python server (port 5001)
│   └── requirements.txt
│
├── backend/              ← Node.js + Express + MongoDB + JWT auth
│   ├── server.js         ← Main Node server (port 3001)
│   └── package.json
│
├── frontend/
│   └── index.html        ← Full React-style dashboard (open in browser)
│
├── logs/                 ← Runtime logs
├── docker-compose.yml    ← Runs the whole app in containers
├── .env.example          ← Settings template for deployment
├── start.sh              ← Linux/Mac one-click startup
├── start.bat             ← Windows one-click startup
└── README.md
```

---

## ⚡ Quick Start

### Option 1 — One command (Linux/Mac)
```bash
chmod +x start.sh
./start.sh
```

### Option 2 — One command (Windows)
Double-click `start.bat`

### Option 3 — Manual (all platforms)

**Terminal 1 — Python Engine:**
```bash
cd python-engine
pip install -r requirements.txt
python app.py
```

**Terminal 2 — Node Backend:**
```bash
cd backend
npm install
node server.js
```

**Browser:**
Open http://localhost:3001 (the Node backend serves the dashboard).

---

## 🚀 Deployment

### Docker (any server or VPS)
```bash
cp .env.example .env    # then set JWT_SECRET in .env
docker compose up --build -d
```
This starts the web server, the Python engine and MongoDB. Only the web server is reachable from outside, on port 3001 (change it with `WEB_PORT`).

### Hosting platforms (Render, Railway, ...)
Create two services from this repo, plus a MongoDB database (e.g. MongoDB Atlas):

| Service | Dockerfile | Build context | Settings |
|---------|------------|---------------|----------|
| Engine | `python-engine/Dockerfile` | `python-engine` | none |
| Web | `backend/Dockerfile` | project root | `JWT_SECRET`, `MONGODB_URI`, `PYTHON_URL` (full URL of the engine) |

- **Use HTTPS.** Browsers block the webcam on plain `http://`, except on localhost.
- **Run one copy of the engine.** Each visitor's state is in memory; one copy streams smoothly to about 50 visitors at once on a desktop CPU, and fewer on small free plans.

### Environment variables

| Variable | Used by | Default | Description |
|----------|---------|---------|-------------|
| `JWT_SECRET` | Node | random on each start | Signs logins. **Required** when `NODE_ENV=production` |
| `MONGODB_URI` | Node | `mongodb://127.0.0.1:27017/neurosim` | Without a database, only demo login works |
| `PYTHON_URL` | Node | `http://127.0.0.1:5001` | Address of the Python engine |
| `CORS_ORIGIN` | Node | off in production | Set only if another site must call the API |
| `PORT` | both | `3001` / `5001` | Port to listen on |
| `HOST` | Python | `127.0.0.1` | Address `python app.py` listens on (Docker uses gunicorn) |

---

## 🔌 API Reference

Each connected dashboard has its own simulated brain. Endpoints marked 🔑 need the `session_id` that arrives with every `eeg_data` event, as a query parameter or in the JSON body.

### Python Engine (port 5001)

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/health` | Engine status |
| GET | `/api/eeg/snapshot?state=focused` | 256 EEG samples + band powers + brain state |
| POST | `/api/state` 🔑 | Set brain state `{ "session_id": "...", "state": "focused" }` |
| GET | `/api/session/stats` 🔑 | Current session statistics |
| GET | `/api/blinks` 🔑 | Last 20 blink events |
| POST | `/api/classify` | Classify custom band powers |

### Node Backend (port 3001)

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| POST | `/api/auth/register` | No | Register user |
| POST | `/api/auth/login` | No | Login |
| POST | `/api/auth/demo` | No | Demo login (no password) |
| GET | `/api/sessions` | JWT | Session history |
| POST | `/api/session/save` | JWT | Save session |
| GET | `/api/analytics` | JWT | User analytics |
| GET | `/api/eeg/snapshot` | No | Proxies Python engine |
| POST | `/api/state` 🔑 | No | Proxies Python engine |

### WebSocket Events (port 3001)

**Client → Server:**
- `start_stream` — Begin EEG streaming
- `stop_stream` — Stop streaming
- `set_state` — `{ state: 'focused' | 'relaxed' | 'drowsy' | 'stressed' }`

**Server → Client:**
- `eeg_data` — Live EEG samples, band powers, brain state (8x/sec)
- `blink_event` — Blink detected with command
- `state_updated` — State change confirmed
- `engine_status` — `{ online: true | false }`; the dashboard simulates locally while the engine is offline

---

## 🧠 Electronics Concepts Used

| Concept | Where |
|---------|-------|
| EEG frequency bands (Delta/Theta/Alpha/Beta/Gamma) | Python EEG simulator |
| ADC sampling at 256 Hz | `SAMPLE_RATE = 256` in `EEGSimulator` |
| Bandpass filter (0.5–50 Hz) | `scipy_signal.welch()` |
| Gaussian noise (electrode artifact) | `random.gauss(0, noise_level)` |
| Op-amp amplification simulation | Signal amplitude scaling |
| ADS1299 chip behavior | Sampling rate + noise model |
| Eye Aspect Ratio (EAR) | Blink detection logic |
| Welch's PSD method | Band power calculation |

---

## 🤖 AI / ML Concepts Used

| Concept | Where |
|---------|-------|
| Frequency band power analysis | `get_band_powers()` in Python |
| Engagement Index (Beta/(Alpha+Theta)) | `BrainStateClassifier.classify()` |
| Multi-class state classification | Rule-based + ratio scoring |
| Anomaly detection (muscle artifact) | Random spike injection |
| Confidence scoring | Classifier output |
| Time-series data pipeline | WebSocket streaming |

---

## 🛠️ Full Tech Stack

| Layer | Technology |
|-------|-----------|
| Signal simulation | Python + NumPy + SciPy |
| AI/ML | Custom classifier (extend with TensorFlow) |
| REST API (AI) | Flask + Flask-SocketIO |
| REST API (main) | Node.js + Express |
| Real-time | Socket.IO (WebSockets) |
| Authentication | JWT + bcrypt |
| Database | MongoDB + Mongoose |
| Frontend | Vanilla JS + Canvas API + Socket.IO client |
| Styling | Pure CSS (no framework) |

---

## 📈 Extending the Project (for portfolio)

### Add real ML model training:
```python
# In python-engine/ — add train_model.py
# Download PhysioNet EEG dataset
# Train CNN-LSTM with TensorFlow
# Save model: model.save('eeg_classifier.h5')
# Load in app.py: model = tf.keras.models.load_model('eeg_classifier.h5')
```

### Add real webcam blink detection:
```bash
pip install opencv-python dlib
# Implement EAR ratio with 68-point facial landmarks
# Replace BlinkSimulator.simulate_blink_event() with real camera feed
```

### Add Java analytics service:
```
Create neurosim/java-service/ with Spring Boot
POST /api/reports/generate → PDF report
GET /api/analytics/weekly → aggregated stats
```

---

## 🎯 Interview Talking Points

1. **"I built a BCI system"** — Explain EEG signal generation using real neurophysiological frequency bands
2. **"Real electronics theory"** — ADC sampling, bandpass filters, electrode artifacts, ADS1299 chip
3. **"Full microservices"** — Python AI engine ↔ Node.js backend ↔ WebSocket ↔ Frontend
4. **"Real-time pipeline"** — Socket.IO streaming at 8 updates/sec with band power analysis
5. **"AI classification"** — Engagement index, relaxation ratio, drowsiness index from neuroscience research

---

## 📦 MongoDB Schema

```js
// User
{ username: String, password: String (bcrypt), createdAt: Date }

// Session
{ userId, sessionId, startedAt, endedAt, duration, blinkCount,
  dominantState, focusScore, stateDistribution, commands }
```

---

Made with 🧠 by a 3rd year Electronics student.
