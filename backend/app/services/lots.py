"""Lots and bags: list, detail, sale status (FR-PUR-02, FR-STK-01, 02, 06, FR-PUR-07)."""

from collections.abc import Collection, Sequence
from dataclasses import dataclass

from fastapi.responses import Response
from sqlalchemy import Row, Select, func, select
from sqlalchemy.orm import Session
from sqlalchemy.orm.exc import StaleDataError

from app.core.clock import warning_horizon
from app.core.errors import AppError, check, not_found
from app.core.units import mg_to_kg
from app.models import (
    Bag,
    ChangeLog,
    Crop,
    Item,
    Lot,
    LotArrival,
    LotStatus,
    PackBatch,
    QualityTest,
    SellingName,
    Variety,
    WarehouseLocation,
)
from app.schemas.common import HistoryEntry, Named, Page
from app.schemas.lots import ArrivalOut, BagArrivalRef, BagOut, LotBatchOut, LotDetailOut, LotListFilter, LotOut, LotStatusChange
from app.services import audit
from app.services.actor import Actor
from app.services.exports import csv_response
from app.services.paging import PageRequest, count_rows, page_of
from app.services.quality import test_out
from app.services.stock_queries import NEWEST_TEST_FIRST, bag_balances, batch_balances, lot_out, lot_query, lot_ref, text_search

#: Allowed sale-status changes. A recalled lot can only be reopened (after a clean retest).
TRANSITIONS: dict[LotStatus, set[LotStatus]] = {
    LotStatus.OPEN: {LotStatus.STOPPED, LotStatus.RECALLED},
    LotStatus.STOPPED: {LotStatus.OPEN, LotStatus.RECALLED},
    LotStatus.RECALLED: {LotStatus.OPEN},
}


@dataclass(frozen=True)
class LotFilters:
    q: str = ""
    crop_id: str | None = None
    variety_id: str | None = None
    status: LotListFilter | None = None


def _filtered_lots(actor: Actor, filters: LotFilters) -> Select:
    lq = lot_query()
    stmt = lq.stmt
    if filters.q:
        columns = [Lot.lot_no, Variety.name, Crop.name, Crop.name_bn]
        # Officers may not search by what they may not see (NFR-SEC-02).
        if actor.sees_suppliers:
            columns.append(Variety.supplier_code)
        stmt = stmt.where(text_search(filters.q, *columns))
    if filters.crop_id:
        stmt = stmt.where(Variety.crop_id == filters.crop_id)
    if filters.variety_id:
        stmt = stmt.where(Lot.variety_id == filters.variety_id)
    if filters.status == "retest_due":
        stmt = stmt.where(lq.latest.c.retest_on <= warning_horizon())
    elif filters.status:
        stmt = stmt.where(Lot.status == filters.status)
    return stmt.order_by(Lot.lot_no)


def list_lots(db: Session, actor: Actor, filters: LotFilters, page: PageRequest) -> Page[LotOut]:
    stmt = _filtered_lots(actor, filters)
    horizon = warning_horizon()
    rows = db.execute(page_of(stmt, page)).all()
    if filters.q:
        audit.log_activity(db, actor, "search", f"Lots “{filters.q}”")
        db.commit()
    return Page[LotOut](items=[lot_out(row, actor, horizon) for row in rows], total=count_rows(db, stmt))


def export_lots(db: Session, actor: Actor, filters: LotFilters) -> Response:
    horizon = warning_horizon()
    rows = [lot_out(row, actor, horizon) for row in db.execute(_filtered_lots(actor, filters)).all()]
    columns = [
        ("Lot", lambda lot: lot.lot_no),
        ("Crop", lambda lot: lot.crop.name),
        ("Variety", lambda lot: lot.variety.name),
        ("Status", lambda lot: lot.status),
        ("Germination %", lambda lot: lot.germination_pct),
        ("Retest on", lambda lot: lot.retest_on),
        ("Bulk kg", lambda lot: lot.bulk_kg),
        ("Packets left", lambda lot: lot.packets_left),
    ]
    return csv_response(db, actor, "Lots", columns, rows, "lots")


def _lot_row(db: Session, lot_id: str) -> Row:
    row = db.execute(lot_query().stmt.where(Lot.id == lot_id)).first()
    if row is None:
        raise not_found("lot")
    return row


