@echo off
chcp 65001 >nul
powershell -STA -NoProfile -ExecutionPolicy Bypass -File "%~dp0run_macro.ps1"
