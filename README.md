[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/hrtboxing1-gif/nonogram-solver-20261204/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/hrtboxing1-gif/nonogram-solver-20261204/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

# Nonogram Solver — make.fun bounty

A deterministic nonogram (paint-by-numbers) solver written in TypeScript, built for the [make.fun nonogram-solver bounty](https://make.fun/bounty/nonogram-solver-01-run-20261202) ($150, 50 paid places).

## How it works

- **Exact line solving**: each row/column is solved by forward/backward dynamic programming over clue placements, with capped placement counts (forced cells + per-cell fill/empty counts).
- **Constraint propagation** to a fixed point over the whole grid.
- **Probing**: cells whose one value contradicts (via propagation on a scratch copy) are fixed to the other value. Probing picks cells from the most-constrained lines first, with a per-round budget that escalates to a full round.
- **Depth-first search** with backtracking, branching on the most-constrained cell (majority value first), bounded by deterministic node budgets.
- **Fully deterministic**: fixed solving order, node budgets and probe-trial caps only — no randomness and no wall-clock reads, so two runs write identical bytes.

## Practice-set results (kit's published practice set, 10 puzzles)

| Puzzle | Size | Result |
|---|---|---|
| i001 | 22×17 | solved |
| i002 | 23×20 | solved |
| i003 | 30×24 | solved |
| i004 | 26×21 | solved |
| i005 | 44×43 | solved |
| i006 | 49×40 | solved |
| i007 | 61×66 | unsolved (partial) |
| i008 | 60×67 | unsolved (partial) |
| i009 | 65×69 | unsolved (partial) |
| i010 | 65×68 | unsolved (partial) |

6 of 10 solved and independently verified against the puzzle clues — 6,000 points on the practice set, 3× the house baseline (line-guess 1.0.0, 2,000). The four 60–70 puzzles are extremely loose (even the most-constrained line has 300k+ placements), so single-cell probing finds almost nothing there. Whole set runs in ~25 s, inside the 60 s wall budget.

## Run it

```sh
node main.ts
```

It reads puzzles from `$MAKEFUN_INPUT_DIR` (default `/input`, `<id>/puzzle.txt`) and writes `$MAKEFUN_OUTPUT_DIR/<id>/solution.txt` (`#` filled, `.` empty). Node 22+ (type stripping) or any Node that runs `.ts`. No dependencies, no network, no clock reads.
