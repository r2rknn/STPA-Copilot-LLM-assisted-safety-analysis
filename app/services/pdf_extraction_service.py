# -*- coding: utf-8 -*-
"""Extract a brief explanation and STPA sections from PDF content."""

import base64
import io
import json
import os
import re
import time

import fitz
import requests
from dotenv import load_dotenv
from pypdf import PdfReader

from app.llm_config import get_model_name
from app.prompts.pdf_extraction_prompt import (
    PDF_BRIEF_EXPLANATION_PROMPT,
    PDF_CONTROLLERS_PROMPT,
    PDF_CONTROL_ACTIONS_PROMPT,
    PDF_CONTROLLED_PROCESSES_PROMPT,
    PDF_FEEDBACK_PROMPT,
    PDF_SYSTEM_STATES_PROMPT,
)
from app.services.llm_metrics_service import record_llm_call, tracked

load_dotenv()

OLLAMA_NATIVE_URL = os.getenv(
    "OLLAMA_NATIVE_URL", "http://127.0.0.1:11434"
).rstrip("/")
MAX_PDF_PAGES = int(os.getenv("MAX_PDF_PAGES", "15"))
MAX_TEXT_CHARACTERS = int(os.getenv("MAX_PDF_TEXT_CHARACTERS", "50000"))
SECTION_OUTPUT_TOKENS = int(os.getenv("MAX_PDF_SECTION_TOKENS", "4096"))
BRIEF_EXPLANATION_OUTPUT_TOKENS = int(
    os.getenv("MAX_PDF_BRIEF_EXPLANATION_TOKENS", "32768")
)
SYSTEM_STATES_OUTPUT_TOKENS = int(
    os.getenv("MAX_PDF_SYSTEM_STATES_TOKENS", "32768")
)
CONTROL_ACTIONS_OUTPUT_TOKENS = int(
    os.getenv("MAX_PDF_CONTROL_ACTIONS_TOKENS", "32768")
)
PDF_CONTEXT_TOKENS = int(os.getenv("MAX_PDF_CONTEXT_TOKENS", "32768"))


def get_pdf_repeat_penalty() -> float:
    """Repetition penalty for PDF extraction, separate from the shared LLM service."""
    try:
        return max(1.0, float(os.getenv("PDF_REPEAT_PENALTY", "1.1")))
    except (TypeError, ValueError):
        return 1.1


def extract_pdf_text(pdf_bytes: bytes) -> str:
    reader = PdfReader(io.BytesIO(pdf_bytes))
    pages = []
    for number, page in enumerate(reader.pages[:MAX_PDF_PAGES], start=1):
        text = page.extract_text() or ""
        if text.strip():
            pages.append(f"\n--- PDF PAGE {number} ---\n{text.strip()}")
    return "\n".join(pages)[:MAX_TEXT_CHARACTERS]


def render_pdf_pages(pdf_bytes: bytes) -> list[str]:
    document = fitz.open(stream=pdf_bytes, filetype="pdf")
    try:
        return [
            base64.b64encode(
                document.load_page(index)
                .get_pixmap(matrix=fitz.Matrix(2.0, 2.0), alpha=False)
                .tobytes("png")
            ).decode("utf-8")
            for index in range(min(document.page_count, MAX_PDF_PAGES))
        ]
    finally:
        document.close()


def parse_json_content(content: str) -> dict:
    cleaned = str(content or "").strip()
    if cleaned.startswith("```json"):
        cleaned = cleaned[len("```json"):].lstrip()
    elif cleaned.startswith("```"):
        cleaned = cleaned[3:].lstrip()
    if cleaned.endswith("```"):
        cleaned = cleaned[:-3].rstrip()
    if not cleaned:
        raise ValueError("Gemma returned no extraction content.")
    result = json.loads(cleaned)
    if not isinstance(result, dict):
        raise ValueError("PDF extraction did not return a JSON object.")
    return result


def model_supports_vision(model_name: str) -> bool | None:
    """Return whether Ollama reports image-input support for this model."""
    response = requests.post(
        f"{OLLAMA_NATIVE_URL}/api/show",
        json={"model": model_name},
        timeout=30,
    )
    response.raise_for_status()
    metadata = response.json()
    if not isinstance(metadata, dict):
        raise ValueError("Ollama returned invalid model metadata.")

    capabilities = metadata.get("capabilities")
    if capabilities is None:
        return None
    if not isinstance(capabilities, list) or not all(
        isinstance(capability, str) for capability in capabilities
    ):
        raise ValueError("Ollama returned invalid model capability metadata.")
    return "vision" in capabilities


