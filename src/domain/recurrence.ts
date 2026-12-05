// ================================================================
// ДОМЕН: разворачивание правила повторения в набор интервалов
// ================================================================

import type { RecurrenceRule, TimeSlot } from './types.ts';

const MAX_OCCURRENCES = 366;
const MAX_WEEKS = 520;

const addDays = (date: Date, days: number): Date => {
  const next = new Date(date.getTime());
  next.setDate(next.getDate() + days);
  return next;
};

const addMonths = (date: Date, months: number): Date => {
  const next = new Date(date.getTime());
  const dayOfMonth = next.getDate();
  next.setMonth(next.getMonth() + months);
  // Защита от переполнения месяца: 31.01 + 1 месяц != 03.03
  if (next.getDate() < dayOfMonth) next.setDate(0);
  return next;
};

const atTimeOfDay = (date: Date, reference: Date): Date => {
  const next = new Date(date.getTime());
  next.setHours(reference.getHours(), reference.getMinutes(), reference.getSeconds(), 0);
  return next;
};

/**
 * Разворачивает правило в интервалы: базовый слот + последующие вхождения.
 * Базовый слот всегда первое вхождение, поэтому он не дублируется.
 * Ограничители: rule.occurrences, rule.endDate, жёсткий потолок MAX_OCCURRENCES.
 */
export const expandRecurrence = (
  rule: RecurrenceRule,
  base: TimeSlot,
  now: number = Date.now()
): TimeSlot[] => {
  const length = base.end - base.start;
  const interval = Math.max(1, Math.floor(rule.interval) || 1);
  const limit = Math.min(rule.occurrences ?? MAX_OCCURRENCES, MAX_OCCURRENCES);
  const baseDate = new Date(base.start);
  const slots: TimeSlot[] = [{ start: base.start, end: base.end }];

  const isPastLimit = (): boolean =>
    slots.length >= limit || (rule.endDate !== undefined && base.start > rule.endDate);

  const append = (date: Date): void => {
    const start = date.getTime();
    if (start <= base.start) return;
    if (rule.endDate !== undefined && start > rule.endDate) return;
    slots.push({ start, end: start + length });
  };

  if (rule.frequency === 'weekly') {
    const daysOfWeek = [...(rule.daysOfWeek ?? [baseDate.getDay()])].sort((a, b) => a - b);
    const weekStart = addDays(baseDate, -baseDate.getDay());
    weekStart.setHours(0, 0, 0, 0);

    for (let week = 1; week <= MAX_WEEKS && !isPastLimit(); week += interval) {
      for (const day of daysOfWeek) {
        if (isPastLimit()) break;
        append(atTimeOfDay(addDays(weekStart, week * 7 + day), baseDate));
      }
    }
  } else if (rule.frequency === 'daily') {
    let cursor = baseDate;
    let guard = 0;
    while (!isPastLimit() && guard < MAX_OCCURRENCES) {
      cursor = addDays(cursor, interval);
      guard += 1;
      append(cursor);
    }
  } else {
    let cursor = baseDate;
    let guard = 0;
    while (!isPastLimit() && guard < MAX_OCCURRENCES) {
      cursor = addMonths(cursor, interval);
      guard += 1;
      append(atTimeOfDay(cursor, baseDate));
    }
  }

  return slots.filter(slot => slot.end > now);
};

/** Есть ли пересечение заданного слота хотя бы с одним интервалом серии. */
export const overlapsAny = (slots: readonly TimeSlot[], slot: TimeSlot): boolean =>
  slots.some(candidate => candidate.start < slot.end && candidate.end > slot.start);