"""Shared configuration for Ollama model selection."""

import os
from pathlib import Path

from dotenv import dotenv_values


ENV_FILE = Path(__file__).resolve().parent.parent / ".env"
DEFAULT_OLLAMA_MODEL = "gemma4:26b"


def _configured_model(name: str) -> str | None:
    file_values = dotenv_values(ENV_FILE)
    if name in file_values:
        value = file_values[name]
    else:
        value = os.getenv(name)
    return value.strip() if value and value.strip() else None


def get_model_name() -> str:
    """Read the default model from the repository .env file."""
    return _configured_model("OLLAMA_MODEL") or DEFAULT_OLLAMA_MODEL


def get_uca_model_name() -> str:
    """Read the UCA-specific model, falling back to the shared model."""
    return _configured_model("OLLAMA_UCA_MODEL") or get_model_name()
