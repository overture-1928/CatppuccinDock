const ipNumber = (ip) => ip.split(".").reduce((v, n) => 256 * v + Number(n), 0);
const ipString = (n) => [24, 16, 8, 0].map((i) => (n >>> i) & 255).join(".");
export function addresses(net, ips) {
  const [start, mask] = net.cidr.split("/"),
    edge = Number(mask) < 31 ? 1 : 0;
  const first = ipNumber(start) + edge,
    size = 2 ** (32 - mask) - 2 * edge;
  const by = new Map(),
    free = [];
  for (const row of ips.filter((x) => x.net === net.id)) by.set(row.ip, [...(by.get(row.ip) || []), row]);
  for (let n = first; n < first + size && free.length < 8; n++)
    if (!by.has(ipString(n))) free.push(ipString(n));
  return { free, conflicts: [...by.values()].filter((items) => items.length > 1), size, taken: by.size };
}
export function moveReport(data, host, selected) {
  const moving = data.instances.filter((x) => selected.includes(x.id) && x.host !== host.id);
  const all = [...moving, ...data.instances.filter((x) => x.host === host.id)];
  const cpu = all.reduce((s, x) => s + x.cpu, 0),
    ram = all.reduce((s, x) => s + x.ram, 0);
  const vlans = host.vlans.split(",").map(Number);
  const issues = [...(cpu > host.cpu ? ["CPU 초과"] : []), ...(ram > host.ram ? ["메모리 초과"] : [])];
  for (const g of moving) {
    if (g.vlan && !vlans.includes(g.vlan)) issues.push(g.name + " · VLAN " + g.vlan + " 확인");
    if (data.volumes.some((v) => v.guest === g.id && v.host !== host.id))
      issues.push(g.name + " · 원격 저장소 경로 확인");
    if (g.needs && !all.some((x) => x.id === g.needs))
      issues.push(g.name + " · 의존 서비스가 다른 장비에 있습니다.");
  }
  return { issues, cpu, ram };
}
export function paths(data, v) {
  return [v.parent, v.extra]
    .filter(Boolean)
    .flatMap((k) =>
      paths(
        data,
        data.volumes.find((x) => x.id === k),
      ).map((path) => path + " → " + v.name),
    )
    .concat(v.parent || v.extra ? [] : [v.name]);
}
export function manual(d, services = []) {
  const name = (rows, id) => rows.find((v) => v.id === id)?.name || "—";
  const sections = [
    [
      "장비",
      d.machines.map((x) => [x.name, x.role, x.rack, x.cpu + " CPU", x.ram + " GiB", "VLAN " + x.vlans]),
    ],
    [
      "서비스",
      d.instances.map((x) => [
        x.name,
        x.role,
        x.domain,
        name(d.machines, x.host),
        "의존 " + name(d.instances, x.needs),
        "연동 " + name(services, x.service),
        x.cpu + " CPU",
        x.ram + " GiB",
        "VLAN " + x.vlan,
      ]),
    ],
    [
      "배선",
      d.wires.map((x) => [
        x.name,
        name(d.machines, x.left),
        x.port,
        "↔",
        name(d.machines, x.right),
        x.target,
        "VLAN " + x.vlan,
      ]),
    ],
    ["서브넷", d.nets.map((x) => [x.name, x.cidr])],
    ["주소", d.ips.map((x) => [x.name, x.ip, x.status, name(d.machines, x.host), name(d.nets, x.net)])],
    [
      "스토리지",
      d.volumes.map((x) => [
        name(d.machines, x.host),
        paths(d, x).join(" / "),
        x.used + " / " + x.size + " GiB",
        name(d.instances, x.guest),
      ]),
    ],
    ["관측 지점", d.observers.map((x) => [x.name, name(d.instances, x.guest)])],
    [
      "배포",
      d.releases.map((x) => [
        x.name,
        name(d.instances, x.guest),
        x.image,
        x.tag + " → " + x.next,
        x.state,
        x.step,
      ]),
    ],
  ];
  return (
    "# 홈랩 구성\n\n" +
    sections
      .map(
        ([title, rows]) =>
          "## " +
          title +
          "\n" +
          rows
            .map(
              (cols) =>
                "- " +
                cols
                  .filter((x) => x !== "")
                  .join(" · ")
                  .replace(/[<>&\x60[\]\\*_]/g, (v) => "\\" + v),
            )
            .join("\n"),
      )
      .join("\n\n")
  );
}