def get_lot_detail(db: Session, actor: Actor, lot_id: str) -> LotDetailOut:
    row = _lot_row(db, lot_id)
    ref = lot_ref(row.Lot, row.Variety, row.Crop, actor.lang)
    balances = bag_balances()

    # Arrivals: what each goods receipt brought, and what of it is left.
    arrival_rows = db.execute(
        select(
            LotArrival,
            func.coalesce(func.sum(Bag.received_mg), 0).label("received_mg"),
            func.coalesce(func.sum(balances.c.mg), 0).label("left_mg"),
            func.count(Bag.id).label("bags"),
        )
        .outerjoin(Bag, Bag.arrival_id == LotArrival.id)
        .outerjoin(balances, balances.c.bag_id == Bag.id)
        .where(LotArrival.lot_id == lot_id)
        .group_by(LotArrival.id)
        .order_by(LotArrival.received_on, LotArrival.receipt_no)
    ).all()
    arrivals = [
        ArrivalOut(
            id=a.LotArrival.id,
            receipt_no=a.LotArrival.receipt_no,
            date=a.LotArrival.received_on,
            received_kg=mg_to_kg(int(a.received_mg)),
            left_kg=mg_to_kg(int(a.left_mg)),
            bags=int(a.bags),
        )
        for a in arrival_rows
    ]

    bags = _bags_out(db, db.execute(_filtered_bags(BagFilters(lot_id=lot_id))).all(), actor)

    tests = db.scalars(select(QualityTest).where(QualityTest.lot_id == lot_id).order_by(*NEWEST_TEST_FIRST)).all()

    # Pack batches made from the lot, with the packets still in stock.
    packets = batch_balances()
    batch_rows = db.execute(
        select(PackBatch, SellingName.name, Item.pack_size_g, func.coalesce(packets.c.packets, 0).label("left"))
        .join(Item, Item.id == PackBatch.item_id)
        .join(SellingName, SellingName.id == Item.selling_name_id)
        .outerjoin(packets, packets.c.batch_id == PackBatch.id)
        .where(PackBatch.lot_id == lot_id)
        .order_by(PackBatch.packed_on, PackBatch.batch_no)
    ).all()
    batches = [
        LotBatchOut(
            id=b.PackBatch.id,
            number=b.PackBatch.batch_no,
            item=f"{b.name} {b.pack_size_g} g",
            packed_on=b.PackBatch.packed_on,
            made=b.PackBatch.packets_made,
            left=int(b.left),
        )
        for b in batch_rows
    ]

    history = [
        HistoryEntry(at=c.occurred_at, by=c.actor_name, text=f"{c.field}: {c.before_value} → {c.after_value} ({c.reason})")
        for c in db.scalars(
            select(ChangeLog)
            .where(ChangeLog.entity_type == "lot", ChangeLog.entity_id == lot_id)
            .order_by(ChangeLog.occurred_at.desc(), ChangeLog.id.desc())
        )
    ]

    return LotDetailOut(
        **lot_out(row, actor, warning_horizon()).model_dump(),
        arrivals_list=arrivals,
        bags_list=bags,
        tests=[test_out(test, ref, latest=index == 0) for index, test in enumerate(tests)],
        batches=batches,
        history=history,
    )


def change_lot_status(db: Session, actor: Actor, lot_id: str, change: LotStatusChange) -> LotOut:
    lot = db.get(Lot, lot_id)
    if lot is None:
        raise not_found("lot")
    note = change.note.strip()
    check({"note": len(note) < 3 and "A status change needs a note."})
    if change.status == lot.status:
        raise AppError(409, "BAD_STATUS", f"Lot {lot.lot_no} is already {lot.status}.")
    allowed = TRANSITIONS[LotStatus(lot.status)]
    if change.status not in allowed:
        raise AppError(409, "BAD_STATUS", f"A {lot.status} lot can only be set to {' or '.join(sorted(allowed))}.")

    before = lot.status
    lot.status = change.status
    lot.status_note = note
    label = f"Lot {lot.lot_no}"
    audit.log_change(db, actor, entity_type="lot", entity_id=lot.id, label=label, field="status", before=before, after=change.status, reason=note)
    audit.log_activity(db, actor, "edit", f"{label}: {before} → {change.status}")
    try:
        db.commit()
    except StaleDataError as error:
        db.rollback()
        raise AppError(409, "CONFLICT", "Someone else changed this lot just now. Reload it and try again.") from error
    return lot_out(_lot_row(db, lot_id), actor, warning_horizon())


# ---------------------------------------------------------------- bags


