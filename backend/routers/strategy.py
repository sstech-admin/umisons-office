"""Strategy control routes."""
import io
import math
import time
from datetime import datetime
from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from models import StrategyConfig, StrategyStartRequest
from services.strategy_engine import engine
from services.nifty50 import NIFTY_INDEX_TOKEN, INDIA_VIX_TOKEN

router = APIRouter(prefix="/api/strategy", tags=["strategy"])


@router.get("/state")
async def get_state():
    return {
        "market": engine.build_snapshot().model_dump(),
        "algo":   engine.build_algo_state().model_dump(),
        "config": engine.config.model_dump(),
        "trades": [t.model_dump() for t in engine.trades[:50]],
    }


@router.post("/start")
async def start_strategy(req: StrategyStartRequest):
    engine.update_config(req.config)
    engine.start()
    await engine._broadcast()
    return {"status": "running", "config": engine.config.model_dump()}


@router.post("/stop")
async def stop_strategy():
    engine.stop()
    await engine._broadcast()
    return {"status": "stopped"}


@router.put("/config")
async def update_config(cfg: StrategyConfig):
    engine.update_config(cfg)
    return {"status": "updated", "config": engine.config.model_dump()}


@router.get("/config")
async def get_config():
    return engine.config.model_dump()


@router.get("/trades")
async def get_trades(limit: int = 50):
    return [t.model_dump() for t in engine.trades[:limit]]


class ManualEntryRequest(StrategyConfig.__class__):
    pass


from pydantic import BaseModel as _BM

class ManualEntryBody(_BM):
    trade_type: str = "CE"   # "CE" or "PE"
    strike: int = 0          # 0 = auto-detect ATM±50
    premium: float = 100.0


class ManualExitBody(_BM):
    trade_type: str = "CE"


@router.post("/manual/entry")
async def manual_entry(body: ManualEntryBody):
    """Force-open a paper position (for testing trade execution)."""
    # Default strike = ATM (same for both CE and PE, different option types)
    strike = body.strike or round(engine.nifty / 50) * 50
    await engine.manual_entry(
        trade_type=body.trade_type,
        strike=strike,
        premium=body.premium,
    )
    pos = engine.open_ce if body.trade_type.upper() == "CE" else engine.open_pe
    return {
        "status": "entered",
        "trade_type": body.trade_type.upper(),
        "strike": strike,
        "premium": body.premium,
        "position": pos.model_dump() if pos else None,
    }


@router.post("/manual/exit")
async def manual_exit(body: ManualExitBody):
    """Force-close a paper position (for testing trade execution)."""
    await engine.manual_exit(trade_type=body.trade_type)
    return {"status": "exited", "trade_type": body.trade_type.upper()}


@router.get("/trades/export")
async def export_trades_excel():
    """
    Generate and download a formatted Excel file of all paper-trading trades.
    Groups trades by date — each day gets its own sheet.
    """
    import openpyxl
    from openpyxl.styles import (
        Font, PatternFill, Alignment, Border, Side, numbers
    )
    from openpyxl.utils import get_column_letter

    trades = list(reversed(engine.trades))   # oldest first

    wb = openpyxl.Workbook()
    wb.remove(wb.active)  # remove default blank sheet

    today_str = datetime.now().strftime("%Y-%m-%d")

    def parse_trade_dt(t) -> datetime:
        """Parse trade.time regardless of format:
           - ISO full: "2026-03-30T09:27:00.123456"
           - Time-only (legacy): "09:27:00"
        """
        raw = t.time or ""
        if "T" in raw:          # full ISO
            try:
                return datetime.fromisoformat(raw)
            except ValueError:
                pass
        # Time-only legacy format — attach today's date
        try:
            parts = raw.split(":")
            h, m, s = int(parts[0]), int(parts[1]), int(parts[2].split(".")[0])
            now = datetime.now()
            return now.replace(hour=h, minute=m, second=s, microsecond=0)
        except Exception:
            return datetime.now()

    # ── Group trades by date ───────────────────────────────────────────────────
    from collections import defaultdict
    by_date = defaultdict(list)
    for t in trades:
        dt = parse_trade_dt(t)
        date_key = dt.strftime("%Y-%m-%d")
        by_date[date_key].append(t)

    if not by_date:
        # No trades yet — create a placeholder sheet
        ws = wb.create_sheet("No Trades")
        ws["A1"] = "No paper trades recorded yet. Start the algo to begin."
        ws["A1"].font = Font(color="FFAAAAAA", italic=True)
    else:
        # ── Colour palette ─────────────────────────────────────────────────────
        HDR_BG  = "1E293B"   # dark blue-grey header
        HDR_FG  = "94A3B8"   # slate-400
        TITLE_FG = "60A5FA"  # blue-400
        WIN_BG  = "14532D"   # green win row
        LOSS_BG = "450A0A"   # red loss row
        WIN_FG  = "86EFAC"
        LOSS_FG = "FCA5A5"
        CE_FG   = "4ADE80"
        PE_FG   = "F87171"
        SIDE_BD = Side(style="thin", color="334155")

        COLS = ["#", "Date", "Entry Time", "Exit Time", "Symbol", "Type", "Strike",
                "Entry", "Exit", "Qty", "Lots", "Capital",
                "Gross P&L", "Brokerage", "STT", "Exchange", "SEBI", "GST", "Total Charges", "Net P&L",
                "Exit Reason", "Breadth"]
        COL_W = [4, 12, 10, 10, 22, 6, 10, 10, 10, 6, 6, 14,
                 10, 10, 10, 10, 8, 10, 12, 12,
                 18, 14]

        for date_key, day_trades in sorted(by_date.items()):
            sheet_name = datetime.strptime(date_key, "%Y-%m-%d").strftime("%d-%b-%Y")
            ws = wb.create_sheet(title=sheet_name)

            # ── Summary header block ──────────────────────────────────────────
            total_gross   = sum(t.pnl or 0 for t in day_trades)
            total_charges = sum(t.charges or 0 for t in day_trades)
            total_pnl     = sum(t.net_pnl or t.pnl or 0 for t in day_trades)
            wins  = sum(1 for t in day_trades if (t.net_pnl or t.pnl or 0) > 0)
            losses = sum(1 for t in day_trades if (t.net_pnl or t.pnl or 0) < 0)
            best  = max((t.net_pnl or t.pnl or 0 for t in day_trades), default=0)
            worst = min((t.net_pnl or t.pnl or 0 for t in day_trades), default=0)

            def title_row(row, label, value, val_color="FFFFFF"):
                ws.cell(row=row, column=1, value=label).font = Font(
                    color=HDR_FG, bold=True, size=9)
                c = ws.cell(row=row, column=2, value=value)
                c.font = Font(color=val_color, bold=True, size=10)

            ws.merge_cells("A1:V1")
            title_cell = ws["A1"]
            title_cell.value = f"📝 Paper Trading Report — {sheet_name}"
            title_cell.font = Font(color=TITLE_FG, bold=True, size=13)
            title_cell.fill = PatternFill("solid", fgColor=HDR_BG)
            title_cell.alignment = Alignment(horizontal="center", vertical="center")
            ws.row_dimensions[1].height = 24

            title_row(2, "Total Trades",  len(day_trades))
            title_row(3, "Wins / Losses", f"{wins} / {losses}",
                      val_color=WIN_FG if total_pnl >= 0 else LOSS_FG)
            title_row(4, "Gross P&L",
                      f"{'+'if total_gross>=0 else ''}₹{total_gross:,.0f}",
                      val_color=WIN_FG if total_gross >= 0 else LOSS_FG)
            title_row(5, "Zerodha Charges",
                      f"-₹{total_charges:,.0f}",
                      val_color="FB923C")  # orange
            title_row(6, "Net P&L",
                      f"{'+'if total_pnl>=0 else ''}₹{total_pnl:,.0f}",
                      val_color=WIN_FG if total_pnl >= 0 else LOSS_FG)
            title_row(7, "Best / Worst",
                      f"+₹{best:,.0f} / ₹{worst:,.0f}")

            # blank separator row
            ws.row_dimensions[8].height = 8

            # ── Column headers ────────────────────────────────────────────────
            HDR_ROW = 9
            hdr_fill = PatternFill("solid", fgColor=HDR_BG)
            for ci, (col_name, col_w) in enumerate(zip(COLS, COL_W), start=1):
                c = ws.cell(row=HDR_ROW, column=ci, value=col_name)
                c.font = Font(color=HDR_FG, bold=True, size=8)
                c.fill = hdr_fill
                c.alignment = Alignment(horizontal="center", vertical="center")
                c.border = Border(bottom=Side(style="medium", color="475569"))
                ws.column_dimensions[get_column_letter(ci)].width = col_w
            ws.row_dimensions[HDR_ROW].height = 18

            # ── Trade rows ────────────────────────────────────────────────────
            for row_i, t in enumerate(day_trades, start=1):
                row = HDR_ROW + row_i
                gross_pnl = t.pnl or 0
                cd = t.charges_detail or {}
                charges = t.charges or 0
                net_pnl = t.net_pnl if t.net_pnl is not None else gross_pnl
                is_win = net_pnl > 0
                row_bg = WIN_BG if is_win else (LOSS_BG if net_pnl < 0 else "1E293B")
                row_fill = PatternFill("solid", fgColor=row_bg)
                pnl_color = WIN_FG if is_win else (LOSS_FG if net_pnl < 0 else "94A3B8")
                type_color = CE_FG if t.type and t.type.value == "CE" else PE_FG

                def _fmt_time(iso_str: str) -> str:
                    if not iso_str:
                        return "—"
                    try:
                        return datetime.fromisoformat(iso_str).strftime("%H:%M:%S")
                    except (ValueError, TypeError):
                        return iso_str if iso_str else "—"

                entry_time_str = _fmt_time(getattr(t, "entry_time", None) or "")
                exit_time_str  = _fmt_time(getattr(t, "exit_time", None) or t.time or "")

                strike_val = t.strike
                if not strike_val and t.symbol:
                    parts = t.symbol.split()
                    if len(parts) >= 2 and parts[1].isdigit():
                        strike_val = int(parts[1])
                type_val    = t.type.value if t.type else ""
                qty_val     = t.qty or 65
                lots_val    = max(1, math.ceil(qty_val / 65))
                capital_val = round((t.entry_price or 0) * qty_val, 2)
                values = [
                    row_i,
                    date_key,
                    entry_time_str,
                    exit_time_str,
                    f"NIFTY {strike_val or ''} {type_val}",
                    type_val,
                    strike_val or "",
                    t.entry_price or 0,
                    t.exit_price or 0,
                    qty_val,
                    lots_val,
                    capital_val,
                    gross_pnl,
                    cd.get("brokerage", 0),
                    cd.get("stt", 0),
                    cd.get("exchange", 0),
                    cd.get("sebi", 0),
                    cd.get("gst", 0),
                    charges,
                    net_pnl,
                    t.trigger or "",
                    t.breadth_at_entry or "",
                ]

                # Column indices for formatting:
                # 8=Entry, 9=Exit, 12=Capital, 13=Gross P&L,
                # 14-18=charge components, 19=Total Charges, 20=Net P&L
                CHARGE_COLS = {14, 15, 16, 17, 18, 19}
                for ci, val in enumerate(values, start=1):
                    c = ws.cell(row=row, column=ci, value=val)
                    c.fill = row_fill
                    c.border = Border(
                        top=SIDE_BD, bottom=SIDE_BD,
                        left=SIDE_BD, right=SIDE_BD
                    )
                    c.alignment = Alignment(horizontal="center", vertical="center")
                    c.font = Font(
                        color=("FB923C" if ci in CHARGE_COLS  # orange for charges
                               else pnl_color if ci in (13, 20)
                               else type_color if ci == 6
                               else "E2E8F0"),
                        bold=(ci in (13, 20, 6)),
                        size=9,
                    )
                    if ci in (8, 9):
                        c.number_format = '#,##0.00'
                    elif ci == 12:
                        c.number_format = '#,##0'
                    elif ci in (13, 20):
                        c.number_format = '#,##0;[Red]-#,##0'
                    elif ci in CHARGE_COLS:
                        c.number_format = '#,##0.00'
                ws.row_dimensions[row].height = 16

            # ── Freeze header rows ─────────────────────────────────────────────
            ws.freeze_panes = f"A{HDR_ROW + 1}"

            # ── Tab colour (green/red based on day P&L) ────────────────────────
            ws.sheet_properties.tabColor = (
                "22C55E" if total_pnl > 0 else "EF4444" if total_pnl < 0 else "94A3B8"
            )

    # ── Serialise to bytes and stream ─────────────────────────────────────────
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)

    filename = f"paper_trades_{today_str}.xlsx"
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/option-ltp")
async def get_option_ltp(strike: int, type: str = "CE"):
    """
    Return the current live LTP for a NIFTY option.

    Price priority:
      1. WebSocket LTP cache — already live from subscribed NFO tokens (preferred)
      2. Zerodha REST quote  — one-time REST call if WS has no tick yet

    Used by the ManualTrader UI to pre-fill the premium input with a real price.
    """
    import services.nfo_instruments as _nfo
    from services.option_ltp import fetch_nifty_option_ltp

    otype = type.upper()

    # 1. WebSocket cache
    token  = _nfo.get_option_token(strike, otype)
    ws_ltp = engine._option_ltp_cache.get(token) if token else None
    if ws_ltp is not None:
        return {
            "strike": strike, "type": otype,
            "ltp": ws_ltp, "token": token,
            "source": "websocket",
        }

    # 2. REST fallback
    rest_ltp, rest_token = await fetch_nifty_option_ltp(
        engine._api_key, engine._access_token, strike, otype
    )
    return {
        "strike": strike, "type": otype,
        "ltp": rest_ltp, "token": rest_token,
        "source": "rest" if rest_ltp is not None else "unavailable",
    }


@router.get("/debug")
async def debug_state():
    """Diagnostic endpoint — check live data reception and NIFTY status."""
    now = time.monotonic()
    last_tick_ago = (
        round(now - engine._last_tick_ts, 1)
        if engine._last_tick_ts is not None else None
    )
    return {
        "nifty": engine.nifty,
        "nifty_index_token": NIFTY_INDEX_TOKEN,
        "india_vix_token": INDIA_VIX_TOKEN,
        "vix": engine.vix,
        "live_mode": engine.live_mode,
        "had_live_data": engine._had_live_data,
        "live_first_tick": engine._live_first_tick,
        "last_tick_seconds_ago": last_tick_ago,
        "price_history_len": len(engine.price_history),
        "price_history_last5": list(engine.price_history)[-5:],
        "data_source": engine.build_algo_state().data_source,
        "stock_prices_sample": {
            k: v for k, v in list(engine.stock_prices.items())[:5]
        },
    }
