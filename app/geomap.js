// Map geometry: pure functions, no DOM. Tested in tests/geomap.test.mjs.
// Extracted from the renderer because every map bug so far has been in this maths.

/** Equirectangular projection fitted to a lat/lon box, in pixels. */
export function makeProjection({ minLat, maxLat, minLon, maxLon, width, height }) {
  const spanLat = maxLat - minLat || 1e-6;
  const spanLon = maxLon - minLon || 1e-6;
  return (point) => ({
    x: ((point.lon - minLon) / spanLon) * width,
    y: ((maxLat - point.lat) / spanLat) * height,
  });
}

/** The lat/lon box around a set of points, padded by a share of its own size. */
export function boundsFor(points, { pad = 0.22, min = 0.025 } = {}) {
  const lats = points.map((p) => p.lat);
  const lons = points.map((p) => p.lon);
  const padLat = Math.max(min, (Math.max(...lats) - Math.min(...lats)) * pad);
  const padLon = Math.max(min, (Math.max(...lons) - Math.min(...lons)) * pad);
  return {
    minLat: Math.min(...lats) - padLat,
    maxLat: Math.max(...lats) + padLat,
    minLon: Math.min(...lons) - padLon,
    maxLon: Math.max(...lons) + padLon,
  };
}

/** Clip a polygon to the half-plane nearer `a` than `b` (Sutherland–Hodgman). */
export function clipToBisector(poly, a, b) {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const nx = b.x - a.x;
  const ny = b.y - a.y;
  const side = (p) => nx * (p.x - mx) + ny * (p.y - my);
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const sp = side(p);
    const sq = side(q);
    if (sp <= 0) out.push(p);
    if ((sp < 0 && sq > 0) || (sp > 0 && sq < 0)) {
      const t = sp / (sp - sq);
      out.push({ x: p.x + t * (q.x - p.x), y: p.y + t * (q.y - p.y) });
    }
  }
  return out;
}

/** One cell per site: the area closer to it than to any other site. */
export function voronoiCells(sites, frame) {
  return sites.map((site) => {
    let poly = frame;
    for (const other of sites) {
      if (other === site || !poly.length) continue;
      poly = clipToBisector(poly, site, other);
    }
    return poly;
  });
}

export const polyArea = (poly) => Math.abs(poly.reduce((a, p, i) => {
  const q = poly[(i + 1) % poly.length];
  return a + (p.x * q.y - q.x * p.y);
}, 0) / 2);

export const centroid = (poly) => ({
  x: poly.reduce((a, p) => a + p.x, 0) / poly.length,
  y: poly.reduce((a, p) => a + p.y, 0) / poly.length,
});

/** Ray casting on a [lon, lat] ring. */
export function inRing(ring, point) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > point.lat) !== (yj > point.lat) && point.lon < ((xj - xi) * (point.lat - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Keep only the rings of a city boundary that actually contain one of the points.
 * San Francisco's city limits include the Farallon Islands 27 miles offshore; without
 * this the land shape swallows the map.
 */
export const ringsContaining = (rings, points) =>
  (rings ?? []).filter((ring) => points.some((p) => inRing(ring, p)));

/**
 * Place as many labels as fit: best-ranked first, skipping any that would collide
 * with one already placed or run outside the frame.
 */
export function placeLabels(candidates, { width, height, minArea = 450, charWidth = 3.4, minHalfWidth = 24 }) {
  const placed = [];
  const fits = (box) => placed.every((b) => box.x1 < b.x0 || box.x0 > b.x1 || box.y1 < b.y0 || box.y0 > b.y1);
  const out = [];
  for (const c of candidates) {
    if (!c.poly?.length || polyArea(c.poly) < minArea) continue;
    const at = centroid(c.poly);
    const halfW = Math.max(minHalfWidth, c.label.length * charWidth);
    const box = { x0: at.x - halfW, x1: at.x + halfW, y0: at.y - 12, y1: at.y + 20 };
    if (box.x0 < 2 || box.x1 > width - 2 || box.y0 < 2 || box.y1 > height - 24 || !fits(box)) continue;
    placed.push(box);
    out.push({ ...c, at });
  }
  return out;
}

/** A round number of miles that spans at least a fifth of the map. */
export function scaleBar({ width, minLon, maxLon, midLat }) {
  const milesPerDegLon = 69.17 * Math.cos((midLat * Math.PI) / 180);
  const pxPerMile = width / ((maxLon - minLon) * milesPerDegLon);
  const miles = [1, 2, 5, 10, 20, 50, 100].find((m) => m * pxPerMile > width / 5) ?? 100;
  return { miles, px: miles * pxPerMile };
}

/** Map height that keeps the projection square-ish for the given box. */
export function mapHeight({ minLat, maxLat, minLon, maxLon, width, min = 300, max = 620 }) {
  const kx = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
  return Math.round(Math.max(min, Math.min(max, (width * (maxLat - minLat)) / ((maxLon - minLon) * kx))));
}
