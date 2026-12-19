"""Recall view (FR-PUR-07): the web app's /lots/recall screen."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response

from app.api.deps import CSV_RESPONSE, DbSession, Paging, optional_text, require, wants_csv
from app.schemas.common import ERROR_RESPONSES, SummaryPage
from app.schemas.recall import RecallRowOut, RecallSummary
from app.services import recall as recall_service
from app.services.actor import Actor

router = APIRouter(prefix="/api/purchasing/recall", tags=["Recall"], responses=ERROR_RESPONSES)


@router.get("", response_model=SummaryPage[RecallRowOut, RecallSummary], summary="Who bought from a lot or batch", responses=CSV_RESPONSE)
def recall(
    actor: Annotated[Actor, Depends(require("purchasing.view"))],
    db: DbSession,
    paging: Paging,
    lot_id: Annotated[str | None, Query(alias="lotId")] = None,
    batch_id: Annotated[str | None, Query(alias="batchId")] = None,
    q: Annotated[str | None, Query(description="Customer name or invoice number.")] = None,
    format: Annotated[str | None, Query(alias="format")] = None,
) -> SummaryPage[RecallRowOut, RecallSummary] | Response:
    """
    Every confirmed invoice line that took packets from the lot (any of its batches) or the batch,
    with totals for the whole list. Phones are masked without masters.full_numbers, in the CSV too.
    With neither lotId nor batchId the list is empty.
    """
    filters = recall_service.RecallFilters(lot_id=optional_text(lot_id), batch_id=optional_text(batch_id), q=q or "")
    if wants_csv(format):
        return recall_service.export_recall(db, actor, filters)
    return recall_service.recall_list(db, actor, filters, paging)
