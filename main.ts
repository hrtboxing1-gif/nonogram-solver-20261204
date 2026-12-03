// Nonogram solver for make.fun "Build the best nonogram solver, 2 December 2026".
// Line solving by exact forward/backward DP over clue placements (with capped
// placement counts), constraint propagation to a fixed point, then depth-first
// search with backtracking. Fully deterministic: fixed solving order, node
// budgets and probe-trial caps only, no randomness, no wall-clock reads —
// the work is budgeted by counts, never by the clock, so two runs write
// identical bytes.
// Input: /input/<id>/puzzle.txt  ("<w> <h>", then h row clues, then w column clues)
// Output: /output/<id>/solution.txt  ('#' filled, '.' empty, one line per row)

const UNKNOWN = 0;
const EMPTY = 1;
const FILLED = 2;
const COUNT_CAP = 1e12;

export interface LineResult {
  forced: Int8Array; // 0 = undetermined, 1 = empty, 2 = filled
  fillC: Float64Array; // capped placements where each cell is filled
  emptyC: Float64Array; // capped placements where each cell is empty
  total: number; // capped total placements of the line
}

/**
 * Solve one line exactly. `cells` holds the line's current knowledge.
 * Returns null when no placement of the clue fits the known cells.
 * Otherwise returns, for every cell, whether it is forced in all placements
 * and how many placements fill / empty it (capped, for branch ordering).
 */
// ---- reusable scratch for solveLine (single-threaded, not reentrant) ----
let _SN = 0; // max line length seen
let _SB = 0; // max block count seen
let _prefE = new Int32Array(0);
let _f = new Uint8Array(0);
let _fc = new Float64Array(0);
let _g = new Uint8Array(0);
let _gc = new Float64Array(0);
function _ensureScratch(n: number, B: number): void {
  if (n <= _SN && B <= _SB) return;
  _SN = Math.max(_SN, n);
  _SB = Math.max(_SB, B);
  const SN = _SN + 1;
  const SN2 = _SN + 2;
  const SB = _SB + 1;
  _prefE = new Int32Array(_SN + 1);
  _f = new Uint8Array(SB * SN);
  _fc = new Float64Array(SB * SN);
  _g = new Uint8Array(SB * SN2);
  _gc = new Float64Array(SB * SN2);
}

