"""
Query building blocks shared by lots, quality, recall and the dashboard.

Stock is never stored as a total (FR-STK-01): a bag's seed is SUM(bag_movements.delta_mg) and
a batch's packets SUM(batch_movements.delta_packets). A lot's current test result is its newest
test, picked with a ROW_NUMBER() window, so every list, filter and count agrees on it.
"""

from dataclasses import dataclass
from datetime import date

from sqlalchemy import ColumnElement, Row, Select, Subquery, case, func, or_, select
from sqlalchemy.orm import InstrumentedAttribute

from app.core.clock import today
from app.core.units import bp_to_pct, mg_to_kg
from app.models import Bag, BagMovement, BatchMovement, Crop, Lot, LotArrival, PackBatch, QualityTest, Supplier, Variety
from app.schemas.common import Named
from app.schemas.lots import LotOut, VarietyOut
from app.schemas.refs import LotRef
from app.services.actor import Actor, Lang

#: A lot's tests, newest first: latest test day, then the one recorded last. The first is the current result (FR-PUR-06).
NEWEST_TEST_FIRST = (QualityTest.tested_on.desc(), QualityTest.created_at.desc(), QualityTest.id.desc())


def crop_name(crop: Crop, lang: Lang) -> str:
    return crop.name_bn if lang == "bn" else crop.name


def text_search(text: str, *columns: InstrumentedAttribute[str]) -> ColumnElement[bool]:
    """Rows where any of the columns contains the text, ignoring case; %, _ and \\ match literally."""
    escaped = text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return or_(*(column.ilike(f"%{escaped}%", escape="\\") for column in columns))


def bag_balances() -> Subquery:
    """bag_id → milligrams still in the bag."""
    return select(BagMovement.bag_id.label("bag_id"), func.sum(BagMovement.delta_mg).label("mg")).group_by(BagMovement.bag_id).subquery("bag_balance")


def batch_balances() -> Subquery:
    """batch_id → packets still in the batch."""
    return (
        select(BatchMovement.batch_id.label("batch_id"), func.sum(BatchMovement.delta_packets).label("packets"))
        .group_by(BatchMovement.batch_id)
        .subquery("batch_balance")
    )


def test_rank():
    """1 for each lot's newest test."""
    return func.row_number().over(partition_by=QualityTest.lot_id, order_by=NEWEST_TEST_FIRST)


def latest_tests(as_of: date | None = None) -> Subquery:
    """Each lot's newest test (optionally as it stood on a past day)."""
    ranked = select(
        QualityTest.lot_id.label("lot_id"),
        QualityTest.germination_bp.label("germination_bp"),
        QualityTest.tested_on.label("tested_on"),
        QualityTest.retest_on.label("retest_on"),
        test_rank().label("rn"),
    )
    if as_of is not None:
        ranked = ranked.where(QualityTest.tested_on <= as_of)
    sub = ranked.subquery("ranked_tests")
    return select(sub.c.lot_id, sub.c.germination_bp, sub.c.tested_on, sub.c.retest_on).where(sub.c.rn == 1).subquery("latest_test")


@dataclass(frozen=True)
class LotQuery:
    """The lot select with every figure the screens show, plus the latest-test subquery for filters."""

    stmt: Select
    latest: Subquery


def lot_query(as_of: date | None = None) -> LotQuery:
    bags = bag_balances()
    lot_bulk = (
        select(
            Bag.lot_id.label("lot_id"),
            func.coalesce(func.sum(bags.c.mg), 0).label("bulk_mg"),
            func.coalesce(func.sum(case((bags.c.mg > 0, 1), else_=0)), 0).label("bags_with_stock"),
        )
        .select_from(Bag)
        .outerjoin(bags, bags.c.bag_id == Bag.id)
        .group_by(Bag.lot_id)
        .subquery("lot_bulk")
    )
    batches = batch_balances()
    lot_packets = (
        select(PackBatch.lot_id.label("lot_id"), func.coalesce(func.sum(batches.c.packets), 0).label("packets_left"))
        .select_from(PackBatch)
        .outerjoin(batches, batches.c.batch_id == PackBatch.id)
        .group_by(PackBatch.lot_id)
        .subquery("lot_packets")
    )
    lot_arrivals = (
        select(
            LotArrival.lot_id.label("lot_id"),
            func.count(LotArrival.id).label("arrivals"),
            func.min(LotArrival.received_on).label("first_arrival"),
        )
        .group_by(LotArrival.lot_id)
        .subquery("lot_arrival_stats")
    )
    latest = latest_tests(as_of)
    stmt = (
        select(
            Lot,
            Variety,
            Crop,
            Supplier,
            func.coalesce(lot_bulk.c.bulk_mg, 0).label("bulk_mg"),
            func.coalesce(lot_bulk.c.bags_with_stock, 0).label("bags_with_stock"),
            func.coalesce(lot_packets.c.packets_left, 0).label("packets_left"),
            func.coalesce(lot_arrivals.c.arrivals, 0).label("arrivals"),
            lot_arrivals.c.first_arrival,
            latest.c.germination_bp,
            latest.c.tested_on,
            latest.c.retest_on,
        )
        .join(Variety, Variety.id == Lot.variety_id)
        .join(Crop, Crop.id == Variety.crop_id)
        .join(Supplier, Supplier.id == Variety.supplier_id)
        .outerjoin(lot_bulk, lot_bulk.c.lot_id == Lot.id)
        .outerjoin(lot_packets, lot_packets.c.lot_id == Lot.id)
        .outerjoin(lot_arrivals, lot_arrivals.c.lot_id == Lot.id)
        .outerjoin(latest, latest.c.lot_id == Lot.id)
    )
    return LotQuery(stmt=stmt, latest=latest)


def lot_ref(lot: Lot, variety: Variety, crop: Crop, lang: Lang) -> LotRef:
    return LotRef(id=lot.id, lot_no=lot.lot_no, variety=variety.name, crop=crop_name(crop, lang))


def lot_out(row: Row, actor: Actor, horizon: date) -> LotOut:
    """One row of lot_query() as the API shows it; supplier details only for those who may see them."""
    lot: Lot = row.Lot
    variety: Variety = row.Variety
    crop: Crop = row.Crop
    supplier: Supplier = row.Supplier
    return LotOut(
        id=lot.id,
        lot_no=lot.lot_no,
        crop=Named(id=crop.id, name=crop_name(crop, actor.lang)),
        variety=VarietyOut(id=variety.id, name=variety.name, code=variety.supplier_code if actor.sees_suppliers else None),
        supplier=Named(id=supplier.id, name=supplier.name) if actor.sees_suppliers else None,
        status=lot.status,
        status_note=lot.status_note,
        germination_pct=None if row.germination_bp is None else bp_to_pct(row.germination_bp),
        tested_on=row.tested_on,
        retest_on=row.retest_on,
        retest_due=row.retest_on is not None and row.retest_on <= horizon,
        bulk_kg=mg_to_kg(int(row.bulk_mg)),
        packets_left=int(row.packets_left),
        arrivals=int(row.arrivals),
        bags=int(row.bags_with_stock),
        first_arrival=row.first_arrival or today(),
    )
