@echo off
call "%~dp0build-tutor.bat" || exit /b 1
call "%~dp0build-student.bat" || exit /b 1
echo Both APKs are in %~dp0dist
