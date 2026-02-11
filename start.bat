@echo off
setlocal EnableExtensions
cd /d "%~dp0"
echo ========================================================
echo       V68 Studio - Hybrid Engine Starter
echo ========================================================

where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js not found in PATH.
    pause
    exit /b 1
)

where npm >nul 2>&1
if errorlevel 1 (
    echo [ERROR] npm not found in PATH.
    pause
    exit /b 1
)

:: Update credentials using Node.js
if exist "setup-env.cjs" (
    echo Running setup-env.cjs...
    node setup-env.cjs
    if errorlevel 1 (
        echo [ERROR] setup-env.cjs failed.
        pause
        exit /b 1
    )
)

:: Start Server
echo Checking port 8889...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr /R /C:":8889 .*LISTENING"') do (
    echo Killing process on port 8889 [PID %%a]...
    taskkill /F /PID %%a >nul 2>&1
)
echo Starting Vite Server...
call npm run dev
if errorlevel 1 (
    echo [ERROR] npm run dev failed. Check the message above.
    pause
    exit /b 1
)

pause