def ollama_json(
    prompt: str,
    user_content: str,
    images: list[str],
    label: str,
    think: bool = False,
    num_predict: int | None = None,
) -> dict:
    """Run one bounded section extraction and parse its JSON response."""
    content = ""
    thinking_modes = [True, False] if think else [False]
    for thinking_mode in thinking_modes:
        content_parts = []
        thinking_output = False
        response_data = None
        started = time.perf_counter()
        with requests.post(
            f"{OLLAMA_NATIVE_URL}/api/chat",
            json={
                "model": get_model_name(),
                "messages": [
                    {"role": "system", "content": prompt},
                    {"role": "user", "content": user_content, "images": images},
                ],
                "think": thinking_mode,
                "format": "json",
                "stream": True,
                "options": {
                    "temperature": 0.2,
                    "num_predict": num_predict or SECTION_OUTPUT_TOKENS,
                    "num_ctx": PDF_CONTEXT_TOKENS,
                    "repeat_penalty": get_pdf_repeat_penalty(),
                },
            },
            timeout=600,
            stream=True,
        ) as response:
            response.raise_for_status()
            for line in response.iter_lines(decode_unicode=True):
                if not line:
                    continue
                try:
                    chunk = json.loads(line)
                except json.JSONDecodeError as error:
                    raise ValueError(f"{label} extraction received invalid stream JSON.") from error
                if not isinstance(chunk, dict):
                    raise ValueError(f"{label} extraction received an invalid stream event.")
                if "error" in chunk:
                    raise ValueError(f"{label} extraction failed: {chunk['error']}")
                message = chunk.get("message")
                if message is None:
                    message = {}
                elif not isinstance(message, dict):
                    raise ValueError(f"{label} extraction received an invalid stream message.")
                raw_content = message.get("content")
                if raw_content is not None and not isinstance(raw_content, str):
                    raise ValueError(f"{label} extraction returned non-text content.")
                if raw_content:
                    content_parts.append(raw_content)
                thinking_output = thinking_output or bool(message.get("thinking"))
                if chunk.get("done") is True:
                    response_data = chunk
                    break

        if response_data is None:
            raise ValueError(f"{label} extraction stream ended before completion.")
        record_llm_call(
            label, response_data, time.perf_counter() - started, thinking_mode
        )
        content = "".join(content_parts)
        if content.strip():
            break
        if thinking_mode:
            diagnostics = []
            if response_data.get("done_reason") is not None:
                diagnostics.append(f"reason={response_data['done_reason']}")
            if response_data.get("eval_count") is not None:
                diagnostics.append(f"generated_tokens={response_data['eval_count']}")
            if thinking_output:
                diagnostics.append("thinking_output=yes")
            details = f" ({', '.join(diagnostics)})" if diagnostics else ""
            print(
                f"{label}: empty response with thinking enabled{details}; "
                "retrying without thinking."
            )

    if not content.strip():
        raise ValueError(f"{label} extraction returned no content after retry.")

    try:
        return parse_json_content(content)
    except json.JSONDecodeError as error:
        raise ValueError(
            f"{label} extraction returned incomplete JSON at line "
            f"{error.lineno}, column {error.colno}. Increase the relevant "
            "PDF output token limit or reduce MAX_PDF_PAGES."
        ) from error


def section_input(
    pdf_text: str,
    context: dict | None = None,
) -> str:
    payload = {
        "extracted_pdf_text": pdf_text or "No embedded text was available.",
    }
    if context:
        payload["accepted_context"] = context
    return json.dumps(payload, ensure_ascii=False)


def list_value(result: dict, key: str) -> list:
    value = result.get(key)
    return value if isinstance(value, list) else []


def collect_assumptions(*results: dict) -> list[str]:
    return list(dict.fromkeys(
        str(item).strip()
        for result in results
        for item in list_value(result, "assumptions")
        if str(item).strip()
    ))



def assign_ids(items: list, prefix: str) -> list[dict]:
    return [{**item, "id": f"{prefix}-{index}"} for index, item in enumerate(items, 1) if isinstance(item, dict)]


def entity_key(name) -> str:
    return " ".join(
        str(name or "").lower().replace("-", " ").replace("_", " ").split()
    )


def drop_controller_duplicates(processes: list, controllers: list) -> list:
    """Remove processes that repeat an accepted controller."""
    controller_names = {
        entity_key(item.get("name"))
        for item in controllers
        if isinstance(item, dict)
    }
    kept = []
    for process in processes:
        if isinstance(process, dict) and entity_key(process.get("name")) in controller_names:
            print(f"Removing controller duplicate from processes: {process.get('name')}")
            continue
        kept.append(process)
    return kept


def align_action_targets(actions: list[dict], controllers: list, processes: list) -> list[dict]:
    """Derive target_type from the accepted ID set so it cannot contradict target_id."""
    controller_ids = {str(item.get("id")) for item in controllers if isinstance(item, dict)}
    process_ids = {str(item.get("id")) for item in processes if isinstance(item, dict)}
    result = []
    for action in actions:
        target_id = str(action.get("target_id") or "")
        if target_id in controller_ids:
            action = {**action, "target_type": "controller"}
        elif target_id in process_ids:
            action = {**action, "target_type": "controlled_process"}
        result.append(action)
    return result


