"""
The dashboard's Seed Lots & QC panel (FR-INS-01) and the snapshot other modules sync from.

Every figure is worked out from the records on request (lots, ledgers, tests), never from a
stored counter, so the panel always agrees with the Lots, Quality tests and Recall screens.
"""

from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session, lazyload

from app.core.clock import today, utcnow
from app.core.config import get_settings
from app.core.units import bp_to_pct, mg_to_kg
from app.models import ChangeLog, Crop, Lot, QualityTest, Variety
from app.schemas.common import Named
from app.schemas.qc import (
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
from app.services.stock_queries import crop_name, lot_query, lot_ref

#: Most urgent first: a recall before a stop, an overdue retest before one coming up.
PRIORITY = {"recalled": 0, "stopped": 1, "overdue": 2, "low_germination": 3, "due_soon": 4, "untested": 5}
ATTENTION_LIMIT = 8


def overview(db: Session, actor: Actor, as_of: date | None = None) -> QcOverview:
    settings = get_settings()
    day = min(as_of or today(), today())
    horizon = day + timedelta(days=settings.retest_warning_days)
    threshold_bp = round(settings.low_germination_pct * 100)

    rows = db.execute(lot_query(as_of=day).stmt.order_by(Lot.lot_no)).all()
    counts = {"open": 0, "stopped": 0, "recalled": 0}
    overdue = due_soon = untested = low = with_stock = 0
    bulk_mg = packets = 0
    open_germination: list[int] = []
    by_crop: dict[str, dict] = {}
    attention: list[QcAttentionItem] = []

    for row in rows:
        lot: Lot = row.Lot
        counts[lot.status] = counts.get(lot.status, 0) + 1
        bulk_mg += int(row.bulk_mg)
        packets += int(row.packets_left)
        if int(row.bulk_mg) > 0 or int(row.packets_left) > 0:
            with_stock += 1
        ref = lot_ref(lot, row.Variety, row.Crop, actor.lang)
        days = (row.retest_on - day).days if row.retest_on else None

        reason: str | None = None
        if lot.status in ("recalled", "stopped"):
            reason = lot.status
        else:
            if row.germination_bp is None:
                untested += 1
                reason = "untested"
            else:
                open_germination.append(row.germination_bp)
                crop = by_crop.setdefault(row.Crop.id, {"crop": row.Crop, "values": [], "low": 0})
                crop["values"].append(row.germination_bp)
                if row.germination_bp < threshold_bp:
                    low += 1
                    crop["low"] += 1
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
                    lot=ref,
                    status=lot.status,
                    reason=reason,
                    germination_pct=bp_to_pct(row.germination_bp),
                    retest_on=row.retest_on,
                    days_to_retest=days,
                )
            )

    attention.sort(key=lambda a: (PRIORITY[a.reason], a.days_to_retest if a.days_to_retest is not None else 9999, a.lot.lot_no))

    recent = db.execute(
        select(QualityTest, Lot, Variety, Crop)
        .join(Lot, Lot.id == QualityTest.lot_id)
        .join(Variety, Variety.id == Lot.variety_id)
        .join(Crop, Crop.id == Variety.crop_id)
        .where(QualityTest.tested_on <= day)
        .order_by(QualityTest.tested_on.desc(), QualityTest.created_at.desc())
        .limit(5)
        .options(lazyload("*"))
    ).all()
    tests_30 = db.scalar(select(func.count(QualityTest.id)).where(QualityTest.tested_on > day - timedelta(days=30), QualityTest.tested_on <= day))

    def average(values: list[int]) -> float:
        return round(sum(values) / len(values) / 100, 1)

    return QcOverview(
        as_of=day,
        lots=QcLotCounts(total=len(rows), open=counts["open"], stopped=counts["stopped"], recalled=counts["recalled"], with_stock=with_stock),
        retest=QcRetestCounts(overdue=overdue, due_soon=due_soon, untested=untested, warning_days=settings.retest_warning_days),
        germination=QcGermination(
            average_pct=average(open_germination) if open_germination else None, low=low, threshold_pct=settings.low_germination_pct
        ),
        bulk_kg=mg_to_kg(bulk_mg),
        packets_left=packets,
        tests_last_30_days=int(tests_30 or 0),
        attention=attention[:ATTENTION_LIMIT],
        recent_tests=[
            QcRecentTest(
                id=r.QualityTest.id,
                lot=lot_ref(r.Lot, r.Variety, r.Crop, actor.lang),
                germination_pct=bp_to_pct(r.QualityTest.germination_bp) or 0.0,
                tested_on=r.QualityTest.tested_on,
                tester=r.QualityTest.tester,
                low=r.QualityTest.germination_bp < threshold_bp,
            )
            for r in recent
        ],
        by_crop=sorted(
            (
                QcCropGermination(
                    crop=Named(id=c["crop"].id, name=crop_name(c["crop"], actor.lang)),
                    average_pct=average(c["values"]),
                    lots=len(c["values"]),
                    low=c["low"],
                )
                for c in by_crop.values()
            ),
            key=lambda c: (c.average_pct, c.crop.name),
        ),
    )


def snapshot(db: Session, change_limit: int = 300) -> QcSnapshot:
    lots = db.scalars(select(Lot).order_by(Lot.lot_no).options(lazyload("*"))).all()
    tests = db.scalars(
        select(QualityTest).order_by(QualityTest.tested_on.desc(), QualityTest.created_at.desc(), QualityTest.id.desc()).options(lazyload("*"))
    ).all()
    changes = db.scalars(
        select(ChangeLog).where(ChangeLog.entity_type == "lot").order_by(ChangeLog.occurred_at.desc(), ChangeLog.id.desc()).limit(change_limit)
    ).all()
    return QcSnapshot(
        generated_at=utcnow(),
        lots=[SnapshotLot(id=lot.id, lot_no=lot.lot_no, status=lot.status, status_note=lot.status_note) for lot in lots],
        tests=[
            SnapshotTest(
                id=t.id,
                lot_id=t.lot_id,
                germination_pct=bp_to_pct(t.germination_bp) or 0.0,
                purity_pct=bp_to_pct(t.purity_bp) or 0.0,
                moisture_pct=bp_to_pct(t.moisture_bp) or 0.0,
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
