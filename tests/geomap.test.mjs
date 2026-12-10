import { test } from "node:test";
import assert from "node:assert/strict";
import {
  makeProjection, boundsFor, clipToBisector, voronoiCells, polyArea, centroid,
  inRing, ringsContaining, placeLabels, scaleBar, mapHeight,
} from "../app/geomap.js";

const square = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];

test("projection puts north up and east right, inside the frame", () => {
  const project = makeProjection({ minLat: 47, maxLat: 48, minLon: -123, maxLon: -122, width: 200, height: 100 });
  const nw = project({ lat: 48, lon: -123 });
  const se = project({ lat: 47, lon: -122 });
  assert.deepEqual(nw, { x: 0, y: 0 });
  assert.deepEqual(se, { x: 200, y: 100 });
  const mid = project({ lat: 47.5, lon: -122.5 });
  assert.equal(mid.x, 100);
  assert.equal(mid.y, 50);
});

test("bounds pad around the points and never collapse", () => {
  const b = boundsFor([{ lat: 47.6, lon: -122.3 }, { lat: 47.7, lon: -122.1 }]);
  assert.ok(b.minLat < 47.6 && b.maxLat > 47.7);
  assert.ok(b.minLon < -122.3 && b.maxLon > -122.1);
  const single = boundsFor([{ lat: 40, lon: -75 }]);
  assert.ok(single.maxLat - single.minLat > 0.049, "a single point still gets a usable box");
});

test("a bisector clip keeps the half nearer the first site", () => {
  const clipped = clipToBisector(square, { x: 25, y: 50 }, { x: 75, y: 50 });
  assert.ok(clipped.every((p) => p.x <= 50.0001));
  assert.ok(Math.abs(polyArea(clipped) - 5000) < 1);
});

test("voronoi cells tile the frame without overlapping", () => {
  const sites = [{ x: 20, y: 20 }, { x: 80, y: 20 }, { x: 50, y: 80 }];
  const cells = voronoiCells(sites, square);
  assert.equal(cells.length, 3);
  const total = cells.reduce((a, c) => a + polyArea(c), 0);
  assert.ok(Math.abs(total - polyArea(square)) < 1, `cells cover the frame (${total})`);
  // each site sits inside its own cell
  cells.forEach((cell, i) => {
    const c = centroid(cell);
    const nearest = sites.reduce((best, s, j) => {
      const d = Math.hypot(s.x - c.x, s.y - c.y);
      return d < best.d ? { d, j } : best;
    }, { d: Infinity, j: -1 });
    assert.equal(nearest.j, i);
  });
});

test("point-in-ring handles inside, outside and offshore rings", () => {
  const mainland = [[-122.4, 47.5], [-122.2, 47.5], [-122.2, 47.7], [-122.4, 47.7]];
  const farallones = [[-123.1, 37.6], [-123.0, 37.6], [-123.0, 37.8], [-123.1, 37.8]];
  assert.ok(inRing(mainland, { lat: 47.6, lon: -122.3 }));
  assert.ok(!inRing(mainland, { lat: 47.9, lon: -122.3 }));
  const kept = ringsContaining([mainland, farallones], [{ lat: 47.6, lon: -122.3 }]);
  assert.equal(kept.length, 1);
  assert.equal(kept[0], mainland, "the offshore ring is dropped");
  assert.deepEqual(ringsContaining(null, [{ lat: 1, lon: 1 }]), []);
});

test("labels skip collisions, tiny areas and anything off the edge", () => {
  const box = (x, y, s) => [{ x, y }, { x: x + s, y }, { x: x + s, y: y + s }, { x, y: y + s }];
  const placed = placeLabels([
    { label: "Ballard", poly: box(100, 100, 80) },
    { label: "Overlap", poly: box(104, 104, 80) },   // collides with Ballard
    { label: "Tiny", poly: box(300, 300, 8) },        // too small
    { label: "OffEdge", poly: box(-60, 100, 40) },    // outside the frame
    { label: "Fremont", poly: box(300, 100, 80) },
  ], { width: 600, height: 400 });
  assert.deepEqual(placed.map((p) => p.label), ["Ballard", "Fremont"]);
  assert.ok(placed[0].at.x > 100 && placed[0].at.y > 100);
});

test("the scale bar picks a round distance that fits", () => {
  const bar = scaleBar({ width: 680, minLon: -122.45, maxLon: -122.2, midLat: 47.6 });
  assert.ok([1, 2, 5, 10, 20, 50, 100].includes(bar.miles));
  assert.ok(bar.px > 680 / 5 && bar.px < 680, `bar ${bar.px}px for ${bar.miles} mi`);
});

test("map height stays within its limits", () => {
  const tall = mapHeight({ minLat: 47, maxLat: 48.5, minLon: -122.4, maxLon: -122.3, width: 680 });
  const wide = mapHeight({ minLat: 47.6, maxLat: 47.62, minLon: -123, maxLon: -122, width: 680 });
  assert.ok(tall <= 620 && wide >= 300);
});
