"""Quality tests per lot (FR-PUR-05) and their retest dates (FR-PUR-06)."""

import uuid
from dataclasses import dataclass
from datetime import date

from fastapi.responses import Response
from sqlalchemy import Select, or_, select
from sqlalchemy.orm import Session, lazyload

from app.core.clock import today
from app.core.config import get_settings
from app.core.errors import check, forbidden
from app.core.units import bp_to_pct, pct_to_bp
from app.models import Crop, Lot, QualityTest, Variety
from app.schemas.common import Page
from app.schemas.quality import QualityTestCreate, QualityTestOut
from app.services import audit
from app.services.actor import Actor
from app.services.exports import csv_response
from app.services.paging import PageRequest, count_rows, page_of
from app.services.stock_queries import like_pattern, lot_ref, test_rank


@dataclass(frozen=True)
class TestFilters:
    q: str = ""
    lot_id: str | None = None
    latest_only: bool = False
    date_from: date | None = None
    date_to: date | None = None


def _filtered_tests(filters: TestFilters) -> Select:
    ranked = select(QualityTest.id.label("test_id"), test_rank().label("rn")).subquery("test_rank")
    stmt = (
        select(QualityTest, Lot, Variety, Crop, (ranked.c.rn == 1).label("latest"))
        .join(ranked, ranked.c.test_id == QualityTest.id)
        .join(Lot, Lot.id == QualityTest.lot_id)
        .join(Variety, Variety.id == Lot.variety_id)
        .join(Crop, Crop.id == Variety.crop_id)
        .options(lazyload("*"))
    )
    if text := filters.q.strip():
        pattern = like_pattern(text)
        stmt = stmt.where(
            or_(Lot.lot_no.ilike(pattern, escape="\\"), Variety.name.ilike(pattern, escape="\\"), QualityTest.tester.ilike(pattern, escape="\\"))
        )
    if filters.lot_id:
        stmt = stmt.where(QualityTest.lot_id == filters.lot_id)
    if filters.latest_only:
        stmt = stmt.where(ranked.c.rn == 1)
    if filters.date_from:
        stmt = stmt.where(QualityTest.tested_on >= filters.date_from)
    if filters.date_to:
        stmt = stmt.where(QualityTest.tested_on <= filters.date_to)
    return stmt.order_by(QualityTest.tested_on.desc(), QualityTest.created_at.desc(), QualityTest.id.desc())


def _test_out(row, actor: Actor) -> QualityTestOut:
    t: QualityTest = row.QualityTest
    return QualityTestOut(
        id=t.id,
        lot=lot_ref(row.Lot, row.Variety, row.Crop, actor.lang),
        germination_pct=bp_to_pct(t.germination_bp) or 0.0,
        purity_pct=bp_to_pct(t.purity_bp) or 0.0,
        moisture_pct=bp_to_pct(t.moisture_bp) or 0.0,
        tested_on=t.tested_on,
        tester=t.tester,
        retest_on=t.retest_on,
        note=t.note,
        latest=bool(row.latest),
    )


def list_tests(db: Session, actor: Actor, filters: TestFilters, page: PageRequest) -> Page[QualityTestOut]:
    stmt = _filtered_tests(filters)
    rows = db.execute(page_of(stmt, page)).all()
    if filters.q.strip():
        audit.log_activity(db, actor, "search", f"Quality tests “{filters.q.strip()}”")
        db.commit()
    return Page[QualityTestOut](items=[_test_out(row, actor) for row in rows], total=count_rows(db, stmt))


def export_tests(db: Session, actor: Actor, filters: TestFilters) -> Response:
    tests = [_test_out(row, actor) for row in db.execute(_filtered_tests(filters)).all()]
    columns = [
        ("Lot", lambda t: t.lot.lot_no),
        ("Crop", lambda t: t.lot.crop),
        ("Variety", lambda t: t.lot.variety),
        ("Germination %", lambda t: t.germination_pct),
        ("Purity %", lambda t: t.purity_pct),
        ("Moisture %", lambda t: t.moisture_pct),
        ("Tested", lambda t: t.tested_on),
        ("Retest", lambda t: t.retest_on),
        ("Tester", lambda t: t.tester),
        ("Newest for lot", lambda t: "yes" if t.latest else "no"),
        ("Note", lambda t: t.note),
    ]
    return csv_response(db, actor, "Quality tests", columns, tests, "quality-tests")


