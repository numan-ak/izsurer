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
"%SystemRoot%\System32\timeout.exe" /t 2 /nobreak >nul
curl -s http://localhost:8077/api/health | findstr "izsurer" >nul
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
start "" http://localhost:8077
echo.
echo  Uygulama:   http://localhost:8077
echo  API belgesi: http://localhost:8077/docs
echo  QGIS PostGIS bağlantısı: sunucu localhost, port 5477, veritabanı izsurer, kullanıcı izsurer, parola izsurer
echo  Durdurmak için stop.bat dosyasını çalıştırın.
echo.
pause
exit /b 0

:nodocker
echo  Docker Desktop çalışmıyor. Docker Desktop uygulamasını açın, motor hazır olunca bu dosyayı yeniden çalıştırın.
pause
exit /b 1

:fail
docker compose ps > baslatma_kaydi.txt 2>&1
docker compose logs api --tail 200 >> baslatma_kaydi.txt 2>&1
echo  Başlatma tamamlanamadı.
echo  Hata kaydı izsurer klasöründeki baslatma_kaydi.txt dosyasına yazıldı.
echo  8077 veya 5477 portunu başka bir uygulama kullanıyorsa onu kapatıp tekrar deneyin.
echo  Ayrıntı için: docker compose logs api
pause
exit /b 1
