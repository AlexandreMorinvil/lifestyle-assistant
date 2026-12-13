import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import * as R from '../../public/shared/reminders.js';

const directory = new URL('../fixtures/reminders/', import.meta.url);
const files = readdirSync(directory).filter((name) => name.endsWith('.json'));
assert.ok(files.length);

for (const file of files) {
  test('Android parity: ' + file, (t) => {
    const input = JSON.parse(readFileSync(new URL(file, directory), 'utf8'));
    const { event, entries, expected, zone } = input;
    const original = process.env.TZ;
    t.after(() => {
      if (original === undefined) delete process.env.TZ;
      else process.env.TZ = original;
    });
    process.env.TZ = zone;

    if (event) {
      const startedAtMs = Date.parse(event.start);
      assert.equal(R.currentNightKey(new Date(startedAtMs)), event.nightKey);
      const result = R.applySleepGuardEvent(entries, { ...event, startedAtMs, endedAtMs: Date.parse(event.end) });
      const decisions = { bedtime_updated: 'UPDATE_BEDTIME', interruption: 'LOG_INTERRUPTION' };
      assert.equal(result ? decisions[result.kind] : 'IGNORE', expected.decision);
      assert.deepEqual(result ? result.updatedEntries[result.targetKey] : {}, expected.fields);
      return;
    }

    const now = new Date(input.now);
    const schedule = R.computeReminderSchedule(input.objectives, input.prefs);
    assert.equal(R.currentNightKey(now), expected.night);
    assert.equal(
      R.isWithinSleepWindow(
        now.getHours() * 60 + now.getMinutes(),
        schedule.sleepGuardStartHour * 60 + schedule.sleepGuardStartMinute,
        schedule.sleepGuardEndHour * 60 + schedule.sleepGuardEndMinute,
      ),
      expected.inside,
    );
    for (const [name, clock] of Object.entries(expected.clocks)) {
      assert.equal(schedule[name + 'Time'], clock);
      // Resolve the clock in local time for each candidate date, including skipped or repeated hours.
      const skip = name.startsWith('sleepGuard') ? [] : input.logged;
      let candidate;
      let offset = 0;
      do {
        candidate = new Date(
          now.getFullYear(),
          now.getMonth(),
          now.getDate() + offset++,
          schedule[name + 'Hour'],
          schedule[name + 'Minute'],
        );
      } while (candidate.getTime() <= now.getTime() + 5000 || skip.includes(R.currentNightKey(candidate)));
      assert.equal(candidate.getTime(), Date.parse(expected.next[name]), name);
    }
  });
}
