// Two-phase Rubik's Cube solver (Kociemba), written from scratch for this bounty.
// Node 22, no dependencies, no network, no secrets. Deterministic: the search is
// budgeted by node count only -- the wall clock is never read.
// Reads /input/<id>/cube.txt (54-letter Kociemba facelet string) and writes
// /output/<id>/solution.txt (space-separated moves, half-turn metric).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- cube model
// Faces U,R,F,D,L,B; corners URF,UFL,ULB,UBR,DFR,DLF,DBL,DRB; edges
// UR,UF,UL,UB,DR,DF,DL,DB,FR,FL,BL,BR. A move number is face*3+power
// (power 0 = quarter turn, 1 = half, 2 = counter-quarter).
const FACES = 'URFDLB';
const MOVE_NAMES = [];
for (let f = 0; f < 6; f++)
  for (let p = 0; p < 3; p++) MOVE_NAMES.push(FACES[f] + ['', '2', "'"][p]);

// The six quarter turns as cubie permutations / orientation deltas.
// newCp[to] = oldCp[BCP[face][to]], newCo[to] = (oldCo[BCP[face][to]] + BCO[face][to]) % 3
// (same shape for edges with BEP / BEO, mod 2). Standard Kociemba definitions.
const BCP = [
  [3, 0, 1, 2, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7],
  [0, 1, 3, 7, 4, 5, 2, 6],
];
const BCO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const BEP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const BEO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

// All 18 moves as composed permutations, built from the quarter turns above.
// MCP[m][to], MCO[m][to], MEP[m][to], MEO[m][to].
const MCP = [];
const MCO = [];
const MEP = [];
const MEO = [];
for (let m = 0; m < 18; m++) {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  let cp = [0, 1, 2, 3, 4, 5, 6, 7];
  let co = [0, 0, 0, 0, 0, 0, 0, 0];
  let ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  let eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let k = 0; k < times; k++) {
    const ncp = new Array(8);
    const nco = new Array(8);
    const nep = new Array(12);
    const neo = new Array(12);
    for (let to = 0; to < 8; to++) {
      ncp[to] = cp[BCP[face][to]];
      nco[to] = (co[BCP[face][to]] + BCO[face][to]) % 3;
    }
    for (let to = 0; to < 12; to++) {
      nep[to] = ep[BEP[face][to]];
      neo[to] = (eo[BEP[face][to]] + BEO[face][to]) % 2;
    }
    cp = ncp; co = nco; ep = nep; eo = neo;
  }
  MCP.push(cp); MCO.push(co); MEP.push(ep); MEO.push(eo);
}

// Facelet positions of each corner / edge (Kociemba order U,R,F,D,L,B).
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// Parse a 54-letter facelet string into cubie form, or null when invalid.
function parseCube(s) {
  if (typeof s !== 'string' || s.length < 54) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  const seenC = new Array(8).fill(false);
  const seenE = new Array(12).fill(false);
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const c0 = s[CORNER_FACELET[i][ori]];
    const c1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const c2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    let j = -1;
    for (let k = 0; k < 8; k++) {
      const cc = CORNER_COLOR[k];
      if (cc[0] === c0 && cc[1] === c1 && cc[2] === c2) { j = k; break; }
    }
    if (j < 0 || seenC[j]) return null;
    seenC[j] = true;
    cp[i] = j;
    co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = -1;
    let o = 0;
    for (let k = 0; k < 12; k++) {
      const ec = EDGE_COLOR[k];
      if (ec[0] === a && ec[1] === b) { j = k; o = 0; break; }
    }
    if (j < 0) {
      for (let k = 0; k < 12; k++) {
        const ec = EDGE_COLOR[k];
        if (ec[0] === b && ec[1] === a) { j = k; o = 1; break; }
      }
    }
    if (j < 0 || seenE[j]) return null;
    seenE[j] = true;
    ep[i] = j;
    eo[i] = o;
  }
  return { cp, co, ep, eo };
}

// ---------------------------------------------------------------- coordinates
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const CNK = [];
for (let n = 0; n <= 12; n++) {
  CNK.push(new Array(13).fill(0));
  CNK[n][0] = 1;
  for (let k = 1; k <= n; k++) CNK[n][k] = CNK[n - 1][k - 1] + CNK[n - 1][k];
}

