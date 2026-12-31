// Join only at junctions coincident at town.json's five-decimal precision.
export function extendCampus(nodes, edges, shapes, town, metres) {
  const key = (lat, lon) => lat.toFixed(5) + ',' + lon.toFixed(5)
  const core = new Map(nodes.map(([lat, lon], i) => [key(lat, lon), i]))
  const shared = town.lat.map((lat, i) => core.get(key(lat, town.lon[i])))
  const within = (i) => town.lat[i] >= 36.975 && town.lat[i] <= 36.988 &&
    town.lon[i] >= -122.07 && town.lon[i] <= -122.04
  const links = new Map()
  function link(a, b) {
    if (!links.has(a)) links.set(a, [])
    links.get(a).push(b)
  }
  const candidates = []
  for (let i = 0; i < town.edges.length; i += 4) {
    const [a, b, length, kind] = town.edges.slice(i, i + 4)
    if (!within(a) || !within(b) || Math.min(town.lat[a], town.lat[b]) >= 36.986) continue
    candidates.push([a, b, length, kind])
    link(a, b)
    link(b, a)
  }
  const ids = new Map()
  for (const i of links.keys()) if (shared[i] != null) ids.set(i, shared[i])
  for (const i of ids.keys()) {
    for (const j of links.get(i)) {
      if (!ids.has(j)) ids.set(j, nodes.push([town.lat[j], town.lon[j]]) - 1)
    }
  }
  const included = new Map()
  for (const [a, b, length, kind] of candidates) {
    if (!ids.has(a)) continue
    const u = ids.get(a), v = ids.get(b)
    included.set(a + ',' + b, edges.length)
    edges.push(u, v, length, kind, v, u, length, kind)
  }
  const { pairs, pts, off } = town.shapes
  for (let i = 0; i < pairs.length; i += 2) {
    const a = pairs[i], b = pairs[i + 1]
    if (!included.has(a + ',' + b)) continue
    const u = ids.get(a), v = ids.get(b)
    const bends = []
    for (let j = off[i / 2]; j < off[i / 2 + 1]; j++) bends.push([pts[j * 2], pts[j * 2 + 1]])
    const path = [nodes[u], ...bends, nodes[v]]
    const length = path.slice(1).reduce((m, point, j) => m + metres(path[j], point), 0)
    const offset = included.get(a + ',' + b)
    edges[offset + 2] = edges[offset + 6] = Math.round(length * 100) / 100
    shapes.pairs.push(Math.min(u, v), Math.max(u, v))
    for (const point of u < v ? bends : bends.reverse()) shapes.pts.push(...point)
    shapes.off.push(shapes.pts.length / 2)
  }
}
