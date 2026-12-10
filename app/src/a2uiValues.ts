export type SurfaceData = ReadonlyMap<string, number>;
export type ResultText = (data: SurfaceData) => string;
type NumberValue = (data: SurfaceData) => number;

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

const keyPattern = /^[a-zA-Z_][a-zA-Z_0-9]{0,63}$/;

export function dataKey(path: unknown): string | undefined {
  if (typeof path !== "string" || !path.startsWith("/")) return;
  const key = path.slice(1);
  if (keyPattern.test(key)) return key;
}

export function bindingKey(value: unknown, data: SurfaceData): string | undefined {
  if (!record(value) || Object.keys(value).length !== 1) return;
  const key = dataKey(value["@path"]);
  if (key !== undefined && data.has(key)) return key;
}

export function readData(value: unknown): Map<string, number> | undefined {
  if (!record(value)) return;
  const entries = Object.entries(value);
  if (entries.length > 64) return;
  const data = new Map<string, number>();
  for (const [key, number] of entries) {
    if (!keyPattern.test(key) || !finite(number)) return;
    data.set(key, number);
  }
  return data;
}

const operations = new Map<string, (left: number, right: number) => number>([
  ["add", (left, right) => left + right],
  ["subtract", (left, right) => left - right],
  ["multiply", (left, right) => left * right],
  ["divide", (left, right) => left / right],
  ["power", (left, right) => left ** right],
]);

function readNumber(value: unknown, data: SurfaceData, depth = 0): NumberValue | undefined {
  if (finite(value)) return () => value;
  const key = bindingKey(value, data);
  if (key !== undefined) return (current) => current.get(key) ?? NaN;
  if (depth >= 5 || !record(value) || typeof value["@call"] !== "string" || !record(value.args)) return;
  const operation = operations.get(value["@call"]);
  const left = readNumber(value.args.left, data, depth + 1);
  const right = readNumber(value.args.right, data, depth + 1);
  if (!operation || !left || !right) return;
  return (current) => {
    const a = left(current);
    const b = right(current);
    return finite(a) && finite(b) ? operation(a, b) : NaN;
  };
}

const unavailable = "No result for these inputs.";

function numberFormat(currency: unknown): Intl.NumberFormat | undefined {
  if (currency === undefined) return new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 });
  if (typeof currency === "string" && /^[A-Z]{3}$/.test(currency)) {
    return new Intl.NumberFormat(undefined, { style: "currency", currency });
  }
}

export function readResult(value: unknown, data: SurfaceData): ResultText | undefined {
  const key = bindingKey(value, data);
  if (key !== undefined) {
    const format = new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 });
    return (current) => format.format(current.get(key) ?? NaN);
  }
  if (!record(value) || !record(value.args)) return;
  const { args } = value;
  if (value["@call"] === "formatNumber") {
    const number = readNumber(args.value, data);
    const format = numberFormat(args.currency);
    const { label } = args;
    if (!number || !format || (label !== undefined && typeof label !== "string")) return;
    return (current) => {
      const result = number(current);
      if (!finite(result)) return unavailable;
      return label ? `${label}: ${format.format(result)}` : format.format(result);
    };
  }

  const compound = value["@call"] === "compoundInterest";
  if (!compound && value["@call"] !== "simpleInterest") return;
  const principal = readNumber(args.principal, data);
  const annualRate = readNumber(args.annualRate, data);
  const years = readNumber(args.years, data);
  const periods = readNumber(compound ? args.periods : 1, data);
  const format = numberFormat(args.currency ?? "USD");
  if (!principal || !annualRate || !years || !periods || !format) return;
  return (current) => {
    const amount = principal(current);
    const rate = annualRate(current) / 100;
    const time = years(current);
    const frequency = periods(current);
    if (!finite(amount) || amount < 0 || !finite(rate) || !finite(time) || time < 0
      || !Number.isSafeInteger(frequency) || frequency < 1 || (compound && rate / frequency <= -1)) return unavailable;
    const growth = compound ? Math.expm1(frequency * time * Math.log1p(rate / frequency)) : rate * time;
    const interest = amount === 0 ? 0 : amount * growth;
    const balance = amount + interest;
    if (!finite(interest) || !finite(balance)) return unavailable;
    return `Interest: ${format.format(interest)} · Ending balance: ${format.format(balance)}`;
  };
}