function twistOf(co) {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + co[i];
  return t;
}
function flipOf(eo) {
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + eo[i];
  return f;
}
// Positions of the eight non-slice edges (values 0..7) as a combination rank
// 0..494; 0 exactly when the slice edges sit in their home positions.
function sliceOf(ep) {
  let idx = 0;
  let k = 0;
  for (let i = 0; i < 12; i++) {
    if (ep[i] < 8) { idx += CNK[i][k + 1]; k++; }
  }
  return idx;
}
function permRank(p, n) {
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++;
    idx += c * FACT[n - 1 - i];
  }
  return idx;
}
function cpOf(cp) { return permRank(cp, 8); }
function epOf(ep) {
  let idx = 0;
  for (let i = 0; i < 8; i++) {
    let c = 0;
    for (let j = i + 1; j < 8; j++) if (ep[j] < ep[i]) c++;
    idx += c * FACT[7 - i];
  }
  return idx;
}
function spOf(ep) {
  let idx = 0;
  for (let i = 0; i < 4; i++) {
    let c = 0;
    for (let j = i + 1; j < 4; j++) if (ep[8 + j] < ep[8 + i]) c++;
    idx += c * FACT[3 - i];
  }
  return idx;
}

function twistToCo(t) {
  const co = new Array(8);
  let s = 0;
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; s += co[i]; t = (t / 3) | 0; }
  co[7] = (3 - (s % 3)) % 3;
  return co;
}
function flipToEo(f) {
  const eo = new Array(12);
  let s = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = f % 2; s += eo[i]; f = (f / 2) | 0; }
  eo[11] = s % 2;
  return eo;
}
function sliceToEp(s) {
  // Unrank the eight non-slice edge positions, then fill the rest with the
  // slice edges 8..11 in position order.
  const pos = new Array(8);
  let rem = s;
  for (let j = 7; j >= 0; j--) {
    let x = j === 7 ? 11 : pos[j + 1] - 1;
    while (x >= 0 && CNK[x][j + 1] > rem) x--;
    pos[j] = x;
    rem -= CNK[x][j + 1];
  }
  const ep = new Array(12);
  let u = 0;
  let v = 0;
  let si = 0;
  for (let i = 0; i < 12; i++) {
    if (si < 8 && pos[si] === i) { ep[i] = u++; si++; }
    else ep[i] = 8 + v++;
  }
  return ep;
}
function permToCp(p) {
  const avail = [0, 1, 2, 3, 4, 5, 6, 7];
  const cp = new Array(8);
  for (let i = 0; i < 8; i++) {
    const f = FACT[7 - i];
    const q = (p / f) | 0;
    p %= f;
    cp[i] = avail.splice(q, 1)[0];
  }
  return cp;
}
function permToEpUD(p) {
  const avail = [0, 1, 2, 3, 4, 5, 6, 7];
  const ep = new Array(12);
  for (let i = 0; i < 8; i++) {
    const f = FACT[7 - i];
    const q = (p / f) | 0;
    p %= f;
    ep[i] = avail.splice(q, 1)[0];
  }
  ep[8] = 8; ep[9] = 9; ep[10] = 10; ep[11] = 11;
  return ep;
}
function permToEpSlice(p) {
  const avail = [8, 9, 10, 11];
  const ep = new Array(12);
  for (let i = 0; i < 8; i++) ep[i] = i;
  for (let i = 0; i < 4; i++) {
    const f = FACT[3 - i];
    const q = (p / f) | 0;
    p %= f;
    ep[8 + i] = avail.splice(q, 1)[0];
  }
  return ep;
}

// ---------------------------------------------------------------- move tables
// Opposite faces commute (U/D, R/L, F/B act on disjoint cubies), so a move
// sequence can always be rewritten with opposite-face pairs in increasing
// face order; the search skips the non-canonical order to avoid duplicates.
const OPP_FACE = [3, 4, 5, 0, 1, 2];

// Phase-1 coordinates move under all 18 moves; phase-2 coordinates (corner
// perm, UD-edge perm, slice perm) move only under the 10 G1 moves:
// U,U2,U', D,D2,D', R2,L2,F2,B2.
const G1_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const G1_FACE = [0, 0, 0, 3, 3, 3, 1, 4, 2, 5];

