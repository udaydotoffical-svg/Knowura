"""Run from the Knowura root. See docs/aura.md."""
import json
import subprocess
from pathlib import Path

import modal

app = modal.App("knowura-aura-1")
base = "Qwen/Qwen2.5-7B-Instruct"
model_dir = Path("/models/aura-1-step400")
volume = modal.Volume.from_name("knowura-models", create_if_missing=True)
adapter = Path("/adapter")

merge_image = (
    modal.Image.debian_slim(python_version="3.12")
    .uv_pip_install("torch", "transformers==5.8.1", "peft>=0.18,<1", "accelerate", "safetensors")
    .add_local_dir(".aura/adapter", remote_path="/adapter")
)
server_image = (
    modal.Image.from_registry("nvidia/cuda:12.9.0-devel-ubuntu22.04", add_python="3.12")
    .entrypoint([])
    .uv_pip_install("vllm==0.21.0", "transformers==5.8.1")
)


@app.function(image=merge_image, cpu=4, memory=32768, timeout=2400, volumes={"/models": volume})
def merge_adapter():
    import shutil
    import torch
    from peft import LoraConfig, PeftModel
    from transformers import AutoModelForCausalLM, AutoTokenizer

    config = json.loads((adapter / "adapter_config.json").read_text())
    if config["base_model_name_or_path"] != base or config["peft_type"] != "LORA":
        raise ValueError("Unexpected adapter")
    # The exported PEFT config includes optional fields from newer releases.
    lora = LoraConfig(**{k: config[k] for k in (
        "r", "lora_alpha", "target_modules", "task_type", "bias", "lora_dropout", "inference_mode"
    )})
    model = AutoModelForCausalLM.from_pretrained(base, dtype=torch.bfloat16)
    merged = PeftModel.from_pretrained(model, str(adapter), config=lora).merge_and_unload(safe_merge=True)
    tokenizer = AutoTokenizer.from_pretrained(str(adapter))
    if not tokenizer.chat_template or len(tokenizer) > merged.config.vocab_size:
        raise ValueError("Check the Aura tokenizer and chat template")
    merged.save_pretrained(model_dir, max_shard_size="4GB")
    for name in ("tokenizer.json", "tokenizer_config.json", "chat_template.jinja"):
        shutil.copyfile(adapter / name, model_dir / name)
    volume.commit()


@app.function(image=server_image, gpu="L4", max_containers=1, scaledown_window=180,
              timeout=600, volumes={"/models": volume})
@modal.concurrent(max_inputs=8)
@modal.web_server(port=8000, startup_timeout=600, requires_proxy_auth=True)
def serve():
    subprocess.Popen([
        "vllm", "serve", str(model_dir), "--served-model-name", "knowura-aura-1",
        "--host", "0.0.0.0", "--port", "8000", "--dtype", "bfloat16",
        "--max-model-len", "8192", "--max-num-seqs", "8", "--enforce-eager",
        "--enable-auto-tool-choice", "--tool-call-parser", "hermes",
    ])