def normalize_text_list(value) -> list[str]:
    if value is None:
        return []
    values = value if isinstance(value, list) else [value]
    return list(dict.fromkeys(
        str(item).strip() for item in values
        if str(item).strip() and str(item).strip().casefold()
        not in {"none", "null", "n/a", "unknown", "not specified"}
    ))


def normalize_control_action_fields(items: list[dict]) -> list[dict]:
    fields = (
        "applicable_states", "required_when", "prohibited_when",
        "permitted_or_harmless_when",
    )
    result = []
    for source in items:
        if not isinstance(source, dict):
            continue
        item = dict(source)
        for field in fields:
            item[field] = normalize_text_list(item.get(field))
        result.append(item)
    return result


def split_action_names(value) -> list[str]:
    """Turn a state's action field (list or 'A, B; C') into separate names."""
    return [
        part.strip()
        for text in normalize_text_list(value)
        for part in re.split(r"[,;]|\band\b", text)
        if part.strip()
    ]


def normalize_state_action_fields(states: list) -> list[dict]:
    """Store permitted/prohibited actions of each state as a list of names."""
    result = []
    for state in states:
        if not isinstance(state, dict):
            continue
        item = dict(state)
        for field in ("permitted_actions", "prohibited_actions"):
            if field in item:
                item[field] = split_action_names(item[field])
        result.append(item)
    return result


def names_action(listed_name: str, action_name: str) -> bool:
    """True when the whole-word action name appears in a listed action name."""
    action = entity_key(action_name)
    return bool(action) and f" {action} " in f" {entity_key(listed_name)} "


def mentions_state(statement: str, state_name: str) -> bool:
    """True when every word of the state name already appears in the statement."""
    state_words = re.findall(r"[a-z0-9]+", str(state_name).lower())
    statement_words = set(re.findall(r"[a-z0-9]+", str(statement).lower()))
    return bool(state_words) and all(word in statement_words for word in state_words)


def derive_action_rules_from_states(actions: list[dict], states: list[dict]) -> list[dict]:
    """Copy each state's permitted/prohibited actions onto the matching actions.

    A state is skipped when any existing statement of the action already
    mentions it, so model-written rules are kept and nothing is duplicated or
    contradicted.
    """
    result = []
    for source in actions:
        action = dict(source)
        name = str(action.get("name") or "")
        prohibited = list(action.get("prohibited_when") or [])
        permitted = list(action.get("permitted_or_harmless_when") or [])
        existing = [
            *prohibited,
            *permitted,
            *(action.get("required_when") or []),
            *(action.get("applicable_states") or []),
        ]
        for state in states:
            state_name = str(state.get("name") or "").strip()
            if not state_name or any(
                mentions_state(statement, state_name) for statement in existing
            ):
                continue
            is_prohibited = any(
                names_action(listed, name)
                for listed in split_action_names(state.get("prohibited_actions"))
            )
            is_permitted = any(
                names_action(listed, name)
                for listed in split_action_names(state.get("permitted_actions"))
            )
            if is_prohibited == is_permitted:
                continue
            if is_prohibited:
                statement = f"{state_name}: {name} must not be issued in this state."
                prohibited.append(statement)
            else:
                statement = f"{state_name}: {name} may be issued in this state."
                permitted.append(statement)
            existing.append(statement)
        action["prohibited_when"] = prohibited
        action["permitted_or_harmless_when"] = permitted
        result.append(action)
    return result

def build_system_description(result: dict) -> str:
    sections = [result["brief_explanation"]]
    specs = (
        ("Controllers", "controllers", ("id","responsibility",)),
        ("Controlled Processes", "controlled_processes", ("id","source_controller_id","description",)),
        ("Feedback Paths", "feedback", ("id", "source_type", "source_id", "target_controller", "purpose", "observable_form")),
        ("System States", "system_states", ("description", "controller_authority", "permitted_actions", "prohibited_actions", 
                                            "entry_condition", "exit_condition")),
        ("Control Actions", "control_actions", ("id","source_controller", "target_type", "target_id", "intended_effect",
                                                        "applicable_states", "required_when", "prohibited_when", "permitted_or_harmless_when")),
    )
    for heading, key, fields in specs:
        lines = []
        for item in result.get(key, []):
            lines.append(f"- {item.get('id', '')}: {item.get('name', 'Unnamed')}")
            for field in fields:
                value = item.get(field)
                if value not in (None, "", []):
                    text = "; ".join(map(str, value)) if isinstance(value, list) else str(value)
                    lines.append(f"  {field}: {text}")
        if lines:
            sections.append(f"## {heading}\n" + "\n".join(lines))
    return "\n\n".join(sections)

