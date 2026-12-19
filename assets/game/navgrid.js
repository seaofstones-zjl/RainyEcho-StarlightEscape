// Lightweight 2D A* navigation grid with pre-allocated typed arrays (zero per-search large GC).
// Supports static city colliders and dynamic steel roll-down shop shutters.

const DIRS = [
  [1, 0, 1.0, false],
  [-1, 0, 1.0, false],
  [0, 1, 1.0, false],
  [0, -1, 1.0, false],
  [1, 1, 1.41421356, true],
  [1, -1, 1.41421356, true],
  [-1, 1, 1.41421356, true],
  [-1, -1, 1.41421356, true]
];

export class CityNavGrid {
  constructor(minX = -104, maxX = 104, minZ = -88, maxZ = 88, cellSize = 1.0) {
    this.minX = minX;
    this.maxX = maxX;
    this.minZ = minZ;
    this.maxZ = maxZ;
    this.cellSize = cellSize;
    this.cols = Math.round((maxX - minX) / cellSize);
    this.rows = Math.round((maxZ - minZ) / cellSize);
    this.total = this.cols * this.rows;

    this.staticBlocked = new Uint8Array(this.total);
    this.dynamicBlocked = new Uint8Array(this.total);

    // Pre-allocated A* scratch buffers
    this._gScore = new Float32Array(this.total);
    this._cameFrom = new Int32Array(this.total);
    this._openStamp = new Uint32Array(this.total);
    this._closedStamp = new Uint32Array(this.total);
    this._stamp = 0;

    // Pre-allocated binary min-heap (capacity sized for bounded expansions)
    this._heapCap = 4096;
    this._heapNode = new Int32Array(this._heapCap);
    this._heapF = new Float32Array(this._heapCap);
    this._heapSize = 0;
  }

  _clampCol(c) {
    return c < 0 ? 0 : (c >= this.cols ? this.cols - 1 : c);
  }

  _clampRow(r) {
    return r < 0 ? 0 : (r >= this.rows ? this.rows - 1 : r);
  }

  worldToGridX(wx) {
    return this._clampCol(Math.floor((wx - this.minX) / this.cellSize));
  }

  worldToGridZ(wz) {
    return this._clampRow(Math.floor((wz - this.minZ) / this.cellSize));
  }

  gridToWorldX(gx) {
    return this.minX + (gx + 0.5) * this.cellSize;
  }

  gridToWorldZ(gz) {
    return this.minZ + (gz + 0.5) * this.cellSize;
  }

  isBlockedCell(gx, gz) {
    if (gx < 0 || gx >= this.cols || gz < 0 || gz >= this.rows) return true;
    const idx = gz * this.cols + gx;
    return (this.staticBlocked[idx] | this.dynamicBlocked[idx]) !== 0;
  }

  _fillAABB(target, minX, maxX, minZ, maxZ) {
    const c0 = Math.max(0, Math.floor((minX - this.minX) / this.cellSize));
    const c1 = Math.min(this.cols - 1, Math.floor((maxX - this.minX) / this.cellSize));
    const r0 = Math.max(0, Math.floor((minZ - this.minZ) / this.cellSize));
    const r1 = Math.min(this.rows - 1, Math.floor((maxZ - this.minZ) / this.cellSize));
    for (let r = r0; r <= r1; r++) {
      const wz = this.gridToWorldZ(r);
      if (wz < minZ || wz > maxZ) continue;
      const rowOff = r * this.cols;
      for (let c = c0; c <= c1; c++) {
        const wx = this.gridToWorldX(c);
        if (wx < minX || wx > maxX) continue;
        target[rowOff + c] = 1;
      }
    }
  }

  bake(colliders, agentRadius = 0.36) {
    this.staticBlocked.fill(0);
    for (let i = 0; i < colliders.length; i++) {
      const b = colliders[i];
      this._fillAABB(
        this.staticBlocked,
        b[0] - agentRadius,
        b[1] + agentRadius,
        b[2] - agentRadius,
        b[3] + agentRadius
      );
    }
  }

