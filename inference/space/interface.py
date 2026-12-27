import json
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
        return generate(turns + [{"role": "user", "content": message}], None, 512)

    def reply(payload: str) -> str:
        """Answer a Knowura chat request with optional study tools."""
        body = json.loads(payload)
        messages = body["messages"]
        if not messages or messages[0]["role"] != "system":
            raise gr.Error("Missing tutor instructions.")
        return generate(messages, body.get("tools"), min(768, max(1, int(body.get("max_tokens", 512)))))

    with gr.Blocks(title="Knowura Aura 1") as demo:
        gr.Markdown("## Knowura  /  Aura 1\nExplore a concept, work through a problem, or check your reasoning.")
        gr.ChatInterface(
            chat, chatbot=gr.Chatbot(height=425, placeholder="What are you studying today?"),
            examples=["Why do eclipses happen?", "Help me solve 3x + 5 = 20.", "Quiz me on cell biology."],
            cache_examples=False, api_name="tutor",
        )
        gr.Markdown("Aura can make mistakes. Check important answers and keep personal details private.")
        gr.api(reply, api_name="reply")
    return demo
