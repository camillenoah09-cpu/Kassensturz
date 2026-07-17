import { describe, expect, it } from "vitest";
import {
  monthsBetween,
  monthsNeeded,
  projectedTargetMonth,
  requiredMonthlyCents,
} from "../src/lib/goals-math";

/**
 * Every expectation here is hand-computed and shown as arithmetic in the test
 * name or a comment — these functions are the single source of truth for the
 * rates Noah sees, so "the code says so" is not an acceptable oracle.
 */

describe("monthsBetween", () => {
  it("counts from exclusive to inclusive: 2026-07 -> 2026-12 = 5", () => {
    // Aug, Sep, Oct, Nov, Dec = 5 months you still pay into the goal
    expect(monthsBetween("2026-07", "2026-12")).toBe(5);
  });

  it("is 0 for the same month (the current month is already accounted for)", () => {
    expect(monthsBetween("2026-07", "2026-07")).toBe(0);
  });

  it("crosses the year boundary without a special case", () => {
    expect(monthsBetween("2026-11", "2027-02")).toBe(3); // Dec, Jan, Feb
    expect(monthsBetween("2026-07", "2027-06")).toBe(11); // the gate example
    expect(monthsBetween("2026-12", "2027-01")).toBe(1);
    expect(monthsBetween("2020-01", "2030-01")).toBe(120); // 10 years
  });

  it("goes negative for a target month in the past (overdue)", () => {
    expect(monthsBetween("2026-07", "2026-04")).toBe(-3);
    expect(monthsBetween("2027-01", "2026-12")).toBe(-1);
  });
});

describe("requiredMonthlyCents", () => {
  it("1.200 EUR in 11 months from scratch: ceil(120000/11) = 10910", () => {
    // 120000 / 11 = 10909.09... -> ceil = 10910.
    // Cross-check that the rate actually gets there: 10910 * 11 = 120010 >= 120000,
    // while truncating to 10909 would give 10909 * 11 = 119999 -> 1 cent short.
    expect(requiredMonthlyCents(120000, 0, 11)).toBe(10910);
    expect(10910 * 11).toBeGreaterThanOrEqual(120000);
    expect(10909 * 11).toBeLessThan(120000);
  });

  it("rounds UP, never truncates: 100 in 3 months = 34 (not 33)", () => {
    // 100 / 3 = 33.33... -> 34. Truncation would leave 100 - 99 = 1 cent open.
    expect(requiredMonthlyCents(100, 0, 3)).toBe(34);
  });

  it("does not round up when the division is exact: 120000 / 12 = 10000", () => {
    expect(requiredMonthlyCents(120000, 0, 12)).toBe(10000);
    expect(requiredMonthlyCents(100, 0, 4)).toBe(25);
  });

  it("subtracts what is already saved: ceil((120000 - 50000)/7) = 10000", () => {
    // 70000 / 7 = 10000 exactly
    expect(requiredMonthlyCents(120000, 50000, 7)).toBe(10000);
    // 70000 / 11 = 6363.63... -> 6364
    expect(requiredMonthlyCents(120000, 50000, 11)).toBe(6364);
  });

  it("returns 0 when the goal is reached or over-saved", () => {
    expect(requiredMonthlyCents(120000, 120000, 11)).toBe(0); // exactly reached
    expect(requiredMonthlyCents(120000, 150000, 11)).toBe(0); // over-saved
  });

  it("returns null when no months are left (deadline is now or past)", () => {
    expect(requiredMonthlyCents(120000, 0, 0)).toBeNull();
    expect(requiredMonthlyCents(120000, 0, -3)).toBeNull();
  });

  it("lets 'no months left' win over 'already saved' (documented precedence)", () => {
    // a passed deadline has no meaningful monthly rate, reached or not
    expect(requiredMonthlyCents(120000, 120000, 0)).toBeNull();
    expect(requiredMonthlyCents(120000, 999999, -5)).toBeNull();
  });

  it("stays exact for 1-cent remainders (integer ceil, no float drift)", () => {
    // 1 cent over 11 months must be 1, not 0 — someone has to pay that cent
    expect(requiredMonthlyCents(120001, 120000, 11)).toBe(1);
    // classic float trap: 0.1 + 0.2 territory. 7000000001 / 3 = 2333333333.67 -> ...34
    expect(requiredMonthlyCents(7000000001, 0, 3)).toBe(2333333334);
  });
});

describe("monthsNeeded", () => {
  it("1.200 EUR at 100 EUR/month: ceil(120000/10000) = 12", () => {
    expect(monthsNeeded(120000, 0, 10000)).toBe(12);
  });

  it("rounds UP: 120000 at 11000/month = ceil(10.9) = 11", () => {
    // 11 months * 11000 = 121000 >= 120000; 10 months would leave 10000 open
    expect(monthsNeeded(120000, 0, 11000)).toBe(11);
    expect(monthsNeeded(100, 0, 3)).toBe(34); // ceil(100/3)
  });

  it("subtracts what is already saved", () => {
    // (120000 - 50000) / 10000 = 7 exactly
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
    // a reached goal needs 0 further months no matter what you would pay in
    expect(monthsNeeded(120000, 120000, 0)).toBe(0);
  });
});

describe("projectedTargetMonth", () => {
  it("shifts the current month by the months needed", () => {
    expect(projectedTargetMonth("2026-07", 12)).toBe("2027-07");
    expect(projectedTargetMonth("2026-07", 5)).toBe("2026-12");
  });

  it("projects a reached goal (0 months) onto the current month", () => {
    expect(projectedTargetMonth("2026-07", 0)).toBe("2026-07");
  });

  it("passes null through, so it chains onto monthsNeeded", () => {
    expect(projectedTargetMonth("2026-07", monthsNeeded(120000, 0, 0))).toBeNull();
  });
});

describe("round-trip: monthsBetween and projectedTargetMonth are inverse", () => {
  it("the required rate reaches the goal in exactly the target month", () => {
    // Noah's gate scenario: 1.200 EUR, nothing saved, now 2026-07, due 2027-06
    const months = monthsBetween("2026-07", "2027-06"); // 11
    const rate = requiredMonthlyCents(120000, 0, months) as number; // 10910
    expect(months).toBe(11);
    expect(rate).toBe(10910);
    // paying that rate must NOT need more months than are left...
    const needed = monthsNeeded(120000, 0, rate); // ceil(120000/10910) = 11
    expect(needed).toBe(11);
    // ...and lands exactly on the target month
    expect(projectedTargetMonth("2026-07", needed)).toBe("2027-06");
  });
});
