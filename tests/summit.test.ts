import { describe, expect, it } from "vitest";
import {
  cameraOf,
  CROSS_GROW_MS,
  CROSS_PX,
  CROSS_REAL_M,
  CROSS_REACH_LOOK_M,
  CROSS_REACH_M,
  crossMesh,
  crossReachM,
  crossSizeM,
  crossTilt,
  growIn,
  mercOf,
  mPerMerc,
  pickCross,
  summitOf,
  summitTitle,
  uniqueSummits,
} from "../src/logic/summit";
import {
  centerDrop,
  dragLook,
  LOOK_FOV_MAX,
  LOOK_FOV_MIN,
  LOOK_PITCH_MAX,
  LOOK_PITCH_MIN,
  wheelFov,
} from "../src/logic/lookaround";

const peak = (name: string | null, lon: number, lat: number, ele?: unknown, cls = "peak") => ({
  geometry: { type: "Point", coordinates: [lon, lat] },
  properties: { name, ele, class: cls },
});

describe("summits from the base map tiles", () => {
  it("keeps named summits with their height", () => {
    expect(summitOf(peak("Niesen", 7.6511, 46.6455, 2362))).toMatchObject({
      name: "Niesen",
      ele: 2362,
      lon: 7.6511,
      lat: 46.6455,
    });
  });
  it("drops unnamed points and passes; unknown height stays null", () => {
    expect(summitOf(peak(null, 7, 46, 2000))).toBeNull();
    expect(summitOf(peak("  ", 7, 46, 2000))).toBeNull();
    expect(summitOf(peak("Gemmipass", 7.6, 46.4, 2270, "saddle"))).toBeNull();
    expect(summitOf(peak("Hubel", 7.7, 46.7, undefined))?.ele).toBeNull();
    expect(summitOf(peak("Hubel", 7.7, 46.7, "0"))?.ele).toBeNull();
  });
  it("prefers the latin name and lists every summit once", () => {
    const f = {
      ...peak("Piz X", 9, 46.5, 3000),
      properties: { name: "Piz X", "name:latin": "Piz Latin", ele: 3000, class: "peak" },
    };
    expect(summitOf(f)?.name).toBe("Piz Latin");
    const list = uniqueSummits([
      peak("Säntis", 9.3434, 47.2493, 2502),
      peak("Säntis", 9.34341, 47.24931, 2502), // same point from a neighbour tile
      peak("Girenspitz", 9.33, 47.25, 2446),
    ]);
    expect(list.map((s) => s.name)).toEqual(["Säntis", "Girenspitz"]);
  });
  it("title with Swiss thousands separator", () => {
    expect(summitTitle({ name: "Niesen", ele: 2362 })).toMatch(/^Niesen, 2.362 m$/);
    expect(summitTitle({ name: null, ele: null })).toBe("Gipfel");
  });
});

