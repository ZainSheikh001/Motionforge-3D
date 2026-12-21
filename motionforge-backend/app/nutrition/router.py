"""Nutrition API (mounted at /api/v1). Meal records only — photos never reach the server.

POST   /meals                save a meal; idempotent on client_meal_id (201 new, 200 repeat)
GET    /meals?from&to        list (newest first)
GET    /meals/daily?date=    one local day: meals + totals (kcal, protein, carbs, fat, fibre)
GET    /meals/days?from&to   per-day totals (history)
GET    /meals/{id}
PUT    /meals/{id}           edit (items replaced)
DELETE /meals/{id}
POST   /nutrition/feedback   dish confirmed / corrected (prediction + choice only), idempotent
GET    /nutrition/settings · PUT /nutrition/settings   plate size, reference coin
GET    /nutrition/foods      the food table (the app ships the same data offline)
"""
import json
from datetime import date
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.auth.dependencies import get_current_active_user
from app.database import get_db
from app.nutrition import service
from app.nutrition.schemas import FeedbackBatchIn, MealIn, MealUpdateIn, SettingsIn
from app.users.models import User

router = APIRouter()
MAX_MEAL_BYTES = 32 * 1024     # a meal record is a few KB; anything bigger is not a meal record


@router.post("/meals", status_code=status.HTTP_201_CREATED)
async def save_meal(request: Request, response: Response, db: Session = Depends(get_db),
                    current_user: User = Depends(get_current_active_user)):
    body = await request.body()
    if len(body) > MAX_MEAL_BYTES:
        raise HTTPException(status_code=413, detail=f"Meal record over {MAX_MEAL_BYTES // 1024} KB")
    try:
        rec = MealIn.model_validate(json.loads(body or b"null"))
    except json.JSONDecodeError:
        raise HTTPException(status_code=422, detail="Body is not valid JSON")
    except ValidationError as e:
        raise HTTPException(status_code=422, detail=json.loads(e.json(include_url=False)))
    m, created = service.save_meal(db, current_user, rec)
    if not created:
        response.status_code = status.HTTP_200_OK
    return service.meal_out(m)


@router.get("/meals")
def list_meals(date_from: date | None = Query(None, alias="from"), date_to: date | None = Query(None, alias="to"),
               limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0),
               db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    return service.list_meals(db, current_user, date_from, date_to, limit, offset)


@router.get("/meals/daily")
def daily(day: date = Query(..., alias="date"), db: Session = Depends(get_db),
          current_user: User = Depends(get_current_active_user)):
    return service.daily(db, current_user, day)


@router.get("/meals/days")
def days(date_from: date = Query(..., alias="from"), date_to: date = Query(..., alias="to"),
         db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    if (date_to - date_from).days > 366:
        raise HTTPException(status_code=422, detail="Range is limited to 366 days")
    return service.days(db, current_user, date_from, date_to)


@router.get("/meals/{meal_id}")
def get_meal(meal_id: UUID, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    return service.meal_out(service.owned(db, current_user, meal_id))


@router.put("/meals/{meal_id}")
def update_meal(meal_id: UUID, data: MealUpdateIn, db: Session = Depends(get_db),
                current_user: User = Depends(get_current_active_user)):
    return service.meal_out(service.update_meal(db, current_user, meal_id, data))


@router.delete("/meals/{meal_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_meal(meal_id: UUID, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    service.delete_meal(db, current_user, meal_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/nutrition/feedback")
def feedback(data: FeedbackBatchIn, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    return service.save_feedback(db, current_user, data.events)


@router.get("/nutrition/settings")
def get_settings(db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    return service.get_settings(db, current_user)


@router.put("/nutrition/settings")
def put_settings(data: SettingsIn, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    return service.put_settings(db, current_user, data)


@router.get("/nutrition/foods")
def foods(db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    return dict(foods=service.foods(db))
