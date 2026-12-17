import { describe, expect, it } from "vitest";
import {
  calculateEmi,
  exactEmi,
  fitMoney,
  formatShare,
  makeCompactMoneyFormatter,
  makeMoneyFormatter,
  parseNumber,
  summarise,
  validate,
  yearsToMonths,
} from "./emi";

describe("parseNumber", () => {
  it.each([
    ["250000", 250000],
    ["2,50,000", 250000],
    ["1,000,000", 1000000],
    ["₹ 5,00,000", 500000],
    ["$1,200.50", 1200.5],
    ["Rs. 5000", 5000],
    ["  42  ", 42],
    ["+7", 7],
    ["1_000", 1000],
    ["8.5%", 8.5],
    [".5", 0.5],
    ["5.", 5],
    ["１２３", 123],
    ["0", 0],
  ])("accepts %j → %d", (raw, value) => {
    expect(parseNumber(raw, 2)).toEqual({ ok: true, value });
  });

  it.each([
    ["", "empty"],
    ["   ", "empty"],
    ["-5", "negative"],
    ["₹-5", "negative"],
    ["abc", "invalid"],
    ["1e5", "invalid"],
    ["0x10", "invalid"],
    ["1.2.3", "invalid"],
    ["Infinity", "invalid"],
    ["NaN", "invalid"],
    [".", "invalid"],
    ["12abc", "invalid"],
    ["1.234", "decimals"],
  ])("rejects %j as %s", (raw, reason) => {
    expect(parseNumber(raw, 2)).toMatchObject({ ok: false, reason });
  });
});

describe("validate", () => {
  it("accepts a normal loan and returns the parsed values", () => {
    const v = validate("5,00,000", "8.5", "5", "years");
    expect(v.errors).toEqual({});
    expect(v.loan).toEqual({ principal: 500000, annualRate: 8.5, tenureMonths: 60 });
  });

  it("gives a specific message per failure", () => {
    expect(validate("", "", "", "years").errors).toEqual({
      amount: "Enter loan amount.",
      rate: "Enter interest rate.",
      tenure: "Enter tenure.",
    });
    expect(validate("-1", "-1", "-1", "years").errors.amount).toMatch(/negative/);
    expect(validate("999", "8", "5", "years").errors.amount).toMatch(/Minimum/);
    expect(validate("100000001", "8", "5", "years").errors.amount).toMatch(/Maximum/);
    expect(validate("100000", "50.001", "5", "years").errors.rate).toMatch(/exceed/);
    expect(validate("100000", "8", "41", "years").errors.tenure).toMatch(/exceed/);
    expect(validate("100000", "8", "481", "months").errors.tenure).toMatch(/exceed/);
    expect(validate("100000", "8", "0", "months").errors.tenure).toMatch(/at least 1 month/);
    expect(validate("100000", "8.1234", "5", "years").errors.rate).toMatch(/3 decimal/);
    expect(validate("100000", "8", "12.5", "months").errors.tenure).toMatch(/whole number/);
    expect(validate("100000.555", "8", "5", "years").errors.amount).toMatch(/2 decimal/);
  });

  it("does not produce a loan while any field is invalid", () => {
    expect(validate("100000", "abc", "5", "years").loan).toBeUndefined();
  });

  it("rounds fractional years to the nearest whole month", () => {
    expect(yearsToMonths(2.5)).toBe(30);
    expect(yearsToMonths(0.58)).toBe(7);
    expect(validate("100000", "8", "0.58", "years").loan?.tenureMonths).toBe(7);
    expect(validate("100000", "8", "0.04", "years").errors.tenure).toMatch(/at least 1 month/);
  });

  it("warns (without blocking) on 0%, very high rates and very long tenures", () => {
    const zero = validate("100000", "0", "5", "years");
    expect(zero.loan).toBeDefined();
    expect(zero.warnings.rate).toMatch(/interest-free/);
    expect(validate("100000", "30", "5", "years").warnings.rate).toMatch(/high/);
    expect(validate("100000", "8", "35", "years").warnings.tenure).toMatch(/30 years/);
  });

  it("accepts the exact boundaries", () => {
    expect(validate("1000", "0", "1", "months").errors).toEqual({});
    expect(validate("100000000", "50", "40", "years").errors).toEqual({});
  });
});

describe("exactEmi", () => {
  it("matches the textbook example (10L @ 10% for 10y)", () => {
    expect(exactEmi(1_000_000, 10, 120)).toBeCloseTo(13215.07, 2);
  });

  it("is P/n at 0%", () => {
    expect(exactEmi(12_000, 0, 12)).toBe(1000);
  });

  it("stays numerically stable for tiny rates (converges to P/n)", () => {
    const tiny = exactEmi(1_000_000, 1e-9, 240);
    expect(Number.isFinite(tiny)).toBe(true);
    expect(tiny).toBeCloseTo(1_000_000 / 240, 4);
  });

  it("handles the extreme corner without overflow", () => {
    const emi = exactEmi(100_000_000, 50, 480);
    expect(Number.isFinite(emi)).toBe(true);
    expect(emi).toBeGreaterThan(100_000_000 * (50 / 1200));
  });

  it("rejects bad inputs instead of returning NaN", () => {
    expect(() => exactEmi(0, 8, 12)).toThrow(RangeError);
    expect(() => exactEmi(NaN, 8, 12)).toThrow(RangeError);
    expect(() => exactEmi(1000, -1, 12)).toThrow(RangeError);
    expect(() => exactEmi(1000, 8, 0)).toThrow(RangeError);
    expect(() => exactEmi(1000, 8, 1.5)).toThrow(RangeError);
    expect(() => exactEmi(1000, Infinity, 12)).toThrow(RangeError);
  });
});

