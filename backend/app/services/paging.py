"""Paging for list routes: ?page=1&pageSize=25 (at most 500), and an exact total for "1–25 of 312"."""

from dataclasses import dataclass

from sqlalchemy import LABEL_STYLE_TABLENAME_PLUS_COL, Select, func, select
from sqlalchemy.orm import Session

MAX_PAGE_SIZE = 500


@dataclass(frozen=True)
class PageRequest:
    page: int = 1
    page_size: int = 25

    @property
    def offset(self) -> int:
        return (self.page - 1) * self.page_size


def count_rows(db: Session, stmt: Select) -> int:
    sub = stmt.order_by(None).limit(None).offset(None).set_label_style(LABEL_STYLE_TABLENAME_PLUS_COL).subquery()
    return int(db.scalar(select(func.count()).select_from(sub)) or 0)


def page_of(stmt: Select, page: PageRequest) -> Select:
    return stmt.limit(page.page_size).offset(page.offset)
