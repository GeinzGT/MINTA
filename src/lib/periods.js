const parse = value => { const [y, m, d] = value.split('-').map(Number); return new Date(y, m - 1, d); };
const iso = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const daysInMonth = (year, monthIndex) => new Date(year, monthIndex + 1, 0).getDate();

export function getLimitPeriod(dateString, config) {
  const date = parse(dateString);
  if (config.mode === 'weekly') {
    const startDay = Number(config.weekStart ?? 1); // 0 Sunday ... 6 Saturday
    const diff = (date.getDay() - startDay + 7) % 7;
    const start = new Date(date); start.setDate(date.getDate() - diff);
    const end = new Date(start); end.setDate(start.getDate() + 6);
    return { start: iso(start), end: iso(end) };
  }
  const desired = Math.min(31, Math.max(1, Number(config.monthStart || 1)));
  let startYear = date.getFullYear(); let startMonth = date.getMonth();
  const currentStartDay = Math.min(desired, daysInMonth(startYear, startMonth));
  if (date.getDate() < currentStartDay) { startMonth -= 1; if (startMonth < 0) { startMonth = 11; startYear -= 1; } }
  const start = new Date(startYear, startMonth, Math.min(desired, daysInMonth(startYear, startMonth)));
  const nextMonth = new Date(startYear, startMonth + 1, 1);
  const nextStart = new Date(nextMonth.getFullYear(), nextMonth.getMonth(), Math.min(desired, daysInMonth(nextMonth.getFullYear(), nextMonth.getMonth())));
  const end = new Date(nextStart); end.setDate(nextStart.getDate() - 1);
  return { start: iso(start), end: iso(end) };
}

export function summarizeLimit(transactions, config, dateString = iso(new Date())) {
  const period = getLimitPeriod(dateString, config);
  const spent = transactions.filter(t => t.type === 'expense' && t.date >= period.start && t.date <= period.end).reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const baseCap = Number(config.limit || 0);
  let rolloverAmount = 0;
  if (config.rollover && baseCap > 0) {
    const previousDay = parse(period.start); previousDay.setDate(previousDay.getDate() - 1);
    const previousPeriod = getLimitPeriod(iso(previousDay), config);
    const previousSpent = transactions.filter(t => t.type === 'expense' && t.date >= previousPeriod.start && t.date <= previousPeriod.end).reduce((sum, t) => sum + Number(t.amount || 0), 0);
    if (!config.createdAt || config.createdAt <= previousPeriod.end) rolloverAmount = Math.max(0, baseCap - previousSpent);
  }
  const cap = baseCap + rolloverAmount;
  const remaining = cap - spent;
  const today = parse(dateString); const end = parse(period.end);
  const daysLeft = Math.max(1, Math.floor((end - today) / 86400000) + 1);
  return { ...period, spent, cap, baseCap, rolloverAmount, remaining, daysLeft, dailyAllowance: Math.max(0, Math.floor(remaining / daysLeft)), progress: cap > 0 ? Math.min(100, spent / cap * 100) : 0, exceeded: remaining < 0 };
}
