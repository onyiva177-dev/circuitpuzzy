(function () {
  "use strict";

  var Engine = window.Engine;
  var Levels = window.Levels;
  var SESSION_MS = 90 * 60 * 1000; // exactly 90 minutes, per confirmed spec
  var GAP_PX = 2;
  var BASE_INTERVAL = 450;
  var POOL_START_LEVEL = 5; // levels 1-4 fixed; 5+ pooled/rerollable

  var LS_LAST_ATTEMPT = "cp_lastAttempt";
  var LS_SESSION = "cp_session";

  var session = null;
  var level = null;
  var interp = null;
  var playing = false;
  var playHandle = null;
  var speed = 1;
  var cellSize = 32;
  var traceLog = [];
  var tickHandle = null;
  var selectedSlot = null; // {fn, idx}
  var pendingCondition = null;

  var $ = function (id) { return document.getElementById(id); };
  var startScreen = $("startScreen");
  var gameScreen = $("gameScreen");
  var howToModal = $("howToModal");
  var endModal = $("endModal");
  var boardEl = $("board");
  var traceEl = $("trace");
  var programEditor = $("programEditor");
  var msgBar = $("msgBar");
  var timerLabel = $("timerLabel");
  var timerFill = $("timerFill");
  var levelNumEl = $("levelNum");
  var levelNameEl = $("levelName");
  var starsRowEl = $("starsRow");
  var pullHint = $("pullHint");
  var boardWrap = $("boardWrap");

  // ================================================================
  // Persistence
  // ================================================================
  function saveLastAttempt(outcome) {
    localStorage.setItem(LS_LAST_ATTEMPT, JSON.stringify(outcome));
  }
  function loadLastAttempt() {
    try { return JSON.parse(localStorage.getItem(LS_LAST_ATTEMPT) || "null"); }
    catch (e) { return null; }
  }
  function saveSession() { localStorage.setItem(LS_SESSION, JSON.stringify(session)); }
  function loadSession() {
    try { return JSON.parse(localStorage.getItem(LS_SESSION) || "null"); }
    catch (e) { return null; }
  }
  function clearSession() { localStorage.removeItem(LS_SESSION); }

  function newSession() {
    var now = Date.now();
    session = {
      startedAt: now, endsAt: now + SESSION_MS,
      currentLevel: 1,
      variantIndex: {},   // levelNum -> chosen variant index this attempt
      triedVariants: {},  // levelNum -> [indices tried this attempt]
      programs: {}        // "levelNum" or "levelNum:variantIdx" -> program
    };
    saveSession();
    return session;
  }

  function fmtClock(ms) {
    var s = Math.ceil(ms / 1000);
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    function p2(n) { return n < 10 ? "0" + n : "" + n; }
    return h > 0 ? h + ":" + p2(m) + ":" + p2(sec) : m + ":" + p2(sec);
  }

  // ================================================================
  // Start screen
  // ================================================================
  function refreshStartScreen() {
    var last = loadLastAttempt();
    if (last) {
      levelNumEl && null;
      $("lastLevelStat").textContent = "Level " + last.level;
      $("lastOutcomeStat").textContent = last.outcome;
    } else {
      $("lastLevelStat").textContent = "—";
      $("lastOutcomeStat").textContent = "No attempts yet";
    }
    var existing = loadSession();
    $("btnResume").hidden = !(existing && existing.endsAt > Date.now());
    if (existing && existing.endsAt <= Date.now()) clearSession();
  }

  $("btnNewGame").addEventListener("click", function () { newSession(); beginGame(); });
  $("btnResume").addEventListener("click", function () {
    session = loadSession();
    if (!session || session.endsAt <= Date.now()) newSession();
    beginGame();
  });
  $("btnHowTo").addEventListener("click", function () { howToModal.hidden = false; });
  $("btnCloseHowTo").addEventListener("click", function () { howToModal.hidden = true; });
  $("btnMenu").addEventListener("click", function () { howToModal.hidden = false; });

  function beginGame() {
    startScreen.hidden = true;
    gameScreen.hidden = false;
    loadLevel(session.currentLevel);
    startTicking();
  }

  // ================================================================
  // Timer — exactly 90 minutes, non-pausable once started
  // ================================================================
  function startTicking() {
    if (tickHandle) clearInterval(tickHandle);
    tickHandle = setInterval(tick, 250);
    tick();
  }
  function tick() {
    var remaining = session.endsAt - Date.now();
    if (remaining <= 0) {
      timerLabel.textContent = "0:00";
      timerFill.style.width = "0%";
      endAttempt("time");
      return;
    }
    var pct = Math.max(0, Math.min(100, (remaining / SESSION_MS) * 100));
    timerFill.style.width = pct + "%";
    timerFill.style.background = pct < 15 ? "var(--danger)" : pct < 40 ? "var(--orange)" : "var(--purple)";
    timerLabel.textContent = fmtClock(remaining);
  }

  function endAttempt(reason) {
    if (tickHandle) clearInterval(tickHandle);
    setPlaying(false);
    var outcome = reason === "complete" ? "Completed all levels!" : "Time ran out";
    saveLastAttempt({ level: session.currentLevel, outcome: outcome, at: Date.now() });
    clearSession();
    gameScreen.hidden = true;
    endModal.hidden = false;
    $("endTitle").textContent = reason === "complete" ? "All levels cleared!" : "Time's up";
    $("endBody").textContent = reason === "complete"
      ? "You solved every level with time to spare. Saved as your most recent attempt."
      : "Your 90 minutes ran out on level " + session.currentLevel + ". Saved as your most recent attempt.";
  }
  $("btnEndRestart").addEventListener("click", function () {
    endModal.hidden = true;
    newSession();
    beginGame();
  });

  // ================================================================
  // Level pool selection + pull-to-refresh reroll
  // ================================================================
  function pickVariantIndex(n, excludeCurrent) {
    var pool = Levels.LEVEL_POOLS[n];
    var tried = session.triedVariants[n] || [];
    var candidates = [];
    for (var i = 0; i < pool.length; i++) {
      if (tried.indexOf(i) === -1 && (!excludeCurrent || i !== excludeCurrent)) candidates.push(i);
    }
    if (candidates.length === 0) {
      // exhausted the pool: reset tried list, but still avoid immediate repeat if possible
      session.triedVariants[n] = [];
      candidates = [];
      for (var j = 0; j < pool.length; j++) {
        if (!excludeCurrent || j !== excludeCurrent) candidates.push(j);
      }
      if (candidates.length === 0) candidates = [0];
    }
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  function getLevelForNumber(n, forcedVariantIdx) {
    if (n <= 4) return Levels.LEVELS[n - 1];
    var idx;
    if (forcedVariantIdx !== undefined) {
      idx = forcedVariantIdx;
    } else if (session.variantIndex[n] !== undefined) {
      idx = session.variantIndex[n];
    } else {
      idx = pickVariantIndex(n);
    }
    session.variantIndex[n] = idx;
    if (!session.triedVariants[n]) session.triedVariants[n] = [];
    if (session.triedVariants[n].indexOf(idx) === -1) session.triedVariants[n].push(idx);
    return Levels.LEVEL_POOLS[n][idx];
  }

  function programKey(n) {
    if (n <= 4) return "t" + n;
    return n + ":" + session.variantIndex[n];
  }

  function rerollLevel() {
    var n = session.currentLevel;
    if (n < POOL_START_LEVEL) return;
    var newIdx = pickVariantIndex(n, session.variantIndex[n]);
    delete session.programs[programKey(n)];
    level = getLevelForNumber(n, newIdx);
    afterLevelObjectReady();
    flashReroll();
  }

  function flashReroll() {
    showMsg("New layout for level " + session.currentLevel, "info");
    setTimeout(function () { if (msgBar.textContent.indexOf("New layout") === 0) showMsg("", ""); }, 1400);
  }

  // ================================================================
  // Level loading
  // ================================================================
  function loadLevel(n) {
    if (n > Levels.MAX_LEVEL) { endAttempt("complete"); return; }
    session.currentLevel = n;
    level = getLevelForNumber(n);
    afterLevelObjectReady();
    saveSession();
  }

  function afterLevelObjectReady() {
    var key = programKey(session.currentLevel);
    if (!session.programs[key]) session.programs[key] = Engine.emptyProgram(level.slots);
    selectedSlot = null;
    pendingCondition = null;
    traceLog = [];
    setPlaying(false);
    levelNumEl.textContent = session.currentLevel;
    levelNameEl.textContent = level.name;
    starsRowEl.textContent = "\u2605 " + Engine.countStars(level);
    resetInterpreter();
    computeCellSize();
    renderBoard();
    renderProgramEditor();
    renderPendingRow();
    renderTrace();
    showMsg("", "");
    saveSession();
  }

  function currentProgram() { return session.programs[programKey(session.currentLevel)]; }

  function resetInterpreter() {
    interp = new Engine.Interpreter(level, currentProgram());
    traceLog = [];
    renderTrace();
    positionRobot(true);
  }

  // ================================================================
  // Board rendering
  // ================================================================
  function computeCellSize() {
    var availW = boardWrap.clientWidth - 20;
    var availH = boardWrap.clientHeight - 20;
    var byW = Math.floor((availW - GAP_PX * (level.width - 1)) / level.width);
    var byH = Math.floor((availH - GAP_PX * (level.height - 1)) / level.height);
    cellSize = Math.max(14, Math.min(40, Math.min(byW, byH)));
  }

  function renderBoard() {
    boardEl.innerHTML = "";
    boardEl.style.gridTemplateColumns = "repeat(" + level.width + ", " + cellSize + "px)";
    boardEl.style.gridTemplateRows = "repeat(" + level.height + ", " + cellSize + "px)";
    boardEl.style.width = level.width * cellSize + GAP_PX * (level.width - 1) + "px";
    boardEl.style.height = level.height * cellSize + GAP_PX * (level.height - 1) + "px";
    for (var y = 0; y < level.height; y++) {
      for (var x = 0; x < level.width; x++) {
        var tile = level.grid[y][x];
        var div = document.createElement("div");
        div.className = "cell";
        if (tile) {
          div.className += " tile-" + tile.color;
          if (tile.star && !isCollected(x, y)) div.className += " tile-star";
        }
        boardEl.appendChild(div);
      }
    }
    var robot = document.createElement("div");
    robot.className = "robot"; robot.id = "robotEl";
    robot.style.width = cellSize + "px"; robot.style.height = cellSize + "px";
    boardEl.appendChild(robot);
    positionRobot(true);
  }

  function isCollected(x, y) { return interp && interp.collected && interp.collected[x + "," + y]; }

  var DIR_ANGLE = { up: 0, right: 90, down: 180, left: 270 };
  function positionRobot(instant) {
    var el = $("robotEl");
    if (!el) return;
    var left = interp.robot.x * (cellSize + GAP_PX);
    var top = interp.robot.y * (cellSize + GAP_PX);
    if (instant) el.style.transition = "none";
    el.style.left = left + "px"; el.style.top = top + "px";
    el.style.transform = "rotate(" + DIR_ANGLE[interp.robot.dir] + "deg)";
    if (instant) { void el.offsetWidth; el.style.transition = ""; }
  }

  window.addEventListener("resize", function () {
    if (!level || gameScreen.hidden) return;
    computeCellSize(); renderBoard();
  });

  // ================================================================
  // Program editor — ALL functions with slots>0 shown simultaneously
  // ================================================================
  var FN_META = {
    F1: { label: "F1", cls: "f1" }, F2: { label: "F2", cls: "f2" }, F3: { label: "F3", cls: "f3" },
    F4: { label: "0", cls: "f4" }, F5: { label: "1", cls: "f5" }
  };
  var CMD_LABEL = { fwd: "\u2191", left: "\u21BA", right: "\u21BB", f1: "F1", f2: "F2", f3: "F3", f4: "0", f5: "1" };

  function renderProgramEditor() {
    programEditor.innerHTML = "";
    Engine.FUNCTIONS.forEach(function (fn) {
      var slots = currentProgram()[fn];
      if (!slots || slots.length === 0) return;
      var row = document.createElement("div");
      row.className = "fn-row";
      var label = document.createElement("div");
      label.className = "fn-label " + FN_META[fn].cls;
      label.textContent = FN_META[fn].label;
      row.appendChild(label);
      slots.forEach(function (slot, idx) {
        var d = document.createElement("div");
        d.className = "slot";
        if (slot) {
          d.classList.add("filled");
          if (slot.cond) d.classList.add("cond-" + slot.cond);
          d.textContent = CMD_LABEL[slot.cmd];
          var rm = document.createElement("span");
          rm.className = "remove"; rm.textContent = "\u00d7";
          rm.addEventListener("click", function (ev) {
            ev.stopPropagation();
            slots[idx] = null;
            onProgramChanged();
          });
          d.appendChild(rm);
        }
        if (selectedSlot && selectedSlot.fn === fn && selectedSlot.idx === idx) {
          d.classList.add("selected");
        }
        d.addEventListener("click", function () {
          selectedSlot = { fn: fn, idx: idx };
          renderProgramEditor();
        });
        row.appendChild(d);
      });
      programEditor.appendChild(row);
    });
  }

  function onProgramChanged() {
    saveSession();
    resetInterpreter();
    renderProgramEditor();
    renderBoard();
    showMsg("", "");
  }

  // ================================================================
  // Toolbox: select slot -> optional condition -> command places it
  // ================================================================
  function renderPendingRow() {
    var row = $("pendingRow");
    Array.prototype.forEach.call(document.querySelectorAll(".cond-btn"), function (b) {
      b.classList.toggle("selected", b.dataset.cond === pendingCondition);
    });
    if (!pendingCondition) {
      row.textContent = "No condition selected \u2014 next instruction placed will run on any tile.";
    } else {
      row.textContent = "Condition set: only runs while robot is on " + pendingCondition + ". Tap the swatch again to clear.";
    }
    // hide call buttons for functions with 0 slots this level
    ["f1", "f2", "f3", "f4", "f5"].forEach(function (cmd, i) {
      var fn = Engine.FUNCTIONS[i];
      var btn = document.querySelector('.tool-btn[data-cmd="' + cmd + '"]');
      if (!btn) return;
      var has = currentProgram()[fn] && currentProgram()[fn].length > 0;
      btn.style.display = has ? "" : "none";
    });
  }

  document.querySelectorAll(".cond-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var c = btn.dataset.cond;
      pendingCondition = pendingCondition === c ? null : c;
      renderPendingRow();
    });
  });

  function firstEmptySlot() {
    for (var i = 0; i < Engine.FUNCTIONS.length; i++) {
      var fn = Engine.FUNCTIONS[i];
      var slots = currentProgram()[fn];
      for (var j = 0; j < slots.length; j++) if (!slots[j]) return { fn: fn, idx: j };
    }
    return null;
  }

  document.querySelectorAll('.tool-btn[data-cmd]').forEach(function (btn) {
    btn.addEventListener("click", function () {
      var cmd = btn.dataset.cmd;
      var target = selectedSlot;
      if (!target || currentProgram()[target.fn][target.idx]) {
        // fall back to first empty slot if nothing valid selected
        target = firstEmptySlot();
      }
      if (!target) { flashFull(); return; }
      currentProgram()[target.fn][target.idx] = { cond: pendingCondition, cmd: cmd };
      pendingCondition = null;
      // auto-advance to next empty slot in the same row for fast chaining
      var slots = currentProgram()[target.fn];
      selectedSlot = null;
      for (var j = target.idx + 1; j < slots.length; j++) {
        if (!slots[j]) { selectedSlot = { fn: target.fn, idx: j }; break; }
      }
      renderPendingRow();
      onProgramChanged();
    });
  });

  function flashFull() {
    programEditor.style.boxShadow = "inset 0 0 0 2px var(--danger)";
    setTimeout(function () { programEditor.style.boxShadow = ""; }, 220);
  }

  // ================================================================
  // Stack-preview strip — flattened look-ahead, not a history log
  // ================================================================
  function renderTrace() {
    traceEl.innerHTML = "";
    if (!interp) return;
    var upcoming = interp.previewUpcoming(40);
    upcoming.slice().reverse().forEach(function (instr) {
      var d = document.createElement("div");
      d.className = "trace-item";
      var bg = "#3b3d4c";
      if (instr.cond === "purple") bg = "#7c5cff";
      else if (instr.cond === "teal") bg = "#22bfae";
      else if (instr.cond === "orange") bg = "#f5a623";
      d.style.background = bg;
      d.textContent = CMD_LABEL[instr.cmd];
      traceEl.appendChild(d);
    });
  }

  // ================================================================
  // Execution
  // ================================================================
  function showMsg(text, kind) {
    msgBar.textContent = text;
    msgBar.className = "msg-bar" + (text ? " show" : "") + (kind ? " " + kind : "");
  }

  function doStep() {
    if (!interp || interp.status !== "running") return interp ? interp.status : null;
    var status = interp.step();
    positionRobot(false);
    renderBoard(); // refresh star-collected visuals
    renderTrace();
    handleStatus(status);
    return status;
  }

  function handleStatus(status) {
    if (status === "running") return;
    setPlaying(false);
    if (status === "won") onLevelWon();
    else if (status === "dead") showMsg("You died!", "dead");
    else if (status === "empty") showMsg("Empty stack \u2014 F1 has no instructions", "info");
    else if (status === "timeout" || status === "overflow") showMsg("Infinite loop detected", "dead");
    else if (status === "halted") showMsg("Program finished \u2014 stars remaining: " + interp.starsRemaining, "info");
  }

  function onLevelWon() {
    showMsg("Correct!", "win");
    var n = session.currentLevel;
    saveSession();
    setTimeout(function () { loadLevel(n + 1); }, 1100);
  }

  function setPlaying(on) {
    playing = on;
    $("btnPlay").classList.toggle("active-state", playing);
    if (playHandle) { clearInterval(playHandle); playHandle = null; }
    if (playing) {
      playHandle = setInterval(function () {
        if (!interp || interp.status !== "running") { setPlaying(false); return; }
        doStep();
      }, BASE_INTERVAL / speed);
    }
  }

  $("btnPlay").addEventListener("click", function () {
    if (!interp) return;
    if (interp.status !== "running") resetInterpreter();
    setPlaying(!playing);
  });
  $("btnStep").addEventListener("click", function () {
    setPlaying(false);
    if (!interp || interp.status !== "running") resetInterpreter();
    doStep();
  });
  $("btnReset").addEventListener("click", function () {
    setPlaying(false); resetInterpreter(); renderBoard(); showMsg("", "");
  });
  $("btnClear").addEventListener("click", function () {
    setPlaying(false);
    session.programs[programKey(session.currentLevel)] = Engine.emptyProgram(level.slots);
    saveSession(); resetInterpreter(); renderProgramEditor(); renderBoard(); showMsg("", "");
  });
  $("btnSpeed").addEventListener("click", function () {
    speed = speed === 1 ? 2 : speed === 2 ? 4 : 1;
    $("btnSpeed").textContent = speed + "x";
    if (playing) setPlaying(true);
  });

  // ================================================================
  // Pull-to-refresh reroll (levels 5+ only)
  // ================================================================
  (function setupPullToRefresh() {
    var startY = null, dragging = false;
    var THRESHOLD = 70;

    boardWrap.addEventListener("touchstart", function (e) {
      if (session && session.currentLevel < POOL_START_LEVEL) return;
      if (boardWrap.scrollTop > 0) return;
      startY = e.touches[0].clientY;
      dragging = true;
    }, { passive: true });

    boardWrap.addEventListener("touchmove", function (e) {
      if (!dragging || startY === null) return;
      var dy = e.touches[0].clientY - startY;
      if (dy > 10) {
        pullHint.classList.toggle("show", dy > 30);
        pullHint.textContent = dy > THRESHOLD ? "\u2193 Release for a different layout" : "\u2193 Keep pulling\u2026";
      }
    }, { passive: true });

    function endDrag(e) {
      if (!dragging) return;
      dragging = false;
      pullHint.classList.remove("show");
      var dy = (e.changedTouches ? e.changedTouches[0].clientY : startY) - startY;
      startY = null;
      if (dy > THRESHOLD && session && session.currentLevel >= POOL_START_LEVEL) {
        rerollLevel();
      }
    }
    boardWrap.addEventListener("touchend", endDrag);
    boardWrap.addEventListener("touchcancel", endDrag);
  })();

  // ================================================================
  // PWA install prompt (kept from the original build)
  // ================================================================
  var deferredInstallPrompt = null;
  var installBanner = $("installBanner");

  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (!localStorage.getItem("cp_installDismissed")) installBanner.hidden = false;
  });
  function isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream; }
  function isStandalone() { return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone; }
  if (isIOS() && !isStandalone() && !localStorage.getItem("cp_installDismissed")) {
    $("installText").textContent = "Install: tap the Share icon, then \u201cAdd to Home Screen\u201d.";
    $("btnInstall").hidden = true;
    installBanner.hidden = false;
  }
  $("btnInstall").addEventListener("click", function () {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    deferredInstallPrompt.userChoice.finally(function () {
      deferredInstallPrompt = null; installBanner.hidden = true;
    });
  });
  $("btnInstallDismiss").addEventListener("click", function () {
    installBanner.hidden = true;
    localStorage.setItem("cp_installDismissed", "1");
  });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function () {});
    });
  }

  // ================================================================
  // Boot
  // ================================================================
  refreshStartScreen();
})();
