@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"

set "NODE_EXE="
for /f "delims=" %%N in ('where node 2^>nul') do if not defined NODE_EXE set "NODE_EXE=%%N"
if not defined NODE_EXE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE_EXE if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles(x86)%\nodejs\node.exe"
if not defined NODE_EXE if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE_EXE=%LOCALAPPDATA%\Programs\nodejs\node.exe"
if not defined NODE_EXE if exist "%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe" set "NODE_EXE=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"

if not defined NODE_EXE (
  echo [ERROR] Node.js was not found in PATH, common install folders, or the Codex runtime.
  set "BUILD_EXIT=1"
  goto finish
)

echo ========================================
echo   Grid Inventory Standalone Build
echo ========================================
echo.
echo Node: %NODE_EXE%
echo Validating configuration and building index-standalone.html...
echo.

"%NODE_EXE%" "tools\build-standalone.js"
set "BUILD_EXIT=%ERRORLEVEL%"

echo.
if not "%BUILD_EXIT%"=="0" (
  echo [FAILED] Check the configuration and asset errors above.
) else (
  echo [DONE] Generated: %~dp0index-standalone.html
)

:finish
popd
echo.
if /I not "%~1"=="--no-pause" pause
exit /b %BUILD_EXIT%
