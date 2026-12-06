@echo off
REM Build the tutor APK: web build + sync + gradle + copy to dist\tutor_app.apk
cd /d "%~dp0tutor_app"
if not exist node_modules call npm install || exit /b 1
call npm run apk
if errorlevel 1 (echo BUILD FAILED & exit /b 1)
echo Open the dist folder: %~dp0dist
