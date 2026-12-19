// Spatial hash grid for 2D AABB collision resolution and occluded line-of-sight checks.
// Zero external dependencies; designed for native ES Module use in browser & Electron.

export class SpatialColliderGrid {
  constructor(minX = -106, maxX = 106, minZ = -92, maxZ = 92, cellSize = 8) {
    this.minX = minX;
    this.maxX = maxX;
    this.minZ = minZ;
    this.maxZ = maxZ;
    this.cellSize = cellSize;
    this.cols = Math.ceil((maxX - minX) / cellSize);
    this.rows = Math.ceil((maxZ - minZ) / cellSize);
    this.cells = new Array(this.cols * this.rows);
    this._stamp = 0;
    this._visited = new Uint32Array(0);
    this._lastColliderCount = 0;
  }

  _clampCol(cx) {
    if (cx < 0) return 0;
    if (cx >= this.cols) return this.cols - 1;
    return cx;
  }

  _clampRow(cz) {
    if (cz < 0) return 0;
    if (cz >= this.rows) return this.rows - 1;
    return cz;
  }

  _toCol(x) {
    return this._clampCol(Math.floor((x - this.minX) / this.cellSize));
  }

  _toRow(z) {
    return this._clampRow(Math.floor((z - this.minZ) / this.cellSize));
  }

  build(colliders) {
    const total = this.cols * this.rows;
    this.cells = new Array(total);
    for (let i = 0; i < total; i++) this.cells[i] = null;

    for (let idx = 0; idx < colliders.length; idx++) {
      const box = colliders[idx];
      const c0 = this._toCol(box[0]);
      const c1 = this._toCol(box[1]);
      const r0 = this._toRow(box[2]);
      const r1 = this._toRow(box[3]);
      for (let r = r0; r <= r1; r++) {
        const rowOff = r * this.cols;
        for (let c = c0; c <= c1; c++) {
          const ci = rowOff + c;
          let bucket = this.cells[ci];
          if (!bucket) {
            bucket = [];
            this.cells[ci] = bucket;
          }
          bucket.push(idx);
        }
      }
    }

    this._lastColliderCount = colliders.length;
    this._visited = new Uint32Array(colliders.length);
    this._stamp = 0;
  }

  _nextStamp(neededLen) {
    if (this._visited.length < neededLen) {
      this._visited = new Uint32Array(neededLen);
      this._stamp = 0;
    }
    this._stamp = (this._stamp + 1) >>> 0;
    if (this._stamp === 0) {
      this._visited.fill(0);
      this._stamp = 1;
    }
    return this._stamp;
  }

