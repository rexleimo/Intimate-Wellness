// Bounded frame cache. The browser never allocates the complete trajectory.
export class FrameSource {
  constructor(url, vertexCount, frameCount, capacity = 8) {
    this.url = url;
    this.frameBytes = vertexCount * 3 * 4;
    this.frameCount = frameCount;
    this.capacity = capacity;
    this.cache = new Map();
  }

  read(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.frameCount)
      return Promise.reject(new RangeError("帧编号超出范围"));
    const existing = this.cache.get(index);
    if (existing) {
      this.cache.delete(index);
      this.cache.set(index, existing);
      return existing.promise;
    }
    const controller = new AbortController();
    const start = index * this.frameBytes;
    const entry = { controller };
    entry.promise = fetch(this.url, {
      headers: { Range: `bytes=${start}-${start + this.frameBytes - 1}` },
      signal: controller.signal,
    }).then(async response => {
      if (response.status !== 206) throw new Error("运动帧读取失败");
      const expected = `bytes ${start}-${start + this.frameBytes - 1}/${this.frameBytes * this.frameCount}`;
      if (response.headers.get("Content-Range") !== expected) throw new Error("运动帧范围不匹配");
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength !== this.frameBytes) throw new Error("运动帧长度不匹配");
      return new Float32Array(buffer);
    }).catch(error => {
      if (this.cache.get(index) === entry) this.cache.delete(index);
      throw error;
    });
    this.cache.set(index, entry);
    while (this.cache.size > this.capacity) {
      const first = this.cache.keys().next().value;
      this.cache.get(first).controller.abort();
      this.cache.delete(first);
    }
    return entry.promise;
  }

  dispose() {
    for (const entry of this.cache.values()) entry.controller.abort();
    this.cache.clear();
  }
}
