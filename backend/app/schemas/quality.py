"""Quality tests (FR-PUR-05, 06)."""

import datetime as dt

from pydantic import Field

from app.schemas.common import ApiModel
from app.schemas.refs import LotRef


class QualityTestOut(ApiModel):
    id: str
    lot: LotRef
    germination_pct: float
    purity_pct: float
    moisture_pct: float
    tested_on: dt.date
    tester: str
    retest_on: dt.date
    note: str
    #: The lot's newest test; only its retest date still counts (FR-PUR-06).
    latest: bool = False


class QualityTestCreate(ApiModel):
    """
    A new test. Numbers are checked by the service so every wrong field is named at once
    (details.fields) in the same words the web form shows.
    """

    lot_id: str = Field(default="", examples=["lot-37"])
    germination_pct: float = Field(examples=[86.5])
    purity_pct: float = Field(examples=[98.2])
    moisture_pct: float = Field(examples=[6.1])
    tested_on: dt.date | None = Field(default=None, examples=["2026-12-19"])
    retest_on: dt.date | None = Field(default=None, examples=["2027-03-19"])
    tester: str = Field(default="", max_length=80, examples=["Rubina Yasmin"])
    note: str = Field(default="", max_length=1000)
