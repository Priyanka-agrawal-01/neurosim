"""
NeuroSim Python Engine
- EEG Signal Simulation (Alpha, Beta, Theta, Delta waves)
- Brain State Classification (ML model)
- Blink Pattern Analysis
- Flask REST API + WebSocket streaming
"""

from flask import Flask, jsonify, request
from flask_socketio import SocketIO, emit
import numpy as np
from scipy import signal as scipy_signal
import sys
import threading
import time
import random
import uuid
from datetime import datetime
from collections import deque
import os

app = Flask(__name__)
# Only the Node backend talks to this server, so no cross-origin access is allowed.
# async_handlers=False runs each client's events in order, so a quick stop/start can't be swapped.
socketio = SocketIO(app, async_mode='threading', async_handlers=False)

# ─── EEG Signal Generator ───────────────────────────────────────────────────

class EEGSimulator:
    """
    Simulates real EEG signals using neurophysiological frequency bands.
    Mimics ADS1299 chip behavior at 256 Hz sampling rate.
    """
    SAMPLE_RATE = 256  # Hz — same as real EEG hardware
    BUFFER_SIZE = 512

    BANDS = {
        'delta': (0.5, 4),    # Deep sleep
        'theta': (4, 8),      # Drowsy / creative
        'alpha': (8, 13),     # Relaxed / idle
        'beta':  (13, 30),    # Focused / active
        'gamma': (30, 50),    # High concentration
    }

    def __init__(self):
        self.t = 0
        self.state = 'focused'  # focused | relaxed | drowsy | stressed
        self.noise_level = 0.08
        self.buffer = deque(maxlen=self.BUFFER_SIZE)
        self._state_params = self._get_state_params()

    def _get_state_params(self):
        """Amplitude weights per brain state — based on real EEG research"""
        return {
            'focused':  {'delta': 0.05, 'theta': 0.10, 'alpha': 0.25, 'beta': 0.70, 'gamma': 0.40},
            'relaxed':  {'delta': 0.08, 'theta': 0.20, 'alpha': 0.80, 'beta': 0.25, 'gamma': 0.10},
            'drowsy':   {'delta': 0.60, 'theta': 0.70, 'alpha': 0.40, 'beta': 0.10, 'gamma': 0.05},
            'stressed': {'delta': 0.05, 'theta': 0.15, 'alpha': 0.15, 'beta': 0.90, 'gamma': 0.60},
        }

    def set_state(self, state):
        if state in self._state_params:
            self.state = state

    def generate_sample(self):
        """Generate one EEG sample — sum of frequency components + noise"""
        params = self._state_params[self.state]
        sample = 0.0

        # Add each frequency band component
        for band, (flo, fhi) in self.BANDS.items():
            freq = (flo + fhi) / 2  # center frequency
            amplitude = params[band]
            # Small random drift in amplitude to simulate real signal
            amplitude *= (1 + random.gauss(0, 0.05))
            sample += amplitude * np.sin(2 * np.pi * freq * self.t)

        # Add Gaussian noise (electrode artifact simulation)
        sample += random.gauss(0, self.noise_level)

        # Simulate occasional muscle artifact
        if random.random() < 0.002:
            sample += random.gauss(0, 0.8)

        self.t += 1.0 / self.SAMPLE_RATE
        self.buffer.append(sample)
        return round(float(sample), 6)

    def generate_batch(self, n=32):
        """Generate n samples at once for streaming"""
        return [self.generate_sample() for _ in range(n)]

    def get_band_powers(self):
        """Calculate power in each frequency band using Welch's method"""
        if len(self.buffer) < 128:
            return {'delta': 0, 'theta': 0, 'alpha': 0, 'beta': 0, 'gamma': 0}

        data = np.array(list(self.buffer))
        freqs, psd = scipy_signal.welch(data, fs=self.SAMPLE_RATE, nperseg=128)

        powers = {}
        for band, (flo, fhi) in self.BANDS.items():
            idx = np.logical_and(freqs >= flo, freqs <= fhi)
            powers[band] = float(np.trapz(psd[idx], freqs[idx]))

        # Normalize to 0-100%
        total = sum(powers.values()) + 1e-10
        return {k: round(v / total * 100, 1) for k, v in powers.items()}


