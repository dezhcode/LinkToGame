#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")/.."

cargo build --locked --release --target wasm32-unknown-unknown

mkdir -p dist/wasm
cp -R web/. dist/
wasm-bindgen --target web --no-typescript --out-dir dist/wasm \
  target/wasm32-unknown-unknown/release/link_to_game.wasm
