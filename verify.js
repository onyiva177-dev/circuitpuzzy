var Engine = require("./engine.js");
var Levels = require("./levels.js");

var fails = 0, total = 0;

function check(level, label) {
  total++;
  var interp = new Engine.Interpreter(level, level._solution);
  var status = interp.runAll(10000);
  if (status !== "won") {
    fails++;
    console.log("FAIL " + label + " status=" + status + " steps=" + interp.steps +
      " stars=" + interp.starsRemaining + "/" + interp.starsTotal +
      " size=" + level.width + "x" + level.height);
  } else {
    console.log("ok   " + label + " steps=" + interp.steps +
      " stars=" + interp.starsTotal + " size=" + level.width + "x" + level.height);
  }
}

Levels.LEVELS.forEach(function (lvl) {
  check(lvl, "Level " + lvl.id + " (" + lvl.name + ")");
});

for (var n = 5; n <= Levels.MAX_LEVEL; n++) {
  Levels.LEVEL_POOLS[n].forEach(function (variant, i) {
    check(variant, "Level " + n + " variant " + i + " (" + variant.name + ")");
  });
}

console.log("\n" + (total - fails) + "/" + total + " layouts solvable");
process.exit(fails ? 1 : 0);
