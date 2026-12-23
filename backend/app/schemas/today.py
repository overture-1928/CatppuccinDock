from datetime import date

from pydantic import BaseModel, ConfigDict, Field, field_validator


class TaskFields(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True, strict=True)
    name: str = Field(min_length=1, max_length=160, pattern=r'^[^\x00-\x1f]+$')
    important: bool = False
    due: str | None = Field(default=None, pattern=r'^\d{4}-\d{2}-\d{2}$')

    @field_validator('due')
    @classmethod
    def valid_date(cls, value):
        if value is not None:
            date.fromisoformat(value)
        return value


class ImportedTask(TaskFields):
    due: str = Field(pattern=r'^\d{4}-\d{2}-\d{2}$')


class TaskImport(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    tasks: list[ImportedTask] = Field(min_length=1, max_length=200)


class SavedTask(TaskFields):
    done: bool