describe("cross size, tilt and animation", () => {
  it("same size on screen near the camera, never smaller than a real cross", () => {
    const focal = 1000;
    expect(crossSizeM(10, focal, CROSS_REACH_M)).toBe(CROSS_REAL_M);
    const d = 3000;
    expect(crossSizeM(d, focal, CROSS_REACH_M)).toBeCloseTo((CROSS_PX * d) / focal);
  });
  it("shrinks to nothing at the edge of the reach", () => {
    const r = CROSS_REACH_M;
    expect(crossSizeM(r, 1000, r)).toBe(0);
    expect(crossSizeM(r * 0.95, 1000, r)).toBeLessThan(crossSizeM(r * 0.7, 1000, r));
    expect(crossSizeM(r * 0.95, 1000, r)).toBeGreaterThan(0);
  });
  it("reach grows with a high camera and while standing on a summit", () => {
    expect(crossReachM(500)).toBe(CROSS_REACH_M);
    expect(crossReachM(20_000)).toBe(32_000);
    expect(crossReachM(2, true)).toBe(CROSS_REACH_LOOK_M);
  });
  it("upright in 3D, lying in a flat 2D view", () => {
    expect(crossTilt(65)).toBe(0);
    expect(crossTilt(0)).toBeCloseTo(Math.PI / 2);
    expect(crossTilt(30)).toBeCloseTo(Math.PI / 4);
  });
  it("grows in from 0 to 1", () => {
    expect(growIn(0)).toBe(0);
    expect(growIn(CROSS_GROW_MS)).toBe(1);
    expect(growIn(CROSS_GROW_MS * 0.7)).toBeGreaterThan(0.9);
  });
  it("mesh: post and bar, height 1, standing on the ground", () => {
    const m = crossMesh();
    expect(m.verts.length % 6).toBe(0);
    let zMin = Infinity,
      zMax = -Infinity,
      xMax = -Infinity;
    for (let i = 0; i < m.verts.length; i += 6) {
      zMin = Math.min(zMin, m.verts[i + 2]);
      zMax = Math.max(zMax, m.verts[i + 2]);
      xMax = Math.max(xMax, m.verts[i]);
    }
    expect([zMin, zMax]).toEqual([0, 1]);
    expect(xMax).toBeGreaterThan(0.2);
    expect(Math.max(...m.index)).toBeLessThan(m.verts.length / 6);
  });
});

describe("camera and picking", () => {
  it("camera stands behind the centre, against the view direction", () => {
    const c = cameraOf(8, 46.5, 1000, 2000, 60, 0);
    const [mx, my] = mercOf(8, 46.5);
    expect(c.x).toBeCloseTo(mx, 9);
    // looking north: camera south of the centre (mercator y grows to the south)
    expect((c.y - my) * mPerMerc(46.5)).toBeCloseTo(2000 * Math.sin(Math.PI / 3), 0);
    expect(c.alt).toBeCloseTo(1000 + 2000 * 0.5);
    const east = cameraOf(8, 46.5, 1000, 2000, 60, 90);
    expect(east.x).toBeLessThan(mx);
  });
  it("picks the cross under the mouse, the nearer one on overlap", () => {
    const list = [
      { i: 0, bx: 100, by: 200, tx: 100, ty: 178, dist: 5000 },
      { i: 1, bx: 104, by: 200, tx: 104, ty: 178, dist: 2000 },
      { i: 2, bx: 400, by: 300, tx: 400, ty: 278, dist: 100 },
    ];
    expect(pickCross(list, 102, 190)?.i).toBe(1);
    expect(pickCross(list, 400, 285)?.i).toBe(2);
    expect(pickCross(list, 250, 250)).toBeNull();
    // below the foot: the summit-way mark, not the cross
    expect(pickCross(list, 400, 308)).toBeNull();
  });
});

describe("free look on the summit", () => {
  it("drag: the landscape follows the pointer, pitch stays in range", () => {
    const v = { bearing: 0, pitch: 80, fov: 50 };
    const left = dragLook(v, -100, 0, 500);
    expect(left.bearing).toBeCloseTo(10);
    expect(dragLook(v, 0, 1000, 500).pitch).toBe(LOOK_PITCH_MAX);
    expect(dragLook(v, 0, -1000, 500).pitch).toBe(LOOK_PITCH_MIN);
    expect(dragLook({ ...v, bearing: 175 }, -100, 0, 500).bearing).toBeCloseTo(-175);
  });
  it("wheel narrows or widens the field of view within limits", () => {
    expect(wheelFov(50, -100)).toBeLessThan(50);
    expect(wheelFov(50, 100)).toBeGreaterThan(50);
    expect(wheelFov(16, -5000)).toBe(LOOK_FOV_MIN);
    expect(wheelFov(70, 5000)).toBe(LOOK_FOV_MAX);
  });
  it("centre plane far enough below the eye", () => {
    expect(centerDrop(80)).toBeCloseTo(8000 * Math.cos((80 * Math.PI) / 180));
    expect(centerDrop(89.9)).toBe(30);
  });
});
