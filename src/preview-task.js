/** Owns the single current preview; exports use their own preparation calls. */
export function createPreviewTask() {
  let active = null;
  const cancel = () => {
    active?.abort();
    active = null;
  };
  return {
    cancel,
    start() {
      cancel();
      const controller = new AbortController();
      active = controller;
      return {
        signal: controller.signal,
        isCurrent: () => active === controller && !controller.signal.aborted,
      };
    },
  };
}
