@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo GitHub Pages demosu için senaryolar hesaplanıyor...
docker compose exec api python -m izsurer export-demo
if errorlevel 1 (
  echo Önce start.bat ile uygulamayı başlatın.
  pause
  exit /b 1
)
echo Demo verisi web\public-demo\demo klasörüne yazıldı. Değişiklikleri GitHub'a gönderdiğinizde demo güncellenir.
pause
