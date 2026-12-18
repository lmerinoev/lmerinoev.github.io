"""Scripted models for tests. No network and no API key.

FakeModel plays back a list of replies. ReactiveModel also accepts
functions of the last tool result, so a script can read a file and
then write back a patched copy of what it read.
"""
from dataclasses import replace

from harness import Reply, ToolCall, Usage


def call(name, **args):
    """A reply that asks for one tool call."""
    return Reply(tool_calls=[ToolCall("", name, args)])


def say(text):
    """A reply with no tool calls: the model says it is done."""
    return Reply(text=text)


def last_tool_result(messages):
    """The content of the most recent tool message, or ''."""
    for message in reversed(messages):
        if message["role"] == "tool":
            return message["content"]
    return ""


class FakeModel:
    """Plays back `replies` in order, one per call to complete().

    Every reply is charged `usage` unless it carries its own. Tool
    calls with an empty id get a deterministic one, so two runs of
    the same script produce the same ids. When the script runs out,
    complete() raises, which the harness reports as stop "error".
    """

    id = "fake-model"

    def __init__(self, replies, usage=Usage(100, 0, 20)):
        self.replies = list(replies)
        self.usage = usage
        self.requests = []  # a copy of the messages of every call

    def complete(self, messages, tools):
        self.requests.append(list(messages))
        turn = len(self.requests)
        if turn > len(self.replies):
            raise RuntimeError("fake model script is exhausted")
        reply = self.pick(self.replies[turn - 1], messages)
        calls = [replace(c, id=c.id or f"call_{turn}_{i}")
                 for i, c in enumerate(reply.tool_calls)]
        usage = self.usage if reply.usage == Usage() else reply.usage
        return replace(reply, tool_calls=calls, usage=usage)

    def pick(self, step, messages):
        return step


class ReactiveModel(FakeModel):
    """A FakeModel whose steps may be functions.

    A step that is callable is called with the last tool result (a
    string) and must return a Reply.
    """

    id = "reactive-fake-model"

    def pick(self, step, messages):
        if callable(step):
            return step(last_tool_result(messages))
        return step