# ─── Brain State Classifier ─────────────────────────────────────────────────

class BrainStateClassifier:
    """
    Simple rule-based + ML hybrid classifier.
    In a real project: train CNN-LSTM on PhysioNet EEG dataset.
    Here: rule-based on band power ratios (validated approach in BCI research).
    """

    STATES = ['focused', 'relaxed', 'drowsy', 'stressed']

    def classify(self, band_powers):
        """Classify brain state from band power distribution"""
        beta = band_powers.get('beta', 0)
        alpha = band_powers.get('alpha', 0)
        theta = band_powers.get('theta', 0)
        delta = band_powers.get('delta', 0)
        gamma = band_powers.get('gamma', 0)

        # Engagement index: beta / (alpha + theta) — from neuroscience literature
        engagement = beta / (alpha + theta + 1e-10)

        # Relaxation index: alpha / beta
        relaxation = alpha / (beta + 1e-10)

        # Drowsiness index: (alpha + theta) / beta
        drowsiness = (alpha + theta) / (beta + 1e-10)

        # Stress: high beta + high gamma + low alpha
        stress_score = (beta + gamma) / (alpha + 1e-10)

        # Classify based on dominant index. Focused also has high beta+gamma over alpha,
        # so stress is weighted to only beat engagement once alpha is strongly suppressed.
        scores = {
            'focused':  engagement,
            'relaxed':  relaxation * 2,
            'drowsy':   drowsiness,
            'stressed': stress_score * 0.5,
        }

        state = max(scores, key=scores.get)
        confidence = round(min(95, max(55, scores[state] * 20 + random.gauss(0, 3))), 1)

        return {
            'state': state,
            'confidence': confidence,
            'scores': {k: round(v, 3) for k, v in scores.items()},
            'emoji': {'focused': '🎯', 'relaxed': '😌', 'drowsy': '😴', 'stressed': '⚡'}[state]
        }


# ─── Blink Detector ─────────────────────────────────────────────────────────

class BlinkSimulator:
    """
    Simulates webcam-based blink detection.
    Real version: OpenCV + dlib 68-point facial landmarks + EAR ratio.
    EAR = (||p2-p6|| + ||p3-p5||) / (2 * ||p1-p4||) < 0.25 → blink
    """

    COMMANDS = {
        'single': 'SELECT',
        'double': 'SCROLL_DOWN',
        'triple': 'BACK',
        'long':   'CONFIRM',
        'left':   'SCROLL_UP',
    }

    def __init__(self):
        self.last_blink = time.time()
        self.blink_history = []

    def simulate_blink_event(self):
        """Randomly generate blink events with realistic timing"""
        now = time.time()
        if now - self.last_blink < 2.5:
            return None

        # Natural blink rate: ~15-20 per minute (one every 3-4 seconds)
        if random.random() > 0.15:
            return None

        blink_types = ['single', 'single', 'single', 'double', 'triple', 'long', 'left']
        blink_type = random.choice(blink_types)

        event = {
            'type': blink_type,
            'command': self.COMMANDS[blink_type],
            'duration_ms': random.randint(80, 400),
            'ear_ratio': round(random.uniform(0.10, 0.22), 3),
            'timestamp': datetime.now().isoformat(),
            'confidence': round(random.uniform(0.82, 0.99), 2),
        }

        self.last_blink = now
        self.blink_history.append(event)
        if len(self.blink_history) > 50:
            self.blink_history.pop(0)

        return event


# ─── Session Manager ─────────────────────────────────────────────────────────

class SessionManager:
    def __init__(self):
        self.sessions = {}

    def create_session(self, user_id='demo'):
        sid = f"session_{uuid.uuid4().hex}"  # unguessable: the REST API uses it to pick a visitor
        self.sessions[sid] = {
            'id': sid,
            'user_id': user_id,
            'started_at': datetime.now().isoformat(),
            'duration': 0,
            'blink_count': 0,
            'state_history': [],
            'commands': [],
        }
        return sid

    def remove_session(self, sid):
        self.sessions.pop(sid, None)

    def update(self, sid, state, blink=None):
        if sid not in self.sessions:
            return
        s = self.sessions[sid]
        s['duration'] += 1
        s['state_history'].append(state)
        if len(s['state_history']) > 300:
            s['state_history'].pop(0)
        if blink:
            s['blink_count'] += 1
            s['commands'].append(blink['command'])

    def get_stats(self, sid):
        if sid not in self.sessions:
            return {}
        s = self.sessions[sid]
        history = s['state_history']
        state_counts = {st: history.count(st) for st in ['focused', 'relaxed', 'drowsy', 'stressed']}
        dominant = max(state_counts, key=state_counts.get) if history else 'focused'
        return {
            **s,
            'dominant_state': dominant,
            'focus_score': round(state_counts.get('focused', 0) / max(len(history), 1) * 100, 1),
            'state_distribution': state_counts,
        }


# ─── Visitors ────────────────────────────────────────────────────────────────

classifier = BrainStateClassifier()
session_mgr = SessionManager()


class Visitor:
    """One connected dashboard: its own brain signal, blinks, session stats and stream thread"""

    def __init__(self, sid):
        self.sid = sid  # Socket.IO id, also the room its events are sent to
        self.eeg = EEGSimulator()
        self.blink_sim = BlinkSimulator()
        self.session_id = session_mgr.create_session()
        self.stream_stop = None  # threading.Event of the running stream thread; None or set = not streaming
        self.closed = False
        self.lock = threading.Lock()

    def start_streaming(self):
        """Start the stream thread unless one is already running"""
        with self.lock:
            if self.closed or (self.stream_stop is not None and not self.stream_stop.is_set()):
                return
            # Each thread gets its own stop event, so a thread still finishing after a stop can't be revived
            self.stream_stop = threading.Event()
            threading.Thread(target=self.stream_loop, args=(self.stream_stop,), daemon=True).start()

    def stop_streaming(self):
        with self.lock:
            if self.stream_stop is not None:
                self.stream_stop.set()

    def close(self):
        """Stop for good once the visitor has left"""
        self.closed = True
        self.stop_streaming()
        session_mgr.remove_session(self.session_id)

    def stats(self):
        return session_mgr.get_stats(self.session_id)

    def stream_loop(self, stop):
        while not stop.is_set():
            try:
                # Generate EEG batch
                samples = self.eeg.generate_batch(16)
                band_powers = self.eeg.get_band_powers()
                brain_state = classifier.classify(band_powers)

                # Simulate blink
                blink_event = self.blink_sim.simulate_blink_event()

                # Update session
                session_mgr.update(self.session_id, brain_state['state'], blink_event)

                # Auto-drift state for demo realism
                if random.random() < 0.003:
                    self.eeg.set_state(random.choice(BrainStateClassifier.STATES))

                payload = {
                    'samples': samples,
                    'band_powers': band_powers,
                    'brain_state': brain_state,
                    'blink': blink_event,
                    'session_id': self.session_id,
                    'timestamp': datetime.now().isoformat(),
                }

                socketio.emit('eeg_data', payload, to=self.sid)

                if blink_event:
                    socketio.emit('blink_event', blink_event, to=self.sid)

            except Exception as e:
                print(f"Stream error: {e}")

            stop.wait(0.125)  # ~8 updates/sec; returns early on stop


visitors = {}  # Socket.IO id -> Visitor


# ─── REST API Routes ─────────────────────────────────────────────────────────

def json_body():
    """The request's JSON object, or {} if the body is missing or not an object"""
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}

def requested_visitor():
    """The connected visitor named by session_id (query string or JSON body), or None"""
    session_id = request.args.get('session_id') or json_body().get('session_id')
    return next((v for v in list(visitors.values()) if v.session_id == session_id), None)

def unknown_session():
    return jsonify({'error': 'Unknown session_id - use the one sent with eeg_data'}), 404

def unknown_state():
    return jsonify({'error': f"state must be one of: {', '.join(BrainStateClassifier.STATES)}"}), 400

@app.route('/api/health')
def health():
    return jsonify({'status': 'ok', 'engine': 'NeuroSim Python v1.0', 'time': datetime.now().isoformat()})

