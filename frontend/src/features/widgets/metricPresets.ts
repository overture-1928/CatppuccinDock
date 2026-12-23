// A node_exporter draft. The user can adapt selectors and units before saving.
export const metricPresets = [
  ["CPU 사용률", '100 - avg(rate(node_cpu_seconds_total{mode="idle"}[5m])) * 100', "%"],
  ["메모리 사용률", "100 * (1 - sum(node_memory_MemAvailable_bytes) / sum(node_memory_MemTotal_bytes))", "%"],
  [
    "루트 디스크",
    '100 * (1 - sum(node_filesystem_avail_bytes{mountpoint="/"}) / sum(node_filesystem_size_bytes{mountpoint="/"}))',
    "%",
  ],
  ["가동 대상", "sum(up)", "개"],
];
