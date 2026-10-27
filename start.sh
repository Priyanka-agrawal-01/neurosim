#!/bin/bash

# NeuroSim — Master Startup Script
# Starts Python Engine + Node.js Backend together

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
PURPLE='\033[0;35m'
NC='\033[0m'

echo ""
echo -e "${PURPLE}  ███╗   ██╗███████╗██╗   ██╗██████╗  ██████╗ ███████╗██╗███╗   ███╗${NC}"
echo -e "${PURPLE}  ████╗  ██║██╔════╝██║   ██║██╔══██╗██╔═══██╗██╔════╝██║████╗ ████║${NC}"
echo -e "${PURPLE}  ██╔██╗ ██║█████╗  ██║   ██║██████╔╝██║   ██║███████╗██║██╔████╔██║${NC}"
echo -e "${PURPLE}  ██║╚██╗██║██╔══╝  ██║   ██║██╔══██╗██║   ██║╚════██║██║██║╚██╔╝██║${NC}"
echo -e "${PURPLE}  ██║ ╚████║███████╗╚██████╔╝██║  ██║╚██████╔╝███████║██║██║ ╚═╝ ██║${NC}"
echo -e "${PURPLE}  ╚═╝  ╚═══╝╚══════╝ ╚═════╝ ╚═╝  ╚═╝ ╚═════╝ ╚══════╝╚═╝╚═╝     ╚═╝${NC}"
echo ""
echo -e "${CYAN}  Brain-Computer Interface Simulator — Full Stack${NC}"
echo -e "${YELLOW}  ─────────────────────────────────────────────────${NC}"
echo ""

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# ─── Check dependencies ───────────────────────────────────────────────────
echo -e "${CYAN}[1/4] Checking dependencies...${NC}"

if ! command -v python3 &>/dev/null && ! command -v python &>/dev/null; then
  echo -e "${RED}✗ Python not found. Install from python.org${NC}"; exit 1
fi
PYTHON=$(command -v python3 || command -v python)
echo -e "${GREEN}  ✓ Python: $($PYTHON --version)${NC}"

if ! command -v node &>/dev/null; then
  echo -e "${RED}✗ Node.js not found. Install from nodejs.org${NC}"; exit 1
fi
echo -e "${GREEN}  ✓ Node.js: $(node --version)${NC}"

if command -v mongod &>/dev/null; then
  echo -e "${GREEN}  ✓ MongoDB: found (sessions will be saved)${NC}"
else
  echo -e "${YELLOW}  ⚠ MongoDB not found — running in demo mode (no session history)${NC}"
fi

# ─── Install Python deps ─────────────────────────────────────────────────
echo ""
echo -e "${CYAN}[2/4] Installing Python packages...${NC}"
cd "$ROOT/python-engine"
$PYTHON -m pip install -r requirements.txt -q --exists-action i
echo -e "${GREEN}  ✓ Python packages ready${NC}"

# ─── Install Node deps ───────────────────────────────────────────────────
echo ""
echo -e "${CYAN}[3/4] Installing Node.js packages...${NC}"
cd "$ROOT/backend"
if [ ! -d node_modules ]; then
  npm install --silent
fi
echo -e "${GREEN}  ✓ Node packages ready${NC}"

# ─── Start services ───────────────────────────────────────────────────────
echo ""
echo -e "${CYAN}[4/4] Starting services...${NC}"
echo ""

# Kill any existing instances
pkill -f "python.*app.py" 2>/dev/null
pkill -f "node.*server.js" 2>/dev/null
sleep 0.5

# Start Python engine
cd "$ROOT/python-engine"
$PYTHON app.py > "$ROOT/logs/python.log" 2>&1 &
PYTHON_PID=$!
echo -e "${GREEN}  ✓ Python Engine started (PID: $PYTHON_PID) → http://localhost:5001${NC}"

sleep 1.5

# Start Node backend
cd "$ROOT/backend"
node server.js > "$ROOT/logs/node.log" 2>&1 &
NODE_PID=$!
echo -e "${GREEN}  ✓ Node Backend started (PID: $NODE_PID) → http://localhost:3001${NC}"

sleep 1

echo ""
echo -e "${YELLOW}  ─────────────────────────────────────────────────${NC}"
echo -e "${GREEN}  ✅ NeuroSim is running!${NC}"
echo ""
echo -e "  ${CYAN}Open frontend:${NC}  $ROOT/frontend/index.html"
echo -e "  ${CYAN}Python API:${NC}     http://localhost:5001/api/health"
echo -e "  ${CYAN}Node API:${NC}       http://localhost:3001/api/health"
echo ""
echo -e "  ${YELLOW}Logs:${NC}"
echo -e "  Python → $ROOT/logs/python.log"
echo -e "  Node   → $ROOT/logs/node.log"
echo ""
echo -e "  ${RED}Press Ctrl+C to stop all services${NC}"
echo -e "${YELLOW}  ─────────────────────────────────────────────────${NC}"
echo ""

# Open browser if possible
if command -v xdg-open &>/dev/null; then
  xdg-open "$ROOT/frontend/index.html" 2>/dev/null &
elif command -v open &>/dev/null; then
  open "$ROOT/frontend/index.html" 2>/dev/null &
fi

# Wait and cleanup on exit
trap "echo ''; echo -e '${RED}Stopping NeuroSim...${NC}'; kill $PYTHON_PID $NODE_PID 2>/dev/null; echo 'Done.'; exit 0" INT TERM

wait
