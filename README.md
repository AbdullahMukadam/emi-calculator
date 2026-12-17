# Loan EMI Calculator

A React + TypeScript loan EMI calculator built with [beUI](https://beui.dev) components (shadcn registry, Tailwind CSS v4, Motion). Enter an amount, interest rate and tenure to get the monthly EMI, total interest, a principal-vs-interest breakdown and a full amortisation schedule.

## Run locally

```bash
npm install
npm run dev     # http://localhost:5173
npm test        # 52 unit tests for maths, parsing and validation
npm run build
```

## Features

- **Inputs**: type a value or drag a slider. The amount slider is logarithmic (₹10K – ₹10Cr), so small and large loans are both easy to reach. Tenure switches between years and months, and the value converts when you switch.
- **Results**: an animated EMI (number ticker), principal, total interest and total payable. A **Breakdown** tab shows a donut chart. A **Schedule** tab shows a stacked bar chart per year (per month for loans of 2 years or less) and a collapsible amortisation table.
- **Validation UX**: errors appear inline once you edit or leave a field, with a shake from the beUI Input. An empty field isn't flagged while you're still typing. While any field is invalid, the last valid result stays on screen, dimmed, so the layout doesn't jump.
- **Responsive and themed**: two columns on desktop, stacked on mobile. Light and dark mode follow the OS setting.
- **Accessible**: labelled inputs, `aria-invalid` and `aria-describedby` on errors, a live region for the EMI, and keyboard-operable sliders, tabs and charts.

## Edge cases handled

| Area | Case | Behaviour |
| --- | --- | --- |
| Parsing | `5,00,000`, `1,000,000`, `₹ 5,00,000`, `$1,200.50`, `Rs. 5000`, `1_000`, `+7`, `8.5%`, full-width digits | Accepted |
| | `5.` (mid-typing), `.5` | Accepted |
| | `1e5`, `0x10`, `1.2.3`, `Infinity`, `NaN`, `12abc`, `.` | "must be a number" |
| | `-5`, `₹-5` | "can't be negative" |
| | Too many decimals (amount > 2, rate > 3, years > 2) or fractional months | Specific message |
| | Very long pasted text | Capped at 20 characters |
| Limits | Amount ₹1,000 – ₹10 Cr, rate 0 – 50 %, tenure 1 – 480 months | Exact boundaries are accepted |
| Tenure | Fractional years such as `2.5` or `0.58` | Rounded to the nearest whole month, with a hint (`= 7 monthly instalments`) |
| | Rounds to 0 months (`0.04` yr) | "at least 1 month" |
| Soft warnings | 0 % rate, rate > 25 %, tenure > 30 yrs | Shown, but the result still calculates |
| Maths | 0 % interest | EMI = P / n, interest exactly 0 |
| | Tiny rates (1e-9 %) | `expm1`/`log1p` keep full precision instead of 0/0 |
| | Worst case (₹10 Cr at 50 % for 40 yrs) | No overflow. Every instalment, including the last, equals the EMI (see below) |
| | Bad inputs to the maths functions | `RangeError`, never `NaN` |
| Display | Interest share under 0.1 % | Shows `<0.1%`, not `0%` |
| | Unknown currency code or locale prop | Falls back to a plain number instead of crashing |
| | Small EMIs (< 1,000) | Shown with paise |
| | Very large figures (e.g. ₹60,15,66,727 in the donut center) | Text scales to fit its container. Figures too long to fit switch to compact notation (`₹60.16Cr`) |
| | Narrow phones (320 px) | Totals become full-width rows and the tenure toggle shortens to Yr / Mo |
| | Values outside the slider range | The thumb pins to the end and the label shows the real typed value |
| | Invalid default props | Errors are shown immediately |

### A note on precision

At high rates and long tenures, the textbook approach of rounding the EMI and rolling the balance forward breaks down. Any residue compounds at the loan rate for the whole tenure. At 50 % over 40 years that's a factor of about 3×10⁸, so a third of a paisa turns into a final instalment lakhs larger than the rest. To avoid that, the schedule:

1. carries the **exact** EMI and rounds only for display, and
2. computes each month's balance directly as the present value of the payments still to come, `EMI · (1 − (1+r)^−(n−k)) / r`.

The tests check that every instalment equals the EMI to the paisa and that the balance closes at exactly zero, for every case including the worst one.

## Formula

```
EMI = P · r / (1 − (1 + r)^−n)
```

Here `P` is the principal, `r` the monthly rate (annual % ÷ 1200) and `n` the tenure in months. At 0 %, EMI = `P / n`.

## Usage

```tsx
import { EmiCalculator } from "@/components/EmiCalculator";

<EmiCalculator currency="USD" locale="en-US" defaultAmount={250000} defaultRate={6.5} defaultTenure={30} />
```

| Prop | Default |
| --- | --- |
| `currency` | `"INR"` |
| `locale` | `"en-IN"` |
| `defaultAmount` | `500000` |
| `defaultRate` | `8.5` |
| `defaultTenure` | `5` |
| `defaultTenureUnit` | `"years"` |
| `className` | |

## Structure

```
src/
  lib/emi.ts                  # parsing, validation, EMI maths, schedule, formatters (pure, no React)
  lib/emi.test.ts             # Vitest unit tests
  components/EmiCalculator.tsx
  components/motion/*         # beUI components: card, input, tabs, number-ticker, inline slider, collapsible
  components/charts/*         # beUI donut and bar charts
```

beUI components were installed with `npx shadcn add @beui/<name>` (the registry is configured in `components.json`), so their source lives in the repo and can be edited.