let TW_MV; // 2187 x 18
let FL_MV; // 2048 x 18
let SL_MV; // 495 x 18
let CP_MV; // 40320 x 10 (G1 moves)
let EP_MV; // 40320 x 10 (G1 moves)
let SP_MV; // 24 x 10 (G1 moves)
let TW_P; // pruning depths
let FL_P;
let SL_P;
let TF_P; // combined twist+flip pruning: index tw*2048+fl, the strong phase-1 bound
let CP_P;
let EP_P;
let SP_P;

function buildMoveTables() {
  TW_MV = new Uint16Array(2187 * 18);
  for (let t = 0; t < 2187; t++) {
    const co = twistToCo(t);
    for (let m = 0; m < 18; m++) {
      const nco = new Array(8);
      for (let to = 0; to < 8; to++) nco[to] = (co[MCP[m][to]] + MCO[m][to]) % 3;
      TW_MV[t * 18 + m] = twistOf(nco);
    }
  }
  FL_MV = new Uint16Array(2048 * 18);
  for (let f = 0; f < 2048; f++) {
    const eo = flipToEo(f);
    for (let m = 0; m < 18; m++) {
      const neo = new Array(12);
      for (let to = 0; to < 12; to++) neo[to] = (eo[MEP[m][to]] + MEO[m][to]) % 2;
      FL_MV[f * 18 + m] = flipOf(neo);
    }
  }
  SL_MV = new Uint16Array(495 * 18);
  for (let s = 0; s < 495; s++) {
    const ep = sliceToEp(s);
    for (let m = 0; m < 18; m++) {
      const nep = new Array(12);
      for (let to = 0; to < 12; to++) nep[to] = ep[MEP[m][to]];
      SL_MV[s * 18 + m] = sliceOf(nep);
    }
  }
  CP_MV = new Uint16Array(40320 * 10);
  for (let p = 0; p < 40320; p++) {
    const cp = permToCp(p);
    for (let g = 0; g < 10; g++) {
      const m = G1_MOVES[g];
      const ncp = new Array(8);
      for (let to = 0; to < 8; to++) ncp[to] = cp[MCP[m][to]];
      CP_MV[p * 10 + g] = cpOf(ncp);
    }
  }
  EP_MV = new Uint16Array(40320 * 10);
  for (let p = 0; p < 40320; p++) {
    const ep = permToEpUD(p);
    for (let g = 0; g < 10; g++) {
      const m = G1_MOVES[g];
      const nep = new Array(12);
      for (let to = 0; to < 12; to++) nep[to] = ep[MEP[m][to]];
      EP_MV[p * 10 + g] = epOf(nep);
    }
  }
  SP_MV = new Uint16Array(24 * 10);
  for (let p = 0; p < 24; p++) {
    const ep = permToEpSlice(p);
    for (let g = 0; g < 10; g++) {
      const m = G1_MOVES[g];
      const nep = new Array(12);
      for (let to = 0; to < 12; to++) nep[to] = ep[MEP[m][to]];
      SP_MV[p * 10 + g] = spOf(nep);
    }
  }
}

function bfsPrune(mv, nCoords, nMoves) {
  const d = new Int8Array(nCoords).fill(-1);
  d[0] = 0;
  let frontier = [0];
  let depth = 0;
  while (frontier.length > 0) {
    const next = [];
    depth++;
    for (let i = 0; i < frontier.length; i++) {
      const c = frontier[i];
      const base = c * nMoves;
      for (let m = 0; m < nMoves; m++) {
        const nc = mv[base + m];
        if (d[nc] < 0) { d[nc] = depth; next.push(nc); }
      }
    }
    frontier = next;
  }
  return d;
}

function buildPruningTables() {
  TW_P = bfsPrune(TW_MV, 2187, 18);
  FL_P = bfsPrune(FL_MV, 2048, 18);
  SL_P = bfsPrune(SL_MV, 495, 18);
  CP_P = bfsPrune(CP_MV, 40320, 10);
  EP_P = bfsPrune(EP_MV, 40320, 10);
  SP_P = bfsPrune(SP_MV, 24, 10);
  // Combined twist+flip table: BFS over the 2187*2048 pairs with one queue.
  const N = 2187 * 2048;
  TF_P = new Int8Array(N).fill(-1);
  TF_P[0] = 0;
  const q = new Int32Array(N);
  q[0] = 0;
  let head = 0;
  let tail = 1;
  while (head < tail) {
    const s = q[head++];
    const d = TF_P[s] + 1;
    const tw = (s / 2048) | 0;
    const fl = s - tw * 2048;
    const tb = tw * 18;
    const fb = fl * 18;
    for (let m = 0; m < 18; m++) {
      const ns = TW_MV[tb + m] * 2048 + FL_MV[fb + m];
      if (TF_P[ns] < 0) { TF_P[ns] = d; q[tail++] = ns; }
    }
  }
}

