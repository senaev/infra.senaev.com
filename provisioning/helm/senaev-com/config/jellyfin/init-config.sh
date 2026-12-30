#!/bin/sh
# Writes the Jellyfin settings that are kept in this chart, before Jellyfin starts.
set -eu

PROVISIONED=/provisioned
CONFIG=/config
LIBRARIES="$CONFIG/data/root/default"

# A copy, not a mount: Jellyfin writes to this file on every start.
install -o 1000 -g 1000 -m 644 "$PROVISIONED/encoding.xml" "$CONFIG/encoding.xml"

# The same files as Jellyfin writes when a library is added in the dashboard.
add_library() {
  name="$1"
  path="$2"
  mkdir -p "$LIBRARIES/$name"
  # The type "Home Videos and Photos" keeps the folder structure.
  : > "$LIBRARIES/$name/homevideos.collection"
  # Without a newline: Jellyfin reads the whole file as the path.
  printf '%s' "$path" > "$LIBRARIES/$name/$(basename "$path").mblink"
  cat > "$LIBRARIES/$name/options.xml" <<EOF
<?xml version="1.0" encoding="utf-8"?>
<LibraryOptions xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">
  <Enabled>true</Enabled>
  <EnableRealtimeMonitor>true</EnableRealtimeMonitor>
  <PathInfos>
    <MediaPathInfo>
      <Path>$path</Path>
    </MediaPathInfo>
  </PathInfos>
  <TypeOptions>
    <TypeOptions>
      <Type>Video</Type>
      <ImageFetchers>
        <string>Embedded Image Extractor</string>
        <string>Screen Grabber</string>
      </ImageFetchers>
      <ImageFetcherOrder>
        <string>Embedded Image Extractor</string>
        <string>Screen Grabber</string>
      </ImageFetcherOrder>
    </TypeOptions>
  </TypeOptions>
</LibraryOptions>
EOF
}

# Only on a new server: a second library with the same folder would show every film twice.
if [ -n "$(ls -A "$LIBRARIES" 2>/dev/null)" ]; then
  echo "Jellyfin already has libraries, not adding any"
  exit 0
fi

add_library "Downloads" /media/downloads/completed
add_library "Never Remove" /media/never_remove
chown 1000:1000 "$CONFIG/data"
chown -R 1000:1000 "$CONFIG/data/root"
echo "Added the Jellyfin libraries"
