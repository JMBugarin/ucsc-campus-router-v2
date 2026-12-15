#!/bin/sh
# Copies the campus data the apps ship from data/ into app/assets/data/ and mobile/assets/data/. Run after changing data/.
set -e
cd "$(dirname "$0")/.."
for f in buildings.json rooms.json floors.json housing.json search_aliases.json holidays.json; do
  cp "data/$f" "app/assets/data/$f"
  cp "data/$f" "mobile/assets/data/$f"
done