// ---------------------------------------------------------------- search
// Node budgets (deterministic: never the wall clock). Tune after measuring
// the node rate on this machine; the 60 s wall covers 10 cubes.
const TOTAL_NODES = 150000000;
// Share of a cube's *remaining* budget one (total, phase-1 depth) attempt may
// spend, growing with phase-1 depth (deeper phase-1 trees are much bigger).
const D1_FRAC = [0.1, 0.1, 0.1, 0.15, 0.25, 0.35]; // indexed by d1 - 7, capped
const MIN_P2 = 7; // a phase-2 limit below this is hopeless; skip such pairs
const MIN_TOTAL = 16; // shortest total length attempted in the first pass
const MAX_TOTAL = 24; // deepest total length attempted in the first pass
const MAX_P1 = 12; // deepest phase-1 depth attempted

let nodesUsed = 0; // nodes spent on the current cube
let lastCubeNodes = 0; // nodes spent by the last solveCube call, all directions
let nodeLimit = 0; // cap for the current level / attempt
let totalLimit = 0; // total length limit of the current attempt
let solution = null; // move numbers of the solution found by the current attempt
let solLen2 = 0; // phase-2 length of that solution
const path1 = new Array(26).fill(0);
const path2 = new Array(26).fill(0);
// Per-depth candidate scratch (avoids allocating per search node).
const S1M = new Int8Array(26 * 18);
const S1H = new Int8Array(26 * 18);
const S1T = new Int16Array(26 * 18);
const S1F = new Int16Array(26 * 18);
const S1S = new Int16Array(26 * 18);
const S2G = new Int8Array(26 * 10);
const S2H = new Int8Array(26 * 10);
// The cube being solved (phase-1 path is replayed from these at G1 hits).
let INIT_CP = null;
let INIT_EP = null;

function search2(cp, ep, sp, depth, limit, lastFace) {
  nodesUsed++;
  if (nodesUsed > nodeLimit) return false;
  const h = Math.max(CP_P[cp], EP_P[ep], SP_P[sp]);
  if (h === 0) { solLen2 = depth; return true; }
  if (depth + h > limit) return false;
  const base = depth * 10;
  let n = 0;
  for (let g = 0; g < 10; g++) {
    const face = G1_FACE[g];
    if (face === lastFace) continue;
    if (OPP_FACE[face] === lastFace && face < lastFace) continue;
    const ncp = CP_MV[cp * 10 + g];
    const nep = EP_MV[ep * 10 + g];
    const nsp = SP_MV[sp * 10 + g];
    const nh = Math.max(CP_P[ncp], EP_P[nep], SP_P[nsp]);
    if (depth + 1 + nh > limit) continue;
    S2G[base + n] = g;
    S2H[base + n] = nh;
    n++;
  }
  for (let i = 1; i < n; i++) {
    const gm = S2G[base + i];
    const gh = S2H[base + i];
    let j = i - 1;
    while (j >= 0 && S2H[base + j] > gh) {
      S2G[base + j + 1] = S2G[base + j];
      S2H[base + j + 1] = S2H[base + j];
      j--;
    }
    S2G[base + j + 1] = gm;
    S2H[base + j + 1] = gh;
  }
  for (let i = 0; i < n; i++) {
    const g = S2G[base + i];
    path2[depth] = G1_MOVES[g];
    if (search2(CP_MV[cp * 10 + g], EP_MV[ep * 10 + g], SP_MV[sp * 10 + g], depth + 1, limit, G1_FACE[g])) return true;
    if (nodesUsed > nodeLimit) return false;
  }
  return false;
}

