from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    database_url: str
    supabase_url: str
    supabase_anon_key: str
    supabase_jwt_secret: str
    secret_key: str
    app_env: str = "development"
    # Comma-separated list. Covers Vite's auto-increment ports so any collaborator's
    # dev server (5173, 5174, 5175 …) works without touching .env locally.
    cors_origins: str = (
        "http://localhost:5173,"
        "http://localhost:5174,"
        "http://localhost:5175,"
        "http://localhost:5176,"
        "http://localhost:5177"
    )
    openai_api_key: str = ""
    # AI Chatbot Assistant (2026-12-05): the Claude Code server (food-claude-server /chat) the backend calls server-side
    chat_api_url: str = ""                 # e.g. https://<vm>.sslip.io ; empty = assistant offline
    chat_api_token: str = ""               # the server's FOOD_API_TOKEN (never sent to the browser)
    chat_timeout_s: int = 150
    chat_daily_limit: int = 60             # questions per user per day (DESIGN CHOICE: one small VM)
    # DB connections per backend process (Supabase session pooler: 15 clients for the whole
    # project, shared by every developer's backend) — override in .env if needed
    db_pool_size: int = 3
    db_max_overflow: int = 2

    algorithm: str = "HS256"
    access_token_expire_minutes: int = 60
    refresh_token_expire_days: int = 7
    reset_token_expire_minutes: int = 30

    smtp_host: str = "smtp.gmail.com"
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    from_email: str = ""
    frontend_url: str = "http://localhost:5173"

    class Config:
        env_file = ".env"
        extra = "ignore"


settings = Settings()
