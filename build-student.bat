@echo off
REM Build the student APK: web build + sync + gradle + copy to dist\student_app.apk
cd /d "%~dp0student_app"
if not exist node_modules call npm install || exit /b 1
call npm run apk
if errorlevel 1 (echo BUILD FAILED & exit /b 1)
echo Open the dist folder: %~dp0dist
