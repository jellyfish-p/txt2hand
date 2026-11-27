export const isAbortError = (error) => error?.name === "AbortError";

function cancellationError(signal) {
  if (isAbortError(signal?.reason)) return signal.reason;
  return new DOMException("文稿准备已取消。", "AbortError");
}

export function throwIfAborted(signal) {
  if (signal?.aborted) throw cancellationError(signal);
}

/** Cancel this caller's wait without cancelling work shared with other callers. */
export function awaitWithSignal(value, signal) {
  const pending = Promise.resolve(value);
  if (!signal) return pending;
  return new Promise((resolve, reject) => {
    const finish = (settle, result) => {
      signal.removeEventListener("abort", onAbort);
      settle(result);
    };
    const onAbort = () => finish(reject, cancellationError(signal));
    // Keep observing the underlying promise after cancellation so its eventual
    // rejection is handled, without changing its result for other consumers.
    pending.then(
      (result) => finish(resolve, result),
      (error) => finish(reject, error),
    );
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  });
}