def _pct_problem(value: float) -> tuple[int | None, str | None]:
    try:
        bp = pct_to_bp(value)
    except ValueError:
        return None, "0 to 100, at most 2 decimals."
    if not 0 <= bp <= 10_000:
        return None, "0 to 100."
    return bp, None


def record_test(db: Session, actor: Actor, data: QualityTestCreate) -> QualityTestOut:
    if not actor.can("purchasing.edit"):
        audit.log_activity(db, actor, "edit", "Refused: quality test needs purchasing.edit", refused=True)
        db.commit()
        raise forbidden("purchasing.edit")

    lot = db.get(Lot, data.lot_id, options=[lazyload("*")]) if data.lot_id else None
    germination, germination_problem = _pct_problem(data.germination_pct)
    purity, purity_problem = _pct_problem(data.purity_pct)
    moisture, moisture_problem = _pct_problem(data.moisture_pct)
    tester = data.tester.strip()
    check(
        {
            "lotId": lot is None and "Choose the lot.",
            "germinationPct": germination_problem,
            "purityPct": purity_problem,
            "moisturePct": moisture_problem,
            "testedOn": (not data.tested_on and "Pick the test date.")
            or (data.tested_on and data.tested_on > today() and "A test cannot be in the future."),
            "retestOn": (not data.retest_on or (data.tested_on and data.retest_on <= data.tested_on)) and "Retest comes after the test.",
            "tester": len(tester) < 2 and "Who tested?",
        }
    )
    assert lot is not None and data.tested_on and data.retest_on
    assert germination is not None and purity is not None and moisture is not None

    previous = db.execute(
        select(QualityTest.germination_bp, QualityTest.tested_on)
        .where(QualityTest.lot_id == lot.id)
        .order_by(QualityTest.tested_on.desc(), QualityTest.created_at.desc())
        .limit(1)
    ).first()

    test = QualityTest(
        id=f"qt-{uuid.uuid4().hex[:12]}",
        lot_id=lot.id,
        germination_bp=germination,
        purity_bp=purity,
        moisture_bp=moisture,
        tested_on=data.tested_on,
        retest_on=data.retest_on,
        tester=tester,
        note=data.note.strip(),
        recorded_by_id=actor.id,
    )
    db.add(test)
    label = f"Lot {lot.lot_no}"
    becomes_latest = previous is None or data.tested_on >= previous.tested_on
    before = f"{bp_to_pct(previous.germination_bp)}%" if previous else None
    reason = "New quality test" if becomes_latest else f"Older test recorded ({data.tested_on.isoformat()})"
    audit.log_change(
        db,
        actor,
        entity_type="lot",
        entity_id=lot.id,
        label=label,
        field="germination",
        before=before,
        after=f"{bp_to_pct(germination)}%",
        reason=reason,
    )
    low = bp_to_pct(germination) is not None and (bp_to_pct(germination) or 0) < get_settings().low_germination_pct
    audit.log_activity(db, actor, "edit", f"Quality test for {label}: germination {bp_to_pct(germination)}%{' (low)' if low else ''}")
    db.commit()

    variety = db.get(Variety, lot.variety_id)
    assert variety is not None
    return QualityTestOut(
        id=test.id,
        lot=lot_ref(lot, variety, variety.crop, actor.lang),
        germination_pct=bp_to_pct(test.germination_bp) or 0.0,
        purity_pct=bp_to_pct(test.purity_bp) or 0.0,
        moisture_pct=bp_to_pct(test.moisture_bp) or 0.0,
        tested_on=test.tested_on,
        tester=test.tester,
        retest_on=test.retest_on,
        note=test.note,
        latest=becomes_latest,
    )