function search1(tw, fl, sl, depth, limit, lastFace) {
  nodesUsed++;
  if (nodesUsed > nodeLimit) return false;
  const h1 = Math.max(TF_P[tw * 2048 + fl], SL_P[sl]);
  if (h1 === 0) {
    if (depth === limit) {
      // In G1 at exactly the target phase-1 depth: replay the phase-1 path
      // from the initial cube to get the corner / edge permutations, then
      // run phase 2. (G1 states at shallower depths were tried by the
      // earlier, shallower phase-1 iteration, with a larger phase-2 budget.)
      const cp = INIT_CP.slice();
      const ep = INIT_EP.slice();
      for (let d = 0; d < depth; d++) {
        const m = path1[d];
        const ncp = new Array(8);
        const nep = new Array(12);
        for (let to = 0; to < 8; to++) ncp[to] = cp[MCP[m][to]];
        for (let to = 0; to < 12; to++) nep[to] = ep[MEP[m][to]];
        for (let to = 0; to < 8; to++) cp[to] = ncp[to];
        for (let to = 0; to < 12; to++) ep[to] = nep[to];
      }
      if (search2(cpOf(cp), epOf(ep), spOf(ep), 0, totalLimit - depth, -1)) {
        solution = path1.slice(0, depth).concat(path2.slice(0, solLen2));
        return true;
      }
      return false;
    }
    // Reached G1 early: keep going deeper; this depth's phase-2 was
    // already tried by the shallower iteration.
  }
  if (depth + h1 > limit) return false;
  const base = depth * 18;
  let n = 0;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (OPP_FACE[face] === lastFace && face < lastFace) continue;
    const ntw = TW_MV[tw * 18 + m];
    const nfl = FL_MV[fl * 18 + m];
    const nsl = SL_MV[sl * 18 + m];
    const nh = Math.max(TF_P[ntw * 2048 + nfl], SL_P[nsl]);
    if (depth + 1 + nh > limit) continue;
    S1M[base + n] = m;
    S1H[base + n] = nh;
    S1T[base + n] = ntw;
    S1F[base + n] = nfl;
    S1S[base + n] = nsl;
    n++;
  }
  for (let i = 1; i < n; i++) {
    const gm = S1M[base + i];
    const gh = S1H[base + i];
    const gt = S1T[base + i];
    const gf = S1F[base + i];
    const gs = S1S[base + i];
    let j = i - 1;
    while (j >= 0 && S1H[base + j] > gh) {
      S1M[base + j + 1] = S1M[base + j];
      S1H[base + j + 1] = S1H[base + j];
      S1T[base + j + 1] = S1T[base + j];
      S1F[base + j + 1] = S1F[base + j];
      S1S[base + j + 1] = S1S[base + j];
      j--;
    }
    S1M[base + j + 1] = gm;
    S1H[base + j + 1] = gh;
    S1T[base + j + 1] = gt;
    S1F[base + j + 1] = gf;
    S1S[base + j + 1] = gs;
  }
  for (let i = 0; i < n; i++) {
    const m = S1M[base + i];
    path1[depth] = m;
    if (search1(S1T[base + i], S1F[base + i], S1S[base + i], depth + 1, limit, (m / 3) | 0)) return true;
    if (nodesUsed > nodeLimit) return false;
  }
  return false;
}

