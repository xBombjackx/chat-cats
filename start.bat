@echo off
rem Double-click to run Chat Cats. First run installs dependencies and makes a .env for you to fill in.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 22.13+ is needed: https://nodejs.org  & pause & exit /b 1)
node -e "const [M,m]=process.versions.node.split('.').map(Number);process.exit(M>22||(M===22&&m>=13)?0:1)" || (echo Node.js 22.13+ is needed ^(found older version^): https://nodejs.org & pause & exit /b 1)
if not exist node_modules (echo Installing... & call npm install --omit=dev || (pause & exit /b 1))
if not exist .env (
  copy .env.example .env >nul
  echo Made .env - set TWITCH_CHANNEL ^(and/or KICK_CHANNEL^) in it, save, then run this again.
  notepad .env
  pause
  exit /b 0
)
echo Starting Chat Cats. Keep this window open while you stream; the admin page opens in your browser.
set OPEN_ADMIN=1
node --no-warnings=ExperimentalWarning server/index.js
pause
