// Nonogram solver for make.fun's nonogram-solver-01-run-20261202 ($150, 50 places).
//
// One program answers a whole set of 10 nonogram instances in a single run:
// it reads /input/<id>/puzzle.txt for each instance and writes the solved grid
// to /output/<id>/solution.txt ('#' filled, '.' empty, one line per row).
//
// How it works (all original code, Node 22 built-ins only):
//   1. Exact line solving. Each row and column is solved on its own by a
//      forward/backward dynamic program over its block lengths, which marks
//      every cell that all consistent placements agree on and reports a
//      contradiction when no placement fits. Lines are re-solved to a
//      fixpoint, only re-solving lines a change touched.
//   2. Probing. Where line solving stalls, each unknown cell is tried both
//      ways on a copy; a value that contradicts is ruled out, and cells both
//      trials agree on are kept. This is the workhorse for the mid-size
//      puzzles, which line solving alone cannot finish.
//   3. Depth-first search. Where probing stalls, the search branches on the
//      first unknown cell of the line with the fewest unknown cells, trying
//      filled first, with probing at every node; a cheaper branch-line probe
//      (only the cells of the line about to be branched on) is used for the
//      largest puzzles, where probing every cell would cost too much.
//   4. Determinism. The search is budgeted by counted work (line solves),
//      never by the wall clock, and branches in a fixed order, so two runs
//      write the same bytes. A puzzle that is not solved within its work
//      budget is answered with its line-solved partial grid (unknown cells
//      written empty), which is a valid answer in the stated format.
//
// Usage (as the grader runs it): node main.ts
// Locally on the practice set:
//   MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// ---------------------------------------------------------------------------
// Puzzles

function parsePuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(' ').map(Number));
  return {
    width,
    height,
    rows: lines.slice(1, 1 + height).map(clue),
    cols: lines.slice(1 + height, 1 + height + width).map(clue),
  };
}

