"""The dashboard's Seed Lots & QC panel, and the snapshot the hybrid web demo syncs from."""

import datetime as dt
from typing import Literal

from app.schemas.common import ApiModel, Named
from app.schemas.lots import LotSaleStatus
from app.schemas.refs import LotRef

AttentionReason = Literal["recalled", "stopped", "overdue", "due_soon", "low_germination", "untested"]


class QcLotCounts(ApiModel):
    total: int
    open: int
    stopped: int
    recalled: int
    #: Lots that still hold bulk seed or packets.
    with_stock: int


class QcRetestCounts(ApiModel):
    #: Open lots whose newest test's retest date has passed.
    overdue: int
    #: Open lots due within the warning window (7 days by default).
    due_soon: int
    #: Open lots with no test at all.
    untested: int
    warning_days: int


class QcGermination(ApiModel):
    #: Average of each open lot's newest germination result.
    average_pct: float | None
    #: Open lots below the threshold.
    low: int
    threshold_pct: float


class QcAttentionItem(ApiModel):
    lot: LotRef
    status: LotSaleStatus
    reason: AttentionReason
    germination_pct: float | None
    retest_on: dt.date | None
    #: Days until the retest; negative when overdue.
    days_to_retest: int | None


class QcRecentTest(ApiModel):
    id: str
    lot: LotRef
    germination_pct: float
    tested_on: dt.date
    tester: str
    low: bool


class QcCropGermination(ApiModel):
    crop: Named
    average_pct: float
    lots: int
    low: int


class QcOverview(ApiModel):
    as_of: dt.date
    lots: QcLotCounts
    retest: QcRetestCounts
    germination: QcGermination
    bulk_kg: str
    packets_left: int
    tests_last_30_days: int
    #: Lots that need someone today, most urgent first.
    attention: list[QcAttentionItem]
    recent_tests: list[QcRecentTest]
    by_crop: list[QcCropGermination]


# ---------------------------------------------------------------- hybrid demo sync


class SnapshotLot(ApiModel):
    id: str
    lot_no: str
    status: LotSaleStatus
    status_note: str


class SnapshotTest(ApiModel):
    id: str
    lot_id: str
    germination_pct: float
    purity_pct: float
    moisture_pct: float
    tested_on: dt.date
    tester: str
    retest_on: dt.date
    note: str


class SnapshotChange(ApiModel):
    id: str
    at: dt.datetime
    who: str
    record: str
    field: str
    before: str
    after: str
    why: str


class QcSnapshot(ApiModel):
    """Every lot's sale status, every test and the recent lot changes, for modules that keep their own copy."""

    generated_at: dt.datetime
    lots: list[SnapshotLot]
    tests: list[SnapshotTest]
    changes: list[SnapshotChange]
