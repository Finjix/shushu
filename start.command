#!/bin/bash
cd -- "$(dirname -- "$0")" || exit 1

if [[ ! -f public/index.html || ! -f scripts/dev-server.py ]]; then
  echo "找不到网页或预览服务脚本，请将 start.command 放在项目根目录。" >&2
  exit 1
fi

if ! command -v python3 >/dev/null; then
  echo "请先安装 Python 3，再启动预览。" >&2
  exit 1
fi

echo "启动预览后请保持终端窗口打开，按 Ctrl+C 停止服务。"
exec python3 scripts/dev-server.py --open-browser
