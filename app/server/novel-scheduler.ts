import { ProviderError } from './providers/http';

/** A global bound and per-source interval prevent searches flooding websites. */
export class NovelScheduler {
  constructor(private label = 'Novel') {}
  private active = 0;
  private busy = new Set<string>();
  private next = new Map<string, number>();
  private queue: {
    source: string;
    expires: number;
    run: () => void;
    reject: (error: Error) => void;
    cleanup: () => void;
  }[] = [];
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;

  run<T>(source: string, operation: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) return Promise.reject(signal.reason);
    if (this.stopped || this.queue.length >= 48)
      return Promise.reject(new ProviderError(`${this.label} sources are busy. Retry shortly.`, 429));
    return new Promise<T>((resolve, reject) => {
      const cancel = () => {
        const index = this.queue.indexOf(item);
        if (index < 0) return; // Already running: the worker owns active cancellation.
        this.queue.splice(index, 1);
        item.cleanup();
        reject(signal?.reason ?? new DOMException('Search cancelled', 'AbortError'));
        this.pump();
      };
      const item = {
        source,
        expires: Date.now() + 20000,
        reject,
        cleanup: () => signal?.removeEventListener('abort', cancel),
        run: () => {
          item.cleanup();
          this.active++;
          this.busy.add(source);
          void operation().then(resolve, reject).finally(() => {
            this.active--;
            this.busy.delete(source);
            this.next.set(source, Date.now() + 350);
            this.pump();
          });
        },
      };
      this.queue.push(item);
      signal?.addEventListener('abort', cancel, {once:true});
      if (signal?.aborted) cancel();
      else this.pump();
    });
  }

  private pump() {
    clearTimeout(this.timer);
    for (const item of [...this.queue]) {
      if (item.expires > Date.now()) continue;
      this.queue.splice(this.queue.indexOf(item), 1);
      item.cleanup();
      item.reject(new ProviderError(`${this.label} request queue timed out. Retry shortly.`, 429));
    }
    while (this.active < 2) {
      const index = this.queue.findIndex(item =>
        !this.busy.has(item.source) && (this.next.get(item.source) || 0) <= Date.now());
      if (index < 0) break;
      this.queue.splice(index, 1)[0].run();
    }
    if (this.queue.length) {
      const delay = Math.max(10, Math.min(...this.queue.map(item =>
        this.active >= 2 || this.busy.has(item.source)
          ? item.expires - Date.now()
          : Math.min(item.expires - Date.now(), (this.next.get(item.source) || 0) - Date.now()))));
      this.timer = setTimeout(() => this.pump(), delay);
    }
  }

  close() {
    this.stopped = true;
    clearTimeout(this.timer);
    for (const item of this.queue) {
      item.cleanup();
      item.reject(new ProviderError(`${this.label} sources are stopping.`));
    }
    this.queue = [];
  }
}
