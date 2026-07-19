/* ============================================================
   LEVELS — level 1-4 are fixed (single layout each, tutorial ramp).
   Level 5 onward each have a POOL of several candidate layouts; the app
   picks one at random per attempt, and lets the player pull-to-refresh
   for a different untried layout from that level's pool (see app.js).
   ============================================================ */
(function (root) {
  "use strict";

  var DIRS = {
    up: { dx: 0, dy: -1 }, right: { dx: 1, dy: 0 },
    down: { dx: 0, dy: 1 }, left: { dx: -1, dy: 0 }
  };
  var ORDER = ["up", "right", "down", "left"];
  function right(d) { return ORDER[(ORDER.indexOf(d) + 1) % 4]; }
  function left(d) { return ORDER[(ORDER.indexOf(d) + 3) % 4]; }

  // ---- simple seeded RNG so a given (level, seed) always reproduces the
  // same layout, even though it "looks" random across variants ----------
  function makeRng(seed) {
    var s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return function () {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }

  // ---- generic path -> grid builder --------------------------------
  // moves: [{t:'fwd', color, star?}, {t:'left'}, {t:'right'}]
  function buildFromScript(startColor, startStar, startDir, moves) {
    var x = 0, y = 0, dir = startDir;
    var cells = {}; // "x,y" -> {color, star}
    cells[x + "," + y] = { color: startColor, star: !!startStar };
    moves.forEach(function (m) {
      if (m.t === "left") { dir = left(dir); return; }
      if (m.t === "right") { dir = right(dir); return; }
      var d = DIRS[dir];
      x += d.dx; y += d.dy;
      cells[x + "," + y] = { color: m.color, star: !!m.star };
    });
    var xs = [], ys = [];
    Object.keys(cells).forEach(function (k) {
      var p = k.split(",");
      xs.push(parseInt(p[0], 10)); ys.push(parseInt(p[1], 10));
    });
    var minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs);
    var minY = Math.min.apply(null, ys), maxY = Math.max.apply(null, ys);
    var pad = 1;
    var width = maxX - minX + 1 + pad * 2;
    var height = maxY - minY + 1 + pad * 2;
    var grid = [];
    for (var yy = 0; yy < height; yy++) grid.push(new Array(width).fill(null));
    Object.keys(cells).forEach(function (k) {
      var p = k.split(",");
      var gx = parseInt(p[0], 10) - minX + pad;
      var gy = parseInt(p[1], 10) - minY + pad;
      grid[gy][gx] = { color: cells[k].color, star: cells[k].star };
    });
    return {
      width: width, height: height, grid: grid,
      start: { x: 0 - minX + pad, y: 0 - minY + pad, dir: startDir }
    };
  }

  function slotProgram(defs) {
    // defs: array of {cond, cmd}
    return defs.map(function (d) { return { cond: d.cond || null, cmd: d.cmd }; });
  }

  function finalize(id, tier, name, built, slots, solution) {
    return {
      id: id, tier: tier, name: name,
      width: built.width, height: built.height, grid: built.grid,
      start: built.start, slots: slots, _solution: solution
    };
  }

  // ================================================================
  // FAMILY 1: straight multi-colour corridor, stars sprinkled along it
  // ================================================================
  function familyCorridor(id, n, seed) {
    var rng = makeRng(seed * 97 + n * 13 + 1);
    var colorCycle = ["purple", "teal", "orange"];
    var numColors = n < 8 ? 2 : 3;
    var segCount = Math.min(3 + Math.floor(n / 4), numColors === 2 ? 7 : 10);
    var segLen = Math.max(2, 5 - Math.floor(n / 8));
    var dirs = ["right", "up"];
    var dir = dirs[Math.floor(rng() * dirs.length)];
    var order = colorCycle.slice();
    if (rng() > 0.5) order.reverse();

    var segments = [];
    for (var s = 0; s < segCount; s++) {
      var c = order[s % numColors];
      var len = segLen + (s === 0 ? 1 : 0) + (rng() > 0.7 ? 1 : 0);
      segments.push({ color: c, len: len });
    }
    var moves = [];
    var first = true;
    var totalCells = 0;
    segments.forEach(function (seg) {
      for (var k = 0; k < seg.len; k++) {
        if (first) { first = false; totalCells++; continue; }
        totalCells++;
        moves.push({ t: "fwd", color: seg.color, star: false });
      }
    });
    // sprinkle stars: always the last cell, plus a few inline ones for n>=6
    var starEvery = n < 6 ? 999 : Math.max(3, 7 - Math.floor(n / 6));
    var idx = 0;
    moves.forEach(function (m) {
      idx++;
      if (idx % starEvery === 0) m.star = true;
    });
    moves[moves.length - 1].star = true;

    var built = buildFromScript(segments[0].color, false, dir, moves);
    var used = uniqueColors(segments);
    var bound = totalCells + 2;
    var useF4Relay = n >= 12 && used.indexOf("orange") !== -1 && (n % 2 === 0);

    var body = function () {
      var defs = [{ cmd: "fwd" }, { cond: "purple", cmd: "f1" }, { cond: "teal", cmd: "f2" }];
      defs.push(useF4Relay ? { cond: "orange", cmd: "f4" } : { cond: "orange", cmd: "f3" });
      return slotProgram(defs);
    };
    var solution = { F1: body(), F2: body(), F3: [], F4: [], F5: [] };
    if (useF4Relay) {
      solution.F3 = body();
      solution.F4 = slotProgram([{ cond: null, cmd: "f3" }]); // unconditional relay into F3
    } else {
      solution.F3 = body();
    }
    var slotCount = Math.min(4 + (n >= 14 ? 1 : 0), 5);
    var slots = {
      F1: slotCount, F2: slotCount, F3: slotCount,
      F4: useF4Relay ? 1 : 0, F5: 0
    };
    return finalize(id, n, "Corridor", built, slots, solution);
  }

  function uniqueColors(segments) {
    var seen = {}, out = [];
    segments.forEach(function (s) { if (!seen[s.color]) { seen[s.color] = 1; out.push(s.color); } });
    return out;
  }

  // ================================================================
  // FAMILY 2: zig-zag staircase, single colour, repeating turn pattern
  // ================================================================
  function familyZigzag(id, n, seed) {
    var rng = makeRng(seed * 71 + n * 19 + 3);
    var colorCycle = ["purple", "teal", "orange"];
    var color = colorCycle[Math.floor(rng() * 3)];
    var turnDir = rng() > 0.5 ? "right" : "left";
    var depth = Math.min(3 + Math.floor(n / 2), 14);

    var moves = [];
    for (var i = 0; i < depth; i++) {
      moves.push({ t: "fwd", color: color });
      moves.push({ t: turnDir });
      moves.push({ t: "fwd", color: color });
      moves.push({ t: turnDir === "right" ? "left" : "right" });
    }
    moves.pop();
    // sprinkle a couple of inline stars for higher tiers
    var fwdIdxs = [];
    moves.forEach(function (m, i) { if (m.t === "fwd") fwdIdxs.push(i); });
    if (n >= 8 && fwdIdxs.length > 4) {
      moves[fwdIdxs[Math.floor(fwdIdxs.length * 0.4)]].star = true;
    }
    moves[fwdIdxs[fwdIdxs.length - 1]].star = true;

    var built = buildFromScript(color, false, "up", moves);
    var opForColor = { purple: "f1", teal: "f2", orange: "f3" };
    var selfOp = opForColor[color];
    var body = slotProgram([
      { cmd: "fwd" },
      { cmd: turnDir },
      { cmd: "fwd" },
      { cmd: turnDir === "right" ? "left" : "right" },
      { cond: color, cmd: selfOp }
    ]);
    var slotCount = Math.min(5 + (n >= 16 ? 1 : 0), 6);
    var slots = { F1: slotCount, F2: slotCount, F3: slotCount, F4: 0, F5: 0 };
    var solution = { F1: [], F2: [], F3: [], F4: [], F5: [] };
    solution.F1 = body.slice();
    if (selfOp === "f2") solution.F2 = body.slice();
    if (selfOp === "f3") solution.F3 = body.slice();
    return finalize(id, n, "Staircase", built, slots, solution);
  }

  // ================================================================
  // FAMILY 3: double-ended column — a star at BOTH ends, robot starts
  // in the middle; solving requires reversing direction after the first
  // star. Directly exercises the confirmed "collect every star" rule.
  // ================================================================
  function familyDoubleColumn(id, n, seed) {
    var rng = makeRng(seed * 53 + n * 29 + 7);
    var bodyColor = "orange";
    var endColor = "teal";
    var upLen = 3 + Math.floor(rng() * 3) + Math.floor(n / 6);
    var downLen = 3 + Math.floor(rng() * 3) + Math.floor(n / 6);

    // Build going UP from start first, mark far end as star; then we
    // separately construct the down arm by building the whole thing as
    // one script starting at the bottom.
    var moves = [];
    for (var i = 0; i < downLen; i++) {
      moves.push({ t: "fwd", color: i === downLen - 1 ? endColor : bodyColor, star: i === downLen - 1 });
    }
    // now go back up through start and beyond to the top
    moves.push({ t: "left" }); moves.push({ t: "left" }); // reuse builder by turning around
    for (var j = 0; j < downLen + upLen; j++) {
      var isTop = j === downLen + upLen - 1;
      moves.push({ t: "fwd", color: isTop ? endColor : bodyColor, star: isTop });
    }
    // the above overshoots back past the start; simpler: build directly
    // with explicit coordinates instead (clearer & guarantees correctness)
    var cells = {};
    for (var y = -upLen; y <= downLen; y++) {
      var isEnd = (y === -upLen || y === downLen);
      cells[y] = { color: isEnd ? endColor : bodyColor, star: isEnd };
    }
    var minY = -upLen, maxY = downLen;
    var pad = 1;
    var height = (maxY - minY + 1) + pad * 2;
    var width = 1 + pad * 2;
    var grid = [];
    for (var yy = 0; yy < height; yy++) grid.push(new Array(width).fill(null));
    for (var yKey in cells) {
      var gy = parseInt(yKey, 10) - minY + pad;
      grid[gy][pad] = { color: cells[yKey].color, star: cells[yKey].star };
    }
    var startGY = 0 - minY + pad; // robot starts exactly at y=0 (the middle)
    var built = {
      width: width, height: height, grid: grid,
      start: { x: pad, y: startGY, dir: rng() > 0.5 ? "up" : "down" }
    };

    var solution = {
      F1: slotProgram([
        { cmd: "fwd" },
        { cond: bodyColor, cmd: "f1" },
        { cond: endColor, cmd: "f2" }
      ]),
      F2: slotProgram([
        { cmd: "left" }, { cmd: "left" }, { cmd: "fwd" }, { cond: bodyColor, cmd: "f1" }
      ]),
      F3: [], F4: [], F5: []
    };
    var slots = { F1: 4, F2: 4, F3: 0, F4: 0, F5: 0 };
    return finalize(id, n, "Double column", built, slots, solution);
  }

  // ================================================================
  // FAMILY 4: closed rectangular loop, single colour straights + a
  // corner-marker colour, single star anywhere along the perimeter.
  // ================================================================
  function familyLoop(id, n, seed) {
    var rng = makeRng(seed * 41 + n * 11 + 5);
    var straightColor = "teal";
    var cornerColor = "purple";
    var w = 3 + Math.floor(rng() * 2) + Math.floor(n / 8);
    var h = 3 + Math.floor(rng() * 2) + Math.floor(n / 8);

    // Build perimeter cells of a w x h rectangle (0..w, 0..h), corners
    // marked cornerColor, edges straightColor, going clockwise.
    var pts = [];
    for (var x = 0; x <= w; x++) pts.push([x, 0]);
    for (var y = 1; y <= h; y++) pts.push([w, y]);
    for (var x2 = w - 1; x2 >= 0; x2--) pts.push([x2, h]);
    for (var y2 = h - 1; y2 >= 1; y2--) pts.push([0, y2]);

    var cornerSet = {};
    [[0, 0], [w, 0], [w, h], [0, h]].forEach(function (p) { cornerSet[p[0] + "," + p[1]] = true; });

    var pad = 1;
    var width = w + 1 + pad * 2, height = h + 1 + pad * 2;
    var grid = [];
    for (var yy = 0; yy < height; yy++) grid.push(new Array(width).fill(null));
    var starIdx = Math.floor(pts.length * (0.4 + rng() * 0.2));
    pts.forEach(function (p, i) {
      var isCorner = cornerSet[p[0] + "," + p[1]];
      var gx = p[0] + pad, gy = p[1] + pad;
      grid[gy][gx] = { color: isCorner ? cornerColor : straightColor, star: i === starIdx };
    });
    // start on a straight (non-corner) cell
    var startIdx = 0;
    for (var i2 = 0; i2 < pts.length; i2++) {
      if (!cornerSet[pts[i2][0] + "," + pts[i2][1]] && i2 !== starIdx) { startIdx = i2; break; }
    }
    var sp = pts[startIdx];
    var built = {
      width: width, height: height, grid: grid,
      start: { x: sp[0] + pad, y: sp[1] + pad, dir: "right" }
    };

    var solution = {
      F1: slotProgram([
        { cmd: "fwd" },
        { cond: straightColor, cmd: "f1" },
        { cond: cornerColor, cmd: "f3" }
      ]),
      F2: [],
      F3: slotProgram([
        { cmd: "right" }, { cmd: "fwd" }, { cond: straightColor, cmd: "f1" }
      ]),
      F4: [], F5: []
    };
    var slots = { F1: 4, F2: 0, F3: 4, F4: 0, F5: 0 };
    return finalize(id, n, "Loop", built, slots, solution);
  }

  // ================================================================
  // Fixed tutorial levels 1-4
  // ================================================================
  function tut1() {
    var built = buildFromScript("purple", false, "right", [
      { t: "fwd", color: "purple" }, { t: "fwd", color: "purple" }, { t: "fwd", color: "purple", star: true }
    ]);
    var solution = { F1: slotProgram([{ cmd: "fwd" }, { cmd: "fwd" }, { cmd: "fwd" }]), F2: [], F3: [], F4: [], F5: [] };
    return finalize(1, 1, "First Steps", built, { F1: 4, F2: 0, F3: 0, F4: 0, F5: 0 }, solution);
  }
  function tut2() {
    var built = buildFromScript("purple", false, "right", [
      { t: "fwd", color: "purple" }, { t: "fwd", color: "purple" }, { t: "right" },
      { t: "fwd", color: "purple" }, { t: "fwd", color: "purple", star: true }
    ]);
    var solution = { F1: slotProgram([{ cmd: "fwd" }, { cmd: "fwd" }, { cmd: "right" }, { cmd: "fwd" }, { cmd: "fwd" }]), F2: [], F3: [], F4: [], F5: [] };
    return finalize(2, 2, "Turning Point", built, { F1: 5, F2: 0, F3: 0, F4: 0, F5: 0 }, solution);
  }
  function tut3() {
    var built = buildFromScript("purple", false, "right", [
      { t: "fwd", color: "teal" }, { t: "fwd", color: "teal" }, { t: "fwd", color: "purple", star: true }
    ]);
    var solution = {
      F1: slotProgram([{ cmd: "fwd" }, { cond: "teal", cmd: "f2" }, { cmd: "fwd" }]),
      F2: slotProgram([{ cmd: "fwd" }, { cond: "teal", cmd: "f2" }, { cond: "purple", cmd: "f1" }]),
      F3: [], F4: [], F5: []
    };
    return finalize(3, 3, "Two Colours", built, { F1: 4, F2: 4, F3: 0, F4: 0, F5: 0 }, solution);
  }
  function tut4() {
    var moves = [];
    for (var i = 0; i < 8; i++) moves.push({ t: "fwd", color: "purple", star: i === 7 });
    var built = buildFromScript("purple", false, "up", moves);
    var solution = { F1: slotProgram([{ cmd: "fwd" }, { cond: "purple", cmd: "f1" }]), F2: [], F3: [], F4: [], F5: [] };
    return finalize(4, 4, "The Loop", built, { F1: 3, F2: 0, F3: 0, F4: 0, F5: 0 }, solution);
  }

  // ================================================================
  // Assemble: LEVELS = fixed 1-4; LEVEL_POOLS[n] = array of variants
  // for n = 5..MAX_LEVEL (pull-to-refresh picks among these).
  // ================================================================
  var MAX_LEVEL = 24;
  var POOL_SIZE = 4;
  var FAMILIES = [familyCorridor, familyZigzag, familyDoubleColumn, familyLoop];

  var LEVELS = [tut1(), tut2(), tut3(), tut4()];
  var LEVEL_POOLS = {}; // level number -> [variant, variant, ...]

  for (var lvl = 5; lvl <= MAX_LEVEL; lvl++) {
    var fam = FAMILIES[lvl % FAMILIES.length];
    var variants = [];
    for (var v = 0; v < POOL_SIZE; v++) {
      variants.push(fam(lvl, lvl, v));
    }
    LEVEL_POOLS[lvl] = variants;
  }

  var Levels = {
    LEVELS: LEVELS,          // fixed levels 1-4, index 0-3
    LEVEL_POOLS: LEVEL_POOLS, // levels 5..MAX_LEVEL, each an array of variants
    MAX_LEVEL: MAX_LEVEL,
    POOL_SIZE: POOL_SIZE
  };

  if (typeof module !== "undefined" && module.exports) module.exports = Levels;
  else root.Levels = Levels;
})(typeof window !== "undefined" ? window : global);
