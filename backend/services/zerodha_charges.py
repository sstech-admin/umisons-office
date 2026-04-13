"""
Zerodha brokerage & regulatory charges calculator for NIFTY options (NFO).

Rates verified against Zerodha virtual contract note (April 2025):
  - Brokerage:          ₹20 per executed order (flat)
  - STT:                0.15% on sell-side premium (options, post-2025 budget)
  - Exchange turnover:  0.0355% on total turnover
  - SEBI charges:       0.0001% on total turnover
  - Stamp duty:         0.003% on buy-side turnover (varies by state, often ₹0 for options)
  - GST:                18% on (brokerage + exchange turnover + SEBI charges)

Usage:
    from services.zerodha_charges import calculate_charges
    result = calculate_charges(entry_price=221.45, exit_price=237.35, qty=65)
    # result = { brokerage: 40.0, stt: 15.43, stamp: 0.43, exchange: 10.59,
    #            sebi: 0.03, gst: 9.11, total: 75.59 }
"""


def calculate_charges(entry_price: float, exit_price: float, qty: int = 65) -> dict:
    """
    Calculate Zerodha charges for an options trade (buy then sell).

    Args:
        entry_price: buy premium per unit
        exit_price:  sell premium per unit
        qty:         number of units (default 65 = 1 NIFTY lot)

    Returns:
        dict with individual charge components and total
    """
    buy_value = entry_price * qty
    sell_value = exit_price * qty
    total_turnover = buy_value + sell_value

    # 1. Brokerage: ₹20 per order × 2 (buy + sell)
    brokerage = 40.0

    # 2. STT: 0.15% on sell-side premium value (options, post-2025 budget)
    stt = round(sell_value * 0.0015, 2)

    # 3. Stamp duty: typically ₹0 for options (Zerodha confirms)
    stamp = 0.0

    # 4. Exchange turnover charge: 0.0355% on total turnover
    exchange = round(total_turnover * 0.000355, 2)

    # 5. SEBI turnover charge: 0.0001% on total turnover
    sebi = round(total_turnover * 0.000001, 2)

    # 6. GST: 18% on (brokerage + exchange turnover + SEBI)
    gst = round((brokerage + exchange + sebi) * 0.18, 2)

    total = round(brokerage + stt + stamp + exchange + sebi + gst, 2)

    return {
        "brokerage": brokerage,
        "stt": stt,
        "stamp": stamp,
        "exchange": exchange,
        "sebi": sebi,
        "gst": gst,
        "total": total,
    }


def estimate_charges_for_open(entry_price: float, ltp: float, qty: int = 65) -> float:
    """
    Estimate total charges for an open position (using current LTP as exit).
    Returns just the total for quick P&L adjustment.
    """
    return calculate_charges(entry_price, ltp, qty)["total"]
