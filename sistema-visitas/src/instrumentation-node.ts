import { runReminders } from './lib/reminders';

const seconds = Number(process.env.REMINDER_INTERVAL_SECONDS ?? 60);
const g = globalThis as unknown as { __reminderTimer?: NodeJS.Timeout };
if (seconds > 0 && !g.__reminderTimer) {
  g.__reminderTimer = setInterval(() => {
    runReminders().catch((e) => console.error('[lembretes]', e));
  }, seconds * 1000);
}