// The inverse of a cube: invCp[cp[i]] = i, and the orientation negated.
// Solving the inverse cube and inverting the solution solves the original,
// and the two-phase search explores a different tree there, so it often
// finds a shorter solution than the forward search.
function invertCube(c) {
  const icp = new Array(8);
  const ico = new Array(8);
  const iep = new Array(12);
  const ieo = new Array(12);
  for (let i = 0; i < 8; i++) { icp[c.cp[i]] = i; ico[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { iep[c.ep[i]] = i; ieo[c.ep[i]] = c.eo[i]; }
  return { cp: icp, co: ico, ep: iep, eo: ieo };
}

// Invert a move sequence: reverse it and invert each move.
function invertMoves(moves) {
  return moves.slice().reverse().map((m) => {
    const f = (m / 3) | 0;
    const p = m % 3;
    return f * 3 + (p === 0 ? 2 : p === 2 ? 0 : 1);
  });
}

// Solve one cube. budget is the node budget for this cube; returns the move
// numbers of the best solution found, or null when nothing was found.
function solveOne(cube, budget, lo, hi) {
  const tw0 = twistOf(cube.co);
  const fl0 = flipOf(cube.eo);
  const sl0 = sliceOf(cube.ep);
  if (tw0 === 0 && fl0 === 0 && sl0 === 0 && cpOf(cube.cp) === 0 && epOf(cube.ep) === 0 && spOf(cube.ep) === 0) return [];
  INIT_CP = cube.cp;
  INIT_EP = cube.ep;
  nodesUsed = 0;
  const d1min = Math.max(TF_P[tw0 * 2048 + fl0], SL_P[sl0]);
  const capFor = (d1) => {
    const frac = D1_FRAC[Math.min(Math.max(d1 - 7, 0), D1_FRAC.length - 1)];
    return Math.min(budget, nodesUsed + Math.floor((budget - nodesUsed) * frac));
  };
  // Try total lengths ascending; within a total, phase-1 depths ascending,
  // so shallow phase-1 states (with the largest phase-2 budget) come first.
  const tryLengths = (lo, hi) => {
    for (let L = lo; L <= hi; L++) {
      for (let d1 = d1min; d1 <= Math.min(L, MAX_P1); d1++) {
        if (L - d1 < MIN_P2) continue; // phase-2 budget too small to help
        totalLimit = L;
        nodeLimit = capFor(d1);
        solution = null;
        if (search1(tw0, fl0, sl0, 0, d1, -1)) return solution.slice();
        if (nodesUsed >= budget) return null;
      }
    }
    return null;
  };
  let best = tryLengths(lo, hi);
  // Improve: try one move shorter while budget and length allow it.
  while (best !== null && best.length > 16 && nodesUsed < budget) {
    const shorter = tryLengths(best.length - 1, best.length - 1);
    if (shorter === null) break;
    best = shorter;
  }
  return best;
}

// Solve a cube by searching it and its inverse, taking the shorter answer,
// then spending any leftover budget on improving the winner by one move.
// A 16-move answer is already excellent, so the inverse search is skipped
// then; improvement is skipped once the answer is 17 or shorter.
function solveCube(cube, budget) {
  let used = 0;
  const fwd = solveOne(cube, Math.floor(budget * 0.4), MIN_TOTAL, MAX_TOTAL);
  used += nodesUsed;
  if (fwd !== null && fwd.length <= 16) { lastCubeNodes = used; return fwd; }
  const invCube = invertCube(cube);
  const inv = solveOne(invCube, Math.floor(budget * 0.4), MIN_TOTAL, MAX_TOTAL);
  used += nodesUsed;
  let best = null;
  let bestDir = 0; // 0 = forward, 1 = inverse
  if (fwd !== null) { best = fwd; bestDir = 0; }
  if (inv !== null) {
    const back = invertMoves(inv);
    if (best === null || back.length < best.length) { best = back; bestDir = 1; }
  }
  // If neither direction found anything, spend the rest on the forward cube.
  if (best === null) {
    const retry = solveOne(cube, budget - used, MIN_TOTAL, MAX_TOTAL);
    used += nodesUsed;
    if (retry !== null) best = retry;
    lastCubeNodes = used;
    return best;
  }
  if (best.length <= 17) { lastCubeNodes = used; return best; }
  const remaining = budget - used;
  if (remaining > 0) {
    const target = bestDir === 0 ? cube : invCube;
    const imp = solveOne(target, remaining, best.length - 1, best.length - 1);
    used += nodesUsed;
    if (imp !== null) {
      const cand = bestDir === 0 ? imp : invertMoves(imp);
      if (cand.length < best.length) best = cand;
    }
  }
  lastCubeNodes = used;
  return best;
}

// ---------------------------------------------------------------- driver
function main() {
  buildMoveTables();
  buildPruningTables();
  const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const ids = readdirSync(inputDir).sort();
  let remaining = TOTAL_NODES;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    let moves = [];
    try {
      const text = readFileSync(join(inputDir, id, 'cube.txt'), 'utf8').trim();
      const cube = parseCube(text);
      if (cube !== null) {
        const share = Math.floor(remaining / (ids.length - i));
        const found = solveCube(cube, share);
        if (found !== null) moves = found;
        remaining -= lastCubeNodes;
        if (remaining < 0) remaining = 0;
      }
    } catch {
      moves = [];
    }
    mkdirSync(join(outputDir, id), { recursive: true });
    writeFileSync(join(outputDir, id, 'solution.txt'), moves.map((m) => MOVE_NAMES[m]).join(' ') + '\n');
  }
}

main();
