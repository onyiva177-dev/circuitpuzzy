# Circuit Puzzle

A faithful implementation of the confirmed RoboZZle-style mechanics from the
Circuit Puzzle spec: every program slot is an independent (condition,
command) pair, there are 5 functions (3 colour-locked + 2 uncoloured), the
goal is to collect **every** star on the board, and death is stepping onto
a void tile. No build step — plain HTML/CSS/JS, deployable to Vercel as-is.

## What's different from the very first ("Circuit Runner") build

This is a from-scratch rebuild after reverse-engineering the real game from
screenshots and the open-source engine it's based on. Corrected versus the
first attempt:

- **Instruction model.** Any instruction (not just calls) can carry an
  optional colour condition. There is no "repeat-limit badge" — that was
  invented in the first build and doesn't exist in the real engine.
- **5 functions, not 3.** F1/F2/F3 are tied to purple/teal/orange; F4
  ("0") and F5 ("1") have no colour and fire unconditionally. All
  functions with at least one slot are shown at once, each its own row —
  there's no tab-switching.
- **Collect every star, not "reach one tile".** Levels can have multiple
  stars; the level isn't solved until all of them are gone.
- **90 minutes exactly**, non-pausable once started. No attempt-count
  limit.
- **24 total levels**, well above the "20+" target: levels 1-4 are a fixed
  tutorial ramp; levels 5-24 each have a pool of 4 candidate layouts.
  **Pull down on the board (like refreshing a page)** on level 5+ to
  reroll a different, not-yet-tried layout for that same level — once
  every layout in the pool has been tried, it starts allowing repeats
  again rather than getting stuck.
- **Stack-preview strip** (left edge of the board, visible while running)
  is a live, flattened look-ahead of the next ~40 instructions about to
  execute across the whole active call stack — not a history log.

## Files

| File | Purpose |
|---|---|
| `index.html` | Page structure |
| `style.css` | Dark theme |
| `engine.js` | Pure game logic: grid, robot, condition/command interpreter (no DOM) |
| `levels.js` | Fixed levels 1-4 + generators/pools for levels 5-24 |
| `app.js` | UI: rendering, program editing, execution, timer, pull-to-refresh, PWA install |
| `verify.js` | Node script that solves all 84 generated layouts with their reference solutions — confirms every one is actually beatable. Dev tool only, not shipped to users. |
| `manifest.json` + `icons/` | PWA metadata |
| `sw.js` | Service worker (network-first navigation, with a safe fallback chain) |
| `vercel.json` | Static hosting config — deliberately does **not** set `cleanUrls`, since that setting broke the previous build's installed-app launch |

## How the instruction model works (for anyone editing levels.js)

Each slot is `{ cond: null|'purple'|'teal'|'orange', cmd }` where `cmd` is
one of `fwd`, `left`, `right`, `f1`, `f2`, `f3`, `f4`, `f5`. If `cond` is
set, the whole slot is skipped unless the robot is currently standing on a
tile of that colour. `F1` always runs first, unconditionally, regardless
of the tile it starts on.

## Editing in the app

Tap an empty slot to select it (highlighted ring), optionally tap a
colour swatch to attach a condition (tap again to clear it), then tap
Forward/Turn/Call to place it — selection auto-advances to the next empty
slot in that row so you can chain quickly. Tap a filled slot's small "×"
to remove it.

## Deploying to Vercel

```bash
git init && git add . && git commit -m "Circuit Puzzle"
git branch -M main
git remote add origin <your-repo-url>
git push -u origin main
```
Then import the repo at vercel.com/new with framework preset **Other** —
no build command needed. Or, with the CLI: `npx vercel --prod` from this
folder.

## Re-verifying level solvability after any edit

```bash
node verify.js
```
Replays every level's reference solution through the same engine the
browser uses and reports anything that doesn't collect all its stars.

## Known simplifications (see the original spec PDF, §10, for the full list)

- The toolbar's 3 colour swatches are implemented as **condition
  selectors** (the leading hypothesis in the spec) — not a Paint
  instruction. If the real site turns out to use Paint instead/as well,
  that's a toolbar change, not an engine change.
- F4/F5 are fully functional but only actually used by some higher-tier
  Corridor levels in the generated pool (as an unconditional relay) —
  most levels don't need them, matching how sparingly the real game
  seems to introduce them.
