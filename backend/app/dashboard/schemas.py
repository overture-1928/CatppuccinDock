from pydantic import BaseModel, ConfigDict, Field, model_validator


# Older backups could contain up to 100 tabs of 48 widgets each.
MAX_NEW_WIDGETS = 48
MAX_SAVED_WIDGETS = 100 * MAX_NEW_WIDGETS


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Layout(Strict):
    x: int = Field(ge=0, lt=12)
    y: int = Field(ge=0, le=120000)
    w: int = Field(ge=3, le=12)
    h: int = Field(ge=3, le=12)

    @model_validator(mode="after")
    def bounds(self):
        if self.x + self.w > 12:
            raise ValueError("Grid width exceeded")
        return self


class SavedWidget(Strict):
    widget_type: str = Field(min_length=3, max_length=80, pattern=r"^[a-z][a-z0-9_-]*\.[a-z0-9_.-]+$")
    title: str = Field(default="", max_length=80, pattern=r"^[^\x00-\x1f]*$")
    integration_id: str | None = Field(None, min_length=1, max_length=36)
    source_id: str | None = Field(None, min_length=1, max_length=36)
    schema_version: int = Field(1, ge=1)
    enabled: bool = True
    config: dict = Field(default_factory=dict, max_length=32)
    layout: Layout


class WidgetInput(SavedWidget):
    id: str | None = Field(None, min_length=1, max_length=36)


class RestoreWidget(Strict):
    revision: str = Field(pattern='^[a-f0-9]{64}$')
    id: str = Field(min_length=1, max_length=36)


class Dashboard(Strict):
    revision: str = Field(pattern='^[a-f0-9]{64}$')
    widgets: list[WidgetInput] = Field(max_length=MAX_SAVED_WIDGETS)


class BookmarkTile(Layout):
    side: bool | None = Field(None, exclude_if=lambda value: value is None)
    layer: int = Field(0, ge=0, le=10000, exclude_if=lambda value: not value)
    reading: int = Field(0, ge=0, le=10000, exclude_if=lambda value: not value)
    priority: str = Field("", pattern="^(keep|summary|page|)$", exclude_if=lambda value: not value)
    deck: str = Field("", pattern="^[a-zA-Z0-9_-]{0,48}$", exclude_if=lambda value: not value)
    locked: bool = Field(False, exclude_if=lambda value: not value)
    footer: bool = Field(False, exclude_if=lambda value: not value)
    i: str = Field(pattern=r'^[a-z][a-z0-9_-]{0,47}$')
    h: int = Field(ge=3, le=16)


class BookmarkGrid(Strict):
    base_revision: str | None = Field(None, max_length=36, exclude_if=lambda value: value is None)
    revision: str = Field(max_length=36)
    tiles: list[BookmarkTile] = Field(max_length=MAX_SAVED_WIDGETS + 100)

    @model_validator(mode='after')
    def unique_tiles(self):
        if len({tile.i for tile in self.tiles}) != len(self.tiles):
            raise ValueError('Duplicate bookmark widget')
        return self


class BookmarkWrite(BookmarkGrid):
    follow_common: bool = False
    create: SavedWidget | None = None


class BookmarkResult(BookmarkGrid):
    dashboard: Dashboard | None = None
