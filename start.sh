#!/usr/bin/env bash
# macOS ve Linux için başlatma betiği
set -euo pipefail
cd "$(dirname "$0")"
docker compose up -d --build
echo "Sunucu bekleniyor..."
for i in $(seq 1 90); do
  curl -fs http://localhost:8077/api/health >/dev/null && break
  sleep 2
done
if [ ! -f data/areas/sakarya/meta.json ]; then
  echo "Gerçek veri ilk kez hazırlanıyor (5 ile 15 dakika)..."
  docker compose exec api python -m izsurer prepare sakarya
fi
echo "Hazır: http://localhost:8077"
(command -v xdg-open >/dev/null && xdg-open http://localhost:8077) || (command -v open >/dev/null && open http://localhost:8077) || true
