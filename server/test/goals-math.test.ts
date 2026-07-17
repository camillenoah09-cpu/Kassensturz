import { describe, expect, it } from "vitest";
import {
  monthsNeeded,
  projectedTargetMonth,
  remainingMonths,
  requiredMonthlyCents,
} from "../src/lib/goals-math";
import { monthDiff } from "../src/lib/months";

/**
 * Every expectation here is hand-computed and shown as arithmetic in the test
 * name or a comment — these functions are the single source of truth for the
 * rates Noah sees, so "the code says so" is not an acceptable oracle.
 *
 * The window is INCLUSIVE of currentMonth and skips months that already have
 * an allocation (decisions.md 2026-07-17).
 */

describe("monthDiff (signed distance, the backbone)", () => {
  it("counts the plain distance: 2026-07 -> 2026-12 = 5", () => {
    expect(monthDiff("2026-07", "2026-12")).toBe(5);
  });

  it("is 0 for the same month", () => {
    expect(monthDiff("2026-07", "2026-07")).toBe(0);
  });

  it("crosses the year boundary without a special case", () => {
    expect(monthDiff("2026-11", "2027-02")).toBe(3);
    expect(monthDiff("2026-07", "2027-06")).toBe(11);
    expect(monthDiff("2020-01", "2030-01")).toBe(120); // 10 years
  });

  it("goes negative for a target month in the past (overdue)", () => {
    expect(monthDiff("2026-07", "2026-04")).toBe(-3);
  });
});

describe("remainingMonths (the open window)", () => {
  it("is inclusive of currentMonth: Jul 2026 .. Jun 2027 = 12 open months", () => {
    // Noah's hand calculation: Jul, Aug, Sep, Oct, Nov, Dec, Jan, Feb, Mar,
    // Apr, May, Jun = 12. NOT 11 — the current month is still open to pay into.
    expect(remainingMonths("2026-07", "2027-06", [])).toBe(12);
  });

  it("is 1 when the target month is the current month", () => {
    expect(remainingMonths("2026-07", "2026-07", [])).toBe(1);
  });

  it("is 0 when the current month is already allocated and is the target", () => {
    expect(remainingMonths("2026-07", "2026-07", ["2026-07"])).toBe(0);
  });

  it("skips months that already have an allocation", () => {
    // window Jul..Dec = 6 months, minus Jul and Sep = 4
    expect(remainingMonths("2026-07", "2026-12", ["2026-07", "2026-09"])).toBe(4);
  });

  it("ignores allocations outside the window (past or after the target month)", () => {
    // Jul..Dec = 6; 2026-05 is past, 2027-03 is after the target -> window stays 6
    expect(remainingMonths("2026-07", "2026-12", ["2026-05", "2027-03"])).toBe(6);
  });

  it("is 0 for a passed deadline (empty window), regardless of allocations", () => {
    expect(remainingMonths("2026-07", "2026-04", [])).toBe(0);
    expect(remainingMonths("2026-07", "2026-04", ["2026-04"])).toBe(0);
  });

  it("counts across the year boundary", () => {
    expect(remainingMonths("2026-11", "2027-02", [])).toBe(4); // Nov, Dec, Jan, Feb
  });

  it("ignores duplicate allocation months (a set, not a list)", () => {
    expect(remainingMonths("2026-07", "2026-09", ["2026-08", "2026-08"])).toBe(2);
  });
});

describe("requiredMonthlyCents", () => {
  it("GATE: 1.200 EUR over 12 open months = 10000 (100,00 EUR) — Noah's hand calculation", () => {
    // 120000 / 12 = 10000 exactly. This is the number Noah checks by hand.
    expect(requiredMonthlyCents(120000, 0, 12)).toBe(10000);
  });

  it("rounds UP, never truncates: 100 over 3 months = 34 (not 33)", () => {
    // 100 / 3 = 33.33... -> 34. Truncation would leave 100 - 99 = 1 cent open.
    expect(requiredMonthlyCents(100, 0, 3)).toBe(34);
  });

  it("rounds up a real remainder: ceil(120000/11) = 10910", () => {
    // 120000 / 11 = 10909.09... -> 10910. Cross-check: 10910 * 11 = 120010 >= 120000,
    // while 10909 * 11 = 119999 would fall 1 cent short.
    expect(requiredMonthlyCents(120000, 0, 11)).toBe(10910);
    expect(10910 * 11).toBeGreaterThanOrEqual(120000);
    expect(10909 * 11).toBeLessThan(120000);
  });

  it("subtracts what is already saved: ceil((120000 - 50000)/7) = 10000", () => {
    expect(requiredMonthlyCents(120000, 50000, 7)).toBe(10000); // 70000 / 7 exact
    expect(requiredMonthlyCents(120000, 50000, 11)).toBe(6364); // 6363.63... -> 6364
  });

  it("returns 0 when the goal is reached or over-saved", () => {
    expect(requiredMonthlyCents(120000, 120000, 11)).toBe(0);
    expect(requiredMonthlyCents(120000, 150000, 11)).toBe(0);
  });

  it("returns null for an empty window (deadline now fully allocated or passed)", () => {
    expect(requiredMonthlyCents(120000, 0, 0)).toBeNull();
  });

  it("lets 'empty window' win over 'already saved' (documented precedence)", () => {
    expect(requiredMonthlyCents(120000, 120000, 0)).toBeNull();
  });

  it("stays exact for 1-cent remainders (integer ceil, no float drift)", () => {
    expect(requiredMonthlyCents(120001, 120000, 11)).toBe(1);
    // 7000000001 / 3 = 2333333333.67 -> ...34
    expect(requiredMonthlyCents(7000000001, 0, 3)).toBe(2333333334);
  });
});

