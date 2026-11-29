#!/bin/sh
# Export platform sizes from the approved, transparent Mimi illustration.
set -eu
cd "$(dirname "$0")/.."
catalog=app/iOS/Assets.xcassets
desktop=app/desktop
source="$catalog/MimiRoom.imageset/mimi.png"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/Mimi.iconset"
magick "$source" -crop 802x802+75+0 +repage -strip "$stage/portrait.png"
magick "$stage/portrait.png" -resize 192x192 -strip PNG32:"$desktop/ui/avatar.png"
cp "$desktop/ui/avatar.png" "$catalog/Companion.imageset/companion.png"
magick "$source" -resize x384 -strip PNG32:"$desktop/ui/mimi-room.png"
magick "$stage/portrait.png" -background '#f6eee3' -alpha remove -alpha off -resize 1024x1024 -strip PNG24:"$catalog/AppIcon.appiconset/Icon.png"
magick "$catalog/AppIcon.appiconset/Icon.png" -resize 824x824 \
  \( -size 824x824 xc:none -fill white -draw 'roundrectangle 0,0 823,823 170,170' \) \
  -compose CopyOpacity -composite -compose Over -gravity center -background none -extent 1024x1024 "$stage/tile.png"
for size in 16 32 128 256 512; do
  magick "$stage/tile.png" -resize "${size}x${size}" "$stage/Mimi.iconset/icon_${size}x${size}.png"
  double=$((size * 2))
  magick "$stage/tile.png" -resize "${double}x${double}" "$stage/Mimi.iconset/icon_${size}x${size}@2x.png"
done
iconutil -c icns "$stage/Mimi.iconset" -o "$desktop/assets/Jjokji.icns"
