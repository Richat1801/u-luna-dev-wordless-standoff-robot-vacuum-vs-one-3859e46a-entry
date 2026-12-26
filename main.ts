// Wordless Standoff: Robot Vacuum vs. One Stubborn Sock
// A deterministic procedural cartoon renderer. Node stdlib only, no network.
// Draws one wordless western-duel sight gag on a living-room rug and writes
// it as a PNG to /output/entry.png (or ./entry.png when /output is absent).

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";

const W = 1024;
const H = 1024;

// ---------- tiny float framebuffer ----------
const fb = new Float32Array(W * H * 3);
type RGB = [number, number, number];
const rgb = (hex: number): RGB => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
const mixc = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
// deterministic hash noise for grain / dust speckle
const hash2 = (x: number, y: number) => {
  let n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
};

function put(x: number, y: number, c: RGB, a: number) {
  if (a <= 0) return;
  const i = (y * W + x) * 3;
  const ia = 1 - a;
  fb[i] = fb[i] * ia + c[0] * a;
  fb[i + 1] = fb[i + 1] * ia + c[1] * a;
  fb[i + 2] = fb[i + 2] * ia + c[2] * a;
}

// ---------- signed distance helpers ----------
const sdCircle = (x: number, y: number, cx: number, cy: number, r: number) =>
  Math.hypot(x - cx, y - cy) - r;
function sdEllipse(x: number, y: number, cx: number, cy: number, rx: number, ry: number) {
  const px = (x - cx) / rx;
  const py = (y - cy) / ry;
  const k = Math.hypot(px, py);
  return (k - 1) * Math.min(rx, ry);
}
function sdCapsule(x: number, y: number, ax: number, ay: number, bx: number, by: number, r: number) {
  const pax = x - ax, pay = y - ay, bax = bx - ax, bay = by - ay;
  const h = clamp01((pax * bax + pay * bay) / (bax * bax + bay * bay));
  return Math.hypot(pax - bax * h, pay - bay * h) - r;
}
function sdRoundBox(x: number, y: number, cx: number, cy: number, hx: number, hy: number, r: number) {
  const qx = Math.abs(x - cx) - (hx - r);
  const qy = Math.abs(y - cy) - (hy - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
function sdPolygon(x: number, y: number, pts: number[][]) {
  let d = Infinity;
  let sign = 1;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
    const ex = xj - xi, ey = yj - yi;
    const wx = x - xi, wy = y - yi;
    const t = clamp01((wx * ex + wy * ey) / (ex * ex + ey * ey));
    const dd = Math.hypot(wx - ex * t, wy - ey * t);
    if (dd < d) d = dd;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) sign = -sign;
  }
  return d * sign;
}
const smin = (a: number, b: number, k: number) => {
  const h = clamp01(0.5 + (0.5 * (b - a)) / k);
  return b * (1 - h) + a * h - k * h * (1 - h);
};
// coverage of an SDF shape with a soft edge
const cover = (d: number, soft = 1.6) => clamp01(0.5 - d / (2 * soft));
// dark cartoon outline band just inside a shape edge
const outline = (d: number, wdt: number) => clamp01(0.5 - Math.abs(d + wdt * 0.5) / wdt + 0.5);

const INK = rgb(0x2b1d16);

// ---------- palette ----------
const WALL_TOP = rgb(0xf8e7c3), WALL_BOT = rgb(0xecc894);
const FLOOR_A = rgb(0xb97a45), FLOOR_B = rgb(0x9c6234);
const RUG_RED = rgb(0xb3402f), RUG_DEEP = rgb(0x8e2f24), RUG_CREAM = rgb(0xf2ddb4);
const RUG_TEAL = rgb(0x2e6f6a);
const VAC_BODY = rgb(0x2f3e46), VAC_TOP = rgb(0x4a6572), VAC_LID = rgb(0x6d8b99);
const VAC_ACCENT = rgb(0xf0a13c), EYE_RED = rgb(0xe83a2a);
const SOCK_BODY = rgb(0xf6efdd), SOCK_STRIPE = rgb(0xd94f3d), SOCK_SHADE = rgb(0xdcc9a4);
const HAT = rgb(0x8a5a2e), HAT_DARK = rgb(0x6b421f);
const DUST = rgb(0xe8d9b8);

