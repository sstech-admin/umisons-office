from pydantic_settings import BaseSettings
from pydantic import Field
from typing import List


class Settings(BaseSettings):
    zerodha_api_key: str = Field(default="", env="ZERODHA_API_KEY")
    zerodha_api_secret: str = Field(default="", env="ZERODHA_API_SECRET")
    zerodha_redirect_uri: str = Field(
        default="http://127.0.0.1:8000/api/auth/callback",
        env="ZERODHA_REDIRECT_URI"
    )

    host: str = Field(default="0.0.0.0", env="HOST")
    port: int = Field(default=8000, env="PORT")
    cors_origins: str = Field(
        default="http://localhost:5173,http://localhost:3000",
        env="CORS_ORIGINS"
    )

    # Strategy defaults (kept for reference — actual defaults live in StrategyConfig model)
    default_capital_per_trade: float = 50000
    default_top10_min_count:   int   = 6
    default_top10_min_weight:  float = 30.0
    default_breadth_ce_min:    float = 55.0
    default_breadth_pe_min:    float = 55.0
    default_vix_max_ce:        float = 18.0
    default_vix_min_pe:        float = 14.0
    default_profit_target_pct: float = 40.0
    default_stop_loss_pct:     float = 25.0

    @property
    def cors_origins_list(self) -> List[str]:
        return [o.strip() for o in self.cors_origins.split(",")]

    class Config:
        env_file = ".env"
        case_sensitive = False
        extra = "ignore"   # silently ignore unknown env vars (e.g. old UPSTOX_* keys)


settings = Settings()