export function solveLine(cells: Int8Array, clue: number[], withCounts = false): LineResult | null {
  const n = cells.length;
  const B = clue.length;
  const forced = new Int8Array(n);
  const fillC = new Float64Array(n);
  const emptyC = new Float64Array(n);
  if (B === 0) {
    for (let i = 0; i < n; i++) {
      if (cells[i] === FILLED) return null;
      forced[i] = EMPTY;
    }
    emptyC.fill(1);
    return { forced, fillC, emptyC, total: 1 };
  }
  _ensureScratch(n, B);
  const SN = n + 1;
  const SN2 = n + 2;
  const prefE = _prefE;
  const f = _f;
  const fc = _fc;
  const g = _g;
  const gc = _gc;
  prefE[0] = 0;
  for (let i = 0; i < n; i++) prefE[i + 1] = prefE[i]! + (cells[i] === EMPTY ? 1 : 0);
  const canPlace = (b: number, s: number): boolean => {
    const L = clue[b]!;
    if (s + L > n) return false;
    if (prefE[s + L]! - prefE[s]! > 0) return false;
    if (s > 0 && cells[s - 1] === FILLED) return false;
    if (s + L < n && cells[s + L] === FILLED) return false;
    return true;
  };
  // Forward DP: f[b*SN+i] = first b blocks fit in the first i cells.
  f[0] = 1;
  fc[0] = 1;
  for (let i = 1; i <= n; i++) {
    const ok = cells[i - 1] !== FILLED && f[i - 1] === 1;
    f[i] = ok ? 1 : 0;
    fc[i] = ok ? 1 : 0;
  }
  for (let b = 1; b <= B; b++) {
    const L = clue[b - 1]!;
    const base = b * SN;
    const prevBase = (b - 1) * SN;
    for (let i = 0; i <= n; i++) {
      let ok = 0;
      let cnt = 0;
      if (i > 0 && cells[i - 1] !== FILLED && f[base + i - 1] === 1) {
        ok = 1;
        cnt += fc[base + i - 1]!;
      }
      if (i >= L) {
        const s = i - L;
        const prevOk = s === 0 ? b - 1 === 0 : f[prevBase + s - 1] === 1;
        if (prevOk && canPlace(b - 1, s)) {
          ok = 1;
          cnt += s === 0 ? (b - 1 === 0 ? 1 : 0) : fc[prevBase + s - 1]!;
        }
      }
      f[base + i] = ok;
      fc[base + i] = Math.min(cnt, COUNT_CAP);
    }
  }
  if (f[B * SN + n] !== 1) return null;
  const total = fc[B * SN + n]!;
  // Backward DP: g[b*SN2+i] = blocks b..B-1 fit in cells [i, n).
  const gBaseB = B * SN2;
  g[gBaseB + n] = 1;
  gc[gBaseB + n] = 1;
  for (let i = n - 1; i >= 0; i--) {
    const ok = cells[i] !== FILLED && g[gBaseB + i + 1] === 1;
    g[gBaseB + i] = ok ? 1 : 0;
    gc[gBaseB + i] = ok ? 1 : 0;
  }
  for (let b = B - 1; b >= 0; b--) {
    const L = clue[b]!;
    const base = b * SN2;
    const nextBase = (b + 1) * SN2;
    for (let i = n; i >= 0; i--) {
      let ok = 0;
      let cnt = 0;
      if (i < n && cells[i] !== FILLED && g[base + i + 1] === 1) {
        ok = 1;
        cnt += gc[base + i + 1]!;
      }
      if (i + L <= n && canPlace(b, i)) {
        const ni = i + L + 1 > n ? n : i + L + 1;
        if (g[nextBase + ni] === 1) {
          ok = 1;
          cnt += gc[nextBase + ni]!;
        }
      }
      g[base + i] = ok;
      gc[base + i] = Math.min(cnt, COUNT_CAP);
    }
  }
  // Forced cells (boolean fast path, O(B*n)).
  const diff = new Int32Array(n + 1);
  for (let k = 0; k < B; k++) {
    const L = clue[k]!;
    const fBase = k * SN;
    const gBase = (k + 1) * SN2;
    for (let s = 0; s + L <= n; s++) {
      if (!canPlace(k, s)) continue;
      const pre = s === 0 ? k === 0 : f[fBase + s - 1] === 1;
      if (!pre) continue;
      const ni = s + L + 1 > n ? n : s + L + 1;
      if (g[gBase + ni] !== 1) continue;
      diff[s]!++;
      diff[s + L]!--;
    }
  }
  const possEmpty = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k <= B; k++) {
      if (f[k * SN + i] === 1 && g[k * SN2 + i + 1] === 1) {
        possEmpty[i] = 1;
        break;
      }
    }
  }
  let run = 0;
  for (let i = 0; i < n; i++) {
    run += diff[i]!;
    const pf = run > 0;
    const pe = possEmpty[i] === 1;
    if (!pf && !pe) return null; // cannot happen when f[B][n] holds
    if (!pf) forced[i] = EMPTY;
    else if (!pe) forced[i] = FILLED;
    else forced[i] = UNKNOWN;
  }
  if (!withCounts) return { forced, fillC, emptyC, total };
  for (let i = 0; i < n; i++) {
    let fc_i = 0;
    for (let k = 0; k < B; k++) {
      const L = clue[k]!;
      const sMin = Math.max(0, i - L + 1);
      const sMax = Math.min(i, n - L);
      for (let s = sMin; s <= sMax; s++) {
        if (!canPlace(k, s)) continue;
        const pre = s === 0 ? (k === 0 ? 1 : 0) : fc[k * SN + s - 1]!;
        if (pre === 0) continue;
        const ni = s + L + 1 > n ? n : s + L + 1;
        const post = gc[(k + 1) * SN2 + ni]!;
        if (post === 0) continue;
        fc_i = Math.min(fc_i + pre * post, COUNT_CAP);
      }
    }
    let ec_i = 0;
    for (let k = 0; k <= B; k++) {
      const pre = fc[k * SN + i]!;
      if (pre === 0) continue;
      const post = gc[k * SN2 + i + 1]!;
      if (post === 0) continue;
      ec_i = Math.min(ec_i + pre * post, COUNT_CAP);
    }
    fillC[i] = fc_i;
    emptyC[i] = ec_i;
  }
  return { forced, fillC, emptyC, total };
}

