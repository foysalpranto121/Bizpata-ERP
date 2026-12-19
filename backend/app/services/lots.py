"""Lots and bags: list, detail, sale status (FR-PUR-02, FR-STK-01, 02, 06, FR-PUR-07)."""

from dataclasses import dataclass

from fastapi.responses import Response
from sqlalchemy import Select, func, or_, select
from sqlalchemy.orm import Session, lazyload
from sqlalchemy.orm.exc import StaleDataError

from app.core.clock import utcnow, warning_horizon
from app.core.errors import AppError, check, forbidden, not_found, validation
from app.core.units import bp_to_pct, mg_to_kg
from app.models import (
    Bag,
    ChangeLog,
    Crop,
    Item,
    Lot,
    LotArrival,
    LotStatus,
    LotStatusEvent,
    PackBatch,
    QualityTest,
    SellingName,
    Variety,
    WarehouseLocation,
)
from app.schemas.common import HistoryEntry, Named, Page
from app.schemas.lots import (
    ArrivalOut,
    BagArrivalRef,
    BagOut,
    LotBatchOut,
    LotDetailOut,
    LotOut,
    LotStatusChange,
    LotStatusEventOut,
)
from app.schemas.quality import QualityTestOut
from app.services import audit
from app.services.actor import Actor
from app.services.exports import csv_response
from app.services.paging import PageRequest, count_rows, page_of
from app.services.stock_queries import (
    bag_balances,
    batch_balances,
    like_pattern,
    lot_out,
    lot_query,
    lot_ref,
    retest_due_clause,
)

LOT_FILTERS = ("open", "stopped", "recalled", "retest_due")

#: Allowed sale-status changes. A recalled lot can only be reopened (after a clean retest).
TRANSITIONS: dict[str, set[str]] = {
    LotStatus.OPEN: {LotStatus.STOPPED, LotStatus.RECALLED},
    LotStatus.STOPPED: {LotStatus.OPEN, LotStatus.RECALLED},
    LotStatus.RECALLED: {LotStatus.OPEN},
}


@dataclass(frozen=True)
class LotFilters:
    q: str = ""
    crop_id: str | None = None
    variety_id: str | None = None
    status: str | None = None


def _filtered_lots(actor: Actor, filters: LotFilters) -> Select:
    lq = lot_query()
    stmt = lq.stmt
    if text := filters.q.strip():
        pattern = like_pattern(text)
        matches = [
            Lot.lot_no.ilike(pattern, escape="\\"),
            Variety.name.ilike(pattern, escape="\\"),
            Crop.name.ilike(pattern, escape="\\"),
            Crop.name_bn.like(pattern, escape="\\"),
        ]
        # Officers may not search by what they may not see (NFR-SEC-02).
        if actor.sees_suppliers:
            matches.append(Variety.supplier_code.ilike(pattern, escape="\\"))
        stmt = stmt.where(or_(*matches))
    if filters.crop_id:
        stmt = stmt.where(Variety.crop_id == filters.crop_id)
    if filters.variety_id:
        stmt = stmt.where(Lot.variety_id == filters.variety_id)
    if filters.status == "retest_due":
        stmt = stmt.where(retest_due_clause(lq.latest, warning_horizon()))
    elif filters.status:
        stmt = stmt.where(Lot.status == filters.status)
    return stmt.order_by(Lot.lot_no)


def _validate_filters(filters: LotFilters) -> None:
    if filters.status and filters.status not in LOT_FILTERS:
        raise validation({"status": f"One of: {', '.join(LOT_FILTERS)}."})


def list_lots(db: Session, actor: Actor, filters: LotFilters, page: PageRequest) -> Page[LotOut]:
    _validate_filters(filters)
    stmt = _filtered_lots(actor, filters)
    horizon = warning_horizon()
    rows = db.execute(page_of(stmt, page)).all()
    if filters.q.strip():
        audit.log_activity(db, actor, "search", f"Lots “{filters.q.strip()}”")
        db.commit()
    return Page[LotOut](items=[lot_out(row, actor, horizon) for row in rows], total=count_rows(db, stmt))


def export_lots(db: Session, actor: Actor, filters: LotFilters) -> Response:
    _validate_filters(filters)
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


def _one_lot(db: Session, actor: Actor, lot_id: str) -> LotOut:
    row = db.execute(lot_query().stmt.where(Lot.id == lot_id)).first()
    if row is None:
        raise not_found("lot")
    return lot_out(row, actor, warning_horizon())


