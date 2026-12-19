"""Every route of the module, in one router."""

from fastapi import APIRouter

from app.api.routes import auth, health, lots, qc, quality, recall

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(lots.router)
api_router.include_router(quality.router)
api_router.include_router(recall.router)
api_router.include_router(qc.router)