export interface Puzzle {
  width: number;
  height: number;
  rows: number[][];
  cols: number[][];
}

export function parsePuzzle(text: string): Puzzle {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0]!.trim().split(/\s+/).map(Number);
  const clue = (l: string): number[] =>
    l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number);
  return {
    width: width!,
    height: height!,
    rows: lines.slice(1, 1 + height!).map(clue),
    cols: lines.slice(1 + height!, 1 + height! + width!).map(clue),
  };
}

type PropResult = 'solved' | 'stuck' | 'contradiction';

class Solver {
  w: number;
  h: number;
  rows: number[][];
  cols: number[][];
  grid: Int8Array;
  nodes = 0;
  nodeBudget: number;
  trials = 0;
  trialCap: number;
  lineBuf: Int8Array;

  constructor(p: Puzzle, nodeBudget: number, trialCap = 20000) {
    this.w = p.width;
    this.h = p.height;
    this.rows = p.rows;
    this.cols = p.cols;
    this.grid = new Int8Array(this.w * this.h);
    this.nodeBudget = nodeBudget;
    this.trialCap = trialCap;
    this.lineBuf = new Int8Array(Math.max(this.w, this.h));
  }

  private lineCells(isRow: boolean, idx: number): Int8Array {
    const n = isRow ? this.w : this.h;
    const buf = this.lineBuf;
    if (isRow) {
      const base = idx * this.w;
      for (let i = 0; i < n; i++) buf[i] = this.grid[base + i]!;
    } else {
      for (let i = 0; i < n; i++) buf[i] = this.grid[i * this.w + idx]!;
    }
    return buf.subarray(0, n);
  }

  private applyLine(isRow: boolean, idx: number, forced: Int8Array): boolean {
    // Returns true when the grid changed. Caller enqueues the crossing lines.
    let changed = false;
    if (isRow) {
      const base = idx * this.w;
      for (let i = 0; i < this.w; i++) {
        const v = forced[i]!;
        if (v !== UNKNOWN && this.grid[base + i] === UNKNOWN) {
          this.grid[base + i] = v;
          changed = true;
        }
      }
    } else {
      for (let i = 0; i < this.h; i++) {
        const v = forced[i]!;
        if (v !== UNKNOWN && this.grid[i * this.w + idx] === UNKNOWN) {
          this.grid[i * this.w + idx] = v;
          changed = true;
        }
      }
    }
    return changed;
  }

  /** Propagate from the seeded lines to a fixed point. Marks lines whose
   *  cells changed into changedLines when given (for probing dirtiness). */
  propagate(seeds: number[], changedLines?: Uint8Array): PropResult {
    const total = this.h + this.w;
    const inQueue = new Uint8Array(total);
    const queue: number[] = [];
    const push = (id: number): void => {
      if (inQueue[id] !== 1) {
        inQueue[id] = 1;
        queue.push(id);
      }
    };
    for (const s of seeds) push(s);
    let head = 0;
    while (head < queue.length) {
      const id = queue[head++]!;
      inQueue[id] = 0;
      const isRow = id < this.h;
      const idx = isRow ? id : id - this.h;
      const clue = isRow ? this.rows[idx]! : this.cols[idx]!;
      const cells = this.lineCells(isRow, idx);
      const res = solveLine(cells, clue);
      if (res === null) return 'contradiction';
      // Find which cells changed, then enqueue the crossing lines.
      const changedCells: number[] = [];
      if (isRow) {
        const base = idx * this.w;
        for (let i = 0; i < this.w; i++) {
          const v = res.forced[i]!;
          if (v !== UNKNOWN && this.grid[base + i] === UNKNOWN) changedCells.push(i);
        }
      } else {
        for (let i = 0; i < this.h; i++) {
          const v = res.forced[i]!;
          if (v !== UNKNOWN && this.grid[i * this.w + idx] === UNKNOWN) changedCells.push(i);
        }
      }
      if (changedCells.length === 0) continue;
      this.applyLine(isRow, idx, res.forced);
      if (changedLines) changedLines[id] = 1;
      for (const c of changedCells) push(isRow ? this.h + c : c);
    }
    for (let i = 0; i < this.grid.length; i++) {
      if (this.grid[i] === UNKNOWN) return 'stuck';
    }
    return 'solved';
  }