@tracked("PDF extraction")
def extract_system_from_pdf(pdf_bytes: bytes) -> dict:
    """Extract the requested sections in small, independently valid JSON calls."""
    print("Starting PDF extraction...")

    model_name = get_model_name()
    supports_vision = model_supports_vision(model_name)
    pdf_text = extract_pdf_text(pdf_bytes)
    if supports_vision is False and not pdf_text:
        raise ValueError(
            f"The configured Ollama model '{model_name}' does not support image "
            "input, and this PDF has no extractable text. Use a vision-capable "
            "model or OCR the PDF before uploading."
        )
    images = render_pdf_pages(pdf_bytes) if supports_vision is not False else []
    if not pdf_text and not images:
        raise ValueError("No readable text or page images could be extracted.")

    base_input = section_input(pdf_text)
    controllers = ollama_json(
        PDF_CONTROLLERS_PROMPT, base_input, images, "Controllers"
    )
    controllers["controllers"] = assign_ids(list_value(controllers, "controllers"), "C")
    processes = ollama_json(
        PDF_CONTROLLED_PROCESSES_PROMPT,
        section_input(pdf_text, {"controllers": list_value(controllers, "controllers")}),
        images,
        "Controlled processes",
    )
    processes["controlled_processes"] = assign_ids(
        drop_controller_duplicates(
            list_value(processes, "controlled_processes"),
            list_value(controllers, "controllers"),
        ),
        "P",
    )
    accepted_structure = {
        "controllers": list_value(controllers, "controllers"),
        "controlled_processes": list_value(processes, "controlled_processes"),
    }
    feedback = ollama_json(
        PDF_FEEDBACK_PROMPT,
        section_input(pdf_text, accepted_structure),
        images,
        "Feedback",
    )
    states = ollama_json(
        PDF_SYSTEM_STATES_PROMPT,
        section_input(pdf_text, accepted_structure),
        images,
        "System states",
        think=False,
        num_predict=SYSTEM_STATES_OUTPUT_TOKENS,
    )
    states["system_states"] = normalize_state_action_fields(
        list_value(states, "system_states")
    )
    action_context = {
        **accepted_structure,
        "system_states": list_value(states, "system_states"),
    }
    actions = ollama_json(
        PDF_CONTROL_ACTIONS_PROMPT,
        section_input(pdf_text, action_context),
        images,
        "Control actions",
        think=False,
        num_predict=CONTROL_ACTIONS_OUTPUT_TOKENS,
    )
    actions["control_actions"] = assign_ids(
        derive_action_rules_from_states(
            align_action_targets(
                normalize_control_action_fields(
                    list_value(actions, "control_actions")
                ),
                list_value(controllers, "controllers"),
                list_value(processes, "controlled_processes"),
            ),
            list_value(states, "system_states"),
        ),
        "CA",
    )
    feedback["feedback"] = assign_ids(list_value(feedback, "feedback"), "F")

    # The brief explanation runs last so it can summarize every accepted stage.
    # A failure here must not discard the completed structured sections.
    brief_context = {
        "controllers": list_value(controllers, "controllers"),
        "controlled_processes": list_value(processes, "controlled_processes"),
        "feedback": list_value(feedback, "feedback"),
        "system_states": list_value(states, "system_states"),
        "control_actions": list_value(actions, "control_actions"),
    }
    try:
        brief = ollama_json(
            PDF_BRIEF_EXPLANATION_PROMPT,
            section_input(pdf_text, brief_context),
            images,
            "Brief explanation",
            think=False,
            num_predict=BRIEF_EXPLANATION_OUTPUT_TOKENS,
        )
    except ValueError as error:
        print(f"Brief explanation failed, using fallback text: {error}")
        brief = {}
    explanation = str(brief.get("brief_explanation") or "").strip()
    if not explanation:
        explanation = (
            "Narrative summary could not be generated; the sections below "
            "were extracted directly from the source document."
        )

    assumptions = collect_assumptions(
        brief, controllers, processes, actions, feedback, states
    )
    if supports_vision is False:
        assumptions.append(
            f"PDF page images were not analyzed because the configured Ollama "
            f"model '{model_name}' does not support image input."
        )

    result = {
        "system_name": str(brief.get("system_name") or "").strip(),
        "brief_explanation": explanation,
        "controllers": list_value(controllers, "controllers"),
        "control_actions": list_value(actions, "control_actions"),
        "feedback": list_value(feedback, "feedback"),
        "system_states": list_value(states, "system_states"),
        "controlled_processes": list_value(processes, "controlled_processes"),
        "assumptions": assumptions,
    }
    result["system_description"] = build_system_description(result)
    return result
