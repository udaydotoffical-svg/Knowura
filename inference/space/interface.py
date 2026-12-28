import json
from collections.abc import Iterator
import gradio as gr

SYSTEM = ("You are Knowura Aura 1, an educational tutor. Teach step by step with examples. "
          "Protect student privacy. Do not request personal information.")


def build(generate):
    def chat(message, history):
        turns = [{"role": "system", "content": SYSTEM}]
        for turn in history[-20:]:
            content = turn["content"]
            if isinstance(content, list):
                content = "\n".join(p["text"] for p in content if p.get("type") == "text")
            turns.append({"role": turn["role"], "content": content})
        for part in generate(turns + [{"role": "user", "content": message}], None, 512):
            if part.get("error"):
                raise gr.Error("Please shorten your question.")
            yield part["text"]

    def stream_reply(payload: str) -> Iterator[dict]:
        """Answer a Knowura chat request with optional study tools."""
        body = json.loads(payload)
        messages = body["messages"]
        if not messages or messages[0]["role"] != "system":
            raise gr.Error("Missing tutor instructions.")
        yield from generate(messages, body.get("tools"), min(768, max(1, int(body.get("max_tokens", 512)))))

    def reply(payload: str) -> dict:
        """Return the final answer, including context and length information."""
        final = {}
        for part in stream_reply(payload):
            final = part
        return final

    with gr.Blocks(title="Knowura Aura 1") as demo:
        gr.Markdown("## Knowura  /  Aura 1\nExplore a concept, work through a problem, or check your reasoning.")
        gr.ChatInterface(
            chat, chatbot=gr.Chatbot(height=425, placeholder="What are you studying today?"),
            examples=["Why do eclipses happen?", "Help me solve 3x + 5 = 20.", "Quiz me on cell biology."],
            cache_examples=False, api_name="tutor",
        )
        gr.Markdown("Aura can make mistakes. Check important answers and keep personal details private.")
        gr.api(reply, api_name="reply")
        gr.api(stream_reply, api_name="stream_reply")
    return demo
