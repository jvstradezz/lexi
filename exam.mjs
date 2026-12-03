// Local-calendar exam review overlay. FSRS memory is only read, never rewritten.
const CHECKPOINT_OFFSETS = [4, 1];

/** Parse a date-input value as a local calendar day, not as UTC. */
export function parseExamDate(value) {
  if (typeof value !== 'string' || value.length !== 10) return null;
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (!parts) return null;
  const [, yr, mo, dy] = parts;
  const year = Number(yr), month = Number(mo), day = Number(dy);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  // setFullYear avoids the Date constructor's special 1900 offset for years 1–99.
  const date = new Date(0);
  date.setFullYear(year, month - 1, day);
  date.setHours(0, 0, 0, 0);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date : null;
}

function timestamp(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  if (typeof value === 'string' && value.trim()) return Date.parse(value);
  return NaN;
}

function checkpointsFor(date) {
  return CHECKPOINT_OFFSETS.map(offset => {
    const checkpoint = new Date(date.getTime());
    // Calendar arithmetic keeps the local time at the beginning of each day
    // even when a daylight-saving transition intervenes.
    checkpoint.setDate(checkpoint.getDate() - offset);
    checkpoint.setHours(0, 0, 0, 0);
    return checkpoint;
  });
}

/** Return the two checkpoint dates, or an empty array for an invalid input. */
export function examCheckpoints(value) {
  const date = parseExamDate(value);
  return date ? checkpointsFor(date) : [];
}

/** An exam on today's date is already outside the overlay. */
export function validExamDate(value, now = Date.now()) {
  return examPlan(value, now).active;
}

export function examPlan(value, now = Date.now()) {
  const date = parseExamDate(value);
  return {
    active: date != null && date.getTime() > timestamp(now),
    date,
    checkpoints: date ? checkpointsFor(date) : [],
  };
}

/**
 * Get the earliest review obligation. "due" is a boolean, "nextAt" is a Unix
 * timestamp or null. A new card without an active plan has no overlay obligation.
 * The caller still applies its ordinary daily limit to such cards.
 */
export function examStatus(card, dateOrPlan, now = Date.now()) {
  const nowMs = timestamp(now);
  const plan = dateOrPlan && typeof dateOrPlan === 'object'
    ? dateOrPlan : examPlan(dateOrPlan, nowMs);
  // Recheck the date so a cached plan also expires when a tab stays open overnight.
  const active = timestamp(plan.date) > nowMs;
  if (!card?.memory) {
    return {active, due: active, reason: active ? 'new' : null, nextAt: active ? nowMs : null};
  }

  const scheduledAt = timestamp(card.memory.due);
  let nextAt = Number.isFinite(scheduledAt) ? scheduledAt : Infinity;
  let reason = Number.isFinite(scheduledAt) ? 'fsrs' : null;
  if (active) {
    const lastReview = timestamp(card.memory.last_review);
    for (const checkpoint of plan.checkpoints ?? []) {
      const at = timestamp(checkpoint);
      if (!Number.isFinite(at) || lastReview >= at) continue;
      if (at < nextAt) {
        nextAt = at;
        reason = 'checkpoint';
      }
      break;
    }
  }
  return {
    active,
    due: Number.isFinite(nowMs) && nextAt <= nowMs,
    reason,
    nextAt: Number.isFinite(nextAt) ? nextAt : null,
  };
}

/** Timestamp suitable for filtering/sorting; Infinity means no review date. */
export function examEffectiveDue(card, dateOrPlan, now = Date.now()) {
  return examStatus(card, dateOrPlan, now).nextAt ?? Infinity;
}
