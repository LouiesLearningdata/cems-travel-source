#!/bin/sh
set -eu
cd "$(dirname "$0")"
exec node ../../node_modules/vite/bin/vite.js build --config vite.config.mjs
