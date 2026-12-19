"""Quality tests (FR-PUR-05, 06): the web app's /lots/quality screen."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import Response

from app.api.deps import CSV_RESPONSE, DbSession, Paging, optional_day, optional_text, require, wants_csv
from app.schemas.common import ERROR_RESPONSES, Page
from app.schemas.quality import QualityTestCreate, QualityTestOut
from app.services import quality as quality_service
from app.services.actor import Actor

router = APIRouter(prefix="/api/purchasing/quality-tests", tags=["Quality tests"], responses=ERROR_RESPONSES)

QualityViewer = Annotated[Actor, Depends(require("purchasing.view"))]


@router.get("", response_model=Page[QualityTestOut], summary="List quality tests", responses=CSV_RESPONSE)
def list_tests(
    actor: QualityViewer,
    db: DbSession,
    paging: Paging,
    q: Annotated[str | None, Query(description="Lot number, variety or tester.")] = None,
    lot_id: Annotated[str | None, Query(alias="lotId", description="One lot's tests.")] = None,
    latest: Annotated[str | None, Query(description="1 for each lot's newest test only.")] = None,
    date_from: Annotated[str | None, Query(alias="from", description="Tested on or after (YYYY-MM-DD).")] = None,
    date_to: Annotated[str | None, Query(alias="to", description="Tested on or before (YYYY-MM-DD).")] = None,
    format: Annotated[str | None, Query(alias="format")] = None,
) -> Page[QualityTestOut] | Response:
    """Newest first. `latest` marks each lot's current test: only its retest date still counts (FR-PUR-06)."""
    filters = quality_service.TestFilters(
        q=q or "",
        lot_id=optional_text(lot_id),
        latest_only=latest == "1",
        date_from=optional_day(date_from, "from"),
        date_to=optional_day(date_to, "to"),
    )
    if wants_csv(format):
        return quality_service.export_tests(db, actor, filters)
    return quality_service.list_tests(db, actor, filters, paging)


@router.post("", response_model=QualityTestOut, status_code=status.HTTP_201_CREATED, summary="Record a quality test")
def record_test(body: QualityTestCreate, actor: QualityViewer, db: DbSession) -> QualityTestOut:
    """
    Needs purchasing.edit. Germination, purity and moisture are 0–100 with at most 2 decimals; the
    test date cannot be in the future and the retest must come after it. The newest test becomes
    the lot's current result on every screen and on the dashboard.
    """
    return quality_service.record_test(db, actor, body)