// Rug outline: a perspective trapezoid with rounded corners.
const RUG_PTS = [[150, 560], [874, 560], [972, 918], [52, 918]];
// Sock silhouette: upright leg + heel + toe pointing left at the vacuum.
function sockSdf(x: number, y: number) {
  let d = sdCapsule(x, y, 772, 468, 766, 676, 76); // leg
  d = smin(d, sdCapsule(x, y, 766, 676, 648, 706, 60), 26); // foot to toe
  d = smin(d, sdCircle(x, y, 812, 690, 56), 22); // heel lump
  d = smin(d, sdEllipse(x, y, 772, 452, 80, 42), 18); // cuff top
  return d;
}
// Vacuum body silhouette.
function vacSdf(x: number, y: number) {
  // a flat round disc: wide ellipse body with a shallow domed top
  let d = sdEllipse(x, y, 288, 706, 222, 96);
  d = smin(d, sdEllipse(x, y, 288, 662, 178, 62), 26);
  return d;
}

function shade(x: number, y: number): RGB {
  // ----- room: warm wall over wooden floor -----
  let c: RGB;
  const horizon = 452;
  if (y < horizon) {
    c = mixc(WALL_TOP, WALL_BOT, y / horizon);
    // sun window glow, upper right
    const glow = Math.exp(-(((x - 800) / 360) ** 2 + ((y - 150) / 260) ** 2));
    c = mixc(c, rgb(0xfff3d0), glow * 0.55);
    // window frame hint
    const win = sdRoundBox(x, y, 806, 168, 118, 132, 10);
    if (win < 0) {
      const pane = (Math.abs(x - 806) < 7 || Math.abs(y - 168) < 7) ? rgb(0xa97c4c) : rgb(0xffe9ae);
      c = mixc(c, pane, cover(win) * 0.9);
    }
    // crooked picture frame, upper left (wordless, just hills)
    const pic = sdRoundBox(x, y, 168, 176, 104, 78, 6);
    if (pic < 6) {
      let pc = rgb(0x8a5a2e);
      if (pic < -12) {
        pc = mixc(rgb(0xf6d98c), rgb(0xe8a34e), clamp01((y - 110) / 130));
        if (sdCircle(x, y, 128, 150, 26) < 0) pc = rgb(0xf2b544);
        if (sdPolygon(x, y, [[76, 242], [150, 176], [206, 242]]) < 0) pc = rgb(0x9c6234);
        if (sdPolygon(x, y, [[150, 242], [216, 190], [262, 242]]) < 0) pc = rgb(0x7c4a26);
      }
      c = mixc(c, pc, cover(pic));
    }
    // wall clock striking high noon, dead centre above the duel
    const clockD = sdCircle(x, y, 512, 158, 74);
    if (clockD < 8) {
      let cc = rgb(0xfdf6e0);
      if (clockD > -13) cc = rgb(0x8a5a2e);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const tick = sdCapsule(x, y, 512 + Math.sin(a) * 52, 158 - Math.cos(a) * 52, 512 + Math.sin(a) * 60, 158 - Math.cos(a) * 60, 3.4);
        cc = mixc(cc, INK, cover(tick) * 0.85);
      }
      cc = mixc(cc, INK, cover(sdCapsule(x, y, 512, 158, 512, 112, 6))); // minute hand at 12
      cc = mixc(cc, INK, cover(sdCapsule(x, y, 512, 158, 512, 126, 8.5))); // hour hand at 12
      cc = mixc(cc, EYE_RED, cover(sdCapsule(x, y, 512, 158, 548, 196, 2.6))); // second hand
      cc = mixc(cc, EYE_RED, cover(sdCircle(x, y, 512, 158, 8)));
      c = mixc(c, cc, cover(clockD));
      c = mixc(c, INK, outline(clockD, 6) * 0.7);
    }
    // sofa back silhouetted behind the rug
    const sofa = smin(sdRoundBox(x, y, 512, 448, 430, 52, 26), sdRoundBox(x, y, 512, 420, 398, 40, 22), 16);
    if (sofa < 4 && y > 372) {
      let sc2 = mixc(rgb(0x7d9b8a), rgb(0x5f7f6e), clamp01((y - 380) / 90));
      if (Math.abs(x - 512) < 5 || Math.abs(x - 300) < 5 || Math.abs(x - 724) < 5) sc2 = mixc(sc2, rgb(0x4c6a5a), 0.7);
      c = mixc(c, sc2, cover(sofa) * 0.96);
      c = mixc(c, INK, outline(sofa, 5) * 0.4);
    }
    // baseboard
    if (y > horizon - 26) c = mixc(c, rgb(0xd9b47e), smooth(horizon - 26, horizon - 20, y));
  } else {
    // floorboards in perspective
    const t = (y - horizon) / (H - horizon);
    const plank = Math.floor((x - 512) / (90 + t * 130) + 8);
    const seam = Math.abs(((x - 512) / (90 + t * 130) + 8) % 1);
    c = mixc(FLOOR_A, FLOOR_B, 0.35 + 0.4 * t + (plank % 2 === 0 ? 0.08 : -0.05));
    if (seam < 0.035 || seam > 0.965) c = mixc(c, rgb(0x7c4a26), 0.55);
    const row = ((y - horizon) / 74) % 1;
    if (row < 0.05) c = mixc(c, rgb(0x7c4a26), 0.35);
    // pool of high-noon light on the floor
    const pool = Math.exp(-(((x - 512) / 470) ** 2 + ((y - 760) / 300) ** 2));
    c = mixc(c, rgb(0xf7cf8a), pool * 0.35);
  }

  // ----- the rug -----
  const rugD = sdPolygon(x, y, RUG_PTS);
  if (rugD < 4) {
    let rc = mixc(RUG_RED, RUG_DEEP, clamp01((y - 560) / 360) * 0.7);
    // woven border bands follow the rug edge
    if (rugD > -34) rc = RUG_CREAM;
    if (rugD > -22) rc = RUG_TEAL;
    if (rugD > -12) rc = RUG_CREAM;
    // diamond pattern in the field
    const gx = ((x + y * 0.55) % 118 + 118) % 118 - 59;
    const gy = ((y - x * 0.18) % 92 + 92) % 92 - 46;
    if (rugD < -52 && Math.abs(gx) / 30 + Math.abs(gy) / 22 < 1) rc = mixc(rc, RUG_CREAM, 0.5);
    if (rugD < -52 && Math.abs(gx) / 13 + Math.abs(gy) / 9 < 1) rc = mixc(rc, RUG_TEAL, 0.65);
    // weave grain
    rc = mixc(rc, rgb(0x000000), hash2(Math.floor(x / 6), Math.floor(y / 6)) * 0.05);
    c = mixc(c, rc, cover(rugD));
    c = mixc(c, INK, outline(rugD, 5) * 0.55);
  }
  // rug fringe along the near edge
  if (y > 918 && y < 952 && x > 70 && x < 954) {
    const f = ((x % 26) + 26) % 26;
    if (f < 9 && y < 918 + 26 - Math.abs(f - 4.5) * 2) c = mixc(c, RUG_CREAM, 0.85);
  }

  // ----- long duel shadows -----
  const shV = sdEllipse(x, y, 330, 806, 268, 40);
  c = mixc(c, rgb(0x4a2418), cover(shV, 16) * 0.5);
  const shS = sdEllipse(x, y, 748, 782, 150, 30);
  c = mixc(c, rgb(0x4a2418), cover(shS, 14) * 0.5);
  // dramatic shadow wedge stretching from the sock toward the vacuum
  const wedge = sdPolygon(x, y, [[700, 748], [470, 838], [560, 872], [760, 772]]);
  c = mixc(c, rgb(0x4a2418), cover(wedge, 18) * 0.2);

  // ----- dust-bunny tumbleweed rolling between them -----
  {
    const bx = 580, by = 592;
    const bd = sdCircle(x, y, bx, by, 44);
    if (bd < 26) {
      const scrib = Math.sin(Math.atan2(y - by, x - bx) * 9 + Math.hypot(x - bx, y - by) * 0.22);
      c = mixc(c, rgb(0xd8c49c), cover(bd, 9) * 0.92);
      c = mixc(c, rgb(0x9a7f57), cover(bd, 4) * smooth(0.35, 0.95, scrib) * 0.75);
      c = mixc(c, rgb(0x7c6440), outline(bd, 7) * 0.55);
      // two tiny worried eyes: even the dust bunny is holding its breath
      c = mixc(c, INK, cover(sdCircle(x, y, bx - 13, by - 4, 4.6)));
      c = mixc(c, INK, cover(sdCircle(x, y, bx + 13, by - 4, 4.6)));
    }
    // its little rolling trail
    const trail = sdCapsule(x, y, 492, 652, 540, 640, 7);
    c = mixc(c, DUST, cover(trail, 8) * 0.35);
  }

  // ----- THE SOCK: standing its ground -----
  {
    const d = sockSdf(x, y);
    if (d < 8) {
      // body with soft shading from the left (sun side)
      let sc = mixc(SOCK_BODY, SOCK_SHADE, clamp01((x - 640) / 260) * 0.75);
      // classic cuff stripes up top only, so the face stays clean
      if ((y > 428 && y < 456) || (y > 470 && y < 492)) sc = SOCK_STRIPE;
      if (x < 664 - Math.max(0, y - 640) * 0.35 && y > 640) sc = SOCK_STRIPE; // toe cap band
      if (sdEllipse(x, y, 838, 706, 34, 52) < 0) sc = mixc(sc, SOCK_STRIPE, 0.75); // heel patch
      // knit ribs
      sc = mixc(sc, rgb(0x000000), (0.5 + 0.5 * Math.sin(x * 0.55)) * 0.04);
      // stubborn wrinkles near the ankle
      const wr = Math.abs(Math.sin((y - 640) * 0.16 + Math.sin(x * 0.02) * 2));
      if (y > 612 && y < 700) sc = mixc(sc, SOCK_SHADE, smooth(0.75, 1, wr) * 0.5);
      c = mixc(c, sc, cover(d));
      c = mixc(c, INK, outline(d, 7) * 0.85);
    }
    // defiant face on the leg, glaring left at the vacuum
    const eyeW = sdEllipse(x, y, 736, 540, 27, 31);
    const eyeW2 = sdEllipse(x, y, 800, 540, 24, 29);
    c = mixc(c, rgb(0xffffff), cover(Math.min(eyeW, eyeW2)));
    c = mixc(c, INK, outline(Math.min(eyeW, eyeW2), 5) * 0.8);
    c = mixc(c, INK, cover(sdCircle(x, y, 726, 544, 11))); // pupils locked left
    c = mixc(c, INK, cover(sdCircle(x, y, 790, 544, 10)));
    c = mixc(c, rgb(0xffffff), cover(sdCircle(x, y, 722, 539, 3.5)));
    c = mixc(c, rgb(0xffffff), cover(sdCircle(x, y, 786, 539, 3)));
    // angry brows slanting down toward the middle
    const brow1 = sdCapsule(x, y, 706, 496, 756, 518, 9);
    const brow2 = sdCapsule(x, y, 826, 496, 778, 518, 9);
    c = mixc(c, INK, cover(Math.min(brow1, brow2)) * 0.92);
    // gritted mouth: flat grim line with teeth ticks
    const mouth = sdCapsule(x, y, 734, 604, 796, 600, 7);
    c = mixc(c, rgb(0xffffff), cover(sdRoundBox(x, y, 765, 603, 34, 13, 6)));
    c = mixc(c, INK, outline(sdRoundBox(x, y, 765, 603, 34, 13, 6), 5) * 0.85);
    c = mixc(c, INK, cover(mouth) * 0.9);
    for (const tx of [748, 765, 782]) {
      c = mixc(c, INK, cover(sdCapsule(x, y, tx, 592, tx, 614, 2.6)) * 0.75);
    }
    // blush of effort + one brave sweat drop flying off
    c = mixc(c, rgb(0xf2a18c), cover(sdEllipse(x, y, 706, 582, 20, 12), 8) * 0.55);
    const drop = smin(sdCircle(x, y, 872, 512, 15), sdCapsule(x, y, 872, 512, 884, 478, 7), 8);
    c = mixc(c, rgb(0x7fc4e8), cover(drop) * 0.95);
    c = mixc(c, rgb(0xffffff), cover(sdCircle(x, y, 866, 506, 4.5)) * 0.9);
    const drop2 = smin(sdCircle(x, y, 664, 492, 11), sdCapsule(x, y, 664, 492, 654, 464, 5), 6);
    c = mixc(c, rgb(0x7fc4e8), cover(drop2) * 0.9);
  }

  // ----- THE VACUUM: gunslinger of the rug -----
  {
    // dust puffs kicked up behind it
    for (const [px, py, pr] of [[66, 742, 34], [104, 706, 26], [52, 688, 20], [140, 756, 22]] as const) {
      const pd = sdCircle(x, y, px, py, pr);
      c = mixc(c, DUST, cover(pd, 14) * 0.5);
      c = mixc(c, rgb(0xc9b18a), outline(pd, 6) * 0.35);
    }
    const d = vacSdf(x, y);
    if (d < 8) {
      // shell shading: lit top, dark skirt
      let vc = mixc(VAC_TOP, VAC_BODY, clamp01((y - 600) / 200));
      vc = mixc(vc, VAC_LID, smooth(660, 605, y) * 0.55);
      // orange bumper stripe following the skirt curve
      const skirt = (y - 706) / 96 + ((x - 288) / 222) ** 2 * 0.16;
      if (skirt > 0.42 && skirt < 0.72) vc = VAC_ACCENT;
      if (skirt >= 0.72) vc = rgb(0x22303a);
      // front sensor bumper: dark band wrapping the nose
      if (x > 428 && y > 636 && y < 748) vc = mixc(vc, rgb(0x1c282f), smooth(428, 478, x) * 0.85);
      // top lid panel + lidar turret base ring
      const lid = sdEllipse(x, y, 288, 640, 132, 44);
      if (lid < 0) vc = mixc(vc, VAC_LID, 0.8);
      c = mixc(c, vc, cover(d));
      c = mixc(c, INK, outline(d, 7) * 0.85);
      c = mixc(c, INK, outline(lid, 4) * 0.45 * cover(d));
      // glossy highlight sweep
      const hl = sdEllipse(x, y, 196, 612, 92, 26);
      c = mixc(c, rgb(0xffffff), cover(hl, 18) * 0.28 * cover(d));
    }
    // lidar turret peeking out under the hat brim, sensor slit glowing
    const tur = sdEllipse(x, y, 262, 596, 72, 36);
    c = mixc(c, rgb(0x22303a), cover(tur));
    c = mixc(c, INK, outline(tur, 6) * 0.8);
    const slit = sdCapsule(x, y, 220, 600, 306, 600, 7);
    c = mixc(c, EYE_RED, cover(slit) * cover(tur + 4));
    // two little top buttons beside the turret
    c = mixc(c, VAC_ACCENT, cover(sdEllipse(x, y, 392, 648, 17, 9)));
    c = mixc(c, rgb(0x22303a), cover(sdEllipse(x, y, 352, 662, 13, 7)));
    // the glaring front eye, locked on the sock
    const eye = sdEllipse(x, y, 478, 676, 40, 34);
    c = mixc(c, rgb(0x141e24), cover(eye));
    c = mixc(c, EYE_RED, cover(sdCircle(x, y, 488, 676, 17)));
    c = mixc(c, rgb(0xff8a70), cover(sdCircle(x, y, 488, 676, 8)));
    c = mixc(c, rgb(0xffffff), cover(sdCircle(x, y, 481, 668, 4.5)));
    // angry brow plate slanting over the eye
    const brow = sdPolygon(x, y, [[424, 618], [522, 646], [516, 668], [430, 644]]);
    c = mixc(c, rgb(0x22303a), cover(brow));
    c = mixc(c, INK, outline(brow, 5) * 0.8);
    // side brush fanned like a gunslinger's fingers, hovering at its hip
    for (let i = 0; i < 5; i++) {
      const ang = -0.5 + i * 0.34;
      const bx2 = 512 + Math.cos(ang) * 74;
      const by2 = 758 + Math.sin(ang) * 52;
      const br = sdCapsule(x, y, 512, 758, bx2, by2, 6.5);
      c = mixc(c, VAC_ACCENT, cover(br) * 0.95);
      c = mixc(c, INK, outline(br, 3.5) * 0.5);
    }
    c = mixc(c, rgb(0x22303a), cover(sdCircle(x, y, 512, 758, 17)));
    c = mixc(c, VAC_ACCENT, cover(sdCircle(x, y, 512, 758, 8)));
    // spin arcs around the brush
    for (const rr of [88, 108]) {
      const ring = Math.abs(Math.hypot(x - 512, (y - 758) * 1.35) - rr) - 3.5;
      const angOk = x > 512 && y > 690 && y < 840 ? 1 : 0;
      c = mixc(c, rgb(0xffffff), cover(ring, 3) * 0.32 * angOk);
    }
    // cowboy hat pulled low over the turret, brim shading the glare
    const brim = sdEllipse(x, y, 262, 584, 136, 32);
    c = mixc(c, HAT, cover(brim));
    c = mixc(c, HAT_DARK, cover(brim) * smooth(584, 614, y) * 0.55);
    c = mixc(c, INK, outline(brim, 6) * 0.8);
    const crown = smin(sdEllipse(x, y, 262, 546, 70, 46), sdRoundBox(x, y, 262, 564, 68, 26, 14), 12);
    c = mixc(c, HAT, cover(crown));
    c = mixc(c, HAT_DARK, cover(crown) * smooth(562, 586, y) * 0.9); // hat band shade
    const band = sdEllipse(x, y, 262, 576, 70, 15);
    c = mixc(c, rgb(0xb3402f), cover(band) * cover(crown + 3));
    c = mixc(c, INK, outline(crown, 6) * 0.8);
    // hat crease dent on the crown
    c = mixc(c, HAT_DARK, cover(sdEllipse(x, y, 262, 512, 34, 10), 6) * 0.4);
  }

  // ----- tension: speed lines in the gap, both rivals trembling -----
  for (const [lx, ly, len] of [[560, 560, 54], [586, 606, 66], [556, 700, 48], [600, 520, 40]] as const) {
    const ln = sdCapsule(x, y, lx, ly, lx + len, ly, 4);
    c = mixc(c, rgb(0x6b421f), cover(ln, 3) * 0.45);
  }
  // a bead of dust hanging in the noon light between them
  for (let i = 0; i < 26; i++) {
    const mx = 470 + hash2(i, 7) * 220;
    const my = 470 + hash2(i, 13) * 300;
    if (Math.hypot(x - mx, y - my) < 2.6) c = mixc(c, rgb(0xfff3d0), 0.8);
  }
  return c;
}


