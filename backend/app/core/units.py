"""
Exact units (NFR-INT-04): weights are whole milligrams, percentages whole basis points
(hundredths of a percent). Nothing that is stored passes through floating point.
"""

from decimal import Decimal, InvalidOperation

BP_PER_PCT = 100


def mg_to_kg(mg: int) -> str:
    """12_500_000 -> "12.500": kg with 3 decimals; anything below a gram is cut, as the web app does."""
    sign = "-" if mg < 0 else ""
    grams = abs(mg) // 1000
    return f"{sign}{grams // 1000}.{grams % 1000:03d}"


def pct_to_bp(value: float | int | str | Decimal) -> int:
    """84.5 -> 8450. Raises ValueError for anything that is not a number with at most 2 decimals."""
    try:
        exact = Decimal(str(value))
    except (InvalidOperation, ValueError) as error:
        raise ValueError(f"Not a percentage: {value!r}") from error
    if not exact.is_finite():
        raise ValueError(f"Not a percentage: {value!r}")
    scaled = exact * BP_PER_PCT
    if scaled != scaled.to_integral_value():
        raise ValueError("At most 2 decimals.")
    return int(scaled)


def bp_to_pct(bp: int) -> float:
    """8450 -> 84.5 (for JSON; exact because the stored value is whole hundredths)."""
    return float(Decimal(bp) / BP_PER_PCT)


def mask_phone(phone: str | None) -> str:
    """017*****678: the first 3 and last 3 digits only (FR-PLT-08)."""
    if not phone:
        return ""
    return f"{phone[:3]}*****{phone[-3:]}" if len(phone) >= 7 else "*****"
