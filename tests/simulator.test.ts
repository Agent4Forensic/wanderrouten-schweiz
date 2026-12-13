import { describe, expect, it } from "vitest";
import {
  aheadViews,
  angleDiff,
  bearingTo,
  buildTrack,
  distM,
  eyeCamera,
  fmtDist,
  fmtGrade,
  fmtWalkTime,
  gradeAt,
  headingAt,
  lookAheadM,
  nextWaypoint,
  offsetM,
  pitchForGrade,
  placeWaypoints,
  pointAt,
  reverseTrack,
  sAtTime,
  SIM_PITCH_MAX,
  SIM_PITCH_MIN,
  smoothAngle,
  timeAtS,
  trackLength,
  trackTime,
  WALK_FAST,
  WALK_FLAT_MS,
  walkKeyOf,
  walkSpeed,
  walkStep,
  type WalkKey,
} from "../src/logic/simulator";
import { alongTiles } from "../src/logic/sphere";
import { minutesPerKm } from "../src/logic/hikingtime";

/** a straight line `m` metres long towards `bearing` from (8, 46.5), rising `rise` m */
function line(m: number, bearing: number, rise = 0, from: [number, number] = [8, 46.5], z0 = 1000) {
  const [lon, lat] = offsetM(from[0], from[1], bearing, m);
  return [
    [from[0], from[1], z0],
    [lon, lat, z0 + rise],
  ];
}

/** an L: 500 m north, then 500 m east */
function corner() {
  const a = line(500, 0);
  const b = line(500, 90, 0, [a[1][0], a[1][1]]);
  return [a[0], a[1], b[1]];
}

describe("track", () => {
  it("resamples evenly and keeps the length", () => {
    const tr = buildTrack(line(1000, 30));
    expect(trackLength(tr)).toBeCloseTo(1000, 0);
    expect(tr.s.length).toBe(201);
    for (let i = 1; i < tr.s.length; i++) expect(tr.s[i] - tr.s[i - 1]).toBeLessThanOrEqual(5.001);
  });

  it("walking time at 1× is the hiking-time formula", () => {
    const flat = buildTrack(line(1000, 0));
    expect(trackTime(flat) / 60).toBeCloseTo(minutesPerKm(0), 1);
    // 20 % uphill takes longer than flat, the same way down is quicker than up
    const up = buildTrack(line(1000, 0, 200));
    expect(trackTime(up)).toBeGreaterThan(trackTime(flat) * 1.5);
    const down = reverseTrack(up);
    expect(trackTime(down)).toBeLessThan(trackTime(up));
    expect(pointAt(down, 0).z).toBeCloseTo(1200, 3);
  });

  it("time and distance map back and forth", () => {
    const tr = buildTrack(line(2000, 45, 300));
    for (const s of [0, 123, 999, 1800, trackLength(tr)])
      expect(sAtTime(tr, timeAtS(tr, s))).toBeCloseTo(s, 3);
  });

  it("a gap (ride) takes no time and is not resampled", () => {
    const a = line(300, 0);
    const far = offsetM(a[1][0], a[1][1], 0, 2000);
    const b = line(300, 0, 0, far);
    const tr = buildTrack([...a, ...b], 5, new Set([1]));
    const i = tr.gap.indexOf(true);
    expect(i).toBeGreaterThan(0);
    expect(tr.s[i + 1] - tr.s[i]).toBeGreaterThan(1900);
    expect(tr.t[i + 1]).toBeCloseTo(tr.t[i], 6);
    // reversed: the ride is at the mirrored place
    const r = reverseTrack(tr);
    const j = r.gap.indexOf(true);
    expect(r.s[j + 1] - r.s[j]).toBeGreaterThan(1900);
    expect(r.t[j + 1]).toBeCloseTo(r.t[j], 6);
  });
});