  updateDynamicShutters(shopShutters, agentRadius = 0.36) {
    this.dynamicBlocked.fill(0);
    if (!shopShutters) return;
    for (let i = 0; i < shopShutters.length; i++) {
      const sh = shopShutters[i];
      if (!sh.closed) continue;
      this._fillAABB(
        this.dynamicBlocked,
        sh.x - sh.w * 0.5 - agentRadius,
        sh.x + sh.w * 0.5 + agentRadius,
        sh.z - 0.18 - agentRadius,
        sh.z + 0.18 + agentRadius
      );
    }
  }

  findNearestWalkable(gx, gz, maxRing = 4) {
    if (!this.isBlockedCell(gx, gz)) return [gx, gz];
    for (let ring = 1; ring <= maxRing; ring++) {
      let best = null;
      let bestDSq = Infinity;
      for (let dz = -ring; dz <= ring; dz++) {
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.abs(dx) !== ring && Math.abs(dz) !== ring) continue;
          const nx = gx + dx, nz = gz + dz;
          if (!this.isBlockedCell(nx, nz)) {
            const dSq = dx * dx + dz * dz;
            if (dSq < bestDSq) {
              bestDSq = dSq;
              best = [nx, nz];
            }
          }
        }
      }
      if (best) return best;
    }
    return null;
  }

  _nextStamp() {
    this._stamp = (this._stamp + 1) >>> 0;
    if (this._stamp === 0) {
      this._openStamp.fill(0);
      this._closedStamp.fill(0);
      this._stamp = 1;
    }
    return this._stamp;
  }

  _heapPush(node, f) {
    if (this._heapSize >= this._heapCap) {
      const nextCap = this._heapCap * 2;
      const nn = new Int32Array(nextCap);
      const nf = new Float32Array(nextCap);
      nn.set(this._heapNode);
      nf.set(this._heapF);
      this._heapNode = nn;
      this._heapF = nf;
      this._heapCap = nextCap;
    }
    let i = this._heapSize++;
    this._heapNode[i] = node;
    this._heapF[i] = f;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this._heapF[parent] <= this._heapF[i]) break;
      const tn = this._heapNode[parent], tf = this._heapF[parent];
      this._heapNode[parent] = this._heapNode[i];
      this._heapF[parent] = this._heapF[i];
      this._heapNode[i] = tn;
      this._heapF[i] = tf;
      i = parent;
    }
  }

  _heapPop() {
    const top = this._heapNode[0];
    const last = --this._heapSize;
    if (last > 0) {
      this._heapNode[0] = this._heapNode[last];
      this._heapF[0] = this._heapF[last];
      let i = 0;
      while (true) {
        const l = (i << 1) + 1;
        const r = l + 1;
        let smallest = i;
        if (l < last && this._heapF[l] < this._heapF[smallest]) smallest = l;
        if (r < last && this._heapF[r] < this._heapF[smallest]) smallest = r;
        if (smallest === i) break;
        const tn = this._heapNode[i], tf = this._heapF[i];
        this._heapNode[i] = this._heapNode[smallest];
        this._heapF[i] = this._heapF[smallest];
        this._heapNode[smallest] = tn;
        this._heapF[smallest] = tf;
        i = smallest;
      }
    }
    return top;
  }

  _heuristic(ax, az, bx, bz) {
    const dx = Math.abs(ax - bx);
    const dz = Math.abs(az - bz);
    return (dx + dz) + (1.41421356 - 2.0) * (dx < dz ? dx : dz);
  }

  _reconstructSimplified(endIdx, startIdx) {
    const raw = [];
    let cur = endIdx;
    while (cur !== -1 && cur !== startIdx) {
      const gx = cur % this.cols;
      const gz = (cur - gx) / this.cols;
      raw.push([gx, gz]);
      cur = this._cameFrom[cur];
    }
    if (raw.length === 0) return [];
    raw.reverse();

    const startX = startIdx % this.cols;
    const startZ = (startIdx - startX) / this.cols;
    const waypoints = [];
    let prevX = startX, prevZ = startZ;
    let lastDirX = 0, lastDirZ = 0;

    for (let i = 0; i < raw.length; i++) {
      const [cx, cz] = raw[i];
      const dx = Math.sign(cx - prevX);
      const dz = Math.sign(cz - prevZ);
      const isLast = i === raw.length - 1;
      if (!isLast && i > 0 && dx === lastDirX && dz === lastDirZ) {
        // Skip collinear intermediate grid cell
        prevX = cx;
        prevZ = cz;
        continue;
      }
      if (i > 0 && !isLast && (dx !== lastDirX || dz !== lastDirZ)) {
        waypoints.push({ x: this.gridToWorldX(prevX), z: this.gridToWorldZ(prevZ) });
      }
      if (isLast) {
        waypoints.push({ x: this.gridToWorldX(cx), z: this.gridToWorldZ(cz) });
      }
      lastDirX = dx;
      lastDirZ = dz;
      prevX = cx;
      prevZ = cz;
      if (waypoints.length >= 28) break;
    }

    return waypoints;
  }

  findPath(sx, sz, tx, tz, maxExpansions = 750) {
    const startRaw = this.findNearestWalkable(this.worldToGridX(sx), this.worldToGridZ(sz), 4);
    const goalRaw = this.findNearestWalkable(this.worldToGridX(tx), this.worldToGridZ(tz), 4);
    if (!startRaw || !goalRaw) return null;

    const [startX, startZ] = startRaw;
    const [goalX, goalZ] = goalRaw;
    if (startX === goalX && startZ === goalZ) return null;

    const cols = this.cols;
    const rows = this.rows;
    const startIdx = startZ * cols + startX;
    const goalIdx = goalZ * cols + goalX;
    const stamp = this._nextStamp();

    this._heapSize = 0;
    this._gScore[startIdx] = 0;
    this._cameFrom[startIdx] = -1;
    this._openStamp[startIdx] = stamp;
    const startH = this._heuristic(startX, startZ, goalX, goalZ);
    this._heapPush(startIdx, startH);

    let bestNode = startIdx;
    let bestH = startH;
    let expansions = 0;

    while (this._heapSize > 0 && expansions < maxExpansions) {
      const cur = this._heapPop();
      if (this._closedStamp[cur] === stamp) continue;
      this._closedStamp[cur] = stamp;
      expansions++;

      if (cur === goalIdx) {
        return this._reconstructSimplified(cur, startIdx);
      }

      const cx = cur % cols;
      const cz = (cur - cx) / cols;
      const curG = this._gScore[cur];

      for (let d = 0; d < 8; d++) {
        const dir = DIRS[d];
        const nx = cx + dir[0];
        const nz = cz + dir[1];
        if (nx < 0 || nx >= cols || nz < 0 || nz >= rows) continue;
        const nIdx = nz * cols + nx;
        if (this._closedStamp[nIdx] === stamp) continue;
        if ((this.staticBlocked[nIdx] | this.dynamicBlocked[nIdx]) !== 0) continue;

        // Disallow cutting across blocked diagonal corners
        if (dir[3]) {
          const adj1 = cz * cols + nx;
          const adj2 = nz * cols + cx;
          if ((this.staticBlocked[adj1] | this.dynamicBlocked[adj1]) !== 0) continue;
          if ((this.staticBlocked[adj2] | this.dynamicBlocked[adj2]) !== 0) continue;
        }

        const tentG = curG + dir[2];
        if (this._openStamp[nIdx] !== stamp || tentG < this._gScore[nIdx]) {
          this._cameFrom[nIdx] = cur;
          this._gScore[nIdx] = tentG;
          this._openStamp[nIdx] = stamp;
          const h = this._heuristic(nx, nz, goalX, goalZ);
          if (h < bestH) {
            bestH = h;
            bestNode = nIdx;
          }
          this._heapPush(nIdx, tentG + h);
        }
      }
    }

    if (bestNode !== startIdx) {
      return this._reconstructSimplified(bestNode, startIdx);
    }
    return null;
  }
}
