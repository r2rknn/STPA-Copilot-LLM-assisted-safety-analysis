import json
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from app.prompts.pdf_extraction_prompt import (
    PDF_BRIEF_EXPLANATION_PROMPT,
    PDF_CONTROL_ACTIONS_PROMPT,
    PDF_SYSTEM_STATES_PROMPT,
)
from app.services import pdf_extraction_service


class StreamResponse:
    def __init__(self, chunks):
        self.chunks = chunks

    def __enter__(self):
        return self

    def __exit__(self, *args):
        pass

    def raise_for_status(self):
        pass

    def iter_lines(self, decode_unicode=False):
        for chunk in self.chunks:
            yield json.dumps(chunk)


def test_system_states_and_control_actions_use_non_thinking_mode(monkeypatch):
    requests = []
    responses = iter([
        {"controllers": []},
        {"controlled_processes": []},
        {"feedback": []},
        {"system_states": [{"name": "Vehicle moving"}]},
        {"control_actions": []},
        {"brief_explanation": "A vehicle can move or remain stationary."},
    ])

    def post(url, **kwargs):
        assert kwargs["stream"] is True
        assert kwargs["json"]["stream"] is True
        requests.append(kwargs["json"])
        content = next(responses)
        return StreamResponse([{
            "message": {"content": "" if content is None else json.dumps(content)},
            "done": True,
        }])

    monkeypatch.setattr(pdf_extraction_service.requests, "post", post)
    monkeypatch.setattr(pdf_extraction_service, "extract_pdf_text", lambda _: "PDF text")
    monkeypatch.setattr(
        pdf_extraction_service,
        "model_supports_vision",
        lambda model_name: False,
    )
    monkeypatch.setattr(
        pdf_extraction_service,
        "render_pdf_pages",
        lambda _: pytest.fail("Text-only models should not render PDF images."),
    )

    result = pdf_extraction_service.extract_system_from_pdf(b"PDF")

    state_requests = [
        request for request in requests
        if request["messages"][0]["content"] == PDF_SYSTEM_STATES_PROMPT
    ]
    assert [request["think"] for request in state_requests] == [False]
    assert all(
        request["options"]["num_predict"]
        == pdf_extraction_service.SYSTEM_STATES_OUTPUT_TOKENS
        for request in state_requests
    )
    assert result["system_states"] == [{"name": "Vehicle moving"}]
    assert any("page images were not analyzed" in note for note in result["assumptions"])
    assert all(
        request["messages"][1]["images"] == []
        for request in requests
    )
    action_requests = [
        request for request in requests
        if request["messages"][0]["content"] == PDF_CONTROL_ACTIONS_PROMPT
    ]
    assert [request["think"] for request in action_requests] == [False]
    assert all(
        request["options"]["num_predict"]
        == pdf_extraction_service.CONTROL_ACTIONS_OUTPUT_TOKENS
        for request in action_requests
    )
    action_context = json.loads(action_requests[-1]["messages"][1]["content"])
    assert action_context["accepted_context"]["system_states"] == result["system_states"]
    assert result["brief_explanation"] == "A vehicle can move or remain stationary."
    brief_request = requests[-1]
    assert brief_request["messages"][0]["content"] == PDF_BRIEF_EXPLANATION_PROMPT
    assert brief_request["think"] is False
    brief_context = json.loads(brief_request["messages"][1]["content"])["accepted_context"]
    assert set(brief_context) == {
        "controllers", "controlled_processes", "feedback",
        "system_states", "control_actions",
    }
    assert brief_context["system_states"] == result["system_states"]


def test_action_rules_are_derived_from_state_action_lists():
    states = pdf_extraction_service.normalize_state_action_fields([
        {
            "name": "AH Disabled",
            "permitted_actions": "Brake",
            "prohibited_actions": "Additional Pressure, Hold Release",
        },
        {"name": "Vehicle Moving", "prohibited_actions": ["Hold"]},
    ])
    assert states[0]["prohibited_actions"] == ["Additional Pressure", "Hold Release"]

    actions = pdf_extraction_service.derive_action_rules_from_states(
        [
            {"name": "Hold", "prohibited_when": ["Vehicle Moving: Written by the model."],
             "permitted_or_harmless_when": []},
            {"name": "Release", "prohibited_when": [], "permitted_or_harmless_when": []},
            {"name": "Brake", "prohibited_when": [], "permitted_or_harmless_when": []},
            {"name": "Enable AH", "prohibited_when": [], "permitted_or_harmless_when": []},
        ],
        states,
    )
    hold, release, brake, enable = actions

    assert len(hold["prohibited_when"]) == 2
    assert hold["prohibited_when"][0] == "Vehicle Moving: Written by the model."
    assert hold["prohibited_when"][1] == "AH Disabled: Hold must not be issued in this state."
    assert release["prohibited_when"] == ["AH Disabled: Release must not be issued in this state."]
    assert brake["permitted_or_harmless_when"] == ["AH Disabled: Brake may be issued in this state."]
    assert brake["prohibited_when"] == []
    assert enable["prohibited_when"] == [] and enable["permitted_or_harmless_when"] == []