describe("camera path", () => {
  it("looks along a straight track", () => {
    const tr = buildTrack(line(1000, 30));
    expect(headingAt(tr, 100, 40)).toBeCloseTo(30, 0);
    // at the end: the direction it came from
    expect(headingAt(tr, 1000, 40)).toBeCloseTo(30, 0);
  });

  it("turns gradually at a corner (no jump)", () => {
    const tr = buildTrack(corner());
    let prev = headingAt(tr, 300, 60);
    let maxStep = 0;
    for (let s = 300; s <= 700; s += 1) {
      const h = headingAt(tr, s, 60);
      maxStep = Math.max(maxStep, Math.abs(angleDiff(prev, h)));
      prev = h;
    }
    // 90° spread over ≈ 60 m: at most a few degrees per metre
    expect(maxStep).toBeLessThan(6);
    expect(headingAt(tr, 300, 60)).toBeCloseTo(0, 0);
    expect(headingAt(tr, 700, 60)).toBeCloseTo(90, 0);
  });

  it("smooths in time and limits the turn rate", () => {
    let b = 0;
    for (let i = 0; i < 6; i++) b = smoothAngle(b, 90, 1 / 60, 0.4, 90);
    expect(b).toBeGreaterThan(0);
    expect(b).toBeLessThanOrEqual(90 * (6 / 60) + 1e-9);
    // the short way round across ±180
    expect(smoothAngle(170, -170, 1, 0.01, 1000)).toBeCloseTo(-170, 3);
    expect(smoothAngle(170, -170, 1 / 60, 0.4, 1000)).toBeGreaterThan(170);
  });

  it("looks further ahead when faster", () => {
    expect(lookAheadM(1)).toBeLessThan(lookAheadM(20));
    expect(lookAheadM(200)).toBeLessThanOrEqual(400);
  });

  it("tilts with the slope, near the horizon", () => {
    expect(pitchForGrade(0)).toBeGreaterThan(80);
    expect(pitchForGrade(0.3)).toBeGreaterThan(pitchForGrade(0));
    expect(pitchForGrade(-0.3)).toBeLessThan(pitchForGrade(0));
    expect(pitchForGrade(5)).toBeLessThan(SIM_PITCH_MAX);
    expect(pitchForGrade(-5)).toBeGreaterThanOrEqual(SIM_PITCH_MIN);
  });

  it("slope and position along the track", () => {
    const tr = buildTrack(line(1000, 0, 100));
    expect(gradeAt(tr, 500)).toBeCloseTo(0.1, 3);
    expect(pointAt(tr, 500).z).toBeCloseTo(1050, 3);
  });
});

describe("tempo", () => {
  it("1× follows walking time, 20× twenty times faster", () => {
    const tr = buildTrack(line(3000, 0));
    const sec = 60;
    const s1 = sAtTime(tr, sec * 1);
    const s20 = sAtTime(tr, sec * 20);
    expect(s1).toBeCloseTo((60 * 1000) / (minutesPerKm(0) * 60), 0);
    expect(s20 / s1).toBeCloseTo(20, 1);
  });
});

describe("waypoints", () => {
  it("are placed along the track and the next one is found", () => {
    const tr = buildTrack(line(2000, 0));
    const hut = offsetM(8, 46.5, 0, 1200);
    const far = offsetM(8, 46.5, 90, 900);
    const w = placeWaypoints(tr, [
      { name: "Hütte", kind: "hut", lon: hut[0], lat: hut[1] },
      { name: "Weit weg", kind: "peak", lon: far[0], lat: far[1] },
    ]);
    expect(w.map((x) => x.name)).toEqual(["Hütte"]);
    expect(w[0].s).toBeCloseTo(1200, -1);
    expect(nextWaypoint(w, 100)?.name).toBe("Hütte");
    expect(nextWaypoint(w, 1199)).toBeNull();
  });
});

