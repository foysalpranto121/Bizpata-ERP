"""
Confirmed invoices and the pack batches each line took, kept for recall tracing (FR-PUR-07).
The Sales module owns invoices; this module keeps the read model it needs to answer
"who bought from this lot or batch?".
"""

from datetime import date

from sqlalchemy import CheckConstraint, Date, ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin


class Invoice(TimestampMixin, Base):
    __tablename__ = "invoices"

    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    invoice_no: Mapped[str] = mapped_column(String(30), unique=True)
    invoice_date: Mapped[date] = mapped_column(Date, index=True)
    customer_id: Mapped[str] = mapped_column(ForeignKey("customers.id", ondelete="RESTRICT"), index=True)
    #: The officer who made the sale.
    sales_officer: Mapped[str] = mapped_column(String(120))


class InvoiceAllocation(Base):
    """Packets of one invoice line taken from one batch, oldest first (FR-SAL-09)."""

    __tablename__ = "invoice_allocations"
    __table_args__ = (
        CheckConstraint("packets > 0", name="packets_positive"),
        Index("ix_invoice_allocations_batch", "batch_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    invoice_id: Mapped[str] = mapped_column(ForeignKey("invoices.id", ondelete="CASCADE"), index=True)
    line_ref: Mapped[str] = mapped_column(String(40))
    item_id: Mapped[str] = mapped_column(ForeignKey("items.id", ondelete="RESTRICT"))
    batch_id: Mapped[str] = mapped_column(ForeignKey("pack_batches.id", ondelete="RESTRICT"))
    packets: Mapped[int] = mapped_column(Integer)
    #: Sold under another selling name that shares the batch ("also show as", FR-STK-07).
    via_alias: Mapped[bool] = mapped_column(default=False)
