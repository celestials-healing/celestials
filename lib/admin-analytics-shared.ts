export const ANALYTICS_TIMEZONE = 'Asia/Kolkata';

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export interface MonthlyPaymentBucket {
  year: number;
  month: number; // 1..12
  orders: number;
  revenue: number;
}

export interface MonthlyRevenuePoint {
  key: string; // e.g. "2026-01"
  label: string; // e.g. "Jan" or "Dec 2025" when multi-year
  year: number;
  month: number; // 1..12
  orders: number;
  revenue: number;
}

export interface AdminPaymentAnalytics {
  totalOrders: number;
  totalRevenue: number;
  currency: 'INR';
  monthlyRevenue: MonthlyRevenuePoint[];
}

export interface AnalyticsPaymentRecord {
  amount: unknown;
  status: unknown;
  createdAt: unknown;
}

function roundCurrency(amount: number): number {
  return Math.round(amount * 100) / 100;
}

function getYearMonthInTimezone(date: Date): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: ANALYTICS_TIMEZONE,
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(date);

  const yearPart = parts.find((p) => p.type === 'year')?.value;
  const monthPart = parts.find((p) => p.type === 'month')?.value;
  return {
    year: Number(yearPart),
    month: Number(monthPart),
  };
}

export function isValidMonthlyBucket(bucket: MonthlyPaymentBucket): boolean {
  return (
    Number.isInteger(bucket.year) &&
    bucket.year >= 1970 &&
    bucket.year <= 2999 &&
    Number.isInteger(bucket.month) &&
    bucket.month >= 1 &&
    bucket.month <= 12 &&
    Number.isSafeInteger(bucket.orders) &&
    bucket.orders >= 0 &&
    typeof bucket.revenue === 'number' &&
    Number.isFinite(bucket.revenue) &&
    bucket.revenue >= 0
  );
}

/**
 * Pure server-side / test aggregation helper from Payment records.
 * Excludes non-SUCCESS payments and invalid amounts.
 */
export function computePaymentAnalyticsFromRecords(
  records: AnalyticsPaymentRecord[],
  referenceDate: Date = new Date()
): AdminPaymentAnalytics {
  const bucketMap = new Map<string, MonthlyPaymentBucket>();

  for (const record of records) {
    if (!record || record.status !== 'SUCCESS') {
      continue;
    }

    if (
      typeof record.amount !== 'number' ||
      !Number.isFinite(record.amount) ||
      record.amount <= 0
    ) {
      continue;
    }

    const parsedDate =
      record.createdAt instanceof Date
        ? record.createdAt
        : typeof record.createdAt === 'string' || typeof record.createdAt === 'number'
          ? new Date(record.createdAt)
          : null;

    if (!parsedDate || Number.isNaN(parsedDate.getTime())) {
      continue;
    }

    const { year, month } = getYearMonthInTimezone(parsedDate);
    const key = `${year}-${String(month).padStart(2, '0')}`;
    const existing = bucketMap.get(key) ?? { year, month, orders: 0, revenue: 0 };
    existing.orders += 1;
    existing.revenue = roundCurrency(existing.revenue + record.amount);
    bucketMap.set(key, existing);
  }

  return buildAnalyticsSummaryFromBuckets(Array.from(bucketMap.values()), referenceDate);
}

/**
 * Converts aggregated monthly buckets into a continuous monthly series
 * where every empty month defaults to 0 and monthly sums agree with overall totals.
 */
export function buildAnalyticsSummaryFromBuckets(
  rawBuckets: MonthlyPaymentBucket[],
  referenceDate: Date = new Date()
): AdminPaymentAnalytics {
  const validBuckets = rawBuckets.filter(isValidMonthlyBucket);
  const consolidated = new Map<string, MonthlyPaymentBucket>();

  for (const bucket of validBuckets) {
    const key = `${bucket.year}-${String(bucket.month).padStart(2, '0')}`;
    const prev = consolidated.get(key);
    if (prev) {
      prev.orders += bucket.orders;
      prev.revenue = roundCurrency(prev.revenue + bucket.revenue);
    } else {
      consolidated.set(key, {
        year: bucket.year,
        month: bucket.month,
        orders: bucket.orders,
        revenue: roundCurrency(bucket.revenue),
      });
    }
  }

  const { year: refYear } = getYearMonthInTimezone(referenceDate);

  let startYear = refYear;
  let startMonth = 1;
  let endYear = refYear;
  let endMonth = 12;

  const sortedValues = Array.from(consolidated.values()).sort((a, b) =>
    a.year !== b.year ? a.year - b.year : a.month - b.month
  );

  if (sortedValues.length > 0) {
    const earliest = sortedValues[0];
    const latest = sortedValues[sortedValues.length - 1];

    if (earliest.year === latest.year) {
      startYear = earliest.year;
      startMonth = 1;
      endYear = earliest.year;
      endMonth = 12;
    } else {
      startYear = earliest.year;
      startMonth = earliest.month;
      endYear = latest.year;
      endMonth = latest.month;
    }
  }

  const includeYearInLabel = startYear !== endYear;
  const monthlyRevenue: MonthlyRevenuePoint[] = [];

  let cursorYear = startYear;
  let cursorMonth = startMonth;

  let iterations = 0;
  const maxMonths = 1200;
  while (
    (cursorYear < endYear || (cursorYear === endYear && cursorMonth <= endMonth)) &&
    iterations < maxMonths
  ) {
    const key = `${cursorYear}-${String(cursorMonth).padStart(2, '0')}`;
    const matched = consolidated.get(key);
    const shortName = MONTH_NAMES[cursorMonth - 1];

    monthlyRevenue.push({
      key,
      label: includeYearInLabel ? `${shortName} ${cursorYear}` : shortName,
      year: cursorYear,
      month: cursorMonth,
      orders: matched ? matched.orders : 0,
      revenue: matched ? matched.revenue : 0,
    });

    cursorMonth += 1;
    if (cursorMonth > 12) {
      cursorMonth = 1;
      cursorYear += 1;
    }
    iterations += 1;
  }

  const totalOrders = sortedValues.reduce((sum, b) => sum + b.orders, 0);
  const totalRevenue = roundCurrency(
    sortedValues.reduce((sum, b) => sum + b.revenue, 0)
  );

  return {
    totalOrders,
    totalRevenue,
    currency: 'INR',
    monthlyRevenue,
  };
}

export function isValidAdminAnalytics(data: unknown): data is AdminPaymentAnalytics {
  if (!data || typeof data !== 'object') {
    return false;
  }

  const candidate = data as AdminPaymentAnalytics;
  if (
    !Number.isSafeInteger(candidate.totalOrders) ||
    candidate.totalOrders < 0 ||
    typeof candidate.totalRevenue !== 'number' ||
    !Number.isFinite(candidate.totalRevenue) ||
    candidate.totalRevenue < 0 ||
    candidate.currency !== 'INR' ||
    !Array.isArray(candidate.monthlyRevenue)
  ) {
    return false;
  }

  return candidate.monthlyRevenue.every(
    (point) =>
      point &&
      typeof point.key === 'string' &&
      typeof point.label === 'string' &&
      Number.isInteger(point.year) &&
      Number.isInteger(point.month) &&
      point.month >= 1 &&
      point.month <= 12 &&
      Number.isSafeInteger(point.orders) &&
      point.orders >= 0 &&
      typeof point.revenue === 'number' &&
      Number.isFinite(point.revenue) &&
      point.revenue >= 0
  );
}
