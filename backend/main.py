from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from database import create_db_and_tables
from routers import auth, files, schemas, config, extraction
from sqlmodel import Session, select
from database import engine
from models import User
from routers.auth import get_password_hash

app = FastAPI(title="InfoExtractor API")

# CORS - Allow frontend to access the API
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5180", "http://127.0.0.1:5180"],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
    allow_headers=["*"],
    expose_headers=["*"],
)

@app.on_event("startup")
def on_startup():
    create_db_and_tables()
    try:
        with Session(engine) as session:
            u = session.exec(select(User).where(User.username == "jiangdong")).first()
            if not u:
                user = User(username="jiangdong", hashed_password=get_password_hash("jintian"))
                session.add(user)
                session.commit()
    except Exception as e:
        print(f"[STARTUP] Seed user failed: {e}")

app.include_router(auth.router)
app.include_router(files.router)
app.include_router(schemas.router)
app.include_router(config.router)
app.include_router(extraction.router)

@app.get("/")
def read_root():
    return {"message": "InfoExtractor API is running"}

# Mount storage for serving files
app.mount("/storage", StaticFiles(directory="../storage"), name="storage")
