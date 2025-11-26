from typing import List
from fastapi import APIRouter, Depends, HTTPException
from sqlmodel import Session, select
from database import get_session
from models import User, ModelConfig
from routers.auth import get_current_user
from pydantic import BaseModel

router = APIRouter(prefix="/config", tags=["config"])

class ModelConfigCreate(BaseModel):
    name: str
    api_key: str
    model_name: str
    base_url: str

@router.get("/", response_model=List[ModelConfig])
def list_configs(
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session)
):
    """List all model configurations for the current user"""
    configs = session.exec(select(ModelConfig).where(ModelConfig.user_id == current_user.id)).all()
    return configs

@router.get("/active", response_model=ModelConfig)
def get_active_config(
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session)
):
    """Get the currently active configuration"""
    config = session.exec(
        select(ModelConfig)
        .where(ModelConfig.user_id == current_user.id, ModelConfig.is_active == True)
    ).first()
    
    if not config:
        # Return default config if no active config exists
        return ModelConfig(
            user_id=current_user.id,
            name="Default",
            api_key="ms-4c338a0b-54bc-46ec-9918-6a7d227e1262",
            model_name="Qwen/Qwen3-VL-235B-A22B-Instruct",
            base_url="https://api-inference.modelscope.cn/v1/",
            is_active=True
        )
    return config

@router.post("/", response_model=ModelConfig)
def create_config(
    config_in: ModelConfigCreate,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session)
):
    """Create a new model configuration"""
    # Check if name already exists for this user
    existing = session.exec(
        select(ModelConfig)
        .where(ModelConfig.user_id == current_user.id, ModelConfig.name == config_in.name)
    ).first()
    
    if existing:
        raise HTTPException(status_code=400, detail="Configuration name already exists")
    
    # If this is the first config, make it active
    existing_configs = session.exec(
        select(ModelConfig).where(ModelConfig.user_id == current_user.id)
    ).all()
    
    is_first = len(existing_configs) == 0
    
    config = ModelConfig(
        user_id=current_user.id,
        name=config_in.name,
        api_key=config_in.api_key,
        model_name=config_in.model_name,
        base_url=config_in.base_url,
        is_active=is_first
    )
    
    session.add(config)
    session.commit()
    session.refresh(config)
    return config

@router.put("/{config_id}/activate")
def activate_config(
    config_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session)
):
    """Set a configuration as active (deactivates all others)"""
    # Get the config to activate
    config = session.get(ModelConfig, config_id)
    if not config or config.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Configuration not found")
    
    # Deactivate all configs for this user
    all_configs = session.exec(
        select(ModelConfig).where(ModelConfig.user_id == current_user.id)
    ).all()
    
    for c in all_configs:
        c.is_active = (c.id == config_id)
        session.add(c)
    
    session.commit()
    session.refresh(config)
    return config

@router.delete("/{config_id}")
def delete_config(
    config_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session)
):
    """Delete a model configuration"""
    config = session.get(ModelConfig, config_id)
    if not config or config.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Configuration not found")
    
    was_active = config.is_active
    session.delete(config)
    session.commit()
    
    # If we deleted the active config, activate another one if available
    if was_active:
        remaining = session.exec(
            select(ModelConfig).where(ModelConfig.user_id == current_user.id)
        ).first()
        if remaining:
            remaining.is_active = True
            session.add(remaining)
            session.commit()
    
    return {"ok": True}

@router.post("/test")
async def test_config(
    config_in: ModelConfigCreate,
    current_user: User = Depends(get_current_user)
):
    """Test a model configuration before saving"""
    from openai import AsyncOpenAI
    import asyncio
    
    try:
        client = AsyncOpenAI(
            api_key=config_in.api_key,
            base_url=config_in.base_url
        )
        
        # Simple test message
        response = await client.chat.completions.create(
            model=config_in.model_name,
            messages=[
                {"role": "user", "content": "Hello, respond with 'OK' if you are working."}
            ],
            temperature=0,
            max_tokens=10,
            timeout=30
        )
        
        return {
            "success": True,
            "message": "配置测试成功！模型响应正常。",
            "response": response.choices[0].message.content
        }
    except Exception as e:
        error_msg = str(e)
        # Extract meaningful error from API response if available
        if "has no provider supported" in error_msg:
            error_msg = f"模型 '{config_in.model_name}' 在此 API 端点不可用。请检查模型名称是否正确。"
        elif "Incorrect API key" in error_msg or "Invalid API key" in error_msg:
            error_msg = "API Key 无效，请检查密钥是否正确。"
        elif "timeout" in error_msg.lower():
            error_msg = "连接超时，请检查网络或 Base URL 是否正确。"
        
        return {
            "success": False,
            "message": f"配置测试失败: {error_msg}",
            "error": str(e)
        }
