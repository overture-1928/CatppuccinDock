from typing import Literal

from pydantic import Field, field_validator

from . import store
from app.modules.base import GaugeOptions, Module, Options, Section, Widget
from app.schemas.proxmox import IntegrationData
from .router import router


class Overview(Options):
    metrics: list[Literal['cpu', 'memory', 'storage', 'nodes', 'vm', 'lxc']] = Field(
        ['cpu', 'memory', 'storage', 'nodes', 'vm', 'lxc'], min_length=1, max_length=6, title='표시 지표',
    )

    @field_validator('metrics')
    @classmethod
    def unique(cls, value):
        if len(set(value)) != len(value):
            raise ValueError('duplicate resource')
        return value


definition = Module(
    'proxmox', 'Proxmox VE', routers=(router,), settings=IntegrationData, connections=store.choices,
    sections=(Section('proxmox'),),
    widgets=(
        Widget('proxmox.overview', '종합 위젯', Overview, requires_integration=True, size=(6, 4)),
        Widget('proxmox.cpu', 'CPU 사용량', GaugeOptions, requires_integration=True),
        Widget('proxmox.memory', '메모리 사용량', GaugeOptions, requires_integration=True),
        Widget('proxmox.storage', '스토리지 사용량', GaugeOptions, requires_integration=True),
        Widget('proxmox.nodes', '노드 상태', requires_integration=True, size=(6, 4)),
        Widget('proxmox.vm', '가상 머신', requires_integration=True, size=(6, 4)),
        Widget('proxmox.lxc', 'LXC 컨테이너', requires_integration=True, size=(6, 4)),
    ),
)
