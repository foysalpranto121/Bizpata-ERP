"""Master records the module reads: places, crops, varieties, sticker items, store locations, customers."""

from sqlalchemy import CheckConstraint, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin


class Area(TimestampMixin, Base):
    """Division or district (FR-MST-03); recall lists group buyers by district."""

    __tablename__ = "areas"
    __table_args__ = (CheckConstraint("level IN ('division', 'district')", name="level"),)

    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    level: Mapped[str] = mapped_column(String(12))
    name: Mapped[str] = mapped_column(String(80))
    name_bn: Mapped[str] = mapped_column(String(80))
    parent_id: Mapped[str | None] = mapped_column(ForeignKey("areas.id", ondelete="RESTRICT"))


class Supplier(TimestampMixin, Base):
    __tablename__ = "suppliers"

    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    name: Mapped[str] = mapped_column(String(120), unique=True)


class Crop(TimestampMixin, Base):
    __tablename__ = "crops"

    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    name: Mapped[str] = mapped_column(String(80), unique=True)
    name_bn: Mapped[str] = mapped_column(String(80))


class Variety(TimestampMixin, Base):
    """A supplier's variety. Its supplier code is hidden from officers (NFR-SEC-02)."""

    __tablename__ = "varieties"

    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    crop_id: Mapped[str] = mapped_column(ForeignKey("crops.id", ondelete="RESTRICT"), index=True)
    name: Mapped[str] = mapped_column(String(80))
    supplier_code: Mapped[str] = mapped_column(String(40))
    supplier_id: Mapped[str] = mapped_column(ForeignKey("suppliers.id", ondelete="RESTRICT"), index=True)

    crop: Mapped[Crop] = relationship(lazy="joined")
    supplier: Mapped[Supplier] = relationship(lazy="joined")


class SellingName(TimestampMixin, Base):
    __tablename__ = "selling_names"

    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    crop_id: Mapped[str] = mapped_column(ForeignKey("crops.id", ondelete="RESTRICT"), index=True)
    name: Mapped[str] = mapped_column(String(120))


class Item(TimestampMixin, Base):
    """A sticker: one selling name in one pack size, e.g. "Chili Ulka F1 10 g" (FR-MST-04)."""

    __tablename__ = "items"
    __table_args__ = (
        CheckConstraint("pack_size_g > 0", name="pack_size_positive"),
        CheckConstraint("mrp_poisha >= 0", name="mrp_not_negative"),
    )

    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    code: Mapped[str] = mapped_column(String(40), unique=True)
    selling_name_id: Mapped[str] = mapped_column(ForeignKey("selling_names.id", ondelete="RESTRICT"), index=True)
    pack_size_g: Mapped[int] = mapped_column(Integer)
    #: Money is whole poisha (NFR-INT-04).
    mrp_poisha: Mapped[int] = mapped_column(Integer, default=0)
    is_active: Mapped[bool] = mapped_column(default=True)

    selling_name: Mapped[SellingName] = relationship(lazy="joined")

    @property
    def label(self) -> str:
        return f"{self.selling_name.name} {self.pack_size_g} g"


class WarehouseLocation(TimestampMixin, Base):
    __tablename__ = "warehouse_locations"
    __table_args__ = (CheckConstraint("kind IN ('rack', 'room', 'cold')", name="kind"),)

    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    code: Mapped[str] = mapped_column(String(20), unique=True)
    name: Mapped[str] = mapped_column(String(80))
    kind: Mapped[str] = mapped_column(String(8))
    is_active: Mapped[bool] = mapped_column(default=True)


class Customer(TimestampMixin, Base):
    """Buyers, kept here for recall tracing (FR-PUR-07). Phones are masked by permission (FR-PLT-08)."""

    __tablename__ = "customers"
    __table_args__ = (
        CheckConstraint("category IN ('dealer', 'retailer', 'agent', 'farmer')", name="category"),
        CheckConstraint("status IN ('new', 'approved', 'blocked')", name="status"),
    )

    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    code: Mapped[str] = mapped_column(String(20), unique=True)
    name: Mapped[str] = mapped_column(String(120), index=True)
    phone: Mapped[str] = mapped_column(String(20))
    category: Mapped[str] = mapped_column(String(10))
    status: Mapped[str] = mapped_column(String(10), default="approved")
    district_id: Mapped[str | None] = mapped_column(ForeignKey("areas.id", ondelete="RESTRICT"), index=True)
