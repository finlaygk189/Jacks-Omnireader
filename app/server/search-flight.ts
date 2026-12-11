/** Share identical work without allowing one cancelled consumer to stop the others. */
export class SharedAbortableFlights<T> {
  private flights = new Map<string, {
    controller: AbortController;
    promise: Promise<T>;
    waiters: number;
    finished: boolean;
  }>();

  get size() { return this.flights.size; }
  has(key: string) { return this.flights.has(key); }

  run(key: string, signal: AbortSignal | undefined, operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
    signal?.throwIfAborted();
    let flight = this.flights.get(key);
    if (!flight) {
      const controller = new AbortController();
      flight = {
        controller,
        promise: Promise.resolve().then(() => operation(controller.signal)),
        waiters: 0,
        finished: false,
      };
      const active = flight;
      this.flights.set(key, active);
      // Observe either outcome even if the last consumer cancels before completion.
      void active.promise.then(
        () => { active.finished = true; if (this.flights.get(key) === active) this.flights.delete(key); },
        () => { active.finished = true; if (this.flights.get(key) === active) this.flights.delete(key); },
      );
    }
    const active = flight;
    active.waiters++;
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      const release = () => {
        if (settled) return false;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        active.waiters--;
        if (!active.finished && active.waiters === 0) {
          if (this.flights.get(key) === active) this.flights.delete(key);
          active.controller.abort(new DOMException('Search cancelled', 'AbortError'));
        }
        return true;
      };
      const onAbort = () => {
        if (release()) reject(signal?.reason ?? new DOMException('Search cancelled', 'AbortError'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      if (signal?.aborted) { onAbort(); return; }
      void active.promise.then(
        value => { if (release()) resolve(value); },
        error => { if (release()) reject(error); },
      );
    });
  }

  clear() {
    for (const flight of this.flights.values())
      flight.controller.abort(new DOMException('Search cancelled', 'AbortError'));
    this.flights.clear();
  }
}

/** Stop waiting for a shared startup without cancelling startup needed by other callers. */
export function awaitOrAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  signal.throwIfAborted();
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const finish = () => {
      if (settled) return false;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      return true;
    };
    const onAbort = () => { if (finish()) reject(signal.reason); };
    signal.addEventListener('abort', onAbort, {once:true});
    if (signal.aborted) onAbort();
    void promise.then(
      value => { if (finish()) resolve(value); },
      error => { if (finish()) reject(error); },
    );
  });
}
