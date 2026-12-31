#!/bin/sh
# Copies the campus data the phone app ships from data/ into mobile/assets/data/. Run after changing data/.
# Its map places and bus stops come from the web map's places. Run it after `npm run schedule` too.
set -e
cd "$(dirname "$0")/.."
for f in buildings.json rooms.json floors.json housing.json search_aliases.json holidays.json academic_calendar.json; do
  cp "data/$f" "mobile/assets/data/$f"
done
cp web/public/data/parking.json mobile/assets/data/parking.json
node -e '
const { places } = JSON.parse(require("fs").readFileSync("web/public/data/places.json", "utf8"))
const stops = places.filter((p) => p.stops).map((p) => ({ id: p.id, name: p.aliases[0], lat: p.lat, lon: p.lon, stops: p.stops }))
require("fs").writeFileSync("mobile/assets/data/stops.json", JSON.stringify(stops, null, 1) + "\n")
const onTheMap = places
  .filter((p) => p.kind !== "room")
  .map(({ id, name, short, kind, subtitle, lat, lon, aliases, source }) => ({ id, name, short, kind, subtitle, lat, lon, aliases, source }))
require("fs").writeFileSync("mobile/assets/data/places.json", JSON.stringify(onTheMap, null, 1) + "\n")
'
