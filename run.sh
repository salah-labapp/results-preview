#!/bin/sh
# تشغيل نظام نتائج معامل النور محليًا (خطوة واحدة)
cd "$(dirname "$0")" || exit 1
PORT="${1:-8080}"
echo "نظام نتائج معامل النور شغال على: http://localhost:$PORT"
echo "اقفل بـ Ctrl+C"
python3 -m http.server "$PORT" --bind 127.0.0.1