describe("monthsNeeded (count of payments)", () => {
  it("1.200 EUR at 100 EUR/month: ceil(120000/10000) = 12", () => {
    expect(monthsNeeded(120000, 0, 10000)).toBe(12);
  });

  it("rounds UP: 120000 at 11000/month = ceil(10.9) = 11", () => {
    expect(monthsNeeded(120000, 0, 11000)).toBe(11);
    expect(monthsNeeded(100, 0, 3)).toBe(34);
  });

  it("subtracts what is already saved: (120000 - 50000) / 10000 = 7", () => {
    expect(monthsNeeded(120000, 50000, 10000)).toBe(7);
  });

  it("returns 0 when the goal is reached or over-saved", () => {
    expect(monthsNeeded(120000, 120000, 10000)).toBe(0);
    expect(monthsNeeded(120000, 150000, 10000)).toBe(0);
  });

  it("returns null for a rate of 0 or less (never reaches the goal)", () => {
    expect(monthsNeeded(120000, 0, 0)).toBeNull();
    expect(monthsNeeded(120000, 0, -500)).toBeNull();
  });

  it("lets 'already saved' win over 'rate <= 0' (documented precedence)", () => {
    expect(monthsNeeded(120000, 120000, 0)).toBe(0);
  });
});

describe("projectedTargetMonth (what-if, inclusive — identical to the client)", () => {
  it("current month OPEN: N payments land on current + (N - 1)", () => {
    // 12 payments starting THIS month (Jul 2026) -> last one in Jun 2027
    expect(projectedTargetMonth("2026-07", 12, false)).toBe("2027-06");
    // a single payment is made this month -> done this month
    expect(projectedTargetMonth("2026-07", 1, false)).toBe("2026-07");
  });

  it("current month ALREADY allocated: N payments land on current + N", () => {
    // this month is spoken for, so 12 further payments start in Aug 2026 -> Jul 2027
    expect(projectedTargetMonth("2026-07", 12, true)).toBe("2027-07");
    expect(projectedTargetMonth("2026-07", 1, true)).toBe("2026-08");
  });

  it("N === 0 is the current month in both branches (goal already reached)", () => {
    expect(projectedTargetMonth("2026-07", 0, false)).toBe("2026-07");
    expect(projectedTargetMonth("2026-07", 0, true)).toBe("2026-07");
  });

  it("passes null through, so it chains onto monthsNeeded", () => {
    expect(projectedTargetMonth("2026-07", monthsNeeded(120000, 0, 0), false)).toBeNull();
  });

  it("crosses the year boundary", () => {
    expect(projectedTargetMonth("2026-11", 4, false)).toBe("2027-02"); // Nov, Dec, Jan, Feb
  });
});

describe("round-trip: the server rate and the what-if agree", () => {
  it("the required rate reaches the goal exactly in the target month", () => {
    // Noah's gate scenario: 1.200 EUR, nothing saved, now 2026-07, due 2027-06
    const months = remainingMonths("2026-07", "2027-06", []); // 12
    const rate = requiredMonthlyCents(120000, 0, months) as number; // 10000
    expect(months).toBe(12);
    expect(rate).toBe(10000);
    // feeding that rate into the what-if must land back on the target month
    const needed = monthsNeeded(120000, 0, rate); // ceil(120000/10000) = 12
    expect(needed).toBe(12);
    expect(projectedTargetMonth("2026-07", needed, false)).toBe("2027-06");
  });
});
