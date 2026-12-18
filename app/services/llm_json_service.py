# -*-*coding: utf-8 -*-

"""
Shared JSON request service for local Ollama models.

Responsibilities:
- Create the OpenAI-compatible Ollama client.
- Request structured JSON output.
- Remove common Markdown wrappers.
- Parse JSON objects and arrays robustly.
- Retry once when the first response contains malformed JSON.
- Provide useful diagnostic output.
"""

import json
import os
import requests
import re
import time
from typing import Any

from dotenv import load_dotenv
#from openai import OpenAI

from app.llm_config import get_model_name, get_uca_model_name
from app.services.llm_metrics_service import record_llm_call


load_dotenv()


# ---------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------

def get_ollama_base_url() -> str:
    """
    Returns the OpenAI-compatible Ollama base URL.
    """

    return os.getenv(
        "OLLAMA_BASE_URL",
        "http://127.0.0.1:11434/v1",
    ).rstrip("/")

def get_ollama_native_url() -> str:
    """
    Returns the native Ollama server URL.
    """

    return os.getenv(
        "OLLAMA_NATIVE_URL",
        "http://127.0.0.1:11434",
    ).rstrip("/")


def use_ollama_thinking() -> bool:
    """Enable Gemma thinking mode only when explicitly requested."""
    return os.getenv("OLLAMA_USE_THINKING", "false").strip().lower() in {
        "1",
        "true",
        "yes",
        "on",
    }


def get_thinking_repeat_penalty() -> float:
    """Return the repetition penalty used for thinking requests."""
    try:
        return max(
            1.0,
            float(os.getenv("OLLAMA_THINKING_REPEAT_PENALTY", "1.1")),
        )
    except (TypeError, ValueError):
        return 1.1


DEFAULT_TEMPERATURE = 0.3


def get_env_temperature(name: str, default: float) -> float:
    """Read a sampling temperature from the environment, clamped to 0-2."""
    try:
        return min(2.0, max(0.0, float(os.getenv(name, str(default)))))
    except (TypeError, ValueError):
        return default

# ---------------------------------------------------------------------
# JSON cleaning and parsing
# ---------------------------------------------------------------------

def clean_json_response(
    text: str
) -> str:
    """
    Removes common local-LLM formatting around a JSON response.

    Handles:
    - ```json fences
    - ordinary ``` fences
    - leading/trailing whitespace
    - leading explanatory text before the first JSON object or array
    """

    if not text:
        raise ValueError(
            "The LLM returned an empty response."
        )

    cleaned = text.strip()

    # Remove opening Markdown fence
    cleaned = re.sub(
        r"^\s*```(?:json|JSON)?\s*",
        "",
        cleaned,
    )

    # Remove closing Markdown fence
    cleaned = re.sub(
        r"\s*```\s*$",
        "",
        cleaned,
    )

    cleaned = cleaned.strip()

    return cleaned


def find_first_json_value(
    text: str
) -> Any:
    """
    Finds and decodes the first valid JSON object or array in text.

    json.JSONDecoder.raw_decode is safer than a greedy regular expression
    because it stops when the first complete JSON value ends.
    """

    decoder = json.JSONDecoder()

    possible_starts = [
        index
        for index, character in enumerate(text)
        if character in "{["
    ]

    last_error: Exception | None = None

    for start_index in possible_starts:

        candidate = text[start_index:]

        try:
            parsed, _ = decoder.raw_decode(
                candidate
            )

            return parsed

        except json.JSONDecodeError as error:
            last_error = error

    if last_error:
        raise last_error

    raise ValueError(
        "No JSON object or array was found in the response."
    )


def parse_json_response(
    text: str,
    debug_label: str = "LLM JSON"
) -> dict:
    """
    Parses an LLM response into a dictionary.

    A top-level JSON object is returned unchanged.

    A top-level JSON array is wrapped as:
        {"items": [...]}

    Individual extraction prompts should normally request a JSON object,
    for example:
        {"hazards": [...]}
    """

    cleaned = clean_json_response(
        text
    )

    # First try parsing the whole cleaned response.
    try:
        parsed = json.loads(
            cleaned
        )

    except json.JSONDecodeError:

        # If the model added text before or after JSON,
        # locate the first complete JSON value.
        parsed = find_first_json_value(
            cleaned
        )

    if isinstance(parsed, dict):
        return parsed

    if isinstance(parsed, list):
        print(
            f"{debug_label}: the model returned a top-level array. "
            "It was wrapped under the 'items' key."
        )

        return {
            "items": parsed
        }

    raise ValueError(
        f"{debug_label}: expected a JSON object or array, "
        f"but received {type(parsed).__name__}."
    )


