#!/bin/bash
cd "$(dirname "$0")"
if ! command -v python3 >/dev/null; then osascript -e 'display dialog "Не найден Python 3. Установите его с python.org и запустите снова." buttons {"OK"}'; exit 1; fi
exec python3 server.py
