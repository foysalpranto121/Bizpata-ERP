"""Quality tests per lot (FR-PUR-05). The newest test is the one that counts (FR-PUR-06)."""

from datetime import date, datetime

from sqlalchemy import CheckConstraint, Date, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utcnow
from app.db.base import Base, UTCDateTime


class QualityTest(Base):
    """
    Germination, purity and moisture are stored as whole basis points (8450 = 84.50 %), so no
    percentage is ever rounded by floating point (NFR-INT-04). A test is never edited: a new
    test replaces the old one as the lot's current result.
    """

    __tablename__ = "quality_tests"
    __table_args__ = (
        CheckConstraint("germination_bp BETWEEN 0 AND 10000", name="germination_range"),
        CheckConstraint("purity_bp BETWEEN 0 AND 10000", name="purity_range"),
        CheckConstraint("moisture_bp BETWEEN 0 AND 10000", name="moisture_range"),
        CheckConstraint("retest_on > tested_on", name="retest_after_test"),
        # Serves "each lot's newest test": partition by lot, newest day, then the one recorded last.
        Index("ix_quality_tests_lot_newest", "lot_id", "tested_on", "created_at", "id"),
    )

    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    lot_id: Mapped[str] = mapped_column(ForeignKey("lots.id", ondelete="RESTRICT"))
    germination_bp: Mapped[int] = mapped_column(Integer)
    purity_bp: Mapped[int] = mapped_column(Integer)
    moisture_bp: Mapped[int] = mapped_column(Integer)
    tested_on: Mapped[date] = mapped_column(Date, index=True)
    retest_on: Mapped[date] = mapped_column(Date, index=True)
    tester: Mapped[str] = mapped_column(String(80))
    note: Mapped[str] = mapped_column(Text, default="")
    recorded_by_id: Mapped[str | None] = mapped_column(ForeignKey("staff.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)