# ---------------------------------------------------------------------
# LLM calls
# ---------------------------------------------------------------------

def request_ollama_chat(
    system_prompt: str,
    user_content: str,
    debug_label: str,
    thinking: bool,
    temperature: float | None = None,
    model: str | None = None,
) -> str:
    """
    Sends one chat request through Ollama's native API and returns content.

    Native /api/chat is used because Gemma 4 can return an empty
    content field through the OpenAI-compatible endpoint.
    """

    model_name = get_model_name() if model is None else model

    print(f"{debug_label}: using Ollama model '{model_name}'.")

    url = (
        f"{get_ollama_native_url()}"
        "/api/chat"
    )

    options = {
        "temperature": (
            DEFAULT_TEMPERATURE if temperature is None else temperature
        ),
        # Thinking mode spends part of the budget on reasoning
        # tokens, so it needs headroom beyond the final JSON.
        "num_predict": 20480 if thinking else 8192,
        # Default num_ctx (4096) truncates prompt + thinking +
        # JSON before generation finishes; raise it explicitly.
        "num_ctx": 20480 if thinking else 8192,
    }
    if thinking:
        options["repeat_penalty"] = get_thinking_repeat_penalty()

    started = time.perf_counter()
    response = requests.post(
        url,
        json={
            "model": model_name,

            "messages": [
                {
                    "role": "system",
                    "content": (
                        system_prompt.strip()
                        + "\n\n"
                        + "OUTPUT REQUIREMENTS:\n"
                        + "- Return exactly one valid JSON object.\n"
                        + "- Do not use Markdown or code fences.\n"
                        + "- Do not include introductory text.\n"
                        + "- Do not include text after the JSON.\n"
                        + "- Do not include comments or trailing commas.\n"
                    ),
                },
                {
                    "role": "user",
                    "content": user_content,
                },
            ],

            # Gemma thinking mode is optional. When enabled, keep it compatible
            # with JSON mode by requiring structured output still.
            "think": thinking,

            # Force JSON output.
            "format": "json",

            "stream": False,

            "options": options,
        },
        timeout=600,
    )

    try:
        response.raise_for_status()
    except requests.HTTPError as error:
        response_text = response.text.strip()
        raise requests.HTTPError(
            f"{debug_label}: Ollama request failed with HTTP "
            f"{response.status_code} at {url}. "
            f"Response: {response_text[:500]}",
            response=response,
        ) from error

    response_data = response.json()
    record_llm_call(
        debug_label, response_data, time.perf_counter() - started, thinking
    )

    message = response_data.get(
        "message",
        {}
    )

    content = message.get(
        "content",
        ""
    )

    if not content:
        print(
            f"{debug_label}: Ollama returned "
            f"empty message content (thinking={thinking})."
        )

        print(
            "Full Ollama response:"
        )

        print(
            json.dumps(
                response_data,
                indent=2,
            )
        )

    return content


def make_json_request(
    system_prompt: str,
    user_content: str,
    debug_label: str,
    thinking: bool | None = None,
    temperature: float | None = None,
    model: str | None = None,
) -> str:
    """
    Sends one JSON request through Ollama's native API.

    Some models return the final JSON only in the "thinking" field, or an
    empty "content" field, when thinking mode runs out of budget. When
    thinking is requested, one automatic non-thinking retry is attempted
    before failing.
    """

    resolved_thinking = (
        use_ollama_thinking()
        if thinking is None
        else thinking
    )

    content = request_ollama_chat(
        system_prompt=system_prompt,
        user_content=user_content,
        debug_label=debug_label,
        thinking=resolved_thinking,
        temperature=temperature,
        model=model,
    )

    if not content and resolved_thinking:
        print(
            f"{debug_label}: retrying without thinking mode "
            "after empty content."
        )

        content = request_ollama_chat(
            system_prompt=system_prompt,
            user_content=user_content,
            debug_label=debug_label,
            thinking=False,
            temperature=temperature,
            model=model,
        )

    if not content:
        raise ValueError(
            f"{debug_label}: Ollama returned "
            "no message content."
        )

    return content


