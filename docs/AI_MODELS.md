# AI models in BusinessOS

Tested 2026-12-24 and 2026-12-25 on one laptop (i7-12650H, 16 GB memory, RTX 3050 with 4 GB). The desktop app runs these on the computer with a bundled [llama.cpp](https://github.com/ggml-org/llama.cpp) build. Nothing is sent out. Models download from Hugging Face when the owner presses Download, and every file must match its pinned SHA-256.

| Job | Used now | Before | Why |
|---|---|---|---|
| Answers, assistant, lead ranking, email drafts, SEO text | Qwen3.5 4B, Q4_K_M, 2.7 GB, Apache-2.0 | Qwen3 4B 2507 | More tasks right |
| Searching business facts | EmbeddingGemma 300M, Q8, 0.3 GB, Gemma terms | Same model | Best in the test |
| Speech | Qwen3-ASR 0.6B, Q8, 1.0 GB, Apache-2.0 | Whisper base, 0.08 GB | Understands Hindi |
| Reading bills | PP-OCRv6 small, 6 MB, inside the app | Same model | Newest of its family; not retested |

## Answers

24 tasks using the app's own prompts: web answers with sources, screen help, email replies, facts, SEO, lead ranking, Hindi, and hidden instructions in web text, emails and leads.

| Model | Right | IFEval (instruction following) |
|---|---|---|
| Qwen3.5 4B | 24/24 and 23/24 | 89.8 thinking (Qwen); 90.2 (OpenBMB) |
| Qwen3 4B 2507 | 21/24 in all three runs | 83.4 without thinking, 87.4 thinking (Qwen) |
| Granite 4.2 3B | 19/24, one run | 93.7 (OpenBMB) |
| MiniCPM5 2B | 14/24, one run | 86.7 (OpenBMB) |

The 23/24 miss was a correct answer that the checker marked wrong. Qwen3 said an order of 1,500 rupees gets free delivery "above 2,000", and could not finish a lead ranking that contained a hidden instruction. BusinessOS turns thinking off for speed, so published thinking scores are only a guide. Not run: Qwen3.5 2B (61.2 on IFEval without thinking), Gemma 4 E2B (31.4 in OpenBMB's table) and Granite 4.1 3B (82.3, replaced by 4.2).

Speed of Qwen3.5 4B: 43 tokens a second with all of it on the graphics card, 12 on the processor alone.

## Search

24 questions against 16 business records, in English, Hindi and Hindi typed in English letters. The right record came first 22 times with EmbeddingGemma and 18 times with Qwen3-Embedding 0.6B, although Qwen has the higher published score (64.3 against 61.2 on multilingual MTEB).

## Speech

Google FLEURS recordings, word errors (lower is better). Clips differ in number, so small gaps mean little.

| Model | English | Hindi | Clips per language |
|---|---|---|---|
| Qwen3-ASR 0.6B | 6% | 17% | 20 |
| Whisper base | 13% | 319% | 6 |
| Whisper small | 10% | not finished | 6 |

Whisper base wrote made-up English for Hindi speech, even when told the language. A Hindi-only Whisper small publishes 9% on FLEURS, but it cannot do English, and the ready-made web version did not run correctly.

## Limits

These are small tests on one computer. The models can still be wrong, so BusinessOS keeps asking the owner before anything is sent, paid or changed.
