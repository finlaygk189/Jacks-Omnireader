/** Concurrent normal requests; source preferences/mirror changes are exclusive. */
export class SourceGate {
  private readers = 0;
  private writing = false;
  private queue: { write: boolean; start: () => void }[] = [];
  private drain() {
    if (this.writing) return;
    while (this.queue.length) {
      const next = this.queue[0];
      if ((next.write && this.readers) || (!next.write && this.readers >= 3)) return;
      this.queue.shift();
      next.start();
      if (next.write) return;
    }
  }
  private async run<T>(write: boolean, operation: () => Promise<T>): Promise<T> {
    await new Promise<void>((resolve) => {
      this.queue.push({
        write,
        start: () => {
          if (write) this.writing = true;
          else this.readers++;
          resolve();
        },
      });
      this.drain();
    });
    try {
      return await operation();
    } finally {
      if (write) this.writing = false;
      else this.readers--;
      this.drain();
    }
  }
  read<T>(operation: () => Promise<T>) {
    return this.run(false, operation);
  }
  write<T>(operation: () => Promise<T>) {
    return this.run(true, operation);
  }
}
