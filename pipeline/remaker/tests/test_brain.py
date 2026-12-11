"""The API backend of remaker.claude, with a fake Anthropic client (no network, no cost)."""
import os
import tempfile
from pathlib import Path
from types import SimpleNamespace

from PIL import Image

from remaker import claude as C


class FakeStream:
    def __init__(self, msg):
        self.msg = msg

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def get_final_message(self):
        return self.msg


def fake_client(msg, seen):
    def stream(**kw):
        seen.update(kw)
        return FakeStream(msg)
    return SimpleNamespace(beta=SimpleNamespace(messages=SimpleNamespace(stream=stream)))


def msg(text="{\"ok\": 1}", stop="end_turn"):
    return SimpleNamespace(content=[SimpleNamespace(type="thinking", thinking=""), SimpleNamespace(type="text", text=text)],
                           stop_reason=stop, model="claude-opus-5-5", _request_id="req_1", stop_details=None,
                           usage=SimpleNamespace(input_tokens=1000, output_tokens=200, cache_read_input_tokens=0))


def with_fake(m, fn):
    import anthropic
    seen, real = {}, anthropic.Anthropic
    anthropic.Anthropic = lambda **kw: fake_client(m, seen)
    old = os.environ.get("REMAKER_BRAIN")
    os.environ["REMAKER_BRAIN"] = "api"
    try:
        return fn(), seen
    finally:
        anthropic.Anthropic = real
        if old is None:
            os.environ.pop("REMAKER_BRAIN", None)
        else:
            os.environ["REMAKER_BRAIN"] = old


def test_api_success_maps_to_cli_shape_and_attaches_images():
    d = Path(tempfile.mkdtemp())
    Image.new("RGB", (3000, 1000), "green").save(d / "a.png")
    res, seen = with_fake(msg(), lambda: C.call("judge these", d, "opus", "medium", tools=("Read",), images=["a.png", "missing.jpg"]))
    assert C.failed(res) is None and C.json_reply(res["result"]) == {"ok": 1}
    assert seen["model"] == "claude-opus-5-5" and seen["output_config"] == {"effort": "medium"}
    assert seen["fallbacks"] == "default"
    blocks = seen["messages"][0]["content"]
    kinds = [b["type"] for b in blocks]
    assert kinds == ["text", "image", "text", "text"]  # label, image, "not available", prompt
    assert blocks[0]["text"] == "Image: a.png" and "missing.jpg" in blocks[2]["text"]
    assert "no tools" in blocks[-1]["text"]
    assert res["usage"]["output_tokens"] == 200


def test_api_image_is_downscaled():
    d = Path(tempfile.mkdtemp())
    Image.new("RGB", (4000, 2000), "red").save(d / "big.png")
    b = C._image_block(d / "big.png")
    import base64, io
    im = Image.open(io.BytesIO(base64.b64decode(b["source"]["data"])))
    assert max(im.size) == C.MAX_IMAGE_EDGE and b["source"]["media_type"] == "image/jpeg"


def test_api_refusal_and_truncation_are_errors():
    d = Path(tempfile.mkdtemp())
    res, _ = with_fake(msg(stop="refusal"), lambda: C.call("x", d, "sonnet", "low"))
    assert C.failed(res) and res["subtype"] == "error_refusal"
    res, _ = with_fake(msg(stop="max_tokens"), lambda: C.call("x", d, "sonnet", "low"))
    assert C.failed(res) and res["subtype"] == "error_max_tokens"


def test_sonnet_alias_and_no_images_means_no_note():
    d = Path(tempfile.mkdtemp())
    _, seen = with_fake(msg(), lambda: C.call("plain", d, "sonnet", "low"))
    assert seen["model"] == "claude-sonnet-5-5"
    assert seen["messages"][0]["content"] == [{"type": "text", "text": "plain"}]
