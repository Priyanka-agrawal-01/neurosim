#!/bin/bash
# Starts the Python engine and the Node backend in one container (see the root Dockerfile).
# If either one stops, everything stops, so the host restarts the container.
cd "$(dirname "$0")/.."

stop() { kill -TERM $(jobs -p) 2>/dev/null; }
trap stop TERM INT

# The engine only listens inside the container; visitors reach it through the backend
(cd python-engine && exec gunicorn --no-control-socket --workers 1 --threads 100 --graceful-timeout 5 --bind 127.0.0.1:5001 app:app) &
(cd backend && exec node server.js) &

wait -n
code=$?
stop
wait
exit $code