describe("calculateEmi (schedule)", () => {
  const cases = [
    { principal: 1_000_000, annualRate: 10, tenureMonths: 120 },
    { principal: 500_000, annualRate: 8.5, tenureMonths: 60 },
    { principal: 1_000, annualRate: 0, tenureMonths: 480 },
    { principal: 1_000, annualRate: 50, tenureMonths: 1 },
    { principal: 100_000_000, annualRate: 50, tenureMonths: 480 },
    { principal: 1234.56, annualRate: 7.125, tenureMonths: 37 },
    { principal: 1_000_000, annualRate: 1e-6, tenureMonths: 240 },
  ];

  it.each(cases)("every instalment equals the EMI and the loan closes at zero: %o", (loan) => {
    const res = calculateEmi(loan);
    expect(res.schedule).toHaveLength(loan.tenureMonths);
    expect(res.schedule.at(-1)!.balance).toBe(0);
    res.schedule.forEach((r) => expect(Math.abs(r.payment - res.emi)).toBeLessThan(0.005));
    const paidPrincipal = res.schedule.reduce((s, r) => s + r.principal, 0);
    expect(Math.abs(paidPrincipal - loan.principal)).toBeLessThan(0.01);
    expect(Math.abs(res.totalPayment - res.emi * loan.tenureMonths)).toBeLessThan(0.01);
    res.schedule.forEach((r) => {
      expect(r.principal).toBeGreaterThanOrEqual(0);
      expect(r.interest).toBeGreaterThanOrEqual(0);
      expect(r.balance).toBeGreaterThanOrEqual(0);
    });
  });

  it("splits each instalment like the textbook (interest = balance × r)", () => {
    const loan = { principal: 1_000_000, annualRate: 10, tenureMonths: 120 };
    const res = calculateEmi(loan);
    let prev = loan.principal;
    for (const row of res.schedule) {
      expect(row.interest).toBeCloseTo(prev * (10 / 1200), 6);
      prev = row.balance;
    }
  });

  it("matches the textbook total interest", () => {
    const res = calculateEmi({ principal: 1_000_000, annualRate: 10, tenureMonths: 120 });
    expect(res.emi).toBeCloseTo(13215.07, 2);
    expect(res.totalInterest).toBeCloseTo(585808.84, 1);
  });

  it("has zero interest at 0%", () => {
    const res = calculateEmi({ principal: 1_000, annualRate: 0, tenureMonths: 480 });
    expect(res.emi).toBeCloseTo(2.0833, 4);
    expect(res.totalInterest).toBe(0);
  });
});

describe("summarise", () => {
  it("groups by month for short loans and by year for long ones", () => {
    const short = summarise(calculateEmi({ principal: 100000, annualRate: 9, tenureMonths: 18 }).schedule);
    expect(short).toHaveLength(18);
    expect(short[0].label).toBe("M1");

    const long = summarise(calculateEmi({ principal: 100000, annualRate: 9, tenureMonths: 61 }).schedule);
    expect(long.map((p) => p.label)).toEqual(["Y1", "Y2", "Y3", "Y4", "Y5", "Y6"]);
    expect(long.at(-1)!.closingBalance).toBe(0);
  });
});

describe("formatting", () => {
  it("falls back instead of throwing on an unknown currency or locale", () => {
    expect(() => makeMoneyFormatter("en-IN", "NOT_A_CODE")(1234)).not.toThrow();
    expect(makeMoneyFormatter("en-IN", "NOT_A_CODE")(1234)).toContain("NOT_A_CODE");
    expect(() => makeMoneyFormatter("xx-invalid-locale-!!", "INR")(1)).not.toThrow();
    expect(makeMoneyFormatter("en-IN", "INR")(500000)).toBe("₹5,00,000");
    expect(makeMoneyFormatter("en-IN", "INR")(NaN)).toBe("₹0");
  });

  it("switches very large amounts to compact notation so they fit", () => {
    const full = makeMoneyFormatter("en-IN", "INR");
    const compact = makeCompactMoneyFormatter("en-IN", "INR");
    expect(fitMoney(full(615496), compact(615496), 12)).toBe("₹6,15,496");
    expect(fitMoney(full(601566727), compact(601566727), 12)).toBe("₹60.16Cr");
    expect(fitMoney(full(2000000006), compact(2000000006), 12)).toBe("₹200Cr");
    expect(() => makeCompactMoneyFormatter("en-IN", "NOT_A_CODE")(1e9)).not.toThrow();
  });

  it("never rounds a real share down to 0%", () => {
    expect(formatShare(0, 100)).toBe("0%");
    expect(formatShare(0.0001, 100)).toBe("<0.1%");
    expect(formatShare(99.99, 100)).toBe(">99.9%");
    expect(formatShare(5.56, 100)).toBe("5.6%");
    expect(formatShare(18.84, 100)).toBe("18.8%");
    expect(formatShare(1, 0)).toBe("0%");
  });
});
