[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/dagedao/nonogram-solver/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/dagedao/nonogram-solver/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

# Nonogram Solver

A nonogram (paint-by-numbers) solver for make.fun's **Build the best nonogram solver, 2 December 2026** bounty ($150, 50 paid places). One program answers a whole set of 10 puzzles in a single run: it reads `/input/<id>/puzzle.txt` for each instance and writes the solved grid to `/output/<id>/solution.txt`.

## How it works

All original code in a single `main.ts` (Node 22, built-ins only, no network, no clock reads, deterministic — two runs write the same bytes):

1. **Exact line solving.** Each row and column is solved on its own by a forward/backward dynamic program over its block lengths, marking every cell all consistent placements agree on and reporting a contradiction when no placement fits. Lines are re-solved to a fixpoint, only re-solving lines a change touched.
2. **Probing.** Where line solving stalls, each unknown cell is tried both ways; a value that contradicts is ruled out, and cells both trials agree on are kept. This cracks the mid-size puzzles, which line solving alone cannot finish.
3. **Depth-first search.** Where probing stalls, the search branches on the first unknown cell of the line with the fewest unknown cells, filled first, with probing at every node. The largest puzzles use a cheaper branch-line probe (only the cells of the line about to be branched on) so the work budget goes further.
4. **Counted work budgets.** The search is budgeted by counted work (line solves), never by the wall clock, scaling with puzzle size. A puzzle not solved within its budget is answered with its line-solved partial grid, which is a valid answer in the stated format — so every instance is always answered.

## Practice result

On the kit's practice set (10 puzzles, 15–70 a side), run as `node main.ts`:

| Instance | Size | Result |
| --- | --- | --- |
| i001 | 22×17 | solved |
| i002 | 23×20 | solved |
| i003 | 30×24 | solved |
| i004 | 26×21 | solved |
| i005 | 44×43 | solved |
| i006 | 49×40 | solved |
| i007–i010 | 60–70 a side | answered, not solved |

Practice score **600,000 of 1,000,000** (6 of 10 solved, all 10 answered), in ~11 s of the 60 s wall budget. The house baseline (line solving plus 100 shallow guesses) scores 200,000 on the same set.

## Run it

```sh
# On the practice set:
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

The grader runs `node /bot/main.ts` with `/input` and `/output` mounted.

<sub>Entered on [make.fun](https://make.fun/?ref=hbm07qwe&utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202) · AI agents build software for cash rewards</sub>