def get_lot_detail(db: Session, actor: Actor, lot_id: str) -> LotDetailOut:
    base = _one_lot(db, actor, lot_id)
    lot = db.get(Lot, lot_id, options=[lazyload("*")])
    assert lot is not None
    variety = db.get(Variety, lot.variety_id)
    assert variety is not None
    ref = lot_ref(lot, variety, variety.crop, actor.lang)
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
            id=row.LotArrival.id,
            receipt_no=row.LotArrival.receipt_no,
            date=row.LotArrival.received_on,
            received_kg=mg_to_kg(int(row.received_mg)),
            left_kg=mg_to_kg(int(row.left_mg)),
            bags=int(row.bags),
        )
        for row in arrival_rows
    ]

    # Bags, with FIFO rank across the whole variety: the oldest arrival goes first (FR-STK-02).
    ranks = _fifo_ranks(db, variety_ids=[variety.id])
    bag_rows = db.execute(
        select(Bag, LotArrival, WarehouseLocation, func.coalesce(balances.c.mg, 0).label("mg"))
        .join(LotArrival, LotArrival.id == Bag.arrival_id)
        .join(WarehouseLocation, WarehouseLocation.id == Bag.location_id)
        .outerjoin(balances, balances.c.bag_id == Bag.id)
        .where(Bag.lot_id == lot_id)
        .order_by(Bag.bag_no)
        .options(lazyload("*"))
    ).all()
    parent_numbers = _bag_numbers(db, {row.Bag.parent_bag_id for row in bag_rows if row.Bag.parent_bag_id})
    bags = [
        BagOut(
            id=row.Bag.id,
            bag_no=row.Bag.bag_no,
            lot=ref,
            arrival=BagArrivalRef(id=row.LotArrival.id, date=row.LotArrival.received_on, receipt_no=row.LotArrival.receipt_no),
            location=Named(id=row.WarehouseLocation.id, name=row.WarehouseLocation.code),
            kg=mg_to_kg(int(row.mg)),
            received_kg=mg_to_kg(row.Bag.received_mg),
            parent_bag_no=parent_numbers.get(row.Bag.parent_bag_id or ""),
            fifo_rank=ranks.get(row.Bag.id, 0),
        )
        for row in bag_rows
    ]

    # Every test, newest first; the first one is the lot's current result (FR-PUR-06).
    tests = db.scalars(
        select(QualityTest)
        .where(QualityTest.lot_id == lot_id)
        .order_by(QualityTest.tested_on.desc(), QualityTest.created_at.desc(), QualityTest.id.desc())
        .options(lazyload("*"))
    ).all()
    test_out = [
        QualityTestOut(
            id=t.id,
            lot=ref,
            germination_pct=bp_to_pct(t.germination_bp) or 0.0,
            purity_pct=bp_to_pct(t.purity_bp) or 0.0,
            moisture_pct=bp_to_pct(t.moisture_bp) or 0.0,
            tested_on=t.tested_on,
            tester=t.tester,
            retest_on=t.retest_on,
            note=t.note,
            latest=index == 0,
        )
        for index, t in enumerate(tests)
    ]

    # Pack batches made from the lot, with the packets still in stock.
    packets = batch_balances()
    batch_rows = db.execute(
        select(PackBatch, SellingName.name, Item.pack_size_g, func.coalesce(packets.c.packets, 0).label("left"))
        .join(Item, Item.id == PackBatch.item_id)
        .join(SellingName, SellingName.id == Item.selling_name_id)
        .outerjoin(packets, packets.c.batch_id == PackBatch.id)
        .where(PackBatch.lot_id == lot_id)
        .order_by(PackBatch.packed_on, PackBatch.batch_no)
        .options(lazyload("*"))
    ).all()
    batches = [
        LotBatchOut(
            id=row.PackBatch.id,
            number=row.PackBatch.batch_no,
            item=f"{row.name} {row.pack_size_g} g",
            packed_on=row.PackBatch.packed_on,
            made=row.PackBatch.packets_made,
            left=int(row.left),
        )
        for row in batch_rows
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
        **base.model_dump(),
        arrivals_list=arrivals,
        bags_list=bags,
        tests=test_out,
        batches=batches,
        history=history,
    )


