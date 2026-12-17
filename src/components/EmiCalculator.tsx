import { useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AlertTriangle, CalendarClock, ChevronDown, Info, Percent, RotateCcw } from "lucide-react";

import { BarChart, BarChartLegend, BarChartPlot, BarChartTooltip } from "@/components/charts/bar-chart";
import { DonutChart, DonutChartCenter, DonutChartLegend, DonutChartPlot } from "@/components/charts/donut-chart";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/motion/card";
import { Collapsible, CollapsibleContent, CollapsibleIndicator, CollapsibleTrigger } from "@/components/motion/collapsible";
import { Input } from "@/components/motion/input";
import { NumberTicker } from "@/components/motion/number-ticker";
import { InlineSlider } from "@/components/motion/range-slider-inline";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/motion/tabs";
import { Button } from "@/components/ui/button";
import {
  calculateEmi,
  formatShare,
  fitMoney,
  makeCompactFormatter,
  makeCompactMoneyFormatter,
  makeMoneyFormatter,
  MAX_INPUT_LENGTH,
  parseNumber,
  summarise,
  validate,
  type EmiResult,
  type Field,
  type TenureUnit,
} from "@/lib/emi";
import { cn } from "@/lib/utils";

const PRINCIPAL_COLOR = "oklch(0.6 0.12 185)";
const INTEREST_COLOR = "oklch(0.8 0.14 75)";

const AMOUNT_LOG_MIN = 4;
const AMOUNT_LOG_MAX = 8;
const posToAmount = (pos: number) => {
  const raw = 10 ** (AMOUNT_LOG_MIN + ((AMOUNT_LOG_MAX - AMOUNT_LOG_MIN) * pos) / 100);
  const magnitude = 10 ** (Math.floor(Math.log10(raw)) - 1);
  return Math.round(raw / magnitude) * magnitude;
};
const amountToPos = (amount: number) =>
  Math.min(100, Math.max(0, ((Math.log10(Math.max(amount, 1)) - AMOUNT_LOG_MIN) * 100) / (AMOUNT_LOG_MAX - AMOUNT_LOG_MIN)));

const SLIDER_RANGE = { rate: { min: 0, max: 20, step: 0.05 }, years: { min: 1, max: 30, step: 1 }, months: { min: 1, max: 360, step: 1 } };
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export interface EmiCalculatorProps {
  currency?: string;
  locale?: string;
  defaultAmount?: number | string;
  defaultRate?: number | string;
  defaultTenure?: number | string;
  defaultTenureUnit?: TenureUnit;
  className?: string;
}

