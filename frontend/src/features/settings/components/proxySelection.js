// Import IDs are array offsets. Sync IDs also survive renames. Neither alone
// identifies what the user saw when they made their selection.
export function restorePicks(before, after, selected, destination) {
  const ids = new Set(selected);
  const seen = new Map(before.filter(row => ids.has(row.id)).map(row => [row.url, row]));
  return after.filter(row => {
    const previous = seen.get(row.url);
    return previous && previous.name === row.name && previous.kind === row.kind &&
      previous.previous_name === row.previous_name && !alreadyLinked(row, destination);
  }).map(row => row.id);
}

export function alreadyLinked(row, destination) {
  if (destination === "private") return row.existing;
  if (destination === "library") return row.published;
  return false;
}

export function syncOptions(config) {
  return {
    enabled: config.enabled,
    interval: Number(config.interval),
    scheme: config.scheme,
    public_port: config.public_port === "" ? null : config.public_port ?? null,
  };
}
