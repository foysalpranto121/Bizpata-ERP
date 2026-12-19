"""
Lots, arrivals, bags and pack batches, with their stock as ledgers of moves (FR-STK-01):
a bag's seed is the sum of its bag_movements, a batch's packets the sum of its
batch_movements. No table stores a running total, so stock can always be traced to the
document that moved it.
"""

import enum
from datetime import date, datetime

from sqlalchemy import BigInteger, CheckConstraint, Date, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.clock import utcnow
from app.db.base import Base, TimestampMixin, UTCDateTime
from app.models.masters import Item, Variety, WarehouseLocation


class LotStatus(enum.StrEnum):
    OPEN = "open"
    STOPPED = "stopped"
    RECALLED = "recalled"


LOT_STATUSES = tuple(status.value for status in LotStatus)


class Lot(TimestampMixin, Base):
    """
    One supplier lot of one variety (FR-PUR-02). Sale status: open, stopped (no packing or sale
    until reopened) or recalled (stopped, and every buyer is listed to call back).
    """

    __tablename__ = "lots"
    __table_args__ = (CheckConstraint(f"status IN {LOT_STATUSES}", name="status"),)

    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    lot_no: Mapped[str] = mapped_column(String(20), unique=True)
    variety_id: Mapped[str] = mapped_column(ForeignKey("varieties.id", ondelete="RESTRICT"), index=True)
    status: Mapped[str] = mapped_column(String(10), default=LotStatus.OPEN.value, index=True)
    status_note: Mapped[str] = mapped_column(Text, default="")
    status_changed_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    status_changed_by: Mapped[str | None] = mapped_column(String(120))
    #: Optimistic locking: two people changing the same lot at once get a conflict, not a lost update.
    row_version: Mapped[int] = mapped_column(Integer, default=1)

    variety: Mapped[Variety] = relationship(lazy="joined")
    arrivals: Mapped[list["LotArrival"]] = relationship(back_populates="lot", order_by="LotArrival.received_on")

    __mapper_args__ = {"version_id_col": row_version}


class LotArrival(TimestampMixin, Base):
    """Seed of a lot received on one goods receipt (FR-PUR-01, 02)."""

    __tablename__ = "lot_arrivals"

    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    lot_id: Mapped[str] = mapped_column(ForeignKey("lots.id", ondelete="RESTRICT"), index=True)
    receipt_no: Mapped[str] = mapped_column(String(30), index=True)
    received_on: Mapped[date] = mapped_column(Date)

    lot: Mapped[Lot] = relationship(back_populates="arrivals")


class Bag(TimestampMixin, Base):
    """A bulk bag. FIFO takes the oldest arrival first within a variety (FR-STK-02)."""

    __tablename__ = "bags"
    __table_args__ = (CheckConstraint("received_mg > 0", name="received_positive"),)

    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    bag_no: Mapped[str] = mapped_column(String(20), unique=True)
    lot_id: Mapped[str] = mapped_column(ForeignKey("lots.id", ondelete="RESTRICT"), index=True)
    arrival_id: Mapped[str] = mapped_column(ForeignKey("lot_arrivals.id", ondelete="RESTRICT"), index=True)
    location_id: Mapped[str] = mapped_column(ForeignKey("warehouse_locations.id", ondelete="RESTRICT"))
    #: Weight when the bag was made, in milligrams.
    received_mg: Mapped[int] = mapped_column(BigInteger)
    #: Set when the bag was split off a bigger one by repacking (FR-STK-03).
    parent_bag_id: Mapped[str | None] = mapped_column(ForeignKey("bags.id", ondelete="RESTRICT"))

    location: Mapped[WarehouseLocation] = relationship(lazy="joined")
    arrival: Mapped[LotArrival] = relationship(lazy="joined")


class BagMovement(Base):
    """One move of bulk seed in or out of a bag, from the document that made it."""

    __tablename__ = "bag_movements"
    __table_args__ = (
        CheckConstraint("delta_mg <> 0", name="delta_not_zero"),
        Index("ix_bag_movements_bag_date", "bag_id", "moved_on"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    bag_id: Mapped[str] = mapped_column(ForeignKey("bags.id", ondelete="RESTRICT"))
    delta_mg: Mapped[int] = mapped_column(BigInteger)
    #: receipt, packing, repack, adjustment, return …
    doc_type: Mapped[str] = mapped_column(String(20))
    doc_no: Mapped[str] = mapped_column(String(40))
    moved_on: Mapped[date] = mapped_column(Date)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)


class PackBatch(TimestampMixin, Base):
    """Packets made from one lot under one sticker by a packing job (FR-STK-04, 05)."""

    __tablename__ = "pack_batches"
    __table_args__ = (CheckConstraint("packets_made > 0", name="made_positive"),)

    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    batch_no: Mapped[str] = mapped_column(String(20), unique=True)
    item_id: Mapped[str] = mapped_column(ForeignKey("items.id", ondelete="RESTRICT"), index=True)
    lot_id: Mapped[str] = mapped_column(ForeignKey("lots.id", ondelete="RESTRICT"), index=True)
    packed_on: Mapped[date] = mapped_column(Date)
    packets_made: Mapped[int] = mapped_column(Integer)
    #: Fixed when the packing job finished; hidden from officers (NFR-SEC-02).
    cost_per_kg_poisha: Mapped[int] = mapped_column(BigInteger, default=0)

    item: Mapped[Item] = relationship(lazy="joined")


class BatchMovement(Base):
    """One move of packets in or out of a batch (packing, sale, return, re-sticker, count)."""

    __tablename__ = "batch_movements"
    __table_args__ = (
        CheckConstraint("delta_packets <> 0", name="delta_not_zero"),
        Index("ix_batch_movements_batch_date", "batch_id", "moved_on"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    batch_id: Mapped[str] = mapped_column(ForeignKey("pack_batches.id", ondelete="RESTRICT"))
    delta_packets: Mapped[int] = mapped_column(Integer)
    doc_type: Mapped[str] = mapped_column(String(20))
    doc_no: Mapped[str] = mapped_column(String(40))
    moved_on: Mapped[date] = mapped_column(Date)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)


class LotStatusEvent(Base):
    """Every sale-status change of a lot, with who and why: the recall trail (FR-PUR-07, FR-PLT-05)."""

    __tablename__ = "lot_status_events"
    __table_args__ = (
        CheckConstraint(f"from_status IN {LOT_STATUSES}", name="from_status"),
        CheckConstraint(f"to_status IN {LOT_STATUSES}", name="to_status"),
        CheckConstraint("from_status <> to_status", name="changes_status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    lot_id: Mapped[str] = mapped_column(ForeignKey("lots.id", ondelete="RESTRICT"), index=True)
    from_status: Mapped[str] = mapped_column(String(10))
    to_status: Mapped[str] = mapped_column(String(10))
    note: Mapped[str] = mapped_column(Text)
    actor_id: Mapped[str | None] = mapped_column(ForeignKey("staff.id", ondelete="SET NULL"))
    actor_name: Mapped[str] = mapped_column(String(120))
    occurred_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)
