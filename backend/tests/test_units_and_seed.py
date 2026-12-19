"""Unit conversions, CSV safety, and the dataset loader / date rolling."""

from datetime import date, timedelta

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.units import bp_to_pct, kg_to_mg, mask_phone, mg_to_kg, pct_to_bp
from app.db.session import database
from app.models import AppMeta, Invoice, Lot, QualityTest
from app.seed.loader import renumber
from app.seed.rolling import roll_dates
from app.services.exports import _safe_cell
from tests.conftest import TODAY


@pytest.mark.parametrize(("mg", "kg"), [(0, "0.000"), (12_500_000, "12.500"), (1_999, "0.001"), (999, "0.000"), (-2_000_000, "-2.000")])
def test_mg_to_kg_truncates_below_a_gram(mg, kg):
    assert mg_to_kg(mg) == kg


def test_kg_round_trip():
    assert kg_to_mg("12.5") == 12_500_000
    assert mg_to_kg(kg_to_mg("1774.170")) == "1774.170"
    with pytest.raises(ValueError):
        kg_to_mg("12kg")


def test_percentages_are_exact():
    assert pct_to_bp(84.5) == 8450
    assert pct_to_bp("91.25") == 9125
    assert bp_to_pct(8450) == 84.5
    with pytest.raises(ValueError):
        pct_to_bp(6.123)
    with pytest.raises(ValueError):
        pct_to_bp("nan")


def test_phone_mask():
    assert mask_phone("01712345678") == "017*****678"
    assert mask_phone("") == ""


@pytest.mark.parametrize("value", ["=SUM(A1)", "+1", "-1+2", "@cmd"])
def test_csv_cells_cannot_run_formulas(value):
    assert _safe_cell(value).startswith("'")


def test_renumber_changes_only_the_year():
    assert renumber("INV-2026-00042", 2026, 2027) == "INV-2027-00042"
    assert renumber("L-26601", 2026, 2027) == "L-26601"


def test_roll_dates_moves_everything_forward(client):
    with Session(database.engine) as db:
        before_lot = db.scalar(select(func.max(QualityTest.tested_on)))
        days = roll_dates(db, today=TODAY + timedelta(days=30))
        assert days == 30
        assert db.scalar(select(func.max(QualityTest.tested_on))) == before_lot + timedelta(days=30)
        assert db.get(AppMeta, "data_anchor_date").value == (TODAY + timedelta(days=30)).isoformat()
        # Running it again the same day changes nothing.
        assert roll_dates(db, today=TODAY + timedelta(days=30)) == 0


def test_roll_dates_across_new_year_renumbers_documents(client):
    target = date(TODAY.year + 1, 1, 10)
    with Session(database.engine) as db:
        roll_dates(db, today=target)
        numbers = db.scalars(select(Invoice.invoice_no)).all()
        assert numbers
        assert all(f"-{target.year}-" in number for number in numbers)
        assert db.scalar(select(func.count()).select_from(Lot)) == 28
