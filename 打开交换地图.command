#!/bin/zsh
set -u
root="${0:A:h}"
cd "$root/server" || exit 1

# A usable Node must be new enough AND able to load the project's native modules.
# Signed app-bundled runtimes (e.g. inside ChatGPT.app) refuse third-party .node
# files, so the version check alone is not enough.
probe='const [major, minor] = process.versions.node.split(".").map(Number)
if (!(major > 20 || (major === 20 && minor >= 19))) process.exit(1)
require(process.argv[1])'
native="$root/client/node_modules/rollup/dist/native.js"

candidates=(${(f)"$(whence -ap node 2>/dev/null)"} /opt/homebrew/bin/node /usr/local/bin/node "/Applications/ChatGPT.app/Contents/Resources/node")
for candidate in "${candidates[@]}"; do
  [[ -n "$candidate" && -x "$candidate" ]] || continue
  "$candidate" -e "$probe" "$native" >/dev/null 2>&1 || continue
  (
    for attempt in {1..120}; do
      if curl -fsS --noproxy '*' --max-time 1 http://127.0.0.1:5173/@vite/client >/dev/null 2>&1; then
        open 'http://127.0.0.1:5173/#/world-map'
        exit
      fi
      sleep 1
    done
  ) &
  opener=$!
  trap 'kill "$opener" 2>/dev/null || true' EXIT
  echo "使用 Node $("$candidate" -v)：$candidate"
  "$candidate" --import ./node_modules/tsx/dist/loader.mjs local-preview/launcher.ts
  exit $?
done
echo '没有找到可用的 Node.js（需要 20.19 或更高版本，推荐 22 LTS），请安装后再重新打开此文件。'
exit 1