  queryCircle(x, z, r, outCallback) {
    const stamp = this._nextStamp(this._lastColliderCount);
    const c0 = this._toCol(x - r);
    const c1 = this._toCol(x + r);
    const r0 = this._toRow(z - r);
    const r1 = this._toRow(z + r);
    for (let row = r0; row <= r1; row++) {
      const rowOff = row * this.cols;
      for (let col = c0; col <= c1; col++) {
        const bucket = this.cells[rowOff + col];
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const idx = bucket[i];
          if (this._visited[idx] === stamp) continue;
          this._visited[idx] = stamp;
          outCallback(idx);
        }
      }
    }
  }

  resolveCircle(x, z, r, colliders, shutters = [], iterations = 2) {
    let px = Math.max(-101.5, Math.min(101.5, x));
    let pz = Math.max(-86.5, Math.min(86.5, z));
    const rSq = r * r;

    for (let iter = 0; iter < iterations; iter++) {
      const stamp = this._nextStamp(colliders.length);
      const c0 = this._toCol(px - r);
      const c1 = this._toCol(px + r);
      const r0 = this._toRow(pz - r);
      const r1 = this._toRow(pz + r);

      for (let row = r0; row <= r1; row++) {
        const rowOff = row * this.cols;
        for (let col = c0; col <= c1; col++) {
          const bucket = this.cells[rowOff + col];
          if (!bucket) continue;
          for (let i = 0; i < bucket.length; i++) {
            const idx = bucket[i];
            if (this._visited[idx] === stamp) continue;
            this._visited[idx] = stamp;
            const box = colliders[idx];
            const minX = box[0], maxX = box[1], minZ = box[2], maxZ = box[3];
            const cx = px < minX ? minX : (px > maxX ? maxX : px);
            const cz = pz < minZ ? minZ : (pz > maxZ ? maxZ : pz);
            const dx = px - cx, dz = pz - cz, distSq = dx * dx + dz * dz;
            if (distSq < rSq) {
              if (distSq > 1e-6) {
                const dist = Math.sqrt(distSq), push = r - dist;
                px += (dx / dist) * push;
                pz += (dz / dist) * push;
              } else {
                const l = Math.abs(px - minX), rt = Math.abs(maxX - px);
                const t = Math.abs(pz - minZ), b = Math.abs(maxZ - pz);
                const m = Math.min(l, rt, t, b);
                if (m === l) px = minX - r;
                else if (m === rt) px = maxX + r;
                else if (m === t) pz = minZ - r;
                else pz = maxZ + r;
              }
            }
          }
        }
      }

      for (let i = 0; i < shutters.length; i++) {
        const sh = shutters[i];
        if (!sh.closed) continue;
        const minX = sh.x - sh.w * 0.5, maxX = sh.x + sh.w * 0.5;
        const minZ = sh.z - 0.18, maxZ = sh.z + 0.18;
        const cx = px < minX ? minX : (px > maxX ? maxX : px);
        const cz = pz < minZ ? minZ : (pz > maxZ ? maxZ : pz);
        const dx = px - cx, dz = pz - cz, distSq = dx * dx + dz * dz;
        if (distSq < rSq) {
          if (distSq > 1e-6) {
            const dist = Math.sqrt(distSq), push = r - dist;
            px += (dx / dist) * push;
            pz += (dz / dist) * push;
          } else {
            pz = pz >= sh.z ? maxZ + r : minZ - r;
          }
        }
      }
    }

    return [px, pz];
  }

  _segmentHitsAABB(x1, z1, dx, dz, minX, maxX, minZ, maxZ) {
    let tmin = 0, tmax = 1;
    if (Math.abs(dx) < 1e-6) {
      if (x1 < minX || x1 > maxX) return false;
    } else {
      let t1 = (minX - x1) / dx, t2 = (maxX - x1) / dx;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return false;
    }
    if (Math.abs(dz) < 1e-6) {
      if (z1 < minZ || z1 > maxZ) return false;
    } else {
      let t1 = (minZ - z1) / dz, t2 = (maxZ - z1) / dz;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return false;
    }
    return tmin > 0.02 && tmin < 0.98;
  }

  hasLineOfSight(x1, z1, x2, z2, colliders, smokeClouds = [], shutters = [], minWallSize = 1.4) {
    const dx = x2 - x1, dz = z2 - z1;
    const segLenSq = dx * dx + dz * dz;

    if (smokeClouds && smokeClouds.length > 0 && segLenSq > 1e-4) {
      for (let i = 0; i < smokeClouds.length; i++) {
        const c = smokeClouds[i];
        let t = ((c.x - x1) * dx + (c.z - z1) * dz) / segLenSq;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        const px = x1 + t * dx, pz = z1 + t * dz;
        if (Math.hypot(px - c.x, pz - c.z) < c.radius * 0.88) return false;
      }
    }

    if (shutters && shutters.length > 0) {
      for (let i = 0; i < shutters.length; i++) {
        const sh = shutters[i];
        if (!sh.closed) continue;
        if (this._segmentHitsAABB(x1, z1, dx, dz, sh.x - sh.w * 0.5, sh.x + sh.w * 0.5, sh.z - 0.18, sh.z + 0.18)) {
          return false;
        }
      }
    }

    const stamp = this._nextStamp(colliders.length);
    let col = this._toCol(x1);
    let row = this._toRow(z1);
    const endCol = this._toCol(x2);
    const endRow = this._toRow(z2);

    const stepX = dx > 0 ? 1 : (dx < 0 ? -1 : 0);
    const stepZ = dz > 0 ? 1 : (dz < 0 ? -1 : 0);

    let tMaxX = Infinity;
    let tDeltaX = Infinity;
    if (stepX !== 0) {
      const nextBoundaryX = this.minX + (col + (stepX > 0 ? 1 : 0)) * this.cellSize;
      tMaxX = (nextBoundaryX - x1) / dx;
      tDeltaX = (this.cellSize / Math.abs(dx));
    }

    let tMaxZ = Infinity;
    let tDeltaZ = Infinity;
    if (stepZ !== 0) {
      const nextBoundaryZ = this.minZ + (row + (stepZ > 0 ? 1 : 0)) * this.cellSize;
      tMaxZ = (nextBoundaryZ - z1) / dz;
      tDeltaZ = (this.cellSize / Math.abs(dz));
    }

    const maxSteps = this.cols + this.rows + 4;
    for (let s = 0; s < maxSteps; s++) {
      const bucket = this.cells[row * this.cols + col];
      if (bucket) {
        for (let i = 0; i < bucket.length; i++) {
          const idx = bucket[i];
          if (this._visited[idx] === stamp) continue;
          this._visited[idx] = stamp;
          const box = colliders[idx];
          const minX = box[0], maxX = box[1], minZ = box[2], maxZ = box[3];
          if ((maxX - minX) < minWallSize && (maxZ - minZ) < minWallSize) continue;
          if (this._segmentHitsAABB(x1, z1, dx, dz, minX, maxX, minZ, maxZ)) return false;
        }
      }

      if (col === endCol && row === endRow) break;

      if (tMaxX < tMaxZ) {
        tMaxX += tDeltaX;
        col += stepX;
      } else {
        tMaxZ += tDeltaZ;
        row += stepZ;
      }
      if (col < 0 || col >= this.cols || row < 0 || row >= this.rows) break;
    }

    return true;
  }
}
