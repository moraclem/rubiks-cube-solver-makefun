[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/moraclem/rubiks-cube-solver-makefun/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/moraclem/rubiks-cube-solver-makefun/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

# Two-Phase Sandwich Cube Solver

A Rubik's Cube solver for the [make.fun bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129): given ten scrambled cubes, it finds short solutions in the half-turn metric (U, U2 and U' each count as one move).

## How it works

`main.ts` (Node 22, no dependencies, no network) implements Kociemba's
two-phase algorithm from scratch:

- **Cubie model** — corners and edges with orientations, in Kociemba's
  facelet order (U, R, F, D, L, B).
- **Phase 1** reaches the subgroup G1 (oriented corners and edges, UD-slice
  edges in the slice), guided by pruning tables generated deterministically
  at runtime: separate twist, flip and slice tables, plus a combined
  twist+flip table (2,187 × 2,048 states) that gives a much tighter bound.
- **Phase 2** solves inside G1 with corner-permutation, UD-edge-permutation
  and slice-permutation pruning tables.
- **Search order** — total lengths are tried shortest-first, and within a
  total, phase-1 depths ascending, so shallow phase-1 states (which leave
  the largest phase-2 budget) are tried before deep ones.
- **Both directions** — every cube is solved forward and as its inverse
  cube, and the shorter answer wins; the two searches explore different
  trees, so the inverse often finds a shorter solution.
- **Deterministic** — the search is budgeted by node count only. The wall
  clock is never read, so two executions write byte-identical outputs.

## How to run

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

It reads `/input/<id>/cube.txt` (i001–i010) and writes
`/output/<id>/solution.txt` for each cube. One run answers all ten cubes
inside the 60-second wall budget.

## Local result

On the practice set (scored with the kit's scorer) this entry scores
**676,255** with all 10 cubes answered (passed = 1): move counts
16, 19, 18, 21, 19, 20, 20, 19, 20, 20.