  private pickCell(): { cell: number; row: number; col: number; tryFilledFirst: boolean } {
    // Most-constrained unknown cell: maximise known cells in its row + column.
    // Tie-break by lowest index, so the choice is deterministic.
    let best = -1;
    let bestScore = -1;
    let bestRow = 0;
    let bestCol = 0;
    const rowKnown = new Int32Array(this.h);
    const colKnown = new Int32Array(this.w);
    for (let y = 0; y < this.h; y++) {
      let k = 0;
      const base = y * this.w;
      for (let x = 0; x < this.w; x++) if (this.grid[base + x] !== UNKNOWN) k++;
      rowKnown[y] = k;
    }
    for (let x = 0; x < this.w; x++) {
      let k = 0;
      for (let y = 0; y < this.h; y++) if (this.grid[y * this.w + x] !== UNKNOWN) k++;
      colKnown[x] = k;
    }
    for (let y = 0; y < this.h; y++) {
      const base = y * this.w;
      for (let x = 0; x < this.w; x++) {
        if (this.grid[base + x] !== UNKNOWN) continue;
        const score = rowKnown[y]! + colKnown[x]!;
        if (score > bestScore) {
          bestScore = score;
          best = base + x;
          bestRow = y;
          bestCol = x;
        }
      }
    }
    // Try the majority value first, from the row's placement counts.
    const cells = this.lineCells(true, bestRow);
    const res = solveLine(cells, this.rows[bestRow]!, true);
    let tryFilledFirst = true;
    if (res !== null) {
      tryFilledFirst = res.fillC[bestCol]! >= res.emptyC[bestCol]!;
    }
    return { cell: best, row: bestRow, col: bestCol, tryFilledFirst };
  }

  dfs(seeds: number[]): 'solved' | 'failed' | 'unknown' {
    this.nodes++;
    if (this.nodes > this.nodeBudget) return 'unknown';
    const r = this.propagate(seeds);
    if (r === 'solved') return 'solved';
    if (r === 'contradiction') return 'failed';
    const pick = this.pickCell();
    const snapshot = this.grid.slice();
    const order = pick.tryFilledFirst ? [FILLED, EMPTY] : [EMPTY, FILLED];
    let anyUnknown = false;
    for (const v of order) {
      this.grid.set(snapshot);
      this.grid[pick.cell] = v;
      const sub = this.dfs([pick.row, this.h + pick.col]);
      if (sub === 'solved') return 'solved';
      if (sub === 'unknown') anyUnknown = true;
    }
    this.grid.set(snapshot);
    return anyUnknown ? 'unknown' : 'failed';
  }

