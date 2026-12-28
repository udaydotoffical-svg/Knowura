import spaces
import torch
from threading import Thread
from peft import LoraConfig, get_peft_model, set_peft_model_state_dict
from safetensors.torch import load_file
from transformers import AutoModelForCausalLM, AutoTokenizer, TextIteratorStreamer
from interface import build

tokenizer = AutoTokenizer.from_pretrained("adapter", local_files_only=True)
base = AutoModelForCausalLM.from_pretrained("Qwen/Qwen2.5-7B-Instruct", dtype=torch.bfloat16)
model = get_peft_model(base, LoraConfig.from_pretrained("adapter"))
# ZeroGPU only allocates real CUDA hardware inside a decorated call.
weights = load_file("adapter/adapter_model.safetensors", device="cpu")
loaded = set_peft_model_state_dict(model, weights)
if loaded.unexpected_keys or any("lora_" in key for key in loaded.missing_keys):
    raise RuntimeError("Aura adapter does not match the base model")
del weights
model.eval().to("cuda")
print("Knowura Aura 1 step 400 loaded", flush=True)


def gpu_seconds(messages, tools, limit):
    # Reserve less time for short replies. The Vercel route bounds the full call.
    return min(40, 10 + (limit + 24) // 25)


@spaces.GPU(duration=gpu_seconds)
def generate(messages, tools, limit):
    turns = list(messages)
    while True:
        ids = tokenizer.apply_chat_template(
            turns, tools=tools or None, add_generation_prompt=True,
            return_dict=False, return_tensors="pt"
        )
        if ids.shape[1] + limit <= 8192:
            break
        if len(turns) <= 2:
            yield {"error": "context"}
            return
        turns.pop(1)
        while len(turns) > 2 and turns[1]["role"] == "assistant":
            turns.pop(1)

    streamer = TextIteratorStreamer(tokenizer, skip_prompt=True, skip_special_tokens=True, timeout=50)
    state = {"trimmed": len(turns) < len(messages)}
    errors = []

    def decode():
        try:
            with torch.inference_mode():
                result = model.generate(
                    input_ids=ids.to("cuda"), attention_mask=torch.ones_like(ids, device="cuda"),
                    max_new_tokens=limit, temperature=0.4, do_sample=True, top_p=0.9,
                    pad_token_id=tokenizer.pad_token_id, eos_token_id=tokenizer.eos_token_id,
                    streamer=streamer,
                )
                state["truncated"] = result.shape[1] - ids.shape[1] >= limit
        except Exception as exc:
            errors.append(exc)
            streamer.end()

    worker = Thread(target=decode, daemon=True)
    worker.start()
    text = ""
    for chunk in streamer:
        if chunk:
            text += chunk
            yield {"text": text}
    worker.join()
    if errors:
        raise errors[0]
    yield {**state, "text": text}


demo = build(generate)
if __name__ == "__main__":
    demo.queue(max_size=12).launch(blocked_paths=["adapter"])
