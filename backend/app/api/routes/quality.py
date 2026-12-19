"""Quality tests (FR-PUR-05, 06): the web app's /lots/quality screen."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import Response

from app.api.deps import CSV_RESPONSE, CsvFormat, DbSession, Flag, OptionalDay, OptionalId, Paging, PurchasingEditor, SearchText, require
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
    q: Annotated[SearchText, Query(description="Lot number, variety or tester.")] = "",
    lot_id: Annotated[OptionalId, Query(alias="lotId", description="One lot's tests.")] = None,
    latest: Annotated[Flag, Query(description="Each lot's newest test only.")] = False,
    date_from: Annotated[OptionalDay, Query(alias="from", description="Tested on or after.")] = None,
    date_to: Annotated[OptionalDay, Query(alias="to", description="Tested on or before.")] = None,
    format: CsvFormat = None,
) -> Page[QualityTestOut] | Response:
    """Newest first. `latest` marks each lot's current test: only its retest date still counts (FR-PUR-06)."""
    filters = quality_service.TestFilters(q=q, lot_id=lot_id, latest_only=latest, date_from=date_from, date_to=date_to)
    if format == "csv":
        return quality_service.export_tests(db, actor, filters)
    return quality_service.list_tests(db, actor, filters, paging)


@router.post(
    "",
    response_model=QualityTestOut,
    status_code=status.HTTP_201_CREATED,
    summary="Record a quality test",
    dependencies=[Depends(require("purchasing.view"))],
)
def record_test(body: QualityTestCreate, actor: PurchasingEditor, db: DbSession) -> QualityTestOut:
    """
    Needs purchasing.view and purchasing.edit. Germination, purity and moisture are 0–100 with at
    most 2 decimals; the test date cannot be in the future and the retest must come after it. The
    newest test becomes the lot's current result on every screen and on the dashboard.
    """
    return quality_service.record_test(db, actor, body)
