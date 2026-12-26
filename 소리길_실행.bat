@echo off
chcp 65001 >nul
rem 소리길 SORIGIL 실행 — Chrome 또는 Edge 로 index.html 을 연다 (마이크 분석은 이 두 브라우저 기준으로 시험됨)
set "HERE=%~dp0"
set "PAGE=%HERE%index.html"
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
  start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" "%PAGE%"
  goto :eof
)
if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" (
  start "" "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" "%PAGE%"
  goto :eof
)
if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" (
  start "" "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" "%PAGE%"
  goto :eof
)
start "" "%PAGE%"
