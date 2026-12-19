"""
Recall tracing (FR-PUR-07): every customer who bought from a lot or a pack batch, from confirmed
invoices. Phones are masked for people without masters.full_numbers (FR-PLT-08), in the CSV too,
because masking happens here, before any file is made.
"""

from dataclasses import dataclass

from fastapi.responses import Response
from sqlalchemy import Select, distinct, func, or_, select
from sqlalchemy.orm import Session, aliased

from app.core.units import mask_phone
from app.models import Area, Customer, Invoice, InvoiceAllocation, Lot, PackBatch
from app.schemas.common import Named, SummaryPage
from app.schemas.recall import RecallRowOut, RecallSummary
from app.services import audit
from app.services.actor import Actor
from app.services.exports import csv_response
from app.services.paging import PageRequest, page_of
from app.services.stock_queries import text_search

District = aliased(Area, name="district")


@dataclass(frozen=True)
class RecallFilters:
    lot_id: str | None = None
    batch_id: str | None = None
    q: str = ""

    @property
    def chosen(self) -> bool:
        return bool(self.lot_id or self.batch_id)


def _filtered(filters: RecallFilters) -> Select:
    stmt = (
        select(InvoiceAllocation, Invoice, Customer, PackBatch.batch_no, District.name.label("district_en"), District.name_bn.label("district_bn"))
        .join(Invoice, Invoice.id == InvoiceAllocation.invoice_id)
        .join(Customer, Customer.id == Invoice.customer_id)
        .join(PackBatch, PackBatch.id == InvoiceAllocation.batch_id)
        .outerjoin(District, District.id == Customer.district_id)
    )
    targets = []
    if filters.batch_id:
        targets.append(InvoiceAllocation.batch_id == filters.batch_id)
    if filters.lot_id:
        targets.append(PackBatch.lot_id == filters.lot_id)
    stmt = stmt.where(or_(*targets))
    if filters.q:
        stmt = stmt.where(text_search(filters.q, Customer.name, Invoice.invoice_no))
    return stmt.order_by(Invoice.invoice_date.desc(), Invoice.invoice_no.desc(), InvoiceAllocation.id)


def _row_out(row, actor: Actor) -> RecallRowOut:
    customer: Customer = row.Customer
    invoice: Invoice = row.Invoice
    return RecallRowOut(
        customer=Named(id=customer.id, name=customer.name),
        phone=customer.phone if actor.sees_full_numbers else mask_phone(customer.phone),
        district=(row.district_bn if actor.lang == "bn" else row.district_en) or "",
        order_id=invoice.id,
        invoice=invoice.invoice_no,
        date=invoice.invoice_date,
        batch=row.batch_no,
        packets=row.InvoiceAllocation.packets,
        officer=invoice.sales_officer,
    )


def _totals(db: Session, stmt: Select) -> tuple[int, RecallSummary]:
    """The number of rows and the summary figures for the whole filtered list, in one query."""
    sub = (
        stmt.order_by(None)
        .with_only_columns(
            InvoiceAllocation.invoice_id.label("invoice_id"),
            Customer.id.label("customer_id"),
            Customer.district_id.label("district_id"),
            InvoiceAllocation.packets.label("packets"),
        )
        .subquery("recall_rows")
    )
    rows, customers, districts, invoices, packets = db.execute(
        select(
            func.count(),
            func.count(distinct(sub.c.customer_id)),
            func.count(distinct(sub.c.district_id)),
            func.count(distinct(sub.c.invoice_id)),
            func.coalesce(func.sum(sub.c.packets), 0),
        )
    ).one()
    return int(rows), RecallSummary(customers=customers, districts=districts, invoices=invoices, packets=int(packets))


def _target_label(db: Session, filters: RecallFilters) -> str:
    if filters.batch_id:
        number = db.scalar(select(PackBatch.batch_no).where(PackBatch.id == filters.batch_id))
        return f"batch {number or filters.batch_id}"
    number = db.scalar(select(Lot.lot_no).where(Lot.id == filters.lot_id))
    return f"lot {number or filters.lot_id}"


def recall_list(db: Session, actor: Actor, filters: RecallFilters, page: PageRequest) -> SummaryPage[RecallRowOut, RecallSummary]:
    if not filters.chosen:
        return SummaryPage[RecallRowOut, RecallSummary](items=[], total=0)
    stmt = _filtered(filters)
    rows = db.execute(page_of(stmt, page)).all()
    # Who looked at a buyer list is worth knowing: it holds customers' phone numbers.
    audit.log_activity(db, actor, "open", f"Recall list for {_target_label(db, filters)}")
    db.commit()
    total, summary = _totals(db, stmt)
    return SummaryPage[RecallRowOut, RecallSummary](items=[_row_out(row, actor) for row in rows], total=total, summary=summary)


def export_recall(db: Session, actor: Actor, filters: RecallFilters) -> Response:
    rows = [_row_out(row, actor) for row in db.execute(_filtered(filters)).all()] if filters.chosen else []
    columns = [
        ("Customer", lambda r: r.customer.name),
        ("Phone", lambda r: r.phone),
        ("District", lambda r: r.district),
        ("Invoice", lambda r: r.invoice),
        ("Date", lambda r: r.date),
        ("Batch", lambda r: r.batch),
        ("Packets", lambda r: r.packets),
        ("Officer", lambda r: r.officer),
    ]
    name = f"Recall list ({_target_label(db, filters)})" if filters.chosen else "Recall list"
    return csv_response(db, actor, name, columns, rows, "recall")
