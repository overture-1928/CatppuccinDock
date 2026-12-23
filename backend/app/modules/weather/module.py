from .router import router
from app.modules.base import Module, Widget

definition = Module('weather', '날씨', routers=(router,), widgets=(Widget('weather.current', '현재 날씨'),))
