@echo off
setlocal
chcp 65001 >nul
title ChatChapters
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERREUR] Node.js est introuvable. Installe-le depuis https://nodejs.org puis relance.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Installation des dependances...
  call npm install
  if errorlevel 1 (
    echo [ERREUR] npm install a echoue.
    pause
    exit /b 1
  )
)

if not exist ".env" (
  copy ".env.example" ".env" >nul
  echo Fichier .env cree : ajoute tes cles API dedans.
)

set "PORT=3210"
for /f "tokens=1,* delims==" %%a in ('findstr /b /i "PORT=" ".env"') do if not "%%b"=="" set "PORT=%%b"

echo Demarrage sur http://localhost:%PORT%  (Ctrl+C pour arreter)
if not defined NO_BROWSER start "" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:%PORT%"
node server.js
pause
