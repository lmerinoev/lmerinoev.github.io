"""Adapter for an OpenAI-compatible chat-completions HTTP endpoint.

NOT EXERCISED BY THE TEST SUITE. No test sends a request through this
file. The request and response shapes below follow the common
chat-completions convention; check every field against your provider's
current API reference before you rely on it, in particular how cached
input tokens are reported and how tool calls are encoded.

Environment variables:
    AGENT_BASE_URL   for example https://host.example/v1
    AGENT_MODEL      the model id
    AGENT_API_KEY    sent as a Bearer token
"""
import json
import os
import urllib.request

from harness import Reply, ToolCall, Usage


def to_wire(message):
    """Convert one harness message to the chat-completions shape."""
    wire = {"role": message["role"],
            "content": message.get("content") or ""}
    if message["role"] == "tool":
        wire["tool_call_id"] = message["tool_call_id"]
    if message.get("tool_calls"):
        wire["tool_calls"] = [
            {"id": call.id, "type": "function", "function": {
                "name": call.name,
                "arguments": call.args if isinstance(call.args, str)
                else json.dumps(call.args)}}
            for call in message["tool_calls"]]
    return wire


def from_wire(data):
    """Convert a chat-completions response to a harness Reply."""
    message = data["choices"][0]["message"]
    # Arguments stay a raw string: the harness parses them, and
    # reports malformed JSON to the model as a tool result.
    calls = [ToolCall(c["id"], c["function"]["name"],
                      c["function"]["arguments"])
             for c in message.get("tool_calls") or []]
    usage = data.get("usage") or {}
    details = usage.get("prompt_tokens_details") or {}
    cached = details.get("cached_tokens", 0)
    return Reply(
        text=message.get("content") or "", tool_calls=calls,
        usage=Usage(input=usage.get("prompt_tokens", 0) - cached,
                    cached=cached,
                    output=usage.get("completion_tokens", 0)))


class ChatCompletionsModel:
    """A Model that posts to {AGENT_BASE_URL}/chat/completions."""

    def __init__(self, base_url=None, model=None, key=None, timeout=120):
        base_url = base_url or os.environ["AGENT_BASE_URL"]
        self.url = base_url.rstrip("/") + "/chat/completions"
        self.id = model or os.environ["AGENT_MODEL"]
        self.key = key or os.environ.get("AGENT_API_KEY", "")
        self.timeout = timeout

    def complete(self, messages, tools):
        payload = {
            "model": self.id,
            "messages": [to_wire(m) for m in messages],
            "tools": [{"type": "function", "function": t}
                      for t in tools]}
        request = urllib.request.Request(
            self.url, data=json.dumps(payload).encode(),
            headers={"Content-Type": "application/json",
                     "Authorization": "Bearer " + self.key})
        # An HTTP error or a timeout raises here; the harness then
        # stops the run with reason "error". Retries are up to you.
        with urllib.request.urlopen(
                request, timeout=self.timeout) as response:
            return from_wire(json.load(response))
