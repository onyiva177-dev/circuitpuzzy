/* ============================================================
   ENGINE — grid + robot + interpreter, per the confirmed spec:
   - Every program slot is a (condition, command) pair.
   - 5 functions: F1(purple), F2(teal), F3(orange), F4(none), F5(none).
   - F1 always runs first, unconditionally, regardless of start tile.
   - A slot's condition (if set) gates the WHOLE slot — command only
     fires if the robot is currently standing on a tile of that colour.
   - Commands: fwd, left, right, f1..f5 (call).
   - Win = every star on the board has been collected (not "reach one").
   - Death = stepping onto a void cell or off the grid edge.
   - No per-instruction repeat-limit exists. Safety net only: a hard
     step-budget catches genuine infinite loops.
   ============================================================ */
(function (root) {
  "use strict";

  var FUNCTIONS = ["F1", "F2", "F3", "F4", "F5"];
  var COLOR_FOR_FN = { F1: "purple", F2: "teal", F3: "orange", F4: null, F5: null };
  var OP_FOR_FN = { F1: "f1", F2: "f2", F3: "f3", F4: "f4", F5: "f5" };

  var DIRS = {
    up: { dx: 0, dy: -1 },
    right: { dx: 1, dy: 0 },
    down: { dx: 0, dy: 1 },
    left: { dx: -1, dy: 0 }
  };
  var DIR_ORDER = ["up", "right", "down", "left"];
  function turnRight(dir) { return DIR_ORDER[(DIR_ORDER.indexOf(dir) + 1) % 4]; }
  function turnLeft(dir) { return DIR_ORDER[(DIR_ORDER.indexOf(dir) + 3) % 4]; }

  function tileAt(level, x, y) {
    if (x < 0 || y < 0 || x >= level.width || y >= level.height) return null;
    return level.grid[y][x] || null;
  }

  function cloneProgram(program) {
    var out = {};
    FUNCTIONS.forEach(function (fn) {
      out[fn] = (program[fn] || []).map(function (slot) {
        return slot ? { cond: slot.cond, cmd: slot.cmd } : null;
      });
    });
    return out;
  }

  function emptyProgram(slotCounts) {
    var out = {};
    FUNCTIONS.forEach(function (fn) {
      out[fn] = new Array(slotCounts[fn] || 0).fill(null);
    });
    return out;
  }

  function countStars(level) {
    var n = 0;
    for (var y = 0; y < level.height; y++) {
      for (var x = 0; x < level.width; x++) {
        var t = level.grid[y][x];
        if (t && t.star) n++;
      }
    }
    return n;
  }

  // ----------------------------------------------------------
  function Interpreter(level, program) {
    this.level = level;
    this.program = cloneProgram(program);
    this.robot = { x: level.start.x, y: level.start.y, dir: level.start.dir };
    this.collected = {}; // "x,y" -> true, so stars don't get double counted
    this.starsTotal = countStars(level);
    this.starsRemaining = this.starsTotal;
    this.callStack = [{ fn: "F1", pc: 0 }];
    this.status = "running"; // running | won | dead | empty | overflow | timeout | halted
    this.steps = 0;
    this.lastAction = null;
  }

  Interpreter.prototype.currentTile = function () {
    return tileAt(this.level, this.robot.x, this.robot.y);
  };

  Interpreter.prototype._moveForward = function () {
    var d = DIRS[this.robot.dir];
    var nx = this.robot.x + d.dx;
    var ny = this.robot.y + d.dy;
    var tile = tileAt(this.level, nx, ny);
    if (!tile) {
      this.robot.x = nx; this.robot.y = ny;
      this.status = "dead";
      return;
    }
    this.robot.x = nx; this.robot.y = ny;
    if (tile.star) {
      var key = nx + "," + ny;
      if (!this.collected[key]) {
        this.collected[key] = true;
        this.starsRemaining--;
      }
      if (this.starsRemaining <= 0) this.status = "won";
    }
  };

  // Advance exactly one *visible* action (fwd/left/right), or settle into
  // a terminal state. No-ops (failed conditions) and calls/returns resolve
  // silently within the same step() call.
  Interpreter.prototype.step = function () {
    if (this.status !== "running") return this.status;
    if (this.callStack.length === 0) {
      var f1 = this.program.F1;
      this.status = (f1.length === 0 || f1.every(function (s) { return !s; })) ? "empty" : "halted";
      return this.status;
    }
    var budget = 20000;
    while (budget-- > 0) {
      if (this.callStack.length === 0) { this.status = "halted"; return this.status; }
      var frame = this.callStack[this.callStack.length - 1];
      var slots = this.program[frame.fn];
      if (frame.pc >= slots.length) { this.callStack.pop(); continue; }
      var slot = slots[frame.pc];
      frame.pc++;
      if (!slot) continue; // empty slot: no-op

      if (slot.cond) {
        var tile = this.currentTile();
        var curColor = tile ? tile.color : null;
        if (curColor !== slot.cond) continue; // condition fails: no-op
      }

      var cmd = slot.cmd;
      if (cmd === "fwd") {
        this._moveForward();
        this.steps++;
        this.lastAction = { type: "fwd" };
        return this.status;
      }
      if (cmd === "left" || cmd === "right") {
        this.robot.dir = cmd === "left" ? turnLeft(this.robot.dir) : turnRight(this.robot.dir);
        this.steps++;
        this.lastAction = { type: cmd };
        return this.status;
      }
      // call f1..f5
      var targetFn = { f1: "F1", f2: "F2", f3: "F3", f4: "F4", f5: "F5" }[cmd];
      if (!targetFn || !this.program[targetFn] || this.program[targetFn].length === 0) continue;
      if (this.callStack.length >= 2000) { this.status = "overflow"; return this.status; }
      this.callStack.push({ fn: targetFn, pc: 0 });
    }
    this.status = "timeout";
    return this.status;
  };

  Interpreter.prototype.runAll = function (maxTicks) {
    maxTicks = maxTicks || 8000;
    var n = 0;
    while (this.status === "running" && n++ < maxTicks) this.step();
    return this.status;
  };

  // Flattened look-ahead across the active call stack, capped at `max`
  // icons — matches the confirmed "stack preview strip" semantics: NOT a
  // history log, a preview of what's about to run next.
  Interpreter.prototype.previewUpcoming = function (max) {
    max = max || 40;
    var out = [];
    for (var i = this.callStack.length - 1; i >= 0 && out.length < max; i--) {
      var frame = this.callStack[i];
      var slots = this.program[frame.fn];
      for (var pc = frame.pc; pc < slots.length && out.length < max; pc++) {
        if (slots[pc]) out.push({ fn: frame.fn, cond: slots[pc].cond, cmd: slots[pc].cmd });
      }
    }
    return out;
  };

  var Engine = {
    FUNCTIONS: FUNCTIONS,
    COLOR_FOR_FN: COLOR_FOR_FN,
    OP_FOR_FN: OP_FOR_FN,
    DIRS: DIRS,
    DIR_ORDER: DIR_ORDER,
    turnRight: turnRight,
    turnLeft: turnLeft,
    tileAt: tileAt,
    cloneProgram: cloneProgram,
    emptyProgram: emptyProgram,
    countStars: countStars,
    Interpreter: Interpreter
  };

  if (typeof module !== "undefined" && module.exports) module.exports = Engine;
  else root.Engine = Engine;
})(typeof window !== "undefined" ? window : global);
