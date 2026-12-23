"""Typed account inventories. Cross references never grant access to a connection."""

from datetime import date
from ipaddress import IPv4Network, IPv4Address
from typing import Annotated, Literal
from fastapi import Depends
from pydantic import Field, model_validator
from app.api.dependencies import require_user
from app.db.models import User
from ..schemas import Key, Name, Strict
from ..workspace.wave import router, write, read_book, save_book, Revision

Note = Annotated[str, Field(max_length=800)]
Text = Annotated[str, Field(max_length=180, pattern=r"^[^\x00-\x1f]*$")]
Ref = Key | Literal[""]
Amount = Annotated[float, Field(ge=0, le=1e12, allow_inf_nan=False)]


class Entry(Strict):
    id: Key
    name: Name
    note: Note = ""


class Machine(Entry):
    role: Literal["서버", "스위치", "라우터", "NAS", "기타"]
    cpu: Amount
    ram: Amount
    vlans: Text = ""
    rack: Text = ""


class Instance(Entry):
    host: Key
    role: Literal["VM", "컨테이너", "프로세스"]
    cpu: Amount
    ram: Amount
    vlan: int = Field(0, ge=0, le=4094)
    service: Ref = ""
    metric: Ref = ""
    domain: Text = ""
    needs: Ref = ""


class Wire(Entry):
    left: Key
    right: Key
    port: Name
    target: Name
    vlan: int = Field(0, ge=0, le=4094)


class Network(Entry):
    cidr: Text


class Address(Entry):
    net: Key
    ip: Text
    status: Literal["할당", "예약"]
    host: Ref = ""


class Volume(Entry):
    host: Key
    role: Literal["디스크", "풀", "데이터셋", "볼륨"]
    parent: Ref = ""
    extra: Ref = ""
    size: Amount
    used: Amount
    guest: Ref = ""


class Observer(Entry):
    guest: Key
    source: Key


class Release(Entry):
    guest: Key
    image: Text
    tag: Name
    next: Name
    step: int = Field(ge=1, le=9999)
    state: Literal["검토", "승인", "적용", "보류"]


class Atlas(Revision):
    machines: list[Machine] = Field(default_factory=list, max_length=200)
    instances: list[Instance] = Field(default_factory=list, max_length=400)
    wires: list[Wire] = Field(default_factory=list, max_length=600)
    nets: list[Network] = Field(default_factory=list, max_length=120)
    ips: list[Address] = Field(default_factory=list, max_length=2000)
    volumes: list[Volume] = Field(default_factory=list, max_length=500)
    observers: list[Observer] = Field(default_factory=list, max_length=400)
    releases: list[Release] = Field(default_factory=list, max_length=500)

    @model_validator(mode="after")
    def links(self):
        validate_ids(self)
        hosts = {v.id for v in self.machines}
        guests = {v.id: v for v in self.instances}
        nets = {v.id: IPv4Network(v.cidr) for v in self.nets}
        volumes = {v.id: v for v in self.volumes}
        ports = set()
        for item in self.machines:
            if item.vlans and not all(
                s.strip().isascii() and s.strip().isdigit() and 0 < int(s) <= 4094
                for s in item.vlans.split(",")
            ):
                raise ValueError("VLAN")
        for v in self.instances:
            if v.host not in hosts or v.needs and v.needs not in guests:
                raise ValueError("host")
            s = v
            seen = set()
            while s and s.id not in seen:
                seen.add(s.id)
                s = guests.get(s.needs)
            if s:
                raise ValueError("cycle")
        for v in self.wires:
            for host, port in ((v.left, v.port), (v.right, v.target)):
                pair = host, port.casefold()
                if host not in hosts or pair in ports:
                    raise ValueError("port")
                ports.add(pair)
        for v in self.ips:
            subnet = nets.get(v.net)
            a = IPv4Address(v.ip)
            if (
                not subnet
                or a not in subnet
                or (
                    subnet.prefixlen < 31
                    and a in (subnet.network_address, subnet.broadcast_address)
                )
                or v.host
                and v.host not in hosts
            ):
                raise ValueError("ip")
        for v in self.volumes:
            rank = ["디스크", "풀", "데이터셋", "볼륨"]
            if (
                v.used > v.size
                or v.host not in hosts
                or v.guest
                and v.guest not in guests
                or (v.extra and v.extra == v.parent)
            ):
                raise ValueError("volume")
            for k in (v.parent, v.extra):
                if k and (
                    k not in volumes
                    or rank.index(volumes[k].role) >= rank.index(v.role)
                ):
                    raise ValueError("storage order")
        if any(v.guest not in guests for v in self.observers + self.releases):
            raise ValueError("unknown service")
        return self


def validate_ids(book):
    for key, rows in book:
        if isinstance(rows, list) and len({v.id for v in rows}) != len(rows):
            raise ValueError("duplicate")


def register_book(name, schema):
    def get(user: User = Depends(require_user)):
        return read_book(user.id, name, schema)

    def put(body: schema, user: User = Depends(require_user)):
        return save_book(user.id, name, body)

    router.add_api_route("/" + name, get, methods=["GET"], name=name + "_read")
    router.add_api_route(
        "/" + name, put, methods=["PUT"], dependencies=write, name=name + "_save"
    )


register_book("atlas", Atlas)


class ServiceVisit(Strict):
    id: Key
    day: date
    kind: Literal["점검", "부품 교체", "수리", "업그레이드"]
    note: Name


class Equipment(Strict):
    id: Key
    name: Name
    host: Ref = ""
    installed: date | None = None
    warranty: date | None = None
    due: date | None = None
    visits: list[ServiceVisit] = Field(default_factory=list, max_length=200)

    @model_validator(mode="after")
    def validate_dates(self):
        validate_ids(self)
        if self.installed and any(
            day and day < self.installed for day in [self.warranty, self.due, *(v.day for v in self.visits)]
        ):
            raise ValueError("설치일 이후 날짜를 선택하세요.")
        return self


class Fleet(Revision):
    equipment: list[Equipment] = Field(default_factory=list, max_length=200)

    @model_validator(mode="after")
    def check_equipment(self):
        validate_ids(self)
        return self


register_book("fleet", Fleet)


class Disk(Strict):
    name: Name
    status: int
    temp: float | None
    hours: float | None
    wear: float | None


class Sample(Strict):
    at: int = Field(ge=0, le=253402300799999)
    items: list[Disk] = Field(max_length=150)


class Baselines(Revision):
    sources: dict[Key, Sample] = Field(default_factory=dict, max_length=80)


register_book("baselines", Baselines)
