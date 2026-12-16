/** Zero-GC generic object pool for particles, projectiles, shockwaves, and decals. */
export class ObjectPool<T> {
  private readonly items: T[] = [];
  private readonly active: T[] = [];
  private readonly factory: () => T;
  private readonly resetFn: (item: T) => void;
  private readonly maxSize: number;

  constructor(initialSize: number, maxSize: number, factory: () => T, resetFn: (item: T) => void) {
    this.factory = factory;
    this.resetFn = resetFn;
    this.maxSize = maxSize;
    for (let i = 0; i < initialSize; i++) {
      this.items.push(factory());
    }
  }

  acquire(): T {
    let item: T;
    if (this.items.length > 0) {
      item = this.items.pop()!;
    } else if (this.active.length < this.maxSize) {
      item = this.factory();
    } else {
      // Recycle oldest active item to strictly enforce pool cap
      item = this.active.shift()!;
      this.resetFn(item);
    }
    this.active.push(item);
    return item;
  }

  release(item: T): void {
    const idx = this.active.indexOf(item);
    if (idx !== -1) {
      const last = this.active.length - 1;
      if (idx !== last) {
        this.active[idx] = this.active[last];
      }
      this.active.pop();
    }
    this.resetFn(item);
    this.items.push(item);
  }

  forEachActive(fn: (item: T, index: number) => boolean | void): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const item = this.active[i];
      const shouldRelease = fn(item, i);
      if (shouldRelease === true) {
        this.release(item);
      }
    }
  }

  releaseAll(): void {
    while (this.active.length > 0) {
      const item = this.active.pop()!;
      this.resetFn(item);
      this.items.push(item);
    }
  }

  get activeCount(): number {
    return this.active.length;
  }
}