def test_derived_rules_skip_states_the_model_already_described_in_free_text():
    states = [
        {"name": "Auto-Hold Disabled", "prohibited_actions": ["Hold"]},
        {"name": "Auto-Hold Enabled", "permitted_actions": ["Hold"]},
    ]
    actions = pdf_extraction_service.derive_action_rules_from_states(
        [{
            "name": "Hold",
            "prohibited_when": ["The Auto-Hold Module is disabled."],
            "permitted_or_harmless_when": [
                "The vehicle is stationary and the system is in the Auto-Hold Enabled state."
            ],
        }],
        states,
    )

    assert actions[0]["prohibited_when"] == ["The Auto-Hold Module is disabled."]
    assert len(actions[0]["permitted_or_harmless_when"]) == 1


def test_pdf_repeat_penalty_is_configurable_and_sent_with_requests(monkeypatch):
    requests = []

    def post(url, **kwargs):
        requests.append(kwargs["json"])
        return StreamResponse([{"message": {"content": "{}"}, "done": True}])

    monkeypatch.setattr(pdf_extraction_service.requests, "post", post)

    monkeypatch.setenv("PDF_REPEAT_PENALTY", "1.25")
    pdf_extraction_service.ollama_json("prompt", "text", [], "Controllers")
    monkeypatch.setenv("PDF_REPEAT_PENALTY", "0.5")
    pdf_extraction_service.ollama_json("prompt", "text", [], "Controllers")

    assert [request["options"]["repeat_penalty"] for request in requests] == [1.25, 1.0]


def test_brief_explanation_failure_keeps_extracted_sections(monkeypatch):
    seen_images = []

    def fake_ollama_json(prompt, user_content, images, label, **kwargs):
        seen_images.append(images)
        if label == "Brief explanation":
            raise ValueError("no content")
        key = {
            "Controllers": "controllers",
            "Controlled processes": "controlled_processes",
            "Feedback": "feedback",
            "System states": "system_states",
            "Control actions": "control_actions",
        }[label]
        return {key: [{"name": label}]}

    monkeypatch.setattr(pdf_extraction_service, "ollama_json", fake_ollama_json)
    monkeypatch.setattr(pdf_extraction_service, "extract_pdf_text", lambda _: "PDF text")
    monkeypatch.setattr(pdf_extraction_service, "render_pdf_pages", lambda _: ["page-image"])
    monkeypatch.setattr(
        pdf_extraction_service,
        "model_supports_vision",
        lambda model_name: True,
    )

    result = pdf_extraction_service.extract_system_from_pdf(b"PDF")

    assert result["brief_explanation"].startswith("Narrative summary could not")
    assert result["controllers"][0]["name"] == "Controllers"
    assert "## Control Actions" in result["system_description"]
    assert all(images == ["page-image"] for images in seen_images)


def test_text_only_model_reports_scanned_pdf_as_unsupported(monkeypatch):
    monkeypatch.setattr(
        pdf_extraction_service,
        "model_supports_vision",
        lambda model_name: False,
    )
    monkeypatch.setattr(pdf_extraction_service, "extract_pdf_text", lambda _: "")
    monkeypatch.setattr(
        pdf_extraction_service,
        "render_pdf_pages",
        lambda _: pytest.fail("Text-only models should not render PDF images."),
    )

    with pytest.raises(ValueError, match="does not support image input.*no extractable text"):
        pdf_extraction_service.extract_system_from_pdf(b"PDF")


