"""Draw docs/flow.png, the "How it works" picture in README.md (needs matplotlib). Run: python docs/make_flow.py"""

from pathlib import Path

import matplotlib.pyplot as plt
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch

LEGACY, NEW, AI, STORE, OUT = "#e8ecf3", "#e3f1e6", "#fde9d9", "#fff6d6", "#fff6d6"
fig, ax = plt.subplots(figsize=(18, 8.4), dpi=110)
ax.set_xlim(0, 180)
ax.set_ylim(0, 84)
ax.axis("off")


def box(x, y, w, h, title, lines, color):
    ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0.6,rounding_size=1.5", fc=color, ec="#334", lw=1.3))
    ax.text(x + 1.0, y + h - 1.8, title, fontsize=10.5, weight="bold", va="top")
    ax.text(x + 1.0, y + h - 7.4, "\n".join(lines), fontsize=8.8, va="top", linespacing=1.45)


def arrow(x1, y1, x2, y2, label="", ls="-"):
    ax.add_patch(FancyArrowPatch((x1, y1), (x2, y2), arrowstyle="-|>", mutation_scale=16, color="#334", lw=1.5,
                                 linestyle=ls))
    if label:
        ax.text((x1 + x2) / 2, (y1 + y2) / 2 + 1.4, label, fontsize=8.5, ha="center", color="#334",
                bbox=dict(fc="white", ec="none", pad=0.5))


ax.text(1, 81, "Price change explainer extended (Scenario 2): from a supplier's price to procurement's answer",
        fontsize=15, weight="bold")
ax.text(1, 77.2, "Grey = legacy system (read only, never written to)   Green = this system   Orange = AI service"
        "   Yellow = stored data and the answer", fontsize=9.5, color="#444")

box(1, 50, 30, 20, "Legacy SAP exports + Excel", ["SAP downloads, price lists,", "old product BOM sheets"], LEGACY)
box(1, 12, 30, 24, "1. Supplier submits", ["signs in, sees only its own items;", "price, currency, per 1/100/1000,",
                                           "effective date, REQUIRED reason;", "checked in the page and server"], NEW)
box(46, 30, 28, 24, "SQLite database", ["submissions with history,", "approved prices, users,", "audit log (cannot be",
                                        "changed), backups"], STORE)
box(90, 50, 32, 22, "2. Item manager", ["approves, or rejects with a", "note to the supplier;",
                                        "large changes are flagged"], NEW)
box(138, 50, 41, 22, "3. Export for SAP", ["approved prices as a CSV file;", "the item manager enters them",
                                           "in SAP (SAP stays the master)"], LEGACY)
box(90, 8, 32, 26, "4. Procurement", ["product re-costed with approved", "prices vs SAP today and last",
                                      "year's BOM, MYR per item;", "presses Explain"], NEW)
box(130, 8, 22, 26, "5. AI explains", ["groups submitted", "reasons into", "themes; answer", "checked vs data"], AI)
box(157, 8, 22, 26, "Answer", ["themes with MYR;", "each reason traced", "to supplier + date;",
                               "vague = no reason"], OUT)

arrow(31.8, 58, 45.2, 48, "read-only import")
arrow(31.8, 24, 45.2, 36, "new price")
arrow(74.8, 47, 89.2, 59, "to review")
arrow(89.2, 53, 74.8, 41, "decision")
arrow(122.8, 61, 137.2, 61, "approved")
arrow(74.8, 36, 89.2, 24)
arrow(122.8, 21, 129.2, 21)
arrow(152.8, 21, 156.2, 21)

out = Path(__file__).with_name("flow.png")
fig.savefig(out, bbox_inches="tight", facecolor="white")
print(out)
