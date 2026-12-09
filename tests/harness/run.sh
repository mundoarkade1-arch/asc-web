#!/bin/bash
# Mede a fluidez do canal ao vivo num provedor IPTV de mentira (precisa de node 20+, ffmpeg e playwright).
# uso: tests/harness/run.sh <rótulo> <segundos> [json-de-configurações]
#   RATE=0.92            o provedor entrega a 92% do tempo real (rede lenta)
#   JITTER_RANDOM=1 JITTER_EVERY_MS=1   soluços aleatórios de 0,2 a 2,5 s
#   ex.: RATE=0.92 JITTER_EVERY_MS=0 tests/harness/run.sh "equilibrado" 40 '{"buf":"balanced"}'
cd "$(dirname "$0")"; ROOT="$(cd ../.. && pwd)"
node mock-provider.mjs > /tmp/asc-prov.log 2>&1 & PP=$!
APP_DIR="$ROOT" node app-server.mjs > /tmp/asc-app.log 2>&1 & AP=$!
sleep 2; LABEL="$1" SECS="${2:-40}" CFG="$3" node measure.mjs | tail -1
kill $PP $AP 2>/dev/null; sleep 0.5; pkill -x ffmpeg 2>/dev/null; true