function gridText(p, grid) {
  const out = [];
  for (let y = 0; y < p.height; y++) {
    let row = '';
    for (let x = 0; x < p.width; x++) row += grid[y * p.width + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// Exact line solving

// Reusable scratch for one line solve. The forward table fwd[j][i] says whether
// the first j blocks fit in the first i cells; bwd[j][i] whether blocks j..k-1
// fit from cell i on. Both tables are rebuilt on every call, so the boundary
// entries (no block fits an empty stretch) are written explicitly rather than
// left over from a previous, longer line.
function makeScratch(maxL, maxK) {
  return {
    fwd: new Uint8Array((maxK + 1) * (maxL + 1)),
    bwd: new Uint8Array((maxK + 1) * (maxL + 2)),
    prefF: new Int32Array(maxL + 1),
    prefE: new Int32Array(maxL + 1),
    diff: new Int32Array(maxL + 1),
    canEmpty: new Uint8Array(maxL),
  };
}

// Solve one line exactly: write the cells every consistent placement agrees on
// into `out`. Returns false when no placement of the clue fits the line.
function solveLine(line, clue, out, sc) {
  const L = line.length;
  const k = clue.length;
  const W1 = L + 1;
  const W2 = L + 2;
  const fwd = sc.fwd;
  const bwd = sc.bwd;
  const prefF = sc.prefF;
  const prefE = sc.prefE;
  for (let i = 0; i < L; i++) {
    prefF[i + 1] = prefF[i] + (line[i] === FILLED ? 1 : 0);
    prefE[i + 1] = prefE[i] + (line[i] === EMPTY ? 1 : 0);
  }
  for (let i = 0; i <= L; i++) fwd[i] = prefF[i] === 0 ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const base = j * W1;
    const prev = (j - 1) * W1;
    fwd[base] = 0;
    for (let i = 1; i <= L; i++) {
      let ok = 0;
      if (line[i - 1] !== FILLED && fwd[base + i - 1]) ok = 1;
      else {
        const s = i - len;
        if (s >= 0 && prefE[i] - prefE[s] === 0) {
          if (j === 1) ok = fwd[s] ? 1 : 0;
          else if (s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1]) ok = 1;
        }
      }
      fwd[base + i] = ok;
    }
  }
  if (!fwd[k * W1 + L]) return false;
  const bBase = k * W2;
  for (let i = 0; i <= L; i++) bwd[bBase + i] = prefF[L] - prefF[i] === 0 ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    const base = j * W2;
    const next = (j + 1) * W2;
    bwd[base + L] = 0;
    bwd[base + L + 1] = 0;
    for (let i = L - 1; i >= 0; i--) {
      let ok = 0;
      if (line[i] !== FILLED && bwd[base + i + 1]) ok = 1;
      else {
        const e = i + len;
        if (e <= L && prefE[e] - prefE[i] === 0) {
          if (j === k - 1) ok = bwd[bBase + e] ? 1 : 0;
          else if (e < L && line[e] !== FILLED && bwd[next + e + 1]) ok = 1;
        }
      }
      bwd[base + i] = ok;
    }
  }
  const canEmpty = sc.canEmpty;
  for (let c = 0; c < L; c++) {
    let e = 0;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] && bwd[j * W2 + c + 1]) { e = 1; break; }
    }
    canEmpty[c] = e;
  }
  const diff = sc.diff;
  for (let i = 0; i <= L; i++) diff[i] = 0;
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    const fBase = j * W1;
    const bNext = (j + 1) * W2;
    for (let s = 0; s + len <= L; s++) {
      if (prefE[s + len] - prefE[s] !== 0) continue;
      let left;
      if (j === 0) left = fwd[s] ? 1 : 0;
      else left = s >= 1 && line[s - 1] !== FILLED && fwd[fBase + s - 1] ? 1 : 0;
      if (!left) continue;
      const e = s + len;
      let right;
      if (j === k - 1) right = bwd[bBase + e] ? 1 : 0;
      else right = e < L && line[e] !== FILLED && bwd[bNext + e + 1] ? 1 : 0;
      if (!right) continue;
      diff[s]++;
      diff[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += diff[c];
    const canF = run > 0;
    const canE = canEmpty[c] === 1;
    if (!canF && !canE) return false;
    if (line[c] === FILLED) {
      if (!canF) return false;
      out[c] = FILLED;
    } else if (line[c] === EMPTY) {
      if (!canE) return false;
      out[c] = EMPTY;
    } else {
      out[c] = canF && canE ? UNKNOWN : canF ? FILLED : EMPTY;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// Propagation and search state

function makeState(p) {
  const maxL = Math.max(p.width, p.height);
  let maxK = 0;
  for (const c of p.rows) maxK = Math.max(maxK, c.length);
  for (const c of p.cols) maxK = Math.max(maxK, c.length);
  return {
    sc: makeScratch(maxL, maxK),
    rowDirty: new Uint8Array(p.height),
    colDirty: new Uint8Array(p.width),
    rowBuf: new Int8Array(p.width),
    rowOut: new Int8Array(p.width),
    colBuf: new Int8Array(p.height),
    colOut: new Int8Array(p.height),
    work: 0,
  };
}

// Line solving to a fixpoint on `grid` (changed in place). Only the seeded row
// and column start dirty (both -1: every line starts dirty, for the first call
// on a fresh grid); a line a change touches is re-solved, the rest are skipped,
// so a search node costs only the lines its change touches. Counts line solves
// in state.work. Returns 'solved' | 'stuck' | 'contradiction'.
function propagate(p, grid, st, seedRow = -1, seedCol = -1) {
  const { width: W, height: H } = p;
  const rowDirty = st.rowDirty;
  const colDirty = st.colDirty;
  rowDirty.fill(0);
  colDirty.fill(0);
  if (seedRow < 0) {
    rowDirty.fill(1);
    colDirty.fill(1);
  } else {
    rowDirty[seedRow] = 1;
    colDirty[seedCol] = 1;
  }
  const rowBuf = st.rowBuf;
  const rowOut = st.rowOut;
  const colBuf = st.colBuf;
  const colOut = st.colOut;
  for (let more = true; more;) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unk = 0;
      for (let x = 0; x < W; x++) {
        const v = grid[y * W + x];
        rowBuf[x] = v;
        if (v === UNKNOWN) unk++;
      }
      if (!unk) continue;
      st.work++;
      if (!solveLine(rowBuf, p.rows[y], rowOut, st.sc)) return 'contradiction';
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x];
          colDirty[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unk = 0;
      for (let y = 0; y < H; y++) {
        const v = grid[y * W + x];
        colBuf[y] = v;
        if (v === UNKNOWN) unk++;
      }
      if (!unk) continue;
      st.work++;
      if (!solveLine(colBuf, p.cols[x], colOut, st.sc)) return 'contradiction';
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y];
          rowDirty[y] = 1;
          more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
  return 'solved';
}

// The first unknown cell of the line (row or column) with the fewest unknown
// cells: the branching point.
function branchCell(p, grid) {
  const { width: W, height: H } = p;
  let best = -1;
  let bestCount = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < W; x++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < H; y++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  return best;
}

// The line (row or column) with the fewest unknown cells (>0), with its cells.
function branchLine(p, grid) {
  const { width: W, height: H } = p;
  let best = null;
  let bestCount = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    const cells = [];
    for (let x = 0; x < W; x++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        cells.push(y * W + x);
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = { isRow: true, index: y, cells };
    }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    const cells = [];
    for (let y = 0; y < H; y++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        cells.push(y * W + x);
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = { isRow: false, index: x, cells };
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Probing

// Line solving, then each unknown cell tried both ways on a copy; a value that
// contradicts is ruled out, the cells both trials agree on are kept, until a
// full pass moves nothing. Stops when state.work passes workCap.
function probe(p, grid, st, workCap, seedRow = -1, seedCol = -1) {
  let r = propagate(p, grid, st, seedRow, seedCol);
  if (r !== 'stuck') return r;
  const { width: W } = p;
  for (let moved = true; moved;) {
    moved = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      if (st.work > workCap) return 'stuck';
      const y = (cell / W) | 0;
      const x = cell % W;
      const ga = grid.slice();
      ga[cell] = FILLED;
      const ra = propagate(p, ga, st, y, x);
      if (ra === 'solved') {
        grid.set(ga);
        return 'solved';
      }
      if (st.work > workCap) return 'stuck';
      const gb = grid.slice();
      gb[cell] = EMPTY;
      const rb = propagate(p, gb, st, y, x);
      if (rb === 'solved' && ra === 'contradiction') {
        grid.set(gb);
        return 'solved';
      }
      if (ra === 'contradiction' && rb === 'contradiction') return 'contradiction';
      let changed = false;
      if (ra === 'contradiction') {
        grid.set(gb);
        changed = true;
      } else if (rb === 'contradiction') {
        grid.set(ga);
        changed = true;
      } else {
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && ga[i] !== UNKNOWN && ga[i] === gb[i]) {
            grid[i] = ga[i];
            changed = true;
          }
        }
        if (changed) {
          r = propagate(p, grid, st);
          if (r !== 'stuck') return r;
        }
      }
      if (changed) moved = true;
    }
  }
  return 'stuck';
}

// Probe only the unknown cells of the branch line, both values each. Far
// cheaper than probing every cell, and aimed at the line the search is about
// to branch on, which is where a forced value matters most.
function probeBranchLine(p, grid, st, workCap, seedRow = -1, seedCol = -1) {
  let r = propagate(p, grid, st, seedRow, seedCol);
  if (r !== 'stuck') return r;
  const { width: W } = p;
  for (let round = 0; round < 8; round++) {
    const bl = branchLine(p, grid);
    if (!bl) return 'stuck';
    let changed = false;
    for (const cell of bl.cells) {
      if (grid[cell] !== UNKNOWN) continue;
      if (st.work > workCap) return 'stuck';
      const y = (cell / W) | 0;
      const x = cell % W;
      const ga = grid.slice();
      ga[cell] = FILLED;
      const ra = propagate(p, ga, st, y, x);
      if (ra === 'solved') {
        grid.set(ga);
        return 'solved';
      }
      if (st.work > workCap) return 'stuck';
      const gb = grid.slice();
      gb[cell] = EMPTY;
      const rb = propagate(p, gb, st, y, x);
      if (rb === 'solved' && ra === 'contradiction') {
        grid.set(gb);
        return 'solved';
      }
      if (ra === 'contradiction' && rb === 'contradiction') return 'contradiction';
      if (ra === 'contradiction') {
        grid.set(gb);
        changed = true;
        break;
      }
      if (rb === 'contradiction') {
        grid.set(ga);
        changed = true;
        break;
      }
      let agreed = false;
      for (let i = 0; i < grid.length; i++) {
        if (grid[i] === UNKNOWN && ga[i] !== UNKNOWN && ga[i] === gb[i]) {
          grid[i] = ga[i];
          agreed = true;
        }
      }
      if (agreed) {
        changed = true;
        break;
      }
    }
    if (!changed) return propagate(p, grid, st);
    r = propagate(p, grid, st);
    if (r !== 'stuck') return r;
  }
  return 'stuck';
}

// ---------------------------------------------------------------------------
// Search

// Depth-first search with full probing at every node. nodeCap bounds the nodes,
// workCap (an absolute count of line solves on the shared state) bounds the work.
// Starts from `start`, the grid line solving already settled.
function searchProbe(p, st, start, nodeCap, workCap) {
  let nodes = 0;
  let done = false;
  let sol = null;
  const visit = (grid, seedRow, seedCol) => {
    if (done || nodes >= nodeCap || st.work > workCap) return;
    nodes++;
    const r = probe(p, grid, st, workCap, seedRow, seedCol);
    if (r === 'contradiction') return;
    if (r === 'solved') {
      sol = grid.slice();
      done = true;
      return;
    }
    const cell = branchCell(p, grid);
    for (const v of [FILLED, EMPTY]) {
      const g = grid.slice();
      g[cell] = v;
      visit(g, (cell / p.width) | 0, cell % p.width);
      if (done || nodes >= nodeCap || st.work > workCap) return;
    }
  };
  visit(start.slice(), -1, -1);
  return sol;
}

// Depth-first search with branch-line probing at every node: the cheaper
// search for the largest puzzles. Starts from `start` like searchProbe.
function searchBranchProbe(p, st, start, nodeCap, workCap) {
  let nodes = 0;
  let done = false;
  let sol = null;
  const visit = (grid, seedRow, seedCol) => {
    if (done || nodes >= nodeCap || st.work > workCap) return;
    nodes++;
    const r = probeBranchLine(p, grid, st, workCap, seedRow, seedCol);
    if (r === 'contradiction') return;
    if (r === 'solved') {
      sol = grid.slice();
      done = true;
      return;
    }
    const cell = branchCell(p, grid);
    for (const v of [FILLED, EMPTY]) {
      const g = grid.slice();
      g[cell] = v;
      visit(g, (cell / p.width) | 0, cell % p.width);
      if (done || nodes >= nodeCap || st.work > workCap) return;
    }
  };
  visit(start.slice(), -1, -1);
  return sol;
}

// Solve one puzzle within a counted work budget. The budget scales with the
// puzzle's size: small puzzles need little, large ones get the most. Returns a
// grid of UNKNOWN/FILLED/EMPTY; callers write unknowns as empty.
function solvePuzzle(p) {
  const cells = p.width * p.height;
  const workCap = cells <= 900 ? 40000 : cells <= 2500 ? 180000 : 100000;
  const st = makeState(p);
  const grid = new Int8Array(cells);
  if (propagate(p, grid, st) === 'solved') return grid;
  if (cells <= 2500) {
    // Mid-size puzzles: full probing is affordable and is what cracks them.
    const solA = searchProbe(p, st, grid, 500, workCap);
    if (solA) return solA;
  }
  // Largest puzzles: full probing costs too much per node, so branch-line
  // probing (only the line about to be branched on) gets the whole budget.
  const solB = searchBranchProbe(p, st, grid, 2000, workCap);
  if (solB) return solB;
  return grid;
}

// ---------------------------------------------------------------------------
// Main: answer every instance of the set in one run.

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

for (const id of readdirSync(I).sort()) {
  const puzzle = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const grid = solvePuzzle(puzzle);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
}
