
export type TenureUnit = "years" | "months";
export type Field = "amount" | "rate" | "tenure";
export type Errors = Partial<Record<Field, string>>;
export type Warnings = Partial<Record<Field, string>>;

export const LIMITS = {
  amount: { min: 1_000, max: 100_000_000, decimals: 2 },
  rate: { min: 0, max: 50, decimals: 3 },
  months: { min: 1, max: 480 },
  years: { decimals: 2 },
} as const;

export const MAX_INPUT_LENGTH = 20;


export type ParseResult =
  | { ok: true; value: number }
  | { ok: false; reason: "empty" | "negative" | "invalid" | "decimals"; decimals?: number };

export function parseNumber(raw: string, maxDecimals: number): ParseResult {
  const s = raw
    .normalize("NFKC")
    .replace(/[\s\u00a0\u202f_,]/g, "")
    .replace(/^[+]/, "")
    .replace(/^(?:₹|rs\.?|inr|\$|usd|€|£)/i, "")
    .replace(/%$/, "");

  if (s === "") return { ok: false, reason: "empty" };
  if (/^-/.test(s)) return { ok: false, reason: "negative" };
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(s)) return { ok: false, reason: "invalid" };

  const fraction = s.split(".")[1] ?? "";
  if (fraction.length > maxDecimals) return { ok: false, reason: "decimals", decimals: maxDecimals };

  const value = Number(s);
  if (!Number.isFinite(value)) return { ok: false, reason: "invalid" };
  return { ok: true, value };
}

const fmtLimit = (n: number) => n.toLocaleString("en-IN");

function parseError(label: string, r: Exclude<ParseResult, { ok: true }>): string {
  switch (r.reason) {
    case "empty":
      return `Enter ${label.toLowerCase()}.`;
    case "negative":
      return `${label} can't be negative.`;
    case "decimals":
      return r.decimals === 0
        ? `${label} must be a whole number.`
        : `Use at most ${r.decimals} decimal place${r.decimals === 1 ? "" : "s"}.`;
    default:
      return `${label} must be a number, like 250000 or 8.5.`;
  }
}


export interface ValidatedLoan {
  principal: number;
  annualRate: number;
  tenureMonths: number;
}

export interface ValidationResult {
  errors: Errors;
  warnings: Warnings;
  loan?: ValidatedLoan;
  months?: number;
}

export const yearsToMonths = (years: number) => Math.round(years * 12);

export function validate(amount: string, rate: string, tenure: string, unit: TenureUnit): ValidationResult {
  const errors: Errors = {};
  const warnings: Warnings = {};

  const a = parseNumber(amount, LIMITS.amount.decimals);
  if (!a.ok) errors.amount = parseError("Loan amount", a);
  else if (a.value < LIMITS.amount.min) errors.amount = `Minimum loan amount is ${fmtLimit(LIMITS.amount.min)}.`;
  else if (a.value > LIMITS.amount.max) errors.amount = `Maximum loan amount is ${fmtLimit(LIMITS.amount.max)}.`;

  const r = parseNumber(rate, LIMITS.rate.decimals);
  if (!r.ok) errors.rate = parseError("Interest rate", r);
  else if (r.value > LIMITS.rate.max) errors.rate = `Interest rate can't exceed ${LIMITS.rate.max}%.`;
  else if (r.value === 0) warnings.rate = "0% — interest-free loan, EMI is principal ÷ months.";
  else if (r.value > 25) warnings.rate = "That's an unusually high rate — double-check it.";

  let months: number | undefined;
  const t = parseNumber(tenure, unit === "months" ? 0 : LIMITS.years.decimals);
  if (!t.ok) errors.tenure = parseError("Tenure", t);
  else {
    months = unit === "months" ? t.value : yearsToMonths(t.value);
    if (months < LIMITS.months.min) errors.tenure = "Tenure must be at least 1 month.";
    else if (months > LIMITS.months.max) errors.tenure = `Tenure can't exceed ${LIMITS.months.max / 12} years (${LIMITS.months.max} months).`;
    else if (months > 360) warnings.tenure = "Over 30 years — few lenders offer this.";
  }

  const ok = !errors.amount && !errors.rate && !errors.tenure;
  return {
    errors,
    warnings,
    months,
    loan: ok ? { principal: (a as { value: number }).value, annualRate: (r as { value: number }).value, tenureMonths: months! } : undefined,
  };
}


