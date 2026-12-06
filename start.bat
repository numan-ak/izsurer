@echo off
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"
title İzsürer

echo.
echo  İzsürer: kayıp kişi arama planlama sistemi
echo  ------------------------------------------
echo.

where docker >nul 2>&1
if errorlevel 1 goto :nodocker
docker info >nul 2>&1
if errorlevel 1 goto :nodocker

echo [1/4] Veritabanı ve uygulama kapsayıcıları hazırlanıyor...
docker compose up -d --build
if errorlevel 1 goto :fail

echo [2/4] Sunucunun açılması bekleniyor...
set /a tries=0
:wait
set /a tries+=1
if %tries% gtr 90 goto :fail
timeout /t 2 /nobreak >nul
curl -s -o nul -w "%%{http_code}" http://localhost:8000/api/health | findstr "200" >nul
if errorlevel 1 goto :wait

if exist "data\areas\sakarya\meta.json" goto :ready
echo [3/4] Gerçek veri ilk kez hazırlanıyor: Copernicus DEM, ESA WorldCover ve OpenStreetMap.
echo       İnternet hızına göre 5 ile 15 dakika sürebilir. Sonraki açılışlarda bu adım atlanır.
docker compose exec api python -m izsurer prepare sakarya
if errorlevel 1 (
  echo.
  echo  Veri hazırlanamadı. İnternet bağlantısını kontrol edip start.bat dosyasını yeniden çalıştırın.
  echo  Ayrıntı için: docker compose logs api
  pause
  exit /b 1
)

:ready
echo [4/4] Tarayıcı açılıyor.
start "" http://localhost:8000
echo.
echo  Uygulama:   http://localhost:8000
echo  API belgesi: http://localhost:8000/docs
echo  QGIS PostGIS bağlantısı: sunucu localhost, port 5433, veritabanı izsurer, kullanıcı izsurer, parola izsurer
echo  Durdurmak için stop.bat dosyasını çalıştırın.
echo.
pause
exit /b 0

:nodocker
echo  Docker Desktop çalışmıyor. Docker Desktop uygulamasını açın, motor hazır olunca bu dosyayı yeniden çalıştırın.
pause
exit /b 1

:fail
echo  Başlatma tamamlanamadı. Ayrıntı için: docker compose logs
pause
exit /b 1
