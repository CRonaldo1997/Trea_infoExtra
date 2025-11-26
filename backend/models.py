from typing import Optional, List
from sqlmodel import Field, SQLModel, Relationship
from datetime import datetime

class User(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    username: str = Field(index=True, unique=True)
    hashed_password: str
    files: List["File"] = Relationship(back_populates="owner")
    schemas: List["Schema"] = Relationship(back_populates="owner")

class File(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    filename: str
    file_path: str
    upload_time: datetime = Field(default_factory=datetime.utcnow)
    owner_id: int = Field(foreign_key="user.id")
    status: str = Field(default="uploaded") # uploaded, processing, completed, failed
    owner: User = Relationship(back_populates="files")
    extraction_results: List["ExtractionResult"] = Relationship(back_populates="file")

class SchemaBase(SQLModel):
    name: str
    content: str

class Schema(SchemaBase, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    owner_id: int = Field(foreign_key="user.id")
    owner: User = Relationship(back_populates="schemas")

class SchemaCreate(SchemaBase):
    pass

class ExtractionResult(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    file_id: int = Field(foreign_key="file.id")
    file: File = Relationship(back_populates="extraction_results")
    schema_id: Optional[int] = Field(default=None, foreign_key="schema.id")
    result_data: str  # JSON string of extracted data
    corrected_data: Optional[str] = Field(default=None) # JSON string of user corrected data
    created_at: datetime = Field(default_factory=datetime.utcnow)

class ModelConfig(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id")
    name: str  # User-friendly name for this configuration
    api_key: str
    model_name: str = Field(default="Qwen/Qwen3-VL-235B-A22B-Instruct")
    base_url: str = Field(default="https://api-inference.modelscope.cn/v1/")
    is_active: bool = Field(default=False)  # Only one config should be active per user
    created_at: datetime = Field(default_factory=datetime.utcnow)
