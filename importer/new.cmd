@echo off
rem double-click: bring in the photos posted since the last import
chcp 65001 >nul
cd /d "%~dp0.."
node importer\import.mjs new
pause
