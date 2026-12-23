from typing import Literal

from pydantic import Field, field_validator

from app.integrations.readings import Connection, number, service
from app.modules.base import Options, Widget


class Jellyfin(Connection):
    @field_validator('token')
    @classmethod
    def key(cls, token):
        if token and (not token.isascii() or any(c in token for c in '"\\, ')):
            raise ValueError('invalid API key')
        return token


class Library(Options):
    metric: Literal['movies', 'series', 'episodes', 'music'] = Field('movies', title='대표 항목')


class Playback(Options):
    include_paused: bool = Field(False, title='일시 정지한 세션 포함')


def collect(client, config, options):
    auth = 'MediaBrowser Client="CatppuccinDock", Device="Server", DeviceId="dock", Version="1", Token="' + client.secret + '"'
    counts = client.get('/Items/Counts', auth=auth)
    sessions = client.get('/Sessions', auth=auth)
    if not isinstance(sessions, list):
        raise ValueError('invalid sessions')
    playing = [s for s in sessions if s.get('NowPlayingItem')]
    paused = sum(bool((s.get('PlayState') or {}).get('IsPaused')) for s in playing)
    return {'movies': number(counts['MovieCount']), 'series': number(counts['SeriesCount']),
            'episodes': number(counts['EpisodeCount']), 'music': number(counts['SongCount']),
            'playing': len(playing) - paused, 'paused': paused,
            'transcoding': sum(bool(s.get('TranscodingInfo')) for s in playing)}


definition = service('jellyfin', 'Jellyfin', Jellyfin, collect, (
    Widget('jellyfin.library', '미디어 보관함', Library, requires_integration=True),
    Widget('jellyfin.playback', '실시간 재생', Playback, requires_integration=True),
), position=72)
