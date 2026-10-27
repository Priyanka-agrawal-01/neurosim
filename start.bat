@echo off
title NeuroSim — Brain-Computer Interface Simulator

echo.
echo  ███╗   ██╗███████╗██╗   ██╗██████╗  ██████╗ ███████╗██╗███╗   ███╗
echo  ████╗  ██║██╔════╝██║   ██║██╔══██╗██╔═══██╗██╔════╝██║████╗ ████║
echo  ██╔██╗ ██║█████╗  ██║   ██║██████╔╝██║   ██║███████╗██║██╔████╔██║
echo  ██║╚██╗██║██╔══╝  ██║   ██║██╔══██╗██║   ██║╚════██║██║██║╚██╔╝██║
echo  ██║ ╚████║███████╗╚██████╔╝██║  ██║╚██████╔╝███████║██║██║ ╚═╝ ██║
echo  ╚═╝  ╚═══╝╚══════╝ ╚═════╝ ╚═╝  ╚═╝ ╚═════╝ ╚══════╝╚═╝╚═╝     ╚═╝
echo.
echo  Brain-Computer Interface Simulator
echo  ─────────────────────────────────
echo.

set ROOT=%~dp0

:: Create logs dir
if not exist "%ROOT%logs" mkdir "%ROOT%logs"

:: Install Python deps
echo [1/3] Installing Python packages...
cd "%ROOT%python-engine"
pip install -r requirements.txt -q
echo     Done.

:: Install Node deps
echo [2/3] Installing Node.js packages...
cd "%ROOT%backend"
if not exist node_modules (
    npm install --silent
)
echo     Done.

:: Start Python engine in new window
echo [3/3] Starting services...
cd "%ROOT%python-engine"
start "NeuroSim Python Engine" cmd /k "python app.py"

timeout /t 2 /nobreak >nul

:: Start Node backend in new window
cd "%ROOT%backend"
start "NeuroSim Node Backend" cmd /k "node server.js"

timeout /t 2 /nobreak >nul

echo.
echo  ─────────────────────────────────
echo  ✅ NeuroSim is running!
echo.
echo  Open frontend: %ROOT%frontend\index.html
echo  Python API:    http://localhost:5001/api/health
echo  Node API:      http://localhost:3001/api/health
echo  ─────────────────────────────────
echo.

:: Open frontend in browser
start "" "%ROOT%frontend\index.html"

pause
