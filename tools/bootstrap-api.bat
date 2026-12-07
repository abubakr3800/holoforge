@echo off
rem Turns apps\api (overlay: migrations, services, controllers, routes) into a runnable Laravel app. Windows version.
rem Needs: PHP 8.2+ and Composer 2 on PATH, internet access.  Re-runnable: existing Holoforge files are never overwritten.
rem XAMPP: add C:\xampp\php to PATH. Defaults to MySQL user root with an empty password; override with  set DB_USER=hf  and  set DB_PASS=hf  first.
setlocal EnableExtensions
cd /d "%~dp0.."
set "ROOT=%CD%"
if not defined DB_USER set "DB_USER=root"

where php >nul 2>&1
if errorlevel 1 (
  echo PHP was not found on PATH. In XAMPP add C:\xampp\php to the PATH variable.
  exit /b 1
)
where composer >nul 2>&1
if errorlevel 1 (
  echo Composer was not found on PATH. Install it from getcomposer.org
  exit /b 1
)

set "TMPAPP=%TEMP%\hf-laravel-%RANDOM%"
echo Creating a fresh Laravel app in %TMPAPP% ...
call composer create-project laravel/laravel "%TMPAPP%\app" --no-interaction --prefer-dist
if errorlevel 1 exit /b 1

rem robocopy with /XC /XN /XO skips every file that already exists, so Holoforge files are never overwritten. Exit codes 0 to 7 mean success.
robocopy "%TMPAPP%\app" "%ROOT%\apps\api" /E /XC /XN /XO /NFL /NDL /NJH /NJS /NP
if errorlevel 8 exit /b 1

pushd "%ROOT%\apps\api"
call composer require laravel/sanctum opis/json-schema laravel/horizon --no-interaction
if errorlevel 1 (
  popd
  exit /b 1
)
if exist "database\migrations\0001_01_01_000000_create_users_table.php" del "database\migrations\0001_01_01_000000_create_users_table.php"
php "%ROOT%\tools\register-provider.php" "bootstrap\providers.php"
if not exist .env copy .env.example .env >nul
php "%ROOT%\tools\configure-env.php" --file=.env --user=%DB_USER% --pass=%DB_PASS%
php artisan key:generate
php artisan install:api --no-interaction
php artisan horizon:install
popd
rmdir /s /q "%TMPAPP%"

echo.
echo Done. Next, create the database tables (safe even if you already imported the schema):
echo     cd apps\api
echo     php artisan migrate
echo     php artisan hf:install you@example.com --name="Abubakr" --workspace="SC R&D" --locale=ar
echo     php artisan serve
