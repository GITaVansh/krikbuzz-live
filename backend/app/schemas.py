from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field

PredictionBucket = Literal["0-5", "6-10", "11+"]


class SignupRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)
    name: str = Field(min_length=1, max_length=100)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    name: str
    role: str


class AuthResponse(BaseModel):
    token: str
    user: UserOut


class PredictionRequest(BaseModel):
    innings: int = Field(ge=1, le=2)
    over: int = Field(ge=1, le=50)
    bucket: PredictionBucket


class ChatRequest(BaseModel):
    text: str = Field(min_length=1, max_length=400)


class AskRequest(BaseModel):
    question: str = Field(min_length=2, max_length=300)


class AskResponse(BaseModel):
    answer: str


class SimulateRequest(BaseModel):
    count: int = Field(default=1, ge=1, le=24)


class HealthResponse(BaseModel):
    status: str = "ok"


class CreatedResponse(BaseModel):
    id: int
    created_at: datetime