// ---------- render with a warm vignette and paper grain ----------
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    let c = shade(x + 0.5, y + 0.5);
    const vx = (x - W / 2) / (W / 2);
    const vy = (y - H / 2) / (H / 2);
    const vig = 1 - 0.22 * smooth(0.55, 1.35, Math.hypot(vx, vy));
    const grain = 1 + (hash2(Math.floor(x/2), Math.floor(y/2)) - 0.5) * 0.012;
    const i = (y * W + x) * 3;
    fb[i] = clamp01(c[0] * vig * grain);
    fb[i + 1] = clamp01(c[1] * vig * grain);
    fb[i + 2] = clamp01(c[2] * vig * grain);
  }
}

// ---------- minimal PNG encoder (zlib + CRC32, stdlib only) ----------
const CRC_TABLE = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let v = n;
  for (let k = 0; k < 8; k++) v = v & 1 ? 0xedb88320 ^ (v >>> 1) : v >>> 1;
  CRC_TABLE[n] = v;
}
function crc32(buf: Buffer): number {
  let v = 0xffffffff;
  for (let i = 0; i < buf.length; i++) v = CRC_TABLE[(v ^ buf[i]) & 255] ^ (v >>> 8);
  return (v ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function encodePng(): Buffer {
  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    const row = y * (1 + W * 3);
    raw[row] = 1; // filter: Sub (each byte minus the pixel to its left)
    let pr = 0, pg = 0, pb = 0;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3;
      const o = row + 1 + x * 3;
      const r = Math.round(clamp01(fb[i]) * 255);
      const g = Math.round(clamp01(fb[i + 1]) * 255);
      const b = Math.round(clamp01(fb[i + 2]) * 255);
      raw[o] = (r - pr) & 255;
      raw[o + 1] = (g - pg) & 255;
      raw[o + 2] = (b - pb) & 255;
      pr = r; pg = g; pb = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const png = encodePng();
const outDir = existsSync("/output") ? "/output" : ".";
mkdirSync(outDir, { recursive: true });
writeFileSync(`${outDir}/entry.png`, png);
console.log(`wrote ${outDir}/entry.png ${W}x${H} ${png.length} bytes`);
