from sqlalchemy import create_engine, make_url, text
from sqlalchemy.orm import declarative_base, sessionmaker
from app.config import settings

# Supabase TRANSACTION pooler (port 6543): built for many short-lived clients, without the
# session pooler's 15-client limit. A server connection is only lent for one transaction, so
# psycopg's server-side prepared statements must be off (prepare_threshold=None).
TRANSACTION_POOLER = ":6543/" in settings.database_url
# the driver for a plain postgresql:// URL depends on the SQLAlchemy version (2.0: psycopg2, 2.1:
# psycopg 3). psycopg2 never uses server-side prepared statements; psycopg 3 does after 5
# executions, which the transaction pooler can't support → turn them off there
DRIVER = make_url(settings.database_url).get_driver_name()

engine = create_engine(
    settings.database_url,
    connect_args={"prepare_threshold": None} if TRANSACTION_POOLER and DRIVER == "psycopg" else {},
    pool_pre_ping=True,
    # Supabase is ~280 ms per round trip from Pakistan and ~4 s to open a connection: keep
    # connections for 30 min (was 5 min — a save after a longer workout paid the reconnect)
    pool_recycle=1800,
    # a small pool per backend either way (opening a Supabase connection takes ~4 s from
    # Pakistan, so NullPool would be slow). The session pooler (5432) allows 15 clients for the
    # WHOLE project — SQLAlchemy's default 5 + 10 let one backend take all 15. Extra requests
    # wait for a free connection (pool_timeout) instead of failing.
    pool_size=settings.db_pool_size,
    max_overflow=settings.db_max_overflow,
    pool_timeout=30,
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def test_connection():
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
    print("✅ Database connection successful")
