// React Query keeps failures and successful responses with last-good metadata
// in separate fields. Both carry a server-specified minimum retry delay.
export function readingState({ state }, now = Date.now()) {
  const { error, data, dataUpdatedAt = 0, fetchStatus } = state;
  const failed = !!(error || data?._warning || data?.error);
  const until = Math.max(error?.retryAfter || 0, dataUpdatedAt + (data?._retry_in || 0) * 1000);
  const waiting = failed && until > now;
  const busy = fetchStatus === "fetching";
  return { failed, busy, waiting, until, ready: !busy && !waiting };
}

export function readingSchedule(interval, paused, adaptive=false) {
  const available = (query) => !paused && !readingState(query).waiting;
  return {
    refetchOnMount: available,
    retryOnMount: available,
    refetchOnReconnect: available,
    refetchInterval: (query) => {
      if (paused) return false;
      const now = Date.now();
      const { until, waiting, failed } = readingState(query, now);
      const delay=adaptive?Math.max(10000,failed?interval/2:interval*2):interval;
      return waiting ? Math.max(delay, until - now) : delay;
    },
  };
}

export function refreshable(query, failedOnly = false) {
  const status = readingState(query);
  return status.ready && (!failedOnly || (query.meta?.dockReading === true && status.failed));
}