def test_model_supports_vision_reads_ollama_capabilities(monkeypatch):
    captured = {}

    class ModelResponse:
        def raise_for_status(self):
            pass

        def json(self):
            return {"capabilities": ["completion", "tools", "thinking"]}

    def post(url, **kwargs):
        captured["url"] = url
        captured.update(kwargs)
        return ModelResponse()

    monkeypatch.setattr(pdf_extraction_service.requests, "post", post)

    assert pdf_extraction_service.model_supports_vision("gpt-oss:20b") is False
    assert captured["url"].endswith("/api/show")
    assert captured["json"] == {"model": "gpt-oss:20b"}


def test_empty_thinking_response_reports_stop_reason_and_retries(monkeypatch, capsys):
    requests = []
    responses = iter([
        {
            "message": {"content": None, "thinking": "private reasoning"},
            "done_reason": "length",
            "eval_count": 1024,
        },
        {"message": {"content": '{"system_states": []}'}},
    ])

    def post(url, json, timeout, stream):
        requests.append(json)
        return StreamResponse([{**next(responses), "done": True}])

    monkeypatch.setattr(pdf_extraction_service.requests, "post", post)

    result = pdf_extraction_service.ollama_json(
        PDF_SYSTEM_STATES_PROMPT, "PDF text", [], "System states",
        think=True, num_predict=1024,
    )

    assert result == {"system_states": []}
    assert [request["think"] for request in requests] == [True, False]
    output = capsys.readouterr().out
    assert "length" in output
    assert "1024" in output
    assert "private reasoning" not in output


def test_streamed_thinking_and_json_are_processed_separately(monkeypatch):
    chunks = [
        {"message": {"thinking": "private reasoning"}, "done": False},
        {"message": {"content": '{"control_'}, "done": False},
        {"message": {"content": 'actions": []}'}, "done": False},
        {"message": {}, "done": True, "done_reason": "stop"},
    ]
    monkeypatch.setattr(
        pdf_extraction_service.requests, "post",
        lambda url, json, timeout, stream: StreamResponse(chunks),
    )

    assert pdf_extraction_service.ollama_json(
        PDF_CONTROL_ACTIONS_PROMPT, "PDF text", [], "Control actions", think=True,
    ) == {"control_actions": []}


def test_unfinished_stream_is_not_accepted(monkeypatch):
    monkeypatch.setattr(
        pdf_extraction_service.requests, "post",
        lambda url, json, timeout, stream: StreamResponse([
            {"message": {"content": '{"control_actions": []}'}, "done": False},
        ]),
    )

    with pytest.raises(ValueError, match="Control actions.*stream"):
        pdf_extraction_service.ollama_json(
            PDF_CONTROL_ACTIONS_PROMPT, "PDF text", [], "Control actions",
        )


def test_active_stream_can_exceed_read_timeout(monkeypatch):
    events = [
        {"message": {"thinking": "working"}, "done": False},
        {"message": {"thinking": "working"}, "done": False},
        {"message": {"thinking": "working"}, "done": False},
        {"message": {"thinking": "working"}, "done": False},
        {"message": {"content": '{"control_actions": []}'}, "done": False},
        {"message": {}, "done": True},
    ]
    lines = [(json.dumps(event) + "\n").encode() for event in events]

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            self.rfile.read(int(self.headers["Content-Length"]))
            self.send_response(200)
            self.send_header("Content-Type", "application/x-ndjson")
            self.send_header("Content-Length", str(sum(map(len, lines))))
            self.end_headers()
            for index, line in enumerate(lines):
                self.wfile.write(line)
                self.wfile.flush()
                if index < len(lines) - 1:
                    time.sleep(0.25)

        def log_message(self, format, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    server.timeout = 3
    thread = threading.Thread(target=server.handle_request, daemon=True)
    thread.start()
    post = pdf_extraction_service.requests.post

    def short_timeout_post(*args, **kwargs):
        kwargs["timeout"] = 0.75
        return post(*args, **kwargs)

    monkeypatch.setattr(
        pdf_extraction_service, "OLLAMA_NATIVE_URL",
        f"http://127.0.0.1:{server.server_port}",
    )
    monkeypatch.setattr(pdf_extraction_service.requests, "post", short_timeout_post)

    try:
        start = time.monotonic()
        result = pdf_extraction_service.ollama_json(
            PDF_CONTROL_ACTIONS_PROMPT, "PDF text", [], "Control actions", think=True,
        )
        assert time.monotonic() - start > 0.75
        assert result == {"control_actions": []}
    finally:
        thread.join(timeout=3)
        server.server_close()