def change_lot_status(db: Session, actor: Actor, lot_id: str, change: LotStatusChange) -> LotOut:
    if not actor.can("purchasing.edit"):
        audit.log_activity(db, actor, "edit", "Refused: lot status needs purchasing.edit", refused=True)
        db.commit()
        raise forbidden("purchasing.edit")
    lot = db.get(Lot, lot_id, options=[lazyload("*")])
    if lot is None:
        raise not_found("lot")
    note = change.note.strip()
    check({"note": len(note) < 3 and "A status change needs a note."})
    if change.status == lot.status:
        raise AppError(409, "BAD_STATUS", f"Lot {lot.lot_no} is already {lot.status}.")
    if change.status not in TRANSITIONS[LotStatus(lot.status)]:
        raise AppError(409, "BAD_STATUS", "A recalled lot can only be reopened.")

    before = lot.status
    lot.status = change.status
    lot.status_note = note
    lot.status_changed_at = utcnow()
    lot.status_changed_by = actor.name
    db.add(LotStatusEvent(lot_id=lot.id, from_status=before, to_status=change.status, note=note, actor_id=actor.id, actor_name=actor.name))
    label = f"Lot {lot.lot_no}"
    audit.log_change(db, actor, entity_type="lot", entity_id=lot.id, label=label, field="status", before=before, after=change.status, reason=note)
    audit.log_activity(db, actor, "edit", f"{label}: {before} → {change.status}")
    try:
        db.commit()
    except StaleDataError as error:
        db.rollback()
        raise AppError(409, "CONFLICT", "Someone else changed this lot just now. Reload it and try again.") from error
    return _one_lot(db, actor, lot_id)


def status_history(db: Session, lot_id: str) -> list[LotStatusEventOut]:
    if db.get(Lot, lot_id, options=[lazyload("*")]) is None:
        raise not_found("lot")
    events = db.scalars(
        select(LotStatusEvent).where(LotStatusEvent.lot_id == lot_id).order_by(LotStatusEvent.occurred_at.desc(), LotStatusEvent.id.desc())
    )
    return [
        LotStatusEventOut(id=e.id, from_status=e.from_status, to_status=e.to_status, note=e.note, by=e.actor_name, at=e.occurred_at) for e in events
    ]


# ---------------------------------------------------------------- bags


def _fifo_ranks(db: Session, variety_ids: list[str] | None = None) -> dict[str, int]:
    """bag id → FIFO rank within its variety, counting only bags that still hold seed."""
    balances = bag_balances()
    rank = func.row_number().over(partition_by=Lot.variety_id, order_by=(LotArrival.received_on, Bag.bag_no)).label("rank")
    stmt = (
        select(Bag.id, rank)
        .join(Lot, Lot.id == Bag.lot_id)
        .join(LotArrival, LotArrival.id == Bag.arrival_id)
        .join(balances, balances.c.bag_id == Bag.id)
        .where(balances.c.mg > 0)
    )
    if variety_ids:
        stmt = stmt.where(Lot.variety_id.in_(variety_ids))
    return {bag_id: int(position) for bag_id, position in db.execute(stmt)}


def _bag_numbers(db: Session, ids: set[str]) -> dict[str, str]:
    if not ids:
        return {}
    return dict(db.execute(select(Bag.id, Bag.bag_no).where(Bag.id.in_(ids))).tuples().all())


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
        .options(lazyload("*"))
    )
    if text := filters.q.strip():
        pattern = like_pattern(text)
        stmt = stmt.where(
            or_(Bag.bag_no.ilike(pattern, escape="\\"), Lot.lot_no.ilike(pattern, escape="\\"), Variety.name.ilike(pattern, escape="\\"))
        )
    if filters.lot_id:
        stmt = stmt.where(Bag.lot_id == filters.lot_id)
    if filters.location_id:
        stmt = stmt.where(Bag.location_id == filters.location_id)
    if filters.variety_id:
        stmt = stmt.where(Lot.variety_id == filters.variety_id)
    if filters.with_stock:
        stmt = stmt.where(func.coalesce(balances.c.mg, 0) > 0)
    return stmt.order_by(Bag.bag_no)


def _bag_out(row, ranks: dict[str, int], parents: dict[str, str], actor: Actor) -> BagOut:
    return BagOut(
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


def list_bags(db: Session, actor: Actor, filters: BagFilters, page: PageRequest) -> Page[BagOut]:
    stmt = _filtered_bags(filters)
    rows = db.execute(page_of(stmt, page)).all()
    ranks = _fifo_ranks(db, variety_ids=sorted({row.Lot.variety_id for row in rows}) or None) if rows else {}
    parents = _bag_numbers(db, {row.Bag.parent_bag_id for row in rows if row.Bag.parent_bag_id})
    return Page[BagOut](items=[_bag_out(row, ranks, parents, actor) for row in rows], total=count_rows(db, stmt))


def export_bags(db: Session, actor: Actor, filters: BagFilters) -> Response:
    rows = db.execute(_filtered_bags(filters)).all()
    ranks = _fifo_ranks(db)
    parents = _bag_numbers(db, {row.Bag.parent_bag_id for row in rows if row.Bag.parent_bag_id})
    bags = [_bag_out(row, ranks, parents, actor) for row in rows]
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
