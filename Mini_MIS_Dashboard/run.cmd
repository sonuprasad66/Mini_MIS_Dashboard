@echo off
if not exist "%~dp0node_modules" (pushd "%~dp0" & call npm install --no-audit --no-fund & popd)
node "%~dp0src\cli.js" %*