@dataclass(frozen=True)
class BagFilters:
    q: str = ""
    lot_id: str | None = None
    location_id: str | None = None
    variety_id: str | None = None
    with_stock: bool = False


def _filtered_bags(filters: BagFilters) -> Select:
    balances = bag_balances()
    stmt = (
        select(Bag, Lot, Variety, Crop, LotArrival, WarehouseLocation, func.coalesce(balances.c.mg, 0).label("mg"))
        .join(Lot, Lot.id == Bag.lot_id)
        .join(Variety, Variety.id == Lot.variety_id)
        .join(Crop, Crop.id == Variety.crop_id)
        .join(LotArrival, LotArrival.id == Bag.arrival_id)
        .join(WarehouseLocation, WarehouseLocation.id == Bag.location_id)
        .outerjoin(balances, balances.c.bag_id == Bag.id)
    )
    if filters.q:
        stmt = stmt.where(text_search(filters.q, Bag.bag_no, Lot.lot_no, Variety.name))
    if filters.lot_id:
        stmt = stmt.where(Bag.lot_id == filters.lot_id)
    if filters.location_id:
        stmt = stmt.where(Bag.location_id == filters.location_id)
    if filters.variety_id:
        stmt = stmt.where(Lot.variety_id == filters.variety_id)
    if filters.with_stock:
        stmt = stmt.where(func.coalesce(balances.c.mg, 0) > 0)
    return stmt.order_by(Bag.bag_no)


def _fifo_ranks(db: Session, variety_ids: Collection[str]) -> dict[str, int]:
    """bag id → FIFO rank within its variety, counting only bags that still hold seed (FR-STK-02)."""
    if not variety_ids:
        return {}
    balances = bag_balances()
    rank = func.row_number().over(partition_by=Lot.variety_id, order_by=(LotArrival.received_on, Bag.bag_no)).label("rank")
    stmt = (
        select(Bag.id, rank)
        .join(Lot, Lot.id == Bag.lot_id)
        .join(LotArrival, LotArrival.id == Bag.arrival_id)
        .join(balances, balances.c.bag_id == Bag.id)
        .where(balances.c.mg > 0, Lot.variety_id.in_(variety_ids))
    )
    return {bag_id: int(position) for bag_id, position in db.execute(stmt)}


def _bags_out(db: Session, rows: Sequence[Row], actor: Actor) -> list[BagOut]:
    """Rows of _filtered_bags() with each bag's FIFO rank and the number of the bag it was split from."""
    ranks = _fifo_ranks(db, {row.Lot.variety_id for row in rows})
    parent_ids = {row.Bag.parent_bag_id for row in rows if row.Bag.parent_bag_id}
    parents = dict(db.execute(select(Bag.id, Bag.bag_no).where(Bag.id.in_(parent_ids))).tuples().all()) if parent_ids else {}
    return [
        BagOut(
            id=row.Bag.id,
            bag_no=row.Bag.bag_no,
            lot=lot_ref(row.Lot, row.Variety, row.Crop, actor.lang),
            arrival=BagArrivalRef(id=row.LotArrival.id, date=row.LotArrival.received_on, receipt_no=row.LotArrival.receipt_no),
            location=Named(id=row.WarehouseLocation.id, name=row.WarehouseLocation.code),
            kg=mg_to_kg(int(row.mg)),
            received_kg=mg_to_kg(row.Bag.received_mg),
            parent_bag_no=parents.get(row.Bag.parent_bag_id or ""),
            fifo_rank=ranks.get(row.Bag.id, 0),
        )
        for row in rows
    ]


def list_bags(db: Session, actor: Actor, filters: BagFilters, page: PageRequest) -> Page[BagOut]:
    stmt = _filtered_bags(filters)
    rows = db.execute(page_of(stmt, page)).all()
    return Page[BagOut](items=_bags_out(db, rows, actor), total=count_rows(db, stmt))


def export_bags(db: Session, actor: Actor, filters: BagFilters) -> Response:
    bags = _bags_out(db, db.execute(_filtered_bags(filters)).all(), actor)
    columns = [
        ("Bag", lambda b: b.bag_no),
        ("Lot", lambda b: b.lot.lot_no),
        ("Variety", lambda b: b.lot.variety),
        ("Location", lambda b: b.location.name),
        ("kg", lambda b: b.kg),
        ("Arrival", lambda b: b.arrival.date),
        ("FIFO rank", lambda b: b.fifo_rank or ""),
    ]
    return csv_response(db, actor, "Bags", columns, bags, "bags")
