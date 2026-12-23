from datetime import date
from typing import Literal

from pydantic import Field, field_validator

from app.modules.base import Module, Options, Widget
from .today import router
from .music import router as music_router
from .workspace import router as workspace_router


class Note(Options):
    text: str = Field(min_length=1, max_length=2000, title='메모 내용')
    color: Literal['mauve', 'peach', 'green', 'blue'] = Field('mauve', title='강조색')

    @field_validator('text')
    @classmethod
    def note_content(cls, value):
        if not value.strip() or '\x00' in value:
            raise ValueError('invalid note')
        return value


class Countdown(Options):
    target_date: str = Field(title='목표 날짜', min_length=10, max_length=10, pattern=r'^\d{4}-\d{2}-\d{2}$')

    @field_validator('target_date')
    @classmethod
    def check_date(cls, value):
        date.fromisoformat(value)
        return value


class WorldClock(Options):
    zone: Literal[
        'Asia/Seoul', 'Asia/Tokyo', 'Asia/Shanghai', 'Asia/Taipei', 'Asia/Singapore', 'Asia/Bangkok',
        'Asia/Kolkata', 'Asia/Dubai', 'Australia/Sydney', 'Australia/Perth', 'Pacific/Auckland',
        'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Europe/Madrid', 'Africa/Cairo',
        'America/New_York', 'America/Toronto', 'America/Chicago', 'America/Denver',
        'America/Los_Angeles', 'America/Vancouver', 'America/Sao_Paulo', 'Pacific/Honolulu', 'UTC',
    ] = Field('Asia/Seoul', title='시간대')
    seconds: bool = Field(False, title='초 표시')


class AppShortcut(Options):
    display_mode: Literal["status", "count", "updated"] = "status"
    target_app: Literal[
        'kanban', 'calendar', 'habits', 'time', 'goals', 'wiki', 'journal', 'cards', 'library', 'feeds',
        'recipes', 'shopping', 'travel', 'contacts', 'assets', 'ledger', 'subscriptions', 'split', 'meetings',
        'decisions', 'map', 'runs', 'incidents', 'logs', 'snippets', 'whiteboard', 'data', 'diff', 'images', 'music',
    ] = Field('kanban', title='연결할 앱')


definition = Module('personal', '개인 앱', routers=(router, workspace_router, music_router), widgets=(
    Widget('personal.note', '빠른 메모', Note),
    Widget('personal.countdown', '디데이', Countdown),
    Widget('personal.clock', '세계 시계', WorldClock),
    Widget('personal.app', '앱 위젯', AppShortcut),
))
