"""Recall tracing (FR-PUR-07): every customer who bought from a lot or a pack batch."""

import datetime as dt

from app.schemas.common import ApiModel, Named


class RecallRowOut(ApiModel):
    """One invoice line that took packets from the lot or batch being traced."""

    customer: Named
    #: Masked unless the person may see full numbers (FR-PLT-08).
    phone: str
    district: str
    order_id: str
    invoice: str
    date: dt.date
    batch: str
    packets: int
    officer: str


class RecallSummary(ApiModel):
    customers: int
    districts: int
    invoices: int
    packets: int
