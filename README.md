# NeuroSim

A full-stack brain-computer interface (BCI) simulator. It generates synthetic EEG signals, works out a mental state from them in real time, and streams the result to a live dashboard you can control with your eyes through a webcam.

**[Try the live demo](https://neurosim-fs2t.onrender.com)** and choose the demo login. No webcam is needed, except for eye control. If nobody has used it for a while, it takes about a minute to wake up.

![NeuroSim dashboard showing a live EEG waveform, frequency band powers and the detected brain state](docs/dashboard.jpg)

## Features

- **Live EEG stream:** a 256 Hz signal built from the five EEG frequency bands, with noise and occasional muscle artifacts, sent to the browser about 8 times a second.
- **Mental-state detection:** a rule-based classifier picks between focused, relaxed, drowsy and stressed.
- **Hands-free control:** look around to move the cursor, close your eyes for half a second to click, wink to scroll.
- **Sound feedback:** a tone that shifts with your state, at a slightly different pitch in each ear.
- **Accounts and history:** log in to save sessions, or use the demo login.
- **Built to cope with failures:** each visitor gets their own stream, and the dashboard falls back to a built-in simulation if the engine goes offline.

## What's real and what's simulated

| Part | Status |
|------|--------|
| EEG signal | **Simulated.** No headset is involved, and nothing is read from your brain |
| Signal processing (Welch's method, band powers) | **Real**, applied to the simulated signal |
| Mental-state detection | **Rule-based.** Fixed formulas on band-power ratios, not a trained model |
| Eye tracking, blinks and winks | **Real**, using your webcam and MediaPipe Face Mesh in the browser |

Your eye movements also steer the simulation: closing your eyes makes it drowsy, quick eye movements make it stressed, and a steady gaze makes it focused, then relaxed.

## How it works

```mermaid
flowchart LR
    B["Browser dashboard<br/>charts, eye tracking"] <-->|"Socket.IO"| N["Node.js backend<br/>login, sessions, relay"]
    N <-->|"Socket.IO"| P["Python engine<br/>EEG simulation, classifier"]
    N <--> M[("MongoDB")]
```

1. The Python engine adds up one sine wave per frequency band, weighted by the current mental state, then adds noise.
2. Welch's method turns the last two seconds of signal into the share of power in each band.
3. The classifier scores each state from those shares, and the highest score wins:

   | State | Score |
   |-------|-------|
   | Focused | β / (α + θ), known as the engagement index |
   | Relaxed | 2 × α / β |
   | Drowsy | (α + θ) / β |
   | Stressed | 0.5 × (β + γ) / α |

4. The Node.js backend relays each visitor's own stream to their dashboard.

Blinks are detected with the eye aspect ratio (EAR), the height of the eye opening divided by its width. Each eye is compared with its own usual value, so it works for different eye shapes and cameras. Ordinary blinks are too short to count as a click.

## Tech stack

| Layer | Technology |
|-------|------------|
| Signal engine | Python, NumPy, SciPy, Flask-SocketIO |
| Backend | Node.js, Express, Socket.IO, JWT, bcrypt |
| Database | MongoDB, Mongoose |
| Dashboard | Plain JavaScript, Canvas, Web Audio, MediaPipe Face Mesh |
| Deployment | Docker, gunicorn |

## Run it locally

You need Python 3.9 to 3.12 and Node.js 18 or newer. MongoDB is optional: without it, only the demo login works.

```bash
git clone https://github.com/Priyanka-agrawal-01/neurosim.git
cd neurosim
```

**Windows:** double-click `start.bat`.
**Linux or Mac:** run `bash start.sh`.

Or start the two servers yourself, each in its own terminal:

```bash
cd python-engine
pip install -r requirements.txt
python app.py
```

```bash
cd backend
npm install
node server.js
```

Then open http://localhost:3001, choose the demo login, click **Start session**, and allow the camera if you want to try eye control.

### Eye controls

| Action | Result |
|--------|--------|
| Look around | Moves the cursor |
| Close both eyes for about half a second, then open them | Clicks the outlined button, the nearest one to the cursor. Ordinary blinks are ignored |
| Wink your left eye and hold for a moment | Scrolls up |
| Wink your right eye and hold for a moment | Scrolls down |

## Deployment

### Render (free plan)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Priyanka-agrawal-01/neurosim)

[`render.yaml`](render.yaml) sets everything up as one service and generates `JWT_SECRET` for you. Render asks for `MONGODB_URI`: paste the connection string of a MongoDB database, such as a free MongoDB Atlas one. Without it, only the demo login works.

Free services go to sleep after 15 minutes without visitors, and the next visitor waits about a minute for the site to wake up.

### Docker

To run the web server, the Python engine and MongoDB on your own server:

```bash
cp .env.example .env    # then set JWT_SECRET in .env
docker compose up --build -d
```

Only the web server is reachable from outside, on port 3001 (change it with `WEB_PORT`).

To run the app as a single container instead, for example on another hosting platform, use the `Dockerfile` in the project root and set the variables below.

### Good to know

- **Use HTTPS.** Browsers block the webcam on plain `http://`, except on localhost.
- **Run one copy of the engine.** Visitor state is kept in memory. One copy streams smoothly to about 50 visitors at once on a desktop CPU, and to about 10 on Render's free plan.

### Environment variables

| Variable | Used by | Default | Description |
|----------|---------|---------|-------------|
| `JWT_SECRET` | Node | random on each start | Signs logins. **Required** when `NODE_ENV=production` |
| `MONGODB_URI` | Node | `mongodb://127.0.0.1:27017/neurosim` | Database address |
| `PYTHON_URL` | Node | `http://127.0.0.1:5001` | Address of the Python engine |
| `CORS_ORIGIN` | Node | off in production | Set only if another site must call the API |
| `PORT` | both | `3001` / `5001` | Port to listen on |
| `HOST` | Python | `127.0.0.1` | Address `python app.py` listens on (Docker uses gunicorn) |

## API reference

<details>
<summary>REST endpoints, WebSocket events and database schema</summary>

Endpoints marked 🔑 need the `session_id` that arrives with every `eeg_data` event, as a query parameter or in the JSON body.

### Node backend (port 3001)

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| GET | `/api/health` | No | Server and database status |
| POST | `/api/auth/register` | No | Create an account |
| POST | `/api/auth/login` | No | Log in |
| POST | `/api/auth/demo` | No | Demo login, no password |
| GET | `/api/sessions` | JWT | Last 20 sessions |
| POST | `/api/session/save` | JWT | Save a session |
| GET | `/api/analytics` | JWT | Totals and average focus score |

The backend also passes these on to the engine: `/api/eeg/snapshot`, `/api/state`, `/api/session/stats` and `/api/blinks`.

### Python engine (port 5001)

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/health` | Engine status |
| GET | `/api/eeg/snapshot?state=focused` | One second of signal, with band powers and detected state |
| POST | `/api/classify` | Classify `{ "band_powers": { "alpha": 60, "beta": 20, ... } }` |
| POST | `/api/state` 🔑 | Set the state: `{ "session_id": "...", "state": "focused" }` |
| POST | `/api/session/start` 🔑 | Start the visitor's stream |
| POST | `/api/session/stop` 🔑 | Stop the visitor's stream and return its statistics |
| GET | `/api/session/stats` 🔑 | Current session statistics |
| GET | `/api/blinks` 🔑 | Last 20 simulated blinks |

### WebSocket events

| Direction | Event | Description |
|-----------|-------|-------------|
| To server | `start_stream`, `stop_stream` | Start or stop the EEG stream |
| To server | `set_state` | `{ state: 'focused' \| 'relaxed' \| 'drowsy' \| 'stressed' }` |
| To dashboard | `eeg_data` | Samples, band powers and detected state |
| To dashboard | `blink_event` | A simulated blink |
| To dashboard | `state_updated` | Confirms a state change |
| To dashboard | `engine_status` | `{ online: true \| false }` |

### Database

```js
// User
{ username, password /* bcrypt hash */, createdAt }

// Session
{ userId, sessionId, startedAt, endedAt, duration, blinkCount,
  dominantState, focusScore, stateDistribution, commands }
```

</details>

## Limitations and next steps

- The classifier is tuned on simulated signals and hasn't been tested on real EEG. The next step is training a model on a public dataset, such as those on PhysioNet.
- Login attempts aren't rate-limited yet.
- There are no automated tests in the repo yet.

---

Built by a third-year Electronics student.
