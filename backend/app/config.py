from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "sqlite:///./krikbuzz.db"
    jwt_secret: str = "dev-only-secret-change-in-prod"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 1440
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    sim_enabled: bool = True
    sim_interval_seconds: float = 2.5

    admin_email: str = "admin@krikbuzz.live"
    admin_password: str = "admin1234"
    admin_name: str = "Match Admin"

    groq_api_key: str = ""
    gemini_api_key: str = ""
    redis_url: str = ""

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
