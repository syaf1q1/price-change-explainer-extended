# Cost estimate

**Model:** `gpt-5.6-luna` (the default, `LLM_MODEL`), reasoning effort `low`. Compared with `gpt-4.1-mini`.
**Run:** 2026-12-07, 12 AI calls in [logs/run_log.jsonl](../logs/run_log.jsonl) (6 questions × 2 models, prompt
`explain-ext-v1.2`, full course data, products 200009-200012). Produced by `npm run eval`.

## Prices

From the OpenAI pricing page, https://developers.openai.com/api/docs/pricing, read on 2026-12-07 (standard tier, US$ per
million tokens):

| Model | Input | Output |
| --- | --- | --- |
| gpt-5.6-luna | 0.20 | 1.20 |
| gpt-4.1-mini | 0.40 | 1.60 |

## Tokens and cost per question (from the run log)

| Model | Calls | Tokens in (avg) | Tokens out (avg) | Cost per question | Time (avg) |
| --- | --- | --- | --- | --- | --- |
| gpt-5.6-luna | 6 | 10,708 | 2,159 | **US$0.00473** | 19.4 s |
| gpt-4.1-mini | 6 | 10,709 | 1,555 | US$0.00677 | 16.6 s |

Check: 10,708 × 0.20/1,000,000 + 2,159 × 1.20/1,000,000 = 0.00214 + 0.00259 = **US$0.00473**, the same as the average
`cost_usd` in the run log (each line is calculated from that call's own token counts, so the gap is 0%). The output of
gpt-5.6-luna includes its reasoning tokens, which is why it writes more tokens yet costs less. A question on a smaller
product costs less: the sample's rice cooker (200001) cost US$0.0039 with gpt-5.6-luna in the screenshot run.

Input is large because every changed item is sent with all its usable reasons (up to 62 reasons for one product), but
only the fields needed: no vendor numbers, e-mails, file paths or rows that did not change.

## Per month

Volume: 5 procurement and sales-support users, each answering about 20 distributor questions a working day during the
price-revision period, 22 working days: **2,200 questions a month**. This is an upper estimate: the same product, date and
set of approved prices is answered from the 6-hour cache at no cost, and outside the revision period the volume is far lower.

| Model | 2,200 questions a month | A quiet month (500 questions) |
| --- | --- | --- |
| gpt-5.6-luna | **US$10.41** (about RM 46) | US$2.37 |
| gpt-4.1-mini | US$14.89 | US$3.39 |

## Limits that cap the cost

- Daily cost cap `LLM_DAILY_COST_CAP_USD` = US$2.00 (about 420 questions a day); above it the program's own answer
  is shown, with the same numbers.
- Per-user limit `LLM_USER_CALLS_PER_HOUR` = 20.
- Every call is recorded in the `ai_calls` table with its cost; Administration shows today's spend.
- Hosting: one small VM or the existing Windows PC (the installed copy); no other running cost.