export function EmiCalculator({
  currency = "INR",
  locale = "en-IN",
  defaultAmount = 500000,
  defaultRate = 8.5,
  defaultTenure = 5,
  defaultTenureUnit = "years",
  className,
}: EmiCalculatorProps) {
  const initial = useRef({
    amount: String(defaultAmount),
    rate: String(defaultRate),
    tenure: String(defaultTenure),
    unit: defaultTenureUnit,
  }).current;

  const [amount, setAmount] = useState(initial.amount);
  const [rate, setRate] = useState(initial.rate);
  const [tenure, setTenure] = useState(initial.tenure);
  const [unit, setUnit] = useState<TenureUnit>(initial.unit);
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>(() => {
    const { errors } = validate(initial.amount, initial.rate, initial.tenure, initial.unit);
    return { amount: !!errors.amount, rate: !!errors.rate, tenure: !!errors.tenure };
  });
  const [dirty, setDirty] = useState<Partial<Record<Field, boolean>>>({});

  const money = useMemo(() => makeMoneyFormatter(locale, currency), [locale, currency]);
  const compact = useMemo(() => makeCompactFormatter(locale), [locale]);
  const compactMoney = useMemo(() => makeCompactMoneyFormatter(locale, currency), [locale, currency]);
  const fit = (n: number, maxChars: number, digits = 0) => fitMoney(money(n, digits), compactMoney(n), maxChars);
  const currencySymbol = useMemo(() => {
    try {
      return new Intl.NumberFormat(locale, { style: "currency", currency }).formatToParts(0).find((p) => p.type === "currency")?.value ?? currency;
    } catch {
      return currency;
    }
  }, [locale, currency]);

  const { errors, warnings, loan, months } = useMemo(() => validate(amount, rate, tenure, unit), [amount, rate, tenure, unit]);
  const result = useMemo(() => (loan ? calculateEmi(loan) : null), [loan]);

  const lastGood = useRef<{ result: EmiResult; months: number } | null>(null);
  if (result && loan) lastGood.current = { result, months: loan.tenureMonths };
  const shown = result ?? lastGood.current?.result ?? null;
  const stale = !result;

  const errorFor = (f: Field, value: string) => {
    const e = errors[f];
    if (!e) return undefined;
    if (touched[f] || (dirty[f] && value.trim() !== "")) return e;
    return undefined;
  };

  const edit = (f: Field, set: (v: string) => void) => (v: string) => {
    set(v.slice(0, MAX_INPUT_LENGTH));
    setDirty((d) => (d[f] ? d : { ...d, [f]: true }));
  };
  const touch = (f: Field) => () => setTouched((t) => (t[f] ? t : { ...t, [f]: true }));

  const switchUnit = (next: TenureUnit) => {
    if (next === unit) return;
    if (months !== undefined && !errors.tenure) {
      setTenure(next === "months" ? String(months) : String(Math.round((months / 12) * 100) / 100));
    }
    setUnit(next);
  };

  const reset = () => {
    setAmount(initial.amount);
    setRate(initial.rate);
    setTenure(initial.tenure);
    setUnit(initial.unit);
    setTouched({});
    setDirty({});
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setTouched({ amount: true, rate: true, tenure: true });
  };

  const parsedAmount = parseNumber(amount, 2);
  const parsedRate = parseNumber(rate, 3);
  const parsedTenure = parseNumber(tenure, 2);
  const sliderAmount = parsedAmount.ok ? parsedAmount.value : (lastGood.current?.result.principal ?? 1e5);
  const amountPos = Math.round(amountToPos(sliderAmount));
  const tenureRange = SLIDER_RANGE[unit];
  const rateSliderValue = clamp(parsedRate.ok ? parsedRate.value : 0, SLIDER_RANGE.rate.min, SLIDER_RANGE.rate.max);
  const tenureSliderValue = clamp(parsedTenure.ok ? Math.round(parsedTenure.value) : tenureRange.min, tenureRange.min, tenureRange.max);
  const tenureLabel = (v: number) => `${v} ${unit === "years" ? "yr" : "mo"}`;

  const periods = useMemo(() => (shown ? summarise(shown.schedule) : []), [shown]);
  const shownMonths = result ? loan!.tenureMonths : lastGood.current?.months;
  const emiDecimals = shown && shown.emi < 1000 ? 2 : 0;

  return (
    <Card className={cn("w-full max-w-5xl overflow-hidden p-0 gap-0", className)}>
      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="flex flex-col gap-6 p-6 sm:p-8">
          <CardHeader className="px-0">
            <CardTitle as="h2" className="text-xl font-semibold tracking-tight">
              Loan EMI calculator
            </CardTitle>
            <CardDescription>Monthly instalment on a reducing-balance loan.</CardDescription>
            <CardAction>
              <Button variant="ghost" size="sm" onClick={reset} aria-label="Reset to defaults">
                <RotateCcw className="size-3.5" /> Reset
              </Button>
            </CardAction>
          </CardHeader>

          <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
            <FieldBlock warning={warnings.amount}>
              <Input
                label="Loan amount"
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                maxLength={MAX_INPUT_LENGTH}
                leftIcon={<span className="text-sm font-medium">{currencySymbol}</span>}
                value={amount}
                onChange={edit("amount", setAmount)}
                onBlur={touch("amount")}
                error={errorFor("amount", amount)}
                reserveErrorLine
              />
              <InlineSlider
                label="Amount"
                aria-label="Loan amount slider"
                min={0}
                max={100}
                step={1}
                showTicks={false}
                value={amountPos}
                onValueChange={(pos) => {
                  edit("amount", setAmount)(String(posToAmount(pos)));
                }}
                format={(pos) => compact(pos === amountPos ? sliderAmount : posToAmount(pos))}
                formatValueText={(pos) => money(posToAmount(pos))}
              />
            </FieldBlock>

            <FieldBlock warning={warnings.rate}>
              <Input
                label="Interest rate (p.a.)"
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                maxLength={MAX_INPUT_LENGTH}
                rightIcon={<Percent className="size-3.5" />}
                value={rate}
                onChange={edit("rate", setRate)}
                onBlur={touch("rate")}
                error={errorFor("rate", rate)}
                reserveErrorLine
              />
              <InlineSlider
                label="Rate"
                aria-label="Interest rate slider"
                {...SLIDER_RANGE.rate}
                showTicks={false}
                value={rateSliderValue}
                onValueChange={(v) => edit("rate", setRate)(String(Math.round(v * 100) / 100))}
                format={(v) => `${v === rateSliderValue && parsedRate.ok ? parsedRate.value : v}%`}
                formatValueText={(v) => `${v} percent`}
              />
            </FieldBlock>

            <FieldBlock
              warning={warnings.tenure}
              hint={
                !errors.tenure && months !== undefined && unit === "years"
                  ? `= ${months} monthly instalment${months === 1 ? "" : "s"}${
                      parsedTenure.ok && !Number.isInteger(parsedTenure.value * 12) ? " (rounded to the nearest month)" : ""
                    }`
                  : undefined
              }
            >
              <div className="flex items-start gap-3">
                <Input
                  className="min-w-0 flex-1"
                  label={`Tenure (${unit})`}
                  inputMode={unit === "months" ? "numeric" : "decimal"}
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={MAX_INPUT_LENGTH}
                  leftIcon={<CalendarClock className="size-4" />}
                  value={tenure}
                  onChange={edit("tenure", setTenure)}
                  onBlur={touch("tenure")}
                  error={errorFor("tenure", tenure)}
                  reserveErrorLine
                />
                <Tabs value={unit} onValueChange={(v) => switchUnit(v as TenureUnit)} variant="segment" className="mt-6 shrink-0">
                  <TabsList aria-label="Tenure unit">
                    <TabsTrigger value="years">
                      <span aria-hidden="true" className="sm:hidden">Yr</span>
                      <span className="sr-only sm:not-sr-only">Years</span>
                    </TabsTrigger>
                    <TabsTrigger value="months">
                      <span aria-hidden="true" className="sm:hidden">Mo</span>
                      <span className="sr-only sm:not-sr-only">Months</span>
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
              </div>
              <InlineSlider
                label="Tenure"
                aria-label={`Tenure slider in ${unit}`}
                {...tenureRange}
                showTicks={false}
                value={tenureSliderValue}
                onValueChange={(v) => edit("tenure", setTenure)(String(v))}
                format={(v) => tenureLabel(v === tenureSliderValue && parsedTenure.ok ? parsedTenure.value : v)}
                formatValueText={(v) => `${v} ${unit}`}
              />
            </FieldBlock>
            <button type="submit" className="sr-only">
              Calculate
            </button>
          </form>
        </div>

        <CardContent className="relative flex flex-col gap-6 border-t bg-muted/50 p-6 sm:p-8 lg:border-t-0 lg:border-l">
          {shown ? (
            <div
              className={cn("flex flex-col gap-6 transition-[opacity,filter] duration-300", stale && "pointer-events-none opacity-40 blur-[1px] select-none")}
              aria-hidden={stale || undefined}
            >
              <section aria-live="polite" aria-atomic="true" className="flex flex-col gap-1">
                <span className="text-sm text-muted-foreground">Monthly EMI</span>
                <FitText text={money(shown.emi, emiDecimals)} max="3rem" className="font-semibold tracking-tight">
                  <NumberTicker
                    value={shown.emi}
                    decimals={emiDecimals}
                    format={(n) => money(n, emiDecimals)}
                    startOnView={false}
                    className="tabular-nums"
                  />
                </FitText>
                <span className="text-sm text-muted-foreground">
                  for {shownMonths} month{shownMonths === 1 ? "" : "s"}
                  {money(shown.finalPayment, emiDecimals) !== money(shown.emi, emiDecimals) && (
                    <> · last instalment {money(shown.finalPayment, emiDecimals)}</>
                  )}
                </span>
              </section>

              <dl className="grid gap-2 sm:grid-cols-3 sm:gap-3">
                <Stat label="Principal" value={money(shown.principal)} dot={PRINCIPAL_COLOR} />
                <Stat label="Total interest" value={money(shown.totalInterest)} dot={INTEREST_COLOR} />
                <Stat label="Total payable" value={money(Math.round(shown.principal) + Math.round(shown.totalInterest))} />
              </dl>

              <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <Info className="mt-0.5 size-4 shrink-0" />
                {shown.totalInterest === 0 ? (
                  <span>Interest-free: you repay exactly what you borrow.</span>
                ) : (
                  <span>
                    Interest is <strong className="text-foreground">{formatShare(shown.totalInterest, shown.totalPayment)}</strong> of what you
                    repay — you pay back{" "}
                    <strong className="text-foreground">{(shown.totalPayment / shown.principal).toFixed(2)}×</strong> the amount borrowed.
                  </span>
                )}
              </p>

              <Tabs defaultValue="breakdown" variant="underline">
                <TabsList aria-label="Result view">
                  <TabsTrigger value="breakdown">Breakdown</TabsTrigger>
                  <TabsTrigger value="schedule">Schedule</TabsTrigger>
                </TabsList>

                <TabsContent value="breakdown" className="pt-5">
                  <DonutChart
                    label="Principal versus interest"
                    formatValue={(v) => fit(v, 12)}
                    segments={[
                      { id: "principal", name: "Principal", color: PRINCIPAL_COLOR, value: shown.principal },
                      { id: "interest", name: "Interest", color: INTEREST_COLOR, value: shown.totalInterest },
                    ]}
                  >
                    <div className="grid items-center gap-6 sm:grid-cols-[minmax(0,12rem)_1fr]">
                      <DonutChartPlot className="@container">
                        <DonutChartCenter className="w-[56cqw] max-w-none">
                          {(segment, total) => {
                            const text = fit(segment?.value ?? total, 12);
                            return (
                              <>
                                <p
                                  className="font-medium tracking-tight whitespace-nowrap tabular-nums"
                                  style={{ fontSize: `min(1.5rem, calc(52cqw / ${Math.max(text.length, 1) * 0.62}))` }}
                                >
                                  {text}
                                </p>
                                <p className="mt-1 truncate text-xs text-muted-foreground">
                                  {segment ? `${segment.name} · ${formatShare(segment.value, total)}` : "Total payable"}
                                </p>
                              </>
                            );
                          }}
                        </DonutChartCenter>
                      </DonutChartPlot>
                      <DonutChartLegend />
                    </div>
                  </DonutChart>
                </TabsContent>

                <TabsContent value="schedule" className="flex flex-col gap-4 pt-5">
                  <BarChart
                    label={`Principal and interest paid per ${periods.length && periods[0].label.startsWith("M") ? "month" : "year"}`}
                    layout="stacked"
                    categories={periods.map((p) => p.label)}
                    series={[
                      { id: "principal", name: "Principal", color: PRINCIPAL_COLOR, values: periods.map((p) => p.principal) },
                      { id: "interest", name: "Interest", color: INTEREST_COLOR, values: periods.map((p) => p.interest) },
                    ]}
                    formatValue={(v) => money(v)}
                    formatTick={compact}
                  >
                    <BarChartPlot height={200} />
                    <BarChartTooltip />
                    <BarChartLegend />
                  </BarChart>

                  <Collapsible className="rounded-lg border bg-background">
                    <CollapsibleTrigger className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium">
                      Amortisation table
                      <CollapsibleIndicator>
                        <ChevronDown className="size-4" />
                      </CollapsibleIndicator>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="max-h-72 overflow-auto border-t">
                        <table className="w-full text-right text-sm tabular-nums">
                          <thead className="sticky top-0 bg-background text-xs text-muted-foreground">
                            <tr>
                              <th scope="col" className="px-4 py-2 text-left font-medium">
                                {periods[0]?.label.startsWith("M") ? "Month" : "Year"}
                              </th>
                              <th scope="col" className="px-4 py-2 font-medium">Principal</th>
                              <th scope="col" className="px-4 py-2 font-medium">Interest</th>
                              <th scope="col" className="px-4 py-2 font-medium">Balance</th>
                            </tr>
                          </thead>
                          <tbody>
                            {periods.map((p) => (
                              <tr key={p.label} className="border-t">
                                <th scope="row" className="px-4 py-2 text-left font-normal text-muted-foreground">
                                  {p.label.slice(1)}
                                </th>
                                <td className="px-4 py-2">{money(p.principal)}</td>
                                <td className="px-4 py-2">{money(p.interest)}</td>
                                <td className="px-4 py-2">{money(p.closingBalance)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                </TabsContent>
              </Tabs>
            </div>
          ) : null}

          {stale && (
            <div role="status" className="absolute inset-0 flex items-center justify-center p-6">
              <p className="flex max-w-xs items-center gap-2 rounded-lg border bg-background px-4 py-3 text-sm shadow-sm">
                <AlertTriangle className="size-4 shrink-0 text-destructive" />
                {shown ? "Fix the highlighted field to update the result." : "Enter a valid loan to see your EMI."}
              </p>
            </div>
          )}
        </CardContent>
      </div>
    </Card>
  );
}

function FieldBlock({ children, warning, hint }: { children: ReactNode; warning?: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-2">
      {children}
      {(warning || hint) && (
        <p className={cn("flex items-center gap-1.5 text-xs", warning ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
          {warning && <AlertTriangle className="size-3.5 shrink-0" />}
          {warning ?? hint}
        </p>
      )}
    </div>
  );
}

function Stat({ label, value, dot }: { label: string; value: string; dot?: string }) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-3 rounded-lg border bg-background px-3 py-2.5 sm:block">
      <dt className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
        {dot && <span className="size-2 rounded-full" style={{ background: dot }} />}
        {label}
      </dt>
      <dd className="min-w-0 flex-1 text-right sm:mt-1 sm:text-left" title={value}>
        <FitText text={value} max="1rem" className="font-semibold">
          {value}
        </FitText>
      </dd>
    </div>
  );
}

function FitText({ text, max, className, children }: { text: string; max: string; className?: string; children: ReactNode }) {
  return (
    <div className="@container w-full min-w-0">
      <span
        className={cn("block leading-tight whitespace-nowrap tabular-nums", className)}
        style={{ fontSize: `min(${max}, calc(100cqw / ${Math.max(text.length, 1) * 0.62}))` }}
      >
        {children}
      </span>
    </div>
  );
}
