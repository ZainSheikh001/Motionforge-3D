from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
from app.config import settings
from app.database import test_connection
from app.auth.router import router as auth_router
from app.users.router import router as users_router
from app.profiles.router import router as profiles_router
from app.sessions.router import router as sessions_router
from app.analytics.router import router as analytics_router
from app.gamification.router import router as gamification_router
from app.injury.router import router as injury_router
from app.chatbot.router import router as chatbot_router
from app.nutrition.router import router as nutrition_router
from app.nutrition.journey_router import router as journey_router
from app.coach.router import router as coach_router
from app.preferences.router import router as preferences_router
from app.habits.router import router as habits_router
from app.meals.router import router as meals_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    test_connection()
    _injury_retention()
    yield


def _injury_retention():
    """Pain check-ins older than 12 months are deleted for everyone once a day (startup + first check-in of the day)."""
    from datetime import datetime, timezone
    from app.database import SessionLocal
    from app.injury.service import purge_daily
    try:
        db = SessionLocal()
    except Exception:
        return
    try:
        purge_daily(db, datetime.now(timezone.utc).date())
    finally:
        db.close()


app = FastAPI(
    title="MotionForge 3D API",
    version="1.0.0",
    description="AI-powered exercise posture correction — real-time 3D pose analysis",
    lifespan=lifespan,
)

origins = [o.strip() for o in settings.cors_origins.split(",")]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router,         prefix="/api/v1/auth",         tags=["auth"])
app.include_router(users_router,        prefix="/api/v1/users",        tags=["users"])
app.include_router(profiles_router,     prefix="/api/v1/profile",      tags=["profiles"])
app.include_router(sessions_router,     prefix="/api/v1",              tags=["sessions"])
app.include_router(analytics_router,    prefix="/api/v1/analytics",    tags=["analytics"])
app.include_router(gamification_router, prefix="/api/v1/gamification", tags=["gamification"])
app.include_router(injury_router,       prefix="/api/v1",              tags=["injury"])
app.include_router(chatbot_router,      prefix="/api/v1/chatbot",      tags=["chatbot"])
app.include_router(nutrition_router,    prefix="/api/v1",              tags=["nutrition"])
app.include_router(journey_router,      prefix="/api/v1",              tags=["journey"])
app.include_router(coach_router,        prefix="/api/v1/coach",        tags=["coach"])
app.include_router(preferences_router,  prefix="/api/v1",              tags=["preferences"])
app.include_router(habits_router,       prefix="/api/v1/habits",       tags=["habits"])
app.include_router(meals_router,        prefix="/api/v1/meal-plan",    tags=["meals"])


@app.get("/")
def root():
    return {"message": "MotionForge 3D API", "version": "1.0.0", "status": "running"}


@app.get("/health")
def health():
    return {"status": "ok"}
