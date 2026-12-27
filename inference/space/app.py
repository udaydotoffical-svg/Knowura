import spaces
import torch
from peft import LoraConfig, get_peft_model, set_peft_model_state_dict
from safetensors.torch import load_file
from transformers import AutoModelForCausalLM, AutoTokenizer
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


@spaces.GPU(duration=60)
def generate(messages, tools, limit):
    with torch.inference_mode():
        turns = list(messages)
        while True:
            ids = tokenizer.apply_chat_template(
                turns, tools=tools or None, add_generation_prompt=True,
                return_dict=False, return_tensors="pt"
            )
            if ids.shape[1] + limit <= 8192:
                break
            if len(turns) <= 2:
                raise ValueError("Please shorten your question.")
            turns.pop(1)
        result = model.generate(
            input_ids=ids.to("cuda"), attention_mask=torch.ones_like(ids, device="cuda"),
            max_new_tokens=limit, temperature=0.4, do_sample=True, top_p=0.9,
            pad_token_id=tokenizer.pad_token_id, eos_token_id=tokenizer.eos_token_id,
        )
        return tokenizer.decode(result[0, ids.shape[1]:], skip_special_tokens=True).strip()


demo = build(generate)
if __name__ == "__main__":
    demo.queue(max_size=12).launch(blocked_paths=["adapter"])