describe("walking freely", () => {
  it("keys: WASD and arrows by position", () => {
    expect(walkKeyOf("KeyW")).toBe("fwd");
    expect(walkKeyOf("ArrowUp")).toBe("fwd");
    expect(walkKeyOf("KeyS")).toBe("back");
    expect(walkKeyOf("KeyA")).toBe("left");
    expect(walkKeyOf("KeyD")).toBe("right");
    expect(walkKeyOf("ArrowLeft")).toBe("turnL");
    expect(walkKeyOf("ArrowRight")).toBe("turnR");
    expect(walkKeyOf("Space")).toBeNull();
  });

  it("speed follows the slope, steep stops, shift is faster", () => {
    expect(walkSpeed(0)).toBeCloseTo(WALK_FLAT_MS, 6);
    expect(walkSpeed(0.3)).toBeLessThan(walkSpeed(0));
    expect(walkSpeed(-0.4)).toBeLessThan(walkSpeed(-0.05));
    expect(walkSpeed(1.5)).toBe(0);
    expect(walkSpeed(0, true)).toBeCloseTo(WALK_FLAT_MS * WALK_FAST, 6);
  });

  it("a step forward moves along the view, on flat ground at walking pace", () => {
    const keys = new Set<WalkKey>(["fwd"]);
    const st = { lon: 8, lat: 46.5, bearing: 90 };
    const r = walkStep(st, keys, 1, false, () => 1000);
    expect(r.steep).toBe(false);
    expect(distM(8, 46.5, r.state.lon, r.state.lat)).toBeCloseTo(WALK_FLAT_MS, 3);
    expect(bearingTo(8, 46.5, r.state.lon, r.state.lat)).toBeCloseTo(90, 1);
  });

  it("a wall stops the step", () => {
    const keys = new Set<WalkKey>(["fwd"]);
    const st = { lon: 8, lat: 46.5, bearing: 0 };
    // ground rising 2 m per metre to the north
    const h = (_lon: number, lat: number) => (lat - 46.5) * 111_195 * 2;
    const r = walkStep(st, keys, 1, false, h);
    expect(r.steep).toBe(true);
    expect(r.state.lat).toBe(46.5);
  });

  it("turning keys turn, no key no move", () => {
    const r = walkStep(
      { lon: 8, lat: 46.5, bearing: 0 },
      new Set<WalkKey>(["turnR"]),
      1,
      false,
      () => 0,
    );
    expect(r.state.bearing).toBeGreaterThan(0);
    expect(r.state.lon).toBe(8);
  });
});

describe("loading ahead along the track", () => {
  it("views lie ahead along the track, nearest first", () => {
    const tr = buildTrack(line(5000, 0, 500));
    const v = aheadViews(tr, 100, 20, { fov: 50, height: 800, centerM: 8000 });
    expect(v.length).toBeGreaterThan(2);
    for (let i = 1; i < v.length; i++) expect(v[i].cy).toBeLessThan(v[i - 1].cy); // north = smaller y
    expect(v[0].bearing).toBeCloseTo(0, 0);
  });

  it("the eye camera puts the centre ahead", () => {
    const c = eyeCamera(8, 46.5, 0, 80, 50, 800, 8000);
    const c2 = eyeCamera(8, 46.5, 0, 80, 50, 800, 4000);
    expect(c2.zoom).toBeCloseTo(c.zoom + 1, 2);
  });

  it("tiles of the views ahead are planned", () => {
    const tr = buildTrack(line(5000, 0, 500));
    const cams = aheadViews(tr, 100, 20, { fov: 50, height: 800, centerM: 8000 });
    const tiles = alongTiles(
      cams,
      {
        center: [8, 46.5],
        zoom: 13,
        pitch: 80,
        bearing: 0,
        width: 1200,
        height: 800,
        terrain: true,
      },
      { id: "dem", tileSize: 256, round: false, minzoom: 0, maxzoom: 14, reparse: false },
      400,
    );
    expect(tiles.length).toBeGreaterThan(10);
    expect(tiles.length).toBeLessThanOrEqual(400);
    expect(tiles.some((t) => t.z === 14)).toBe(true);
  });
});

describe("format", () => {
  it("German with Swiss conventions", () => {
    expect(fmtWalkTime(65 * 60)).toBe("1 h 05 min");
    expect(fmtWalkTime(12 * 60)).toBe("12 min");
    expect(fmtDist(350)).toBe("350 m");
    expect(fmtDist(2400)).toBe("2,4 km");
    expect(fmtGrade(0.12)).toBe("+12 %");
    expect(fmtGrade(-0.03)).toBe("−3 %");
  });
});
