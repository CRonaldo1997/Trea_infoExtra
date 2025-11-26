from typing import List
from fastapi import APIRouter, Depends, HTTPException
from sqlmodel import Session, select
from database import get_session
from models import User, Schema, SchemaCreate
from routers.auth import get_current_user

router = APIRouter(prefix="/schemas", tags=["schemas"])

@router.post("/", response_model=Schema)
def create_schema(
    schema: SchemaCreate,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session)
):
    # Check for duplicate name
    existing_schema = session.exec(
        select(Schema).where(
            Schema.owner_id == current_user.id,
            Schema.name == schema.name
        )
    ).first()
    
    if existing_schema:
        raise HTTPException(status_code=400, detail="Schema with this name already exists")

    try:
        print(f"Creating schema: {schema.dict()} for user {current_user.id}")
        db_schema = Schema(**schema.dict(), owner_id=current_user.id)
        session.add(db_schema)
        session.commit()
        session.refresh(db_schema)
        return db_schema
    except Exception as e:
        print(f"Error creating schema: {e}")
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")

@router.get("/", response_model=List[Schema])
def list_schemas(
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session)
):
    return session.exec(select(Schema).where(Schema.owner_id == current_user.id)).all()

@router.delete("/{schema_id}")
def delete_schema(
    schema_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session)
):
    schema = session.get(Schema, schema_id)
    if not schema or schema.owner_id != current_user.id:
        raise HTTPException(status_code=404, detail="Schema not found")
    session.delete(schema)
    session.commit()
    return {"ok": True}