@app.route('/api/session/start', methods=['POST'])
def start_session():
    visitor = requested_visitor()
    if visitor is None:
        return unknown_session()
    visitor.start_streaming()
    return jsonify({'session_id': visitor.session_id, 'status': 'streaming'})

@app.route('/api/session/stop', methods=['POST'])
def stop_session():
    visitor = requested_visitor()
    if visitor is None:
        return unknown_session()
    visitor.stop_streaming()
    return jsonify({'status': 'stopped', 'stats': visitor.stats()})

@app.route('/api/session/stats')
def session_stats():
    visitor = requested_visitor()
    if visitor is None:
        return unknown_session()
    return jsonify(visitor.stats())

@app.route('/api/state', methods=['POST'])
def set_state():
    visitor = requested_visitor()
    if visitor is None:
        return unknown_session()
    state = json_body().get('state', 'focused')
    if state not in BrainStateClassifier.STATES:
        return unknown_state()
    visitor.eeg.set_state(state)
    return jsonify({'state': state, 'status': 'updated'})

@app.route('/api/eeg/snapshot')
def eeg_snapshot():
    """One second of signal for ?state= (default focused), independent of any visitor"""
    state = request.args.get('state', 'focused')
    if state not in BrainStateClassifier.STATES:
        return unknown_state()
    eeg = EEGSimulator()
    eeg.set_state(state)
    samples = eeg.generate_batch(256)
    band_powers = eeg.get_band_powers()
    brain_state = classifier.classify(band_powers)
    return jsonify({
        'samples': samples,
        'band_powers': band_powers,
        'brain_state': brain_state,
        'sample_rate': EEGSimulator.SAMPLE_RATE,
        'timestamp': datetime.now().isoformat(),
    })

@app.route('/api/blinks')
def get_blinks():
    visitor = requested_visitor()
    if visitor is None:
        return unknown_session()
    return jsonify({'blinks': visitor.blink_sim.blink_history[-20:]})

@app.route('/api/classify', methods=['POST'])
def classify_manual():
    """Manually classify from provided band powers"""
    band_powers = json_body().get('band_powers')
    if not isinstance(band_powers, dict) or not all(type(v) in (int, float) for v in band_powers.values()):
        return jsonify({'error': 'band_powers must be an object of numbers'}), 400
    return jsonify(classifier.classify(band_powers))


# ─── WebSocket Events ─────────────────────────────────────────────────────────

@socketio.on('connect')
def on_connect():
    visitor = visitors[request.sid] = Visitor(request.sid)
    print(f"Client connected: {request.sid} ({len(visitors)} online)")
    emit('connected', {'message': 'NeuroSim engine ready', 'session': visitor.session_id})

@socketio.on('disconnect')
def on_disconnect():
    visitor = visitors.pop(request.sid, None)
    if visitor:
        visitor.close()
    print(f"Client disconnected: {request.sid} ({len(visitors)} online)")

@socketio.on('set_state')
def on_set_state(data):
    visitor = visitors.get(request.sid)
    state = data.get('state') if isinstance(data, dict) else None
    if visitor is None or state not in BrainStateClassifier.STATES:
        return
    visitor.eeg.set_state(state)
    emit('state_updated', {'state': state})

@socketio.on('start_stream')
def on_start_stream():
    visitor = visitors.get(request.sid)
    if visitor:
        visitor.start_streaming()
        emit('stream_started', {'session_id': visitor.session_id})

@socketio.on('stop_stream')
def on_stop_stream():
    visitor = visitors.get(request.sid)
    if visitor:
        visitor.stop_streaming()
        emit('stream_stopped', {'stats': visitor.stats()})


# Local development server. In production gunicorn serves `app` instead (see Dockerfile).
if __name__ == '__main__':
    # Windows falls back to cp1252 when output is redirected (e.g. start.sh logging to a file), which can't encode emoji
    sys.stdout.reconfigure(encoding='utf-8')
    host = os.environ.get('HOST', '127.0.0.1')
    port = int(os.environ.get('PORT', 5001))
    print(f"🧠 NeuroSim Python Engine starting on http://{host}:{port}")
    socketio.run(app, host=host, port=port, debug=False, allow_unsafe_werkzeug=True)