  solve(): boolean {
    const all: number[] = [];
    for (let i = 0; i < this.h + this.w; i++) all.push(i);
    let r = this.propagate(all);
    if (r === 'solved') return true;
    if (r === 'contradiction') return false;
    // Probing rounds: fix cells whose one value contradicts, until no more
    // are found. Each round only re-probes cells in lines that changed, and
    // probes at most a budget of cells from the most-constrained lines.
    const dirty = new Uint8Array(this.h + this.w).fill(1);
    let probeBudget = 400;
    for (let round = 0; round < 40; round++) {
      const { fixed, nextDirty } = this.probeRound(dirty, probeBudget);
      if (fixed === 0) {
        if (probeBudget < Infinity) {
          probeBudget = Infinity; // one full round before giving up probing
          continue;
        }
        break;
      }
      probeBudget = 400;
      const changed = new Uint8Array(this.h + this.w);
      r = this.propagate(all, changed);
      if (r === 'solved') return true;
      if (r === 'contradiction') return false;
      for (let i = 0; i < changed.length; i++) {
        if (changed[i] === 1) nextDirty[i] = 1;
      }
      dirty.set(nextDirty);
      let anyDirty = false;
      for (let i = 0; i < dirty.length; i++) {
        if (dirty[i] === 1) {
          anyDirty = true;
          break;
        }
      }
      if (!anyDirty) break;
    }
    return this.dfs(all) === 'solved';
  }

  /**
   * One probing round: pick unknown cells from the most-constrained lines
   * (fewest placements), up to maxCells, and probe each (try FILLED, then
   * EMPTY, each with propagation on a scratch copy; a contradiction proves
   * the cell the other value). Returns cells fixed and the lines to probe
   * next round (the fixed cells' own lines).
   */
  probeRound(dirty: Uint8Array, maxCells: number): { fixed: number; nextDirty: Uint8Array } {
    let fixed = 0;
    const w = this.w;
    const h = this.h;
    const nextDirty = new Uint8Array(h + w);
    // Rank lines by placement total (cheap: one boolean line-solve each).
    const lineTotal: { id: number; total: number }[] = [];
    for (let y = 0; y < h; y++) {
      const res = solveLine(this.lineCells(true, y), this.rows[y]!);
      if (res) lineTotal.push({ id: y, total: res.total });
    }
    for (let x = 0; x < w; x++) {
      const res = solveLine(this.lineCells(false, x), this.cols[x]!);
      if (res) lineTotal.push({ id: h + x, total: res.total });
    }
    lineTotal.sort((a, b) => a.total - b.total);
    // Collect candidate cells from the most-constrained dirty lines first.
    const picked = new Uint8Array(this.grid.length);
    let pickedCount = 0;
    for (const { id } of lineTotal) {
      if (pickedCount >= maxCells) break;
      if (dirty[id] !== 1) continue;
      const isRow = id < h;
      const idx = isRow ? id : id - h;
      const n = isRow ? w : h;
      for (let i = 0; i < n && pickedCount < maxCells; i++) {
        const cell = isRow ? idx * w + i : i * w + idx;
        if (this.grid[cell] !== UNKNOWN || picked[cell] === 1) continue;
        picked[cell] = 1;
        pickedCount++;
      }
    }
    const p: Puzzle = { width: w, height: h, rows: this.rows, cols: this.cols };
    const trial = new Solver(p, 0);
    for (let cell = 0; cell < this.grid.length; cell++) {
      if (picked[cell] !== 1 || this.grid[cell] !== UNKNOWN) continue;
      if (this.trials >= this.trialCap) break;
      const y = Math.floor(cell / w);
      const x = cell % w;
      trial.grid.set(this.grid);
      trial.grid[cell] = FILLED;
      this.trials++;
      if (trial.propagate([y, h + x]) === 'contradiction') {
        this.grid[cell] = EMPTY;
        fixed++;
        nextDirty[y] = 1;
        nextDirty[h + x] = 1;
        continue;
      }
      if (this.trials >= this.trialCap) break;
      trial.grid.set(this.grid);
      trial.grid[cell] = EMPTY;
      this.trials++;
      if (trial.propagate([y, h + x]) === 'contradiction') {
        this.grid[cell] = FILLED;
        fixed++;
        nextDirty[y] = 1;
        nextDirty[h + x] = 1;
      }
    }
    return { fixed, nextDirty };
  }
}

function nodeBudgetFor(maxSide: number): number {
  if (maxSide <= 30) return 20000;
  if (maxSide <= 50) return 5000;
  // Large loose puzzles do not collapse under probing; keep a cheap attempt
  // only, so the 60 s wall budget stays safe on a slow machine.
  return 500;
}

