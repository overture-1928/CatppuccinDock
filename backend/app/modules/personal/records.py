"""Version one of the portable workspace record formats."""
from calendar import monthrange
from datetime import date
from typing import Annotated, Literal
from urllib.parse import urlsplit

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, TypeAdapter, model_validator


def valid_day(value: str):
    date.fromisoformat(value)
    return value


Day = Annotated[str, Field(pattern=r'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'), AfterValidator(valid_day)]
Hour = Annotated[str, Field(pattern=r'^([01][0-9]|2[0-3]):[0-5][0-9]$')]
Label = Annotated[str, Field(max_length=200)]
Key = Annotated[str, Field(pattern='^[a-zA-Z0-9_-]{1,64}$')]
Stamp = Annotated[int, Field(ge=0, le=253402300799999)]
Amount = Annotated[int, Field(ge=0, le=1_000_000_000_000)]
Count = Annotated[int, Field(ge=1, le=1000000)]


class Strict(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True, str_max_length=50000, allow_inf_nan=False)


class Item(Strict):
    id: Key
    title: Label = Field(min_length=1, pattern=r'\S')


class Card(Item):
    entered: Day | None = Field(None, exclude_if=lambda value: not value)
    project: Label
    stage: Literal['대기', '진행', '검토', '완료']
    body: str = ''
    due: Day | Literal[''] = ''


class Occurrence(Strict):
    title: Label = Field(min_length=1, pattern=r'\S')
    time: Hour
    minutes: int = Field(ge=1, le=1440)
    place: Label = ''


class Event(Item):
    day: Day
    time: Hour
    minutes: Count
    repeat: Literal['한 번', '매주', '매월']
    place: Label = ''
    exceptions: dict[Day, Occurrence | None] = Field(
        default_factory=dict, max_length=1000, exclude_if=lambda values: not values,
    )

    @model_validator(mode='after')
    def validate_dates(self):
        start = date.fromisoformat(self.day)
        for key in self.exceptions:
            target = date.fromisoformat(key)
            if self.repeat == '한 번' or target < start:
                raise ValueError('not a recurring date')
            if self.repeat == '매주' and start.weekday() != target.weekday():
                raise ValueError('not a weekly occurrence')
            if self.repeat == '매월' and target.day != min(start.day, monthrange(target.year, target.month)[1]):
                raise ValueError('not a monthly occurrence')
        return self


class Habit(Item):
    target: int = Field(ge=1, le=7)
    days: list[Day] = Field(default_factory=list, max_length=5000)


class Session(Item):
    project: Label
    day: Day
    seconds: Amount
    start: Stamp = 0


class Goal(Item):
    target: Count
    unit: Label
    due: Day
    progress: dict[Day, Amount] = Field(default_factory=dict)


class Meeting(Item):
    day: Day
    people: Label
    body: str
    decisions: str
    actions: str


class Page(Item):
    aliases: list[Annotated[str,Field(min_length=1,max_length=200,pattern=r"\S")]] = Field(default_factory=list,max_length=30,exclude_if=lambda value:not value)
    body: str
    section: Label
    versions: list[str] = Field(default_factory=list, max_length=5)


class Journal(Item):
    day: Day
    mood: int = Field(ge=1, le=5)
    body: str


class Flashcard(Item):
    deck: Label
    answer: str
    due: Day
    interval: int = Field(default=0, ge=0, le=365)


class Book(Item):
    author: Label
    total: Count
    page: Amount = 0
    quotes: str = ''


class Recipe(Item):
    servings: Count
    ingredients: str
    body: str


class Grocery(Item):
    shop: Label
    quantity: Label
    done: bool = False


class Transaction(Item):
    bank: Label = Field("",exclude_if=lambda v:not v)
    reference: Label = Field("",exclude_if=lambda v:not v)
    day: Day
    kind: Literal['수입', '지출', '예산']
    category: Label
    amount: Amount


class Subscription(Item):
    first: Day
    cycle: Literal['월간', '연간']
    amount: Amount
    paused: bool = False


class Expense(Item):
    group: Label
    paid: Label
    people: Label
    amount: Amount

    @model_validator(mode='after')
    def participants(self):
        if not any(part.strip() for part in self.people.split(',')) or not self.paid.strip():
            raise ValueError('Missing participants')
        return self


class Trip(Item):
    day: Day
    time: Hour
    trip: Label
    city: Label
    cost: Amount
    body: str = ''
    packing: str = ''
    packed: list[str] = Field(default_factory=list)


class Contact(Item):
    company: Label
    phone: Label
    email: Label
    birthday: Day | Literal[''] = ''
    history: list[str] = Field(default_factory=list)


class Asset(Item):
    location: Label
    quantity: Amount
    minimum: Amount
    warranty: Day | Literal[''] = ''
    history: list[str] = Field(default_factory=list)


class Node(Item):
    link: Label
    parent: Label = ''


class Runbook(Item):
    steps: str = Field(pattern=r'\S')
    due: Day
    interval: Count
    checked: list[str] = Field(default_factory=list)
    history: list[Day] = Field(default_factory=list)


class Incident(Item):
    link: Label
    severity: Literal['경미', '주의', '심각']
    start: Stamp
    end: Stamp = 0
    history: list[str] = Field(default_factory=list)


class Feed(Item):
    url: str = Field(max_length=2048)
    read: list[str] = Field(default_factory=list, max_length=500)

    @model_validator(mode='after')
    def public_url(self):
        address = urlsplit(self.url)
        if address.scheme not in ('http', 'https') or not address.hostname or address.username is not None:
            raise ValueError('Invalid feed address')
        return self


class Snippet(Item):
    language: Label
    body: str
    tags: Label


class Decision(Item):
    options: str
    criteria: str
    scores: dict[Key, int] = Field(default_factory=dict, max_length=400)

    @model_validator(mode='after')
    def range_check(self):
        if any(not 1 <= score <= 5 for score in self.scores.values()):
            raise ValueError('Score out of bounds')
        return self


class Shape(Strict):
    kind: Literal['box', 'circle', 'arrow', 'pen', 'text']
    points: list[Annotated[float, Field(ge=0, le=1000)]] = Field(min_length=4, max_length=4000)
    color: str = Field(pattern=r'^#[a-fA-F0-9]{6}$')
    text: Label = ''


class Drawing(Item):
    shapes: list[Shape] = Field(max_length=500)


MODELS = {
    'kanban': Card, 'calendar': Event, 'habits': Habit, 'time': Session, 'goals': Goal, 'meetings': Meeting,
    'wiki': Page, 'journal': Journal, 'cards': Flashcard, 'library': Book, 'recipes': Recipe, 'shopping': Grocery,
    'ledger': Transaction, 'subscriptions': Subscription, 'split': Expense, 'travel': Trip, 'contacts': Contact,
    'assets': Asset, 'map': Node, 'runs': Runbook, 'incidents': Incident, 'feeds': Feed, 'snippets': Snippet,
    'decisions': Decision, 'whiteboard': Drawing,
}
FORMATS = {name: TypeAdapter(list[model]) for name, model in MODELS.items()}
