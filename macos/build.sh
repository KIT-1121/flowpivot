#!/bin/bash
set -euo pipefail
export COPYFILE_DISABLE=1

if [[ "$(uname -s)" != Darwin || "$(uname -m)" != arm64 ]]; then
  echo 'An Apple Silicon macOS host is required.' >&2
  exit 1
fi

project="$(cd "$(dirname "$0")" && pwd)"
output="${1:?Output directory required}"
mkdir -p "$output"
output="$(cd "$output" && pwd)"
artifact=ZPN-0.1.0-preview.1-macos-arm64.dmg
test ! -e "$output/$artifact"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
stage="$work/stage"
app="$stage/ZPN.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"

version=v1.19.32
archive="mihomo-darwin-arm64-$version.gz"
curl --fail --silent --show-error --location --retry 3 \
  "https://github.com/MetaCubeX/mihomo/releases/download/$version/$archive" -o "$work/$archive"
printf '%s  %s\n' 3312a6780652c622890fd4357c6a853bbf865464fd047ac7b7f52dab8de18652 "$work/$archive" | shasum -a 256 -c -
gzip -dc "$work/$archive" > "$app/Contents/MacOS/mihomo"
chmod 755 "$app/Contents/MacOS/mihomo"

swift build --package-path "$project" --scratch-path "$work/build" --configuration release --arch arm64
bin="$(swift build --package-path "$project" --scratch-path "$work/build" --configuration release --arch arm64 --show-bin-path)"
cp "$bin/ZPN" "$app/Contents/MacOS/ZPN"
for bundle in "$bin"/*.bundle; do
  if [[ -d "$bundle" ]]; then cp -R "$bundle" "$app/Contents/Resources/"; fi
done
cp "$project/Info.plist" "$app/Contents/"
cp "$project/../windows/client/core-licenses/Mihomo-LICENSE.txt" "$app/Contents/Resources/"
cp "$work/build/checkouts/Yams/LICENSE" "$app/Contents/Resources/Yams-LICENSE.txt"
cat > "$app/Contents/Resources/Third-party.txt" <<'EOF'
Mihomo v1.19.32, GPL-3.0
https://github.com/MetaCubeX/mihomo/tree/v1.19.32

Yams 5.4.0, MIT
https://github.com/jpsim/Yams/tree/5.4.0
EOF
cp "$project/README.md" "$stage/使用说明.md"
ln -s /Applications "$stage/Applications"

plutil -lint "$app/Contents/Info.plist"
codesign --force --sign - "$app/Contents/MacOS/mihomo"
codesign --force --sign - "$app"
codesign --verify --deep --strict "$app"
hdiutil create -volname "ZPN Preview" -srcfolder "$stage" -format UDZO "$output/$artifact"
(cd "$output" && shasum -a 256 "$artifact" > SHA256SUMS.txt)