function trialCapFor(maxSide: number): number {
  if (maxSide <= 30) return 2000;
  if (maxSide <= 50) return 30000;
  return 2000;
}

function gridText(p: Puzzle, grid: Int8Array): string {
  const lines: string[] = [];
  for (let y = 0; y < p.height; y++) {
    let row = '';
    const base = y * p.width;
    for (let x = 0; x < p.width; x++) {
      row += grid[base + x] === FILLED ? '#' : '.';
    }
    lines.push(row);
  }
  return lines.join('\n') + '\n';
}

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const ids = readdirSync(I).sort();
// Smallest first: bank the easy points, leave the most time for the big grids.
const jobs = ids.map((id) => {
  const p = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  return { id, p, side: Math.max(p.width, p.height) };
});
jobs.sort((a, b) => a.side - b.side || (a.id < b.id ? -1 : 1));

for (const { id, p } of jobs) {
  mkdirSync(join(O, id), { recursive: true });
  const solver = new Solver(
    p,
    nodeBudgetFor(Math.max(p.width, p.height)),
    trialCapFor(Math.max(p.width, p.height)),
  );
  if (process.env.MAKEFUN_DEBUG) {
    const dbg = new Solver(p, 0);
    const all: number[] = [];
    for (let i = 0; i < p.height + p.width; i++) all.push(i);
    const r = dbg.propagate(all);
    let unk = 0;
    for (let i = 0; i < dbg.grid.length; i++) if (dbg.grid[i] === UNKNOWN) unk++;
    console.error(`DEBUG ${id}: propagate=${r} unknown=${unk}/${p.width * p.height}`);
    // Placement-count stats per line at the root (total = fillC[0]+emptyC[0]).
    const totals: { line: string; total: number }[] = [];
    for (let y = 0; y < p.height; y++) {
      const cells = dbg.lineCells(true, y);
      const res = solveLine(cells, p.rows[y]!, true);
      if (res) totals.push({ line: `r${y}`, total: res.fillC[0]! + res.emptyC[0]! });
    }
    for (let x = 0; x < p.width; x++) {
      const cells = dbg.lineCells(false, x);
      const res = solveLine(cells, p.cols[x]!, true);
      if (res) totals.push({ line: `c${x}`, total: res.fillC[0]! + res.emptyC[0]! });
    }
    totals.sort((a, b) => a.total - b.total);
    const mid = totals[Math.floor(totals.length / 2)]!;
    console.error(`DEBUG ${id}: lines=${totals.length} minPlacements=${totals[0]!.total} (${totals[0]!.line}) median=${mid.total} max=${totals[totals.length - 1]!.total}`);
    // Probing rounds at the root: how many cells does probing fix?
    if (process.env.MAKEFUN_DEBUG_PROBE) {
      const dirty = new Uint8Array(p.height + p.width).fill(1);
      for (let round = 1; round <= 15; round++) {
        const { fixed, nextDirty } = dbg.probeRound(dirty, 400);
        const all: number[] = [];
        for (let i = 0; i < p.height + p.width; i++) all.push(i);
        const changed = new Uint8Array(p.height + p.width);
        const r = dbg.propagate(all, changed);
        for (let i = 0; i < changed.length; i++) {
          if (changed[i] === 1) nextDirty[i] = 1;
        }
        dirty.set(nextDirty);
        let unk = 0;
        for (let i = 0; i < dbg.grid.length; i++) if (dbg.grid[i] === UNKNOWN) unk++;
        console.error(`DEBUG ${id}: probe round ${round} fixed=${fixed} propagate=${r} unknown=${unk}`);
        if (fixed === 0) break;
      }
    }
  }
  const solved = solver.solve();
  console.error(`${id}: ${p.width}x${p.height} ${solved ? 'SOLVED' : 'unsolved'} nodes=${solver.nodes} trials=${solver.trials}`);
  writeFileSync(join(O, id, 'solution.txt'), gridText(p, solver.grid));
}
