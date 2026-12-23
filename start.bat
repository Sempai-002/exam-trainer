@echo off
title Exam Trainer - local server

cd /d "%~dp0"

echo.
echo  ==========================================
echo   EXAM TRAINER - starting local server
echo  ==========================================
echo.

rem ---------- find Python (python or py launcher) ----------
where python >nul 2>&1
if not errorlevel 1 (
    set "PY=python"
    goto :have_py
)
where py >nul 2>&1
if not errorlevel 1 (
    set "PY=py"
    goto :have_py
)
echo  [X] Python not found in PATH.
echo      Install Python 3 from python.org (tick "Add Python to PATH"),
echo      or just double-click index.html instead.
echo.
pause
exit /b 1

:have_py
echo  [OK] Python found: %PY%

rem ---------- open browser after 2 seconds ----------
start "" /b cmd /c "timeout /t 2 /nobreak >nul & start http://127.0.0.1:8000/"

rem ---------- detect LAN IP for classmates ----------
set "LAN_IP="
for /f "delims=" %%i in ('powershell -NoProfile -Command "(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.PrefixOrigin -ne 'WellKnown' } | Select-Object -First 1).IPAddress"') do set "LAN_IP=%%i"
if "%LAN_IP%"=="" set "LAN_IP=run: ipconfig  and pick your IPv4"

echo.
echo  ==========================================
echo   For classmates (same Wi-Fi):
echo     http://%LAN_IP%:8000
echo   On this PC:
echo     http://127.0.0.1:8000
echo  ==========================================
echo.
echo  Keep this window open while using the trainer.
echo  Stop server: press Ctrl+C or close the window.
echo.

rem ---------- start server on ALL interfaces ----------
%PY% -m http.server 8000 --bind 0.0.0.0

echo.
echo  Server stopped.
pause