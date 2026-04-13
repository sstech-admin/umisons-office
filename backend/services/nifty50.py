"""NIFTY 50 constituents with Zerodha instrument tokens.

Instrument tokens can be verified from:
  https://api.kite.trade/instruments/NSE
  (download the CSV and match tradingsymbol → instrument_token)

  NIFTY_INDEX_TOKEN and INDIA_VIX_TOKEN are NSE index tokens (well-established).
"""

NIFTY_INDEX_TOKEN = 256265   # NSE:NIFTY 50  (NSE index segment)
INDIA_VIX_TOKEN   = 264969   # NSE:INDIA VIX (NSE index segment)

NIFTY50 = [
    # sym          name                           wt      token      ltp_sym
    {"sym": "RELIANCE",   "name": "Reliance Industries",    "wt": 10.17, "token": 738561,  "ltp_sym": "NSE:RELIANCE"},
    {"sym": "HDFCBANK",   "name": "HDFC Bank",              "wt": 6.40,  "token": 341249,  "ltp_sym": "NSE:HDFCBANK"},
    {"sym": "BHARTIARTL", "name": "Bharti Airtel",          "wt": 5.95,  "token": 2714625, "ltp_sym": "NSE:BHARTIARTL"},
    {"sym": "SBIN",       "name": "State Bank of India",    "wt": 5.21,  "token": 779521,  "ltp_sym": "NSE:SBIN"},
    {"sym": "ICICIBANK",  "name": "ICICI Bank",             "wt": 4.80,  "token": 1270529, "ltp_sym": "NSE:ICICIBANK"},
    {"sym": "TCS",        "name": "Tata Consultancy Svc",   "wt": 4.58,  "token": 2953217, "ltp_sym": "NSE:TCS"},
    {"sym": "BAJFINANCE", "name": "Bajaj Finance",          "wt": 2.92,  "token": 81153,   "ltp_sym": "NSE:BAJFINANCE"},
    {"sym": "INFY",       "name": "Infosys",                "wt": 2.76,  "token": 408065,  "ltp_sym": "NSE:INFY"},
    {"sym": "LT",         "name": "Larsen & Toubro",        "wt": 2.67,  "token": 2939649, "ltp_sym": "NSE:LT"},
    {"sym": "HINDUNILVR", "name": "Hindustan Unilever",     "wt": 2.67,  "token": 356865,  "ltp_sym": "NSE:HINDUNILVR"},
    {"sym": "SUNPHARMA",  "name": "Sun Pharma",             "wt": 2.29,  "token": 857857,  "ltp_sym": "NSE:SUNPHARMA"},
    {"sym": "MARUTI",     "name": "Maruti Suzuki",          "wt": 2.13,  "token": 2815745, "ltp_sym": "NSE:MARUTI"},
    {"sym": "MM",         "name": "Mahindra & Mahindra",    "wt": 2.07,  "token": 519937,  "ltp_sym": "NSE:M&M"},
    {"sym": "AXISBANK",   "name": "Axis Bank",              "wt": 2.02,  "token": 1510401, "ltp_sym": "NSE:AXISBANK"},
    {"sym": "HCLTECH",    "name": "HCL Technologies",       "wt": 2.00,  "token": 1850625, "ltp_sym": "NSE:HCLTECH"},
    {"sym": "ITC",        "name": "ITC Ltd",                "wt": 1.97,  "token": 424961,  "ltp_sym": "NSE:ITC"},
    {"sym": "KOTAKBANK",  "name": "Kotak Mahindra Bank",    "wt": 1.97,  "token": 492033,  "ltp_sym": "NSE:KOTAKBANK"},
    {"sym": "NTPC",       "name": "NTPC Ltd",               "wt": 1.95,  "token": 2977281, "ltp_sym": "NSE:NTPC"},
    {"sym": "TITAN",      "name": "Titan Company",          "wt": 1.91,  "token": 897537,  "ltp_sym": "NSE:TITAN"},
    {"sym": "ONGC",       "name": "ONGC",                   "wt": 1.81,  "token": 633601,  "ltp_sym": "NSE:ONGC"},
    {"sym": "ULTRACEMCO", "name": "UltraTech Cement",       "wt": 1.76,  "token": 2952193, "ltp_sym": "NSE:ULTRACEMCO"},
    {"sym": "ADANIPORTS", "name": "Adani Ports",            "wt": 1.69,  "token": 3861249, "ltp_sym": "NSE:ADANIPORTS"},
    {"sym": "BEL",        "name": "Bharat Electronics",     "wt": 1.61,  "token": 144129,  "ltp_sym": "NSE:BEL"},
    {"sym": "JSWSTEEL",   "name": "JSW Steel",              "wt": 1.50,  "token": 3001089, "ltp_sym": "NSE:JSWSTEEL"},
    {"sym": "BAJAJFINSV", "name": "Bajaj Finserv",          "wt": 1.49,  "token": 4268801, "ltp_sym": "NSE:BAJAJFINSV"},
    {"sym": "POWERGRID",  "name": "Power Grid Corp",        "wt": 1.46,  "token": 3834113, "ltp_sym": "NSE:POWERGRID"},
    {"sym": "COALINDIA",  "name": "Coal India",             "wt": 1.46,  "token": 5215745, "ltp_sym": "NSE:COALINDIA"},
    {"sym": "BAJAJ-AUTO", "name": "Bajaj Auto",             "wt": 1.35,  "token": 4267265, "ltp_sym": "NSE:BAJAJ-AUTO"},
    {"sym": "TATASTEEL",  "name": "Tata Steel",             "wt": 1.31,  "token": 895745,  "ltp_sym": "NSE:TATASTEEL"},
    {"sym": "ADANIENT",   "name": "Adani Enterprises",      "wt": 1.30,  "token": 3475329, "ltp_sym": "NSE:ADANIENT"},
    {"sym": "ZOMATO",     "name": "Zomato",                 "wt": 1.24,  "token": 2048513, "ltp_sym": "NSE:ZOMATO"},
    {"sym": "NESTLEIND",  "name": "Nestle India",           "wt": 1.24,  "token": 4598529, "ltp_sym": "NSE:NESTLEIND"},
    {"sym": "ASIANPAINT", "name": "Asian Paints",           "wt": 1.16,  "token": 60417,   "ltp_sym": "NSE:ASIANPAINT"},
    {"sym": "WIPRO",      "name": "Wipro",                  "wt": 1.06,  "token": 969473,  "ltp_sym": "NSE:WIPRO"},
    {"sym": "HINDALCO",   "name": "Hindalco Industries",    "wt": 1.04,  "token": 348929,  "ltp_sym": "NSE:HINDALCO"},
    {"sym": "EICHERMOT",  "name": "Eicher Motors",          "wt": 1.02,  "token": 232961,  "ltp_sym": "NSE:EICHERMOT"},
    {"sym": "SBILIFE",    "name": "SBI Life Insurance",     "wt": 0.99,  "token": 5582849, "ltp_sym": "NSE:SBILIFE"},
    {"sym": "GRASIM",     "name": "Grasim Industries",      "wt": 0.96,  "token": 315393,  "ltp_sym": "NSE:GRASIM"},
    {"sym": "SHRIRAMFIN", "name": "Shriram Finance",        "wt": 0.96,  "token": 3906561, "ltp_sym": "NSE:SHRIRAMFIN"},
    {"sym": "INDIGO",     "name": "IndiGo (InterGlobe)",    "wt": 0.88,  "token": 4343809, "ltp_sym": "NSE:INDIGO"},
    {"sym": "JIOFIN",     "name": "Jio Financial Svc",      "wt": 0.80,  "token": 6401,    "ltp_sym": "NSE:JIOFIN"},
    {"sym": "TECHM",      "name": "Tech Mahindra",          "wt": 0.73,  "token": 3465729, "ltp_sym": "NSE:TECHM"},
    {"sym": "HDFCLIFE",   "name": "HDFC Life Insurance",    "wt": 0.70,  "token": 4497921, "ltp_sym": "NSE:HDFCLIFE"},
    {"sym": "TRENT",      "name": "Trent Ltd",              "wt": 0.66,  "token": 1346049, "ltp_sym": "NSE:TRENT"},
    {"sym": "TATAMOTORS", "name": "Tata Motors",            "wt": 0.62,  "token": 884737,  "ltp_sym": "NSE:TATAMOTORS"},
    {"sym": "APOLLOHOSP", "name": "Apollo Hospitals",       "wt": 0.58,  "token": 4268033, "ltp_sym": "NSE:APOLLOHOSP"},
    {"sym": "DRREDDY",    "name": "Dr Reddy's Labs",        "wt": 0.58,  "token": 225537,  "ltp_sym": "NSE:DRREDDY"},
    {"sym": "TATACONSUM", "name": "Tata Consumer Prod",     "wt": 0.56,  "token": 878593,  "ltp_sym": "NSE:TATACONSUM"},
    {"sym": "CIPLA",      "name": "Cipla Ltd",              "wt": 0.53,  "token": 177665,  "ltp_sym": "NSE:CIPLA"},
    {"sym": "MAXHEALTH",  "name": "Max Healthcare",         "wt": 0.51,  "token": 7683329, "ltp_sym": "NSE:MAXHEALTH"},
]

# Integer token → symbol (for WebSocket tick lookup)
TOKEN_TO_SYM = {s["token"]: s["sym"] for s in NIFTY50}

# Symbol → NSE:SYMBOL string (for LTP REST API)
SYM_TO_LTP_SYM = {s["sym"]: s["ltp_sym"] for s in NIFTY50}

# Symbol → NIFTY weight
SYM_TO_WT = {s["sym"]: s["wt"] for s in NIFTY50}

# All stock tokens (integers) — used for WS subscription
INSTRUMENT_TOKENS = [s["token"] for s in NIFTY50]

# All tokens including index + VIX
ALL_TOKENS = [NIFTY_INDEX_TOKEN, INDIA_VIX_TOKEN] + INSTRUMENT_TOKENS

# LTP API symbols for REST fallback: ["NSE:NIFTY 50", "NSE:INDIA VIX", "NSE:RELIANCE", ...]
LTP_SYMBOLS = ["NSE:NIFTY 50", "NSE:INDIA VIX"] + [s["ltp_sym"] for s in NIFTY50]

# ── Top-10 highest-weight stocks (sorted by descending weight) ───────────────
# These 10 stocks together hold ~52% of the NIFTY 50 index weight.
# When a majority of them move together, NIFTY almost always follows.
TOP10 = sorted(NIFTY50, key=lambda s: -s["wt"])[:10]
TOP10_SYMS = [s["sym"] for s in TOP10]
# e.g. ["RELIANCE", "HDFCBANK", "BHARTIARTL", "SBIN", "ICICIBANK",
#        "TCS", "BAJFINANCE", "INFY", "LT", "HINDUNILVR"]
