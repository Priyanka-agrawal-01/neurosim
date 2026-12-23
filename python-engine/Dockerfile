FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1
WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app.py .

USER nobody
EXPOSE 5001

# Exactly one worker: each visitor's state lives in this process's memory.
# Every connected visitor holds one thread, so --threads also caps connections.
CMD ["sh", "-c", "exec gunicorn --no-control-socket --workers 1 --threads 100 --bind 0.0.0.0:${PORT:-5001} app:app"]