export function exactEmi(principal: number, annualRate: number, months: number): number {
  if (!(Number.isFinite(principal) && principal > 0)) throw new RangeError("principal must be a positive number");
  if (!(Number.isFinite(annualRate) && annualRate >= 0)) throw new RangeError("annualRate must be ≥ 0");
  if (!(Number.isInteger(months) && months >= 1)) throw new RangeError("months must be a positive integer");

  const r = annualRate / 1200;
  if (r === 0) return principal / months;
  return (principal * r) / -Math.expm1(-months * Math.log1p(r));
}

export interface ScheduleRow {
  month: number;
  payment: number;
  principal: number;
  interest: number;
  balance: number;
}

export interface EmiResult {
  emi: number;
  finalPayment: number;
  principal: number;
  totalInterest: number;
  totalPayment: number;
  schedule: ScheduleRow[];
}

export function calculateEmi({ principal, annualRate, tenureMonths: n }: ValidatedLoan): EmiResult {
  const emi = exactEmi(principal, annualRate, n);
  const r = annualRate / 1200;
  const lr = Math.log1p(r);
  const balanceAfter = (k: number) => {
    const left = n - k;
    if (left <= 0) return 0;
    return r === 0 ? emi * left : (emi * -Math.expm1(-left * lr)) / r;
  };

  const schedule: ScheduleRow[] = [];
  let previous = principal;
  let totalInterest = 0;

  for (let month = 1; month <= n; month++) {
    const balance = balanceAfter(month);
    const principalPart = r === 0 ? emi : Math.max(previous - balance, 0);
    const interest = r === 0 ? 0 : Math.max(emi - principalPart, 0);
    totalInterest += interest;
    schedule.push({ month, payment: principalPart + interest, principal: principalPart, interest, balance });
    previous = balance;
  }

  return {
    emi,
    finalPayment: schedule[schedule.length - 1].payment,
    principal,
    totalInterest,
    totalPayment: principal + totalInterest,
    schedule,
  };
}

export interface PeriodSummary {
  label: string;
  principal: number;
  interest: number;
  closingBalance: number;
}

export function summarise(schedule: ScheduleRow[]): PeriodSummary[] {
  const byMonth = schedule.length <= 24;
  const size = byMonth ? 1 : 12;
  const out: PeriodSummary[] = [];
  for (let i = 0; i < schedule.length; i += size) {
    const rows = schedule.slice(i, i + size);
    const sum = (k: "principal" | "interest") => rows.reduce((s, x) => s + x[k], 0);
    out.push({
      label: byMonth ? `M${i + 1}` : `Y${i / 12 + 1}`,
      principal: sum("principal"),
      interest: sum("interest"),
      closingBalance: rows[rows.length - 1].balance,
    });
  }
  return out;
}


export function makeMoneyFormatter(locale: string, currency: string) {
  const cache = new Map<number, (n: number) => string>();
  return (n: number, fractionDigits = 0) => {
    let f = cache.get(fractionDigits);
    if (!f) {
      try {
        const intl = new Intl.NumberFormat(locale, {
          style: "currency",
          currency,
          minimumFractionDigits: fractionDigits,
          maximumFractionDigits: fractionDigits,
        });
        f = (x) => intl.format(x);
      } catch {
        const plain = new Intl.NumberFormat(undefined, { maximumFractionDigits: fractionDigits });
        f = (x) => `${currency} ${plain.format(x)}`;
      }
      cache.set(fractionDigits, f);
    }
    return f(Number.isFinite(n) ? n : 0);
  };
}

export function makeCompactFormatter(locale: string) {
  let intl: Intl.NumberFormat;
  try {
    intl = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 });
  } catch {
    intl = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
  }
  return (n: number) => intl.format(n);
}

export function makeCompactMoneyFormatter(locale: string, currency: string) {
  const full = makeMoneyFormatter(locale, currency);
  let intl: Intl.NumberFormat | null = null;
  try {
    intl = new Intl.NumberFormat(locale, { style: "currency", currency, notation: "compact", maximumFractionDigits: 2 });
  } catch {
    intl = null;
  }
  return (n: number) => (intl && Number.isFinite(n) ? intl.format(n) : full(n));
}

export function fitMoney(full: string, compact: string, maxChars: number) {
  return full.length <= maxChars ? full : compact;
}

export function formatShare(part: number, whole: number): string {
  if (whole <= 0 || part <= 0) return "0%";
  const pct = (part / whole) * 100;
  if (pct < 0.1) return "<0.1%";
  if (pct > 99.9 && pct < 100) return ">99.9%";
  return `${pct.toFixed(1)}%`;
}
