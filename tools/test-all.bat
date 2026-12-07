@echo off
rem Runs every test suite on Windows. Run from PowerShell as  .\tools\test-all.bat  or from cmd as  tools\test-all.bat
rem Optional DB arguments are passed to the PHP tests, e.g.  tools\test-all.bat --user=hf --pass=hf --port=3307
rem Default (XAMPP): user root, empty password, port 3306. If you pass --user you must also pass --pass.
setlocal EnableExtensions
cd /d "%~dp0.."

set "DBARGS=%*"
echo %* | find "--user=" >nul
if errorlevel 1 set "DBARGS=--user=root --pass= %*"

echo == i18n ==
node packages\i18n\scripts\check.mjs
if errorlevel 1 exit /b 1

echo == schema ==
pushd packages\schema
if not exist node_modules call npm install --no-audit --no-fund
call npx vitest run
if errorlevel 1 (
  popd
  exit /b 1
)
call npx tsc --noEmit
if errorlevel 1 (
  popd
  exit /b 1
)
popd

echo == php + database ==
php apps\api\tests\run.php %DBARGS%
exit /b %errorlevel%
