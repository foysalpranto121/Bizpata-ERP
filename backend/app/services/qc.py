"""
The dashboard's Seed Lots & QC panel (FR-INS-01) and the snapshot other modules sync from.

Every figure is worked out from the records on request (lots, ledgers, tests), never from a
stored counter, so the panel always agrees with the Lots, Quality tests and Recall screens.
"""

from collections import Counter
from dataclasses import dataclass, field
from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.clock import today, utcnow, warning_horizon
from app.core.config import get_settings
from app.core.units import BP_PER_PCT, bp_to_pct, mg_to_kg
from app.models import ChangeLog, Crop, Lot, LotStatus, QualityTest, Variety
from app.schemas.common import Named
from app.schemas.qc import (
    AttentionReason,
    QcAttentionItem,
    QcCropGermination,
    QcGermination,
    QcLotCounts,
    QcOverview,
    QcRecentTest,
    QcRetestCounts,
    QcSnapshot,
    SnapshotChange,
    SnapshotLot,
    SnapshotTest,
)
from app.services.actor import Actor
from app.services.quality import is_low_germination
from app.services.stock_queries import NEWEST_TEST_FIRST, crop_name, lot_query, lot_ref

#: Most urgent first: a recall before a stop, an overdue retest before one coming up.
PRIORITY: dict[AttentionReason, int] = {"recalled": 0, "stopped": 1, "overdue": 2, "low_germination": 3, "due_soon": 4, "untested": 5}
ATTENTION_LIMIT = 8
RECENT_TESTS = 5
#: Lot changes the snapshot carries, newest first.
SNAPSHOT_CHANGES = 300


@dataclass
class _CropTally:
    crop: Crop
    germination_bp: list[int] = field(default_factory=list)
    low: int = 0


def _average_pct(values: list[int]) -> float:
    return round(sum(values) / len(values) / BP_PER_PCT, 1)


def overview(db: Session, actor: Actor, as_of: date | None = None) -> QcOverview:
    settings = get_settings()
    day = min(as_of or today(), today())
    horizon = warning_horizon(day)

    rows = db.execute(lot_query(as_of=day).stmt.order_by(Lot.lot_no)).all()
    statuses = Counter(row.Lot.status for row in rows)
    overdue = due_soon = untested = low = 0
    open_germination: list[int] = []
    crops: dict[str, _CropTally] = {}
    attention: list[QcAttentionItem] = []

    for row in rows:
        lot: Lot = row.Lot
        reason: AttentionReason | None = None
        if lot.status != LotStatus.OPEN:
            reason = lot.status
        else:
            if row.germination_bp is None:
                untested += 1
                reason = "untested"
            else:
                open_germination.append(row.germination_bp)
                tally = crops.setdefault(row.Crop.id, _CropTally(row.Crop))
                tally.germination_bp.append(row.germination_bp)
                if is_low_germination(row.germination_bp):
                    low += 1
                    tally.low += 1
                    reason = "low_germination"
            if row.retest_on is not None and row.retest_on < day:
                overdue += 1
                reason = "overdue"
            elif row.retest_on is not None and row.retest_on <= horizon:
                due_soon += 1
                reason = reason or "due_soon"
        if reason:
            attention.append(
                QcAttentionItem(
                    lot=lot_ref(lot, row.Variety, row.Crop, actor.lang),
                    status=lot.status,
                    reason=reason,
                    germination_pct=None if row.germination_bp is None else bp_to_pct(row.germination_bp),
                    retest_on=row.retest_on,
                    days_to_retest=(row.retest_on - day).days if row.retest_on else None,
                )
            )
    attention.sort(key=lambda a: (PRIORITY[a.reason], a.days_to_retest if a.days_to_retest is not None else 9999, a.lot.lot_no))

    recent = db.execute(
        select(QualityTest, Lot, Variety, Crop)
        .join(Lot, Lot.id == QualityTest.lot_id)
        .join(Variety, Variety.id == Lot.variety_id)
        .join(Crop, Crop.id == Variety.crop_id)
        .where(QualityTest.tested_on <= day)
        .order_by(*NEWEST_TEST_FIRST)
        .limit(RECENT_TESTS)
    ).all()
    tests_30 = db.scalar(select(func.count(QualityTest.id)).where(QualityTest.tested_on > day - timedelta(days=30), QualityTest.tested_on <= day))

    return QcOverview(
        as_of=day,
        lots=QcLotCounts(
            total=len(rows),
            open=statuses[LotStatus.OPEN],
            stopped=statuses[LotStatus.STOPPED],
            recalled=statuses[LotStatus.RECALLED],
            with_stock=sum(1 for row in rows if row.bulk_mg > 0 or row.packets_left > 0),
        ),
        retest=QcRetestCounts(overdue=overdue, due_soon=due_soon, untested=untested, warning_days=settings.retest_warning_days),
        germination=QcGermination(
            average_pct=_average_pct(open_germination) if open_germination else None,
            low=low,
            threshold_pct=settings.low_germination_pct,
        ),
        bulk_kg=mg_to_kg(sum(int(row.bulk_mg) for row in rows)),
        packets_left=sum(int(row.packets_left) for row in rows),
        tests_last_30_days=int(tests_30 or 0),
        attention=attention[:ATTENTION_LIMIT],
        recent_tests=[
            QcRecentTest(
                id=r.QualityTest.id,
                lot=lot_ref(r.Lot, r.Variety, r.Crop, actor.lang),
                germination_pct=bp_to_pct(r.QualityTest.germination_bp),
                tested_on=r.QualityTest.tested_on,
                tester=r.QualityTest.tester,
                low=is_low_germination(r.QualityTest.germination_bp),
            )
            for r in recent
        ],
        by_crop=sorted(
            (
                QcCropGermination(
                    crop=Named(id=t.crop.id, name=crop_name(t.crop, actor.lang)),
                    average_pct=_average_pct(t.germination_bp),
                    lots=len(t.germination_bp),
                    low=t.low,
                )
                for t in crops.values()
            ),
            key=lambda c: (c.average_pct, c.crop.name),
        ),
    )


def snapshot(db: Session) -> QcSnapshot:
    lots = db.scalars(select(Lot).order_by(Lot.lot_no)).all()
    tests = db.scalars(select(QualityTest).order_by(*NEWEST_TEST_FIRST)).all()
    changes = db.scalars(
        select(ChangeLog).where(ChangeLog.entity_type == "lot").order_by(ChangeLog.occurred_at.desc(), ChangeLog.id.desc()).limit(SNAPSHOT_CHANGES)
    ).all()
    return QcSnapshot(
        generated_at=utcnow(),
        lots=[SnapshotLot(id=lot.id, lot_no=lot.lot_no, status=lot.status, status_note=lot.status_note) for lot in lots],
        tests=[
            SnapshotTest(
                id=t.id,
                lot_id=t.lot_id,
                germination_pct=bp_to_pct(t.germination_bp),
                purity_pct=bp_to_pct(t.purity_bp),
                moisture_pct=bp_to_pct(t.moisture_bp),
                tested_on=t.tested_on,
                tester=t.tester,
                retest_on=t.retest_on,
                note=t.note,
            )
            for t in tests
        ],
        changes=[
            SnapshotChange(
                id=f"live-ch-{c.id}",
                at=c.occurred_at,
                who=c.actor_name,
                record=c.entity_label,
                field=c.field,
                before=c.before_value,
                after=c.after_value,
                why=c.reason,
            )
            for c in changes
        ],
    )
