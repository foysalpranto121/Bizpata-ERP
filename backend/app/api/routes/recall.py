"""Recall view (FR-PUR-07): the web app's /lots/recall screen."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response

from app.api.deps import CSV_RESPONSE, CsvFormat, DbSession, OptionalId, Paging, SearchText, require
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
    lot_id: Annotated[OptionalId, Query(alias="lotId")] = None,
    batch_id: Annotated[OptionalId, Query(alias="batchId")] = None,
    q: Annotated[SearchText, Query(description="Customer name or invoice number.")] = "",
    format: CsvFormat = None,
) -> SummaryPage[RecallRowOut, RecallSummary] | Response:
    """
    Every confirmed invoice line that took packets from the lot (any of its batches) or the batch,
    with totals for the whole list. Phones are masked without masters.full_numbers, in the CSV too.
    With neither lotId nor batchId the list is empty.
    """
    filters = recall_service.RecallFilters(lot_id=lot_id, batch_id=batch_id, q=q)
    if format == "csv":
        return recall_service.export_recall(db, actor, filters)
    return recall_service.recall_list(db, actor, filters, paging)
