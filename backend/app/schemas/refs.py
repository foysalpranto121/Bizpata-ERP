"""Small references to records, shared by several shapes."""

from app.schemas.common import ApiModel


class LotRef(ApiModel):
    """How a lot is named inside other records: number, variety and crop."""

    id: str
    lot_no: str
    variety: str
    crop: str
