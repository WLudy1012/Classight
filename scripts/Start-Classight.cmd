@echo off
setlocal DisableDelayedExpansion
pushd "%~dp0" || exit /b 1
set "ASPNETCORE_ENVIRONMENT=Production"
set "DOTNET_ENVIRONMENT=Production"
set "DOTNET_BUNDLE_EXTRACT_BASE_DIR=%~dp0data\bundle"
"%~dp0ClassightDaemon.exe"
set "daemonExit=%ERRORLEVEL%"
popd
exit /b %daemonExit%
