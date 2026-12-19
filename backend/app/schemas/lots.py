"""Lots, arrivals and bags (FR-PUR-02, FR-STK-01, 02, 06). Mirrors web/src/api/types/stock.ts."""

import datetime as dt
from typing import Literal

from pydantic import Field

from app.schemas.common import ApiModel, HistoryEntry, Named
from app.schemas.quality import QualityTestOut
from app.schemas.refs import LotRef

LotSaleStatus = Literal["open", "stopped", "recalled"]
#: The lot list's status filter: a sale status, or retest_due (retest within the warning window or overdue).
LotListFilter = Literal["open", "stopped", "recalled", "retest_due"]


class VarietyOut(ApiModel):
    id: str
    name: str
    #: The supplier's code; null for people who may not see suppliers (NFR-SEC-02).
    code: str | None


class LotOut(ApiModel):
    id: str
    lot_no: str
    crop: Named
    variety: VarietyOut
    #: Null for people who may not see suppliers (NFR-SEC-02).
    supplier: Named | None
    status: LotSaleStatus
    status_note: str
    #: From the lot's newest test (FR-PUR-06).
    germination_pct: float | None
    tested_on: dt.date | None
    retest_on: dt.date | None
    #: The retest date is within the warning window or past.
    retest_due: bool
    #: Seed still in bulk bags, kg with 3 decimals.
    bulk_kg: str
    packets_left: int
    arrivals: int
    #: Bags that still hold seed.
    bags: int
    first_arrival: dt.date


class ArrivalOut(ApiModel):
    id: str
    receipt_no: str
    date: dt.date
    received_kg: str
    left_kg: str
    bags: int


class BagArrivalRef(ApiModel):
    id: str
    date: dt.date
    receipt_no: str


class BagOut(ApiModel):
    id: str
    bag_no: str
    lot: LotRef
    arrival: BagArrivalRef
    location: Named
    kg: str
    received_kg: str
    parent_bag_no: str | None
    #: 1 = the next bag FIFO takes for this variety; 0 = empty (FR-STK-02).
    fifo_rank: int


class LotBatchOut(ApiModel):
    id: str
    number: str
    #: Sticker name and pack size, e.g. "Chili Ulka F1 10 g".
    item: str
    packed_on: dt.date
    made: int
    left: int


class LotStatusChange(ApiModel):
    status: LotSaleStatus
    note: str = Field(default="", max_length=500, examples=["Farmer complaint: weak germination. Stopped until the retest."])


class LotDetailOut(LotOut):
    arrivals_list: list[ArrivalOut]
    bags_list: list[BagOut]
    tests: list[QualityTestOut]
    batches: list[LotBatchOut]
    history: list[HistoryEntry]
