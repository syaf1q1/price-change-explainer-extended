# Capacity (PR-15)

Date: 2026-12-07. Production build (`npm run build`, `npm start`), sample data, on the development laptop (Windows 11,
Node 26). Tool: [scripts/capacity.mjs](../../scripts/capacity.mjs) with autocannon. Raw result:
[capacity-run.json](capacity-run.json).

**Load:** 20 users signed in at once for 20 seconds, each sending requests back to back with no pause (much heavier
than 20 people clicking):

- 10 procurement users: the product list and three product reports (each a full re-costing and comparison);
- 5 item managers: the approval queue, the latest prices and the data issues;
- 5 suppliers: their items and their submissions.

| Role | Requests | Per second | p50 | p97.5 | p99 | Max | Errors |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Procurement | 2,104 | 105 | 82 ms | 190 ms | 215 ms | 394 ms | 0 |
| Item manager | 1,050 | 53 | 83 ms | 192 ms | 216 ms | 391 ms | 0 |
| Supplier | 1,050 | 53 | 83 ms | 201 ms | 240 ms | 390 ms | 0 |
| **All** | **4,204** | **210** | | **≤ 201 ms** | **≤ 240 ms** | 394 ms | **0** |

The requirement is under 1 second at the 95th percentile; autocannon reports p97.5, which is stricter: 201 ms at worst.

**The AI answer** is not part of this test (it costs money and depends on OpenAI). It is measured in the evaluation:
median 19.7 s, slowest 22.3 s with gpt-5.6-luna ([submission/evaluation.md](../../submission/evaluation.md)). The page
shows a progress bar with the elapsed time while it waits; the server stops waiting after 25 s and shows the program's own
answer, so the user always has an answer within 30 s. The API test `tests/api/api.test.ts` checks the fallback.

**How many users:** one instance served 210 requests a second here. A person working on the system makes about one
request every few seconds, so one small server serves far more than 20 people. The limit is the AI: 20 calls per user
per hour and the daily cost cap.
