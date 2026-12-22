@echo off
chcp 65001 >nul
title ModuPDF - İlyas S. KATIRCI
cd /d "%~dp0"
if not exist "%~dp0src\main.js" (
  echo.
  echo  Program dosyalari bulunamadi. Zip dosyasini once bir klasore cikarin:
  echo  zip dosyasina sag tiklayin, "Tumunu ayikla" deyin, sonra cikan klasordeki
  echo  "ModuPDF by Owari.bat" dosyasina cift tiklayin.
  echo.
  pause
  exit /b 1
)
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  ModuPDF calistirmak icin Node.js gerekiyor.
  echo  Lutfen https://nodejs.org adresinden Node.js LTS surumunu kurun,
  echo  sonra bu dosyayi tekrar cift tiklayin.
  echo.
  pause
  exit /b 1
)
node launch.mjs
if errorlevel 1 (
  echo.
  echo  Program beklenmedik sekilde kapandi. Yukaridaki mesaji kontrol edin.
)
pause
