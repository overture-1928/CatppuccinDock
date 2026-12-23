from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field, HttpUrl, field_validator, model_validator
from app.schemas.portal import IconColor, IconName


class PreviewData(BaseModel):
    model_config = ConfigDict(extra='forbid')
    url: HttpUrl = Field(max_length=2048)

    @field_validator('url')
    @classmethod
    def no_credentials(cls,value):
        if value.username or value.password: raise ValueError('주소에 아이디·비밀번호를 포함할 수 없습니다.')
        return value


class FavoriteData(BaseModel):
    model_config = ConfigDict(extra='forbid')
    favorite: bool


class FavoriteSelection(FavoriteData):
    ids: list[Annotated[str, Field(min_length=1, max_length=36)]] = Field(min_length=1, max_length=500)

    @field_validator("ids")
    @classmethod
    def unique(cls, ids):
        if len(ids) != len(set(ids)):
            raise ValueError("duplicate bookmark")
        return ids


class VisitSelection(BaseModel):
    model_config = ConfigDict(extra='forbid')
    visits: dict[Annotated[str, Field(min_length=1, max_length=36)],
                 Annotated[float, Field(gt=0, allow_inf_nan=False)]] = Field(min_length=1, max_length=500)


class BulkData(BaseModel):
    model_config = ConfigDict(extra='forbid')
    ids: list[str] = Field(min_length=1,max_length=500)
    action: Literal['move','icon','delete']
    expected_categories: dict[str, str] | None = Field(None, max_length=500)
    expected_duplicates: dict[
        Annotated[str, Field(min_length=1, max_length=36)],
        Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")],
    ] | None = Field(None, min_length=1, max_length=500)
    category_id: str | None = Field(default=None,min_length=1,max_length=36)
    icon: IconName | None = None
    icon_color: IconColor = 'auto'

    @model_validator(mode='after')
    def scope(self):
        if len(self.ids)!=len(set(self.ids)) or any(not 1<=len(value)<=36 for value in self.ids): raise ValueError('중복 없이 북마크를 선택하세요.')
        if self.expected_duplicates is not None and (
            self.action != 'delete' or not set(self.expected_duplicates).issubset(self.ids)
        ):
            raise ValueError('선택한 북마크의 중복 그룹을 확인하세요.')
        if self.action=='move' and not self.category_id: raise ValueError('이동할 카테고리를 선택하세요.')
        if self.action=='icon' and not self.icon: raise ValueError('아이콘을 선택하세요.')
        return self