def repair_json_response(
    malformed_text: str,
    debug_label: str,
    model: str | None = None,
) -> str:
    repair_prompt = f"""
Convert the text below into exactly one valid JSON object.

Requirements:
- Preserve the original information.
- Do not add analytical content.
- Correct only JSON syntax and structure.
- Return JSON only.

Malformed response:
{malformed_text}
"""

    return make_json_request(
        system_prompt=(
            "Repair malformed JSON without adding "
            "or removing analytical content."
        ),
        user_content=repair_prompt,
        debug_label=f"{debug_label} repair",
        model=model,
    )

    # print(
    #     f"Retrying malformed JSON for step: {debug_label}"
    # )

    # response = client.chat.completions.create(
    #     model=model_name,
    #     messages=[
    #         {
    #             "role": "system",
    #             "content": (
    #                 "You repair malformed JSON. "
    #                 "Return exactly one valid JSON object and nothing else."
    #             ),
    #         },
    #         {
    #             "role": "user",
    #             "content": repair_prompt,
    #         },
    #     ],
    #     temperature=0,
    #     max_tokens=8192,
    #     response_format={
    #         "type": "json_object"
    #     },
    # )

    # content = (
    #     response.choices[0]
    #     .message.content
    # )

    # if not content:
    #     raise ValueError(
    #         f"{debug_label}: JSON repair returned no content."
    #     )

    # return content


# ---------------------------------------------------------------------
# Public service function
# ---------------------------------------------------------------------

def ask_llm_for_json(
    system_prompt: str,
    user_content: str,
    debug_label: str = "LLM JSON",
    thinking: bool | None = None,
    temperature: float | None = None,
    model: str | None = None,
) -> dict:
    """
    Sends a staged extraction request to Ollama and returns parsed JSON.

    Processing:
    1. Request JSON-mode output.
    2. Parse the complete response.
    3. If needed, extract JSON from surrounding text.
    4. If parsing still fails, request one structural repair.
    5. Raise an informative error if the repair also fails.
    """

    request_model = get_model_name() if model is None else model
    raw_content = make_json_request(
        system_prompt=system_prompt,
        user_content=user_content,
        debug_label=debug_label,
        thinking=thinking,
        temperature=temperature,
        model=request_model,
    )

    try:
        parsed = parse_json_response(
            raw_content,
            debug_label=debug_label,
        )

        # print(
        #     f"JSON parsing succeeded in step: {debug_label}"
        # )

        return parsed

    except Exception as first_error:

        print(
            f"JSON parsing failed in step: {debug_label}"
        )

        print(
            f"First parsing error: "
            f"{type(first_error).__name__}: {first_error}"
        )

        print(
            "\n================ RAW LLM RESPONSE ================"
        )
        print(raw_content)
        print(
            "==================================================\n"
        )

    # Retry once by asking the model to repair only the JSON structure.
    repaired_content = repair_json_response(
        malformed_text=raw_content,
        debug_label=debug_label,
        model=request_model,
    )

    try:
        parsed = parse_json_response(
            repaired_content,
            debug_label=f"{debug_label} repair",
        )

        print(
            f"JSON repair succeeded in step: {debug_label}"
        )

        return parsed

    except Exception as repair_error:

        print(
            f"JSON repair failed in step: {debug_label}"
        )

        print(
            f"Repair parsing error: "
            f"{type(repair_error).__name__}: {repair_error}"
        )

        print(
            "\n=============== REPAIRED RESPONSE ================"
        )
        print(repaired_content)
        print(
            "==================================================\n"
        )

        raise ValueError(
            f"Unable to obtain valid JSON for '{debug_label}'. "
            f"Initial error: {first_error}. "
            f"Repair error: {repair_error}."
        ) from repair_error