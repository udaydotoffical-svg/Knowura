# Knowura Aura 1 on Hugging Face and Vercel

Use a private Gradio Space on ZeroGPU. Keep the four files from inference/space at the Space root and the five files listed below inside its adapter/ folder. Never upload the whole Knowura project or the local Python environment. The Space loads Qwen2.5-7B-Instruct and the step 400 adapter at startup.

Set AURA_SPACE_URL in Vercel to the Space's HTTPS origin ending in .hf.space. Set AURA_SPACE_TOKEN to a fine-grained Hugging Face read token scoped to this private Space. Keep GROQ_API_KEY configured. Redeploy the updated checkout, then follow the verification steps below, checking the Space logs when using Hugging Face.

The Space takes priority over Modal. Shared GPU queues and daily quotas can interrupt availability. The website uses Groq as a backup on startup failures, quota errors and timeouts. A temporary cooldown avoids resending every turn to a busy Space. The chat labels the responding model. Remove both AURA_SPACE variables to disable this connection.

## Optional Modal deployment

Run the commands below in PowerShell from the Knowura repository root. The adapter is local to this checkout. Keep a separate private backup. On a fresh checkout, put the original five files in .aura/adapter/ with these names, removing any download suffixes such as (2).

- adapter_config.json
- adapter_model.safetensors
- tokenizer.json
- tokenizer_config.json
- chat_template.jinja

## Deploy the model

Sign in to the intended Modal workspace and run the merge once for this checkpoint. The merge uploads the adapter to Modal, downloads Qwen/Qwen2.5-7B-Instruct, and saves a merged model on the knowura-models volume. Wait for a successful merge before deploying. Compute and storage can incur charges.

~~~powershell
uvx --python 3.13 modal setup
uvx --python 3.13 modal run inference/aura.py::merge_adapter
uvx --python 3.13 modal deploy inference/aura.py
~~~

The server uses one L4 at most and scales down after three idle minutes. Keep this volume path dedicated to step 400. Use a new path for a different checkpoint.

## Connect Vercel

Create a [Modal proxy token](https://modal.com/docs/guide/webhook-proxy-auth) in the deployment workspace. In the existing Knowura project on Vercel, set these server environment variables for the target deployment.

| Name | Value |
| --- | --- |
| MODAL_VLLM_URL | HTTPS origin ending in .modal.run printed for serve, without /v1 |
| MODAL_PROXY_KEY | Modal proxy token ID |
| MODAL_PROXY_SECRET | Matching proxy token secret |

Keep GROQ_API_KEY configured for moderation, image requests, search verification and existing models. Use a proxy token, separate from your CLI credentials. Never put secrets in public files or browser settings. The supplied Next.js route and VLLM_API_KEY are unnecessary here.

Deploy this checkout to the existing Vercel project with Fluid compute enabled. The chat function allows up to 45 seconds for Aura before trying a backup. Ordinary text turns stream through /stream_reply. Tool calls and searches use /reply and stay buffered until processing finishes. If it times out, retry after the model loads.

## Verify

1. Open /api/models on the deployment. Confirm defaultModel is knowura-aura-1.
2. Choose Knowura Aura 1 in the chat picker. Saved model choices take precedence over the default.
3. Send a short text question. Confirm the ask-ai response has model knowura-aura-1 and a nonempty choices[0].message.content. Check the Modal logs for the matching request.
4. Picture requests continue to use a Groq vision model. Long chats can exceed Aura's 8192-token context. Start a fresh chat if needed.

To disable Aura, remove the three Modal variables and redeploy Vercel. Stop the Modal app separately if retiring the endpoint.
