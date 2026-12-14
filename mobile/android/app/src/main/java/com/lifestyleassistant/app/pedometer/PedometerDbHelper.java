package com.lifestyleassistant.app.pedometer;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.database.sqlite.SQLiteStatement;

import java.util.ArrayList;
import java.util.List;

/**
 * Native Android SQLite store ({@code pedometer.db}) for Phase B3 passive daily step counting:
 * 1. {@code hourly_steps} (24 hourly buckets/day — stored locally now for Phase C timeline)
 * 2. {@code minute_steps} (sparse 1-minute passive step buckets — stored locally now for Phase C)
 * 3. {@code day_handoff} (durable pending snapshot queue + per-day clear generation & counting epoch)
 */
public class PedometerDbHelper extends SQLiteOpenHelper {

    public static final String DATABASE_NAME = "pedometer.db";
    public static final int DATABASE_VERSION = 1;

    // --- Table: hourly_steps ---
    public static final String TABLE_HOURLY_STEPS = "hourly_steps";
    public static final String COL_DATE = "date";
    public static final String COL_HOUR = "hour";
    public static final String COL_STEP_COUNT = "step_count";
    public static final String COL_ACTIVE_DURATION_MS = "active_duration_ms";

    // --- Table: minute_steps ---
    public static final String TABLE_MINUTE_STEPS = "minute_steps";
    public static final String COL_MINUTE = "minute";

    // --- Table: day_handoff ---
    public static final String TABLE_DAY_HANDOFF = "day_handoff";
    public static final String COL_GENERATION = "generation";
    public static final String COL_SOURCE_EPOCH = "source_epoch";
    public static final String COL_SEQ = "seq";
    public static final String COL_ACKED_SEQ = "acked_seq";
    public static final String COL_MEASURED_STEPS = "measured_steps";
    public static final String COL_COVERAGE_KIND = "coverage_kind";
    public static final String COL_TZ = "tz";
    public static final String COL_UPDATED_AT = "updated_at";

    public static final long MAX_SANE_STEPS = 100_000_000L;
    public static final long MAX_SANE_DURATION_MS = 10_000_000_000L;
    public static final int MAX_MINUTE_STEPS = 500;
    public static final long MAX_MINUTE_DURATION_MS = 60_000L;

    private static final String SQL_CREATE_HOURLY_TABLE =
            "CREATE TABLE IF NOT EXISTS " + TABLE_HOURLY_STEPS + " ("
                    + COL_DATE + " INTEGER NOT NULL, "
                    + COL_HOUR + " INTEGER NOT NULL, "
                    + COL_STEP_COUNT + " INTEGER NOT NULL, "
                    + COL_ACTIVE_DURATION_MS + " INTEGER NOT NULL, "
                    + "PRIMARY KEY (" + COL_DATE + ", " + COL_HOUR + ")"
                    + ");";

    private static final String SQL_CREATE_HOURLY_INDEX =
            "CREATE INDEX IF NOT EXISTS idx_hourly_steps_date ON "
                    + TABLE_HOURLY_STEPS + "(" + COL_DATE + ");";

    private static final String SQL_CREATE_MINUTE_TABLE =
            "CREATE TABLE IF NOT EXISTS " + TABLE_MINUTE_STEPS + " ("
                    + COL_DATE + " INTEGER NOT NULL, "
                    + COL_MINUTE + " INTEGER NOT NULL, "
                    + COL_STEP_COUNT + " INTEGER NOT NULL, "
                    + COL_ACTIVE_DURATION_MS + " INTEGER NOT NULL, "
                    + "PRIMARY KEY (" + COL_DATE + ", " + COL_MINUTE + ")"
                    + ");";

    private static final String SQL_CREATE_MINUTE_INDEX =
            "CREATE INDEX IF NOT EXISTS idx_minute_steps_date ON "
                    + TABLE_MINUTE_STEPS + "(" + COL_DATE + ");";

    private static final String SQL_CREATE_DAY_HANDOFF_TABLE =
            "CREATE TABLE IF NOT EXISTS " + TABLE_DAY_HANDOFF + " ("
                    + COL_DATE + " INTEGER PRIMARY KEY, "
                    + COL_GENERATION + " INTEGER NOT NULL DEFAULT 0, "
                    + COL_SOURCE_EPOCH + " INTEGER NOT NULL DEFAULT 0, "
                    + COL_SEQ + " INTEGER NOT NULL DEFAULT 0, "
                    + COL_ACKED_SEQ + " INTEGER NOT NULL DEFAULT 0, "
                    + COL_MEASURED_STEPS + " INTEGER NOT NULL DEFAULT 0, "
                    + COL_ACTIVE_DURATION_MS + " INTEGER NOT NULL DEFAULT 0, "
                    + COL_COVERAGE_KIND + " TEXT NOT NULL DEFAULT 'complete', "
                    + COL_TZ + " TEXT NOT NULL DEFAULT 'UTC', "
                    + COL_UPDATED_AT + " TEXT NOT NULL"
                    + ");";

    private static final String SQL_CREATE_DAY_HANDOFF_SEQ_INDEX =
            "CREATE INDEX IF NOT EXISTS idx_day_handoff_seq ON "
                    + TABLE_DAY_HANDOFF + "(" + COL_SEQ + ");";

    private static volatile PedometerDbHelper instance;

    /** Immutable 24-hour snapshot for a single local calendar date (YYYYMMDD). */
    public static final class DayData {
        public final int dateInt;
        public final int[] steps;
        public final long[] durationMs;

        public DayData(int dateInt, int[] steps, long[] durationMs) {
            if (steps == null || steps.length != 24 || durationMs == null || durationMs.length != 24) {
                throw new IllegalArgumentException("steps and durationMs must each have length 24");
            }
            this.dateInt = dateInt;
            this.steps = steps.clone();
            this.durationMs = durationMs.clone();
        }

        public int getTotalSteps() {
            long sum = 0;
            for (int s : steps) {
                sum += s;
            }
            return (int) Math.min(Integer.MAX_VALUE, Math.max(0L, sum));
        }

        public long getTotalDurationMs() {
            long sum = 0;
            for (long d : durationMs) {
                sum += d;
            }
            return Math.max(0L, sum);
        }
    }

    /** Immutable sparse 1-minute bucket for Phase C timeline export. */
    public static final class MinuteBucket {
        public final int minute;
        public final int steps;
        public final long activeDurationMs;

        public MinuteBucket(int minute, int steps, long activeDurationMs) {
            this.minute = Math.max(0, Math.min(1439, minute));
            this.steps = Math.max(0, Math.min(MAX_MINUTE_STEPS, steps));
            this.activeDurationMs = Math.max(0L, Math.min(MAX_MINUTE_DURATION_MS, activeDurationMs));
        }
    }

    /** Immutable per-day sparse 1-minute + 24-hour precision export for Phase C. */
    public static final class DayPrecision {
        public final int dateInt;
        public final String dateKey;
        public final int generation;
        public final int sourceEpoch;
        public final List<MinuteBucket> buckets;
        public final int[] hourlySteps;
        public final long[] hourlyDurationMs;
        public final String coverageKind;
        public final String tz;
        public final String updatedAtIso;

        public DayPrecision(
                int dateInt,
                int generation,
                int sourceEpoch,
                List<MinuteBucket> buckets,
                int[] hourlySteps,
                long[] hourlyDurationMs,
                String coverageKind,
                String tz,
                String updatedAtIso
        ) {
            this.dateInt = dateInt;
            this.dateKey = dateIntToKey(dateInt);
            this.generation = Math.max(0, generation);
            this.sourceEpoch = Math.max(0, sourceEpoch);
            this.buckets = buckets != null ? new ArrayList<>(buckets) : new ArrayList<>();
            this.hourlySteps = hourlySteps != null && hourlySteps.length == 24 ? hourlySteps.clone() : new int[24];
            this.hourlyDurationMs = hourlyDurationMs != null && hourlyDurationMs.length == 24
                    ? hourlyDurationMs.clone()
                    : new long[24];
            this.coverageKind = coverageKind != null && !coverageKind.isEmpty() ? coverageKind : "complete";
            this.tz = tz != null && !tz.isEmpty() ? tz : "UTC";
            this.updatedAtIso = updatedAtIso != null ? updatedAtIso : "";
        }
    }

    /** Immutable cumulative handoff snapshot drained by the WebView JS sync store. */
    public static final class HandoffSnapshot {
        public final int dateInt;
        public final String dateKey;
        public final int generation;
        public final int sourceEpoch;
        public final long seq;
        public final int measuredSteps;
        public final long activeDurationMs;
        public final String coverageKind;
        public final String tz;
        public final String updatedAtIso;

        public HandoffSnapshot(
                int dateInt,
                int generation,
                int sourceEpoch,
                long seq,
                int measuredSteps,
                long activeDurationMs,
                String coverageKind,
                String tz,
                String updatedAtIso
        ) {
            this.dateInt = dateInt;
            this.dateKey = dateIntToKey(dateInt);
            this.generation = Math.max(0, generation);
            this.sourceEpoch = Math.max(0, sourceEpoch);
            this.seq = Math.max(0L, seq);
            this.measuredSteps = Math.max(0, measuredSteps);
            this.activeDurationMs = Math.max(0L, activeDurationMs);
            this.coverageKind = coverageKind != null ? coverageKind : "complete";
            this.tz = tz != null && !tz.isEmpty() ? tz : "UTC";
            this.updatedAtIso = updatedAtIso != null ? updatedAtIso : "";
        }
    }

    public static PedometerDbHelper getInstance(Context context) {
        if (instance == null) {
            synchronized (PedometerDbHelper.class) {
                if (instance == null) {
                    instance = new PedometerDbHelper(context.getApplicationContext());
                }
            }
        }
        return instance;
    }

    public PedometerDbHelper(Context context) {
        super(context, DATABASE_NAME, null, DATABASE_VERSION);
    }

    @Override
    public void onConfigure(SQLiteDatabase db) {
        super.onConfigure(db);
        db.enableWriteAheadLogging();
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        createSchema(db);
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        createSchema(db);
    }

    private static void createSchema(SQLiteDatabase db) {
        db.execSQL(SQL_CREATE_HOURLY_TABLE);
        db.execSQL(SQL_CREATE_HOURLY_INDEX);
        db.execSQL(SQL_CREATE_MINUTE_TABLE);
        db.execSQL(SQL_CREATE_MINUTE_INDEX);
        db.execSQL(SQL_CREATE_DAY_HANDOFF_TABLE);
        db.execSQL(SQL_CREATE_DAY_HANDOFF_SEQ_INDEX);
    }

    // -------------------------------------------------------------------------
    // Hourly & Sparse 1-Minute Steps
    // -------------------------------------------------------------------------

    public synchronized void addHourlyDelta(int dateInt, int hour, long deltaSteps, long deltaDurationMs) {
        if (hour < 0 || hour > 23) {
            throw new IllegalArgumentException("hour must be in 0..23, got " + hour);
        }
        long safeSteps = Math.max(0L, deltaSteps);
        long safeDur = Math.max(0L, deltaDurationMs);
        if (safeSteps == 0L && safeDur == 0L) {
            return;
        }
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            addHourlyDeltaInTx(db, dateInt, hour, safeSteps, safeDur);
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    public synchronized void addMinuteDelta(int dateInt, int minuteOfDay, long deltaSteps, long deltaDurationMs) {
        if (minuteOfDay < 0 || minuteOfDay > 1439) {
            throw new IllegalArgumentException("minuteOfDay must be in 0..1439, got " + minuteOfDay);
        }
        long safeSteps = Math.max(0L, deltaSteps);
        long safeDur = Math.max(0L, deltaDurationMs);
        if (safeSteps == 0L) {
            return;
        }
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            addMinuteDeltaInTx(db, dateInt, minuteOfDay, safeSteps, safeDur);
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    public synchronized void addHourlyAndMinuteDelta(
            int dateInt,
            int hour,
            long hourlyDeltaSteps,
            long hourlyDeltaDurationMs,
            int minuteOfDay,
            long minuteDeltaSteps,
            long minuteDeltaDurationMs
    ) {
        if (hour < 0 || hour > 23) {
            throw new IllegalArgumentException("hour must be in 0..23, got " + hour);
        }
        if (minuteOfDay < 0 || minuteOfDay > 1439) {
            throw new IllegalArgumentException("minuteOfDay must be in 0..1439, got " + minuteOfDay);
        }
        long safeHSteps = Math.max(0L, hourlyDeltaSteps);
        long safeHDur = Math.max(0L, hourlyDeltaDurationMs);
        long safeMSteps = Math.max(0L, minuteDeltaSteps);
        long safeMDur = Math.max(0L, minuteDeltaDurationMs);
        if (safeHSteps == 0L && safeHDur == 0L && safeMSteps == 0L && safeMDur == 0L) {
            return;
        }

        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            if (safeHSteps > 0L || safeHDur > 0L) {
                addHourlyDeltaInTx(db, dateInt, hour, safeHSteps, safeHDur);
            }
            if (safeMSteps > 0L) {
                addMinuteDeltaInTx(db, dateInt, minuteOfDay, safeMSteps, safeMDur);
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    private static void addHourlyDeltaInTx(
            SQLiteDatabase db,
            int dateInt,
            int hour,
            long safeSteps,
            long safeDur
    ) {
        db.execSQL(
                "INSERT OR IGNORE INTO " + TABLE_HOURLY_STEPS
                        + " (" + COL_DATE + ", " + COL_HOUR + ", " + COL_STEP_COUNT + ", " + COL_ACTIVE_DURATION_MS + ")"
                        + " VALUES (?, ?, 0, 0)",
                new Object[]{dateInt, hour}
        );
        db.execSQL(
                "UPDATE " + TABLE_HOURLY_STEPS
                        + " SET " + COL_STEP_COUNT + " = " + COL_STEP_COUNT + " + ?, "
                        + COL_ACTIVE_DURATION_MS + " = " + COL_ACTIVE_DURATION_MS + " + ?"
                        + " WHERE " + COL_DATE + " = ? AND " + COL_HOUR + " = ?",
                new Object[]{safeSteps, safeDur, dateInt, hour}
        );
    }

    private static void addMinuteDeltaInTx(
            SQLiteDatabase db,
            int dateInt,
            int minuteOfDay,
            long safeSteps,
            long safeDur
    ) {
        db.execSQL(
                "INSERT OR IGNORE INTO " + TABLE_MINUTE_STEPS
                        + " (" + COL_DATE + ", " + COL_MINUTE + ", " + COL_STEP_COUNT + ", " + COL_ACTIVE_DURATION_MS + ")"
                        + " VALUES (?, ?, 0, 0)",
                new Object[]{dateInt, minuteOfDay}
        );
        db.execSQL(
                "UPDATE " + TABLE_MINUTE_STEPS
                        + " SET " + COL_STEP_COUNT + " = " + COL_STEP_COUNT + " + ?, "
                        + COL_ACTIVE_DURATION_MS + " = " + COL_ACTIVE_DURATION_MS + " + ?"
                        + " WHERE " + COL_DATE + " = ? AND " + COL_MINUTE + " = ?",
                new Object[]{safeSteps, safeDur, dateInt, minuteOfDay}
        );
    }

    public synchronized void ensureDayRows(int dateInt) {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        SQLiteStatement stmt = db.compileStatement(
                "INSERT OR IGNORE INTO " + TABLE_HOURLY_STEPS
                        + " (" + COL_DATE + ", " + COL_HOUR + ", " + COL_STEP_COUNT + ", " + COL_ACTIVE_DURATION_MS + ")"
                        + " VALUES (?, ?, 0, 0)"
        );
        try {
            for (int h = 0; h < 24; h++) {
                stmt.clearBindings();
                stmt.bindLong(1, dateInt);
                stmt.bindLong(2, h);
                stmt.executeInsert();
            }
            db.setTransactionSuccessful();
        } finally {
            stmt.close();
            db.endTransaction();
        }
    }

    public synchronized DayData getDayHourly(int dateInt) {
        int[] steps = new int[24];
        long[] durationMs = new long[24];

        SQLiteDatabase db = getReadableDatabase();
        try (Cursor cursor = db.rawQuery(
                "SELECT " + COL_HOUR + ", " + COL_STEP_COUNT + ", " + COL_ACTIVE_DURATION_MS
                        + " FROM " + TABLE_HOURLY_STEPS
                        + " WHERE " + COL_DATE + " = ? ORDER BY " + COL_HOUR + " ASC",
                new String[]{String.valueOf(dateInt)}
        )) {
            while (cursor.moveToNext()) {
                int hour = cursor.getInt(0);
                if (hour >= 0 && hour < 24) {
                    long rawSteps = cursor.getLong(1);
                    long rawDur = cursor.getLong(2);
                    steps[hour] = rawSteps < 0 ? 0 : (rawSteps > Integer.MAX_VALUE ? Integer.MAX_VALUE : (int) rawSteps);
                    durationMs[hour] = Math.max(0L, rawDur);
                }
            }
        }
        return new DayData(dateInt, steps, durationMs);
    }

    /**
     * Reads sparse 1-minute buckets, 24-hour rollups, and day handoff metadata for {@code dateInt}.
     */
    public synchronized DayPrecision getDayPrecision(int dateInt) {
        DayData hourly = getDayHourly(dateInt);
        List<MinuteBucket> buckets = new ArrayList<>();
        SQLiteDatabase db = getReadableDatabase();

        try (Cursor cursor = db.rawQuery(
                "SELECT " + COL_MINUTE + ", " + COL_STEP_COUNT + ", " + COL_ACTIVE_DURATION_MS
                        + " FROM " + TABLE_MINUTE_STEPS
                        + " WHERE " + COL_DATE + " = ? AND " + COL_STEP_COUNT + " > 0"
                        + " ORDER BY " + COL_MINUTE + " ASC",
                new String[]{String.valueOf(dateInt)}
        )) {
            while (cursor.moveToNext()) {
                int minute = cursor.getInt(0);
                long rawSteps = cursor.getLong(1);
                long rawDur = cursor.getLong(2);
                if (minute >= 0 && minute < 1440 && rawSteps > 0) {
                    int clampedSteps = (int) Math.min(MAX_MINUTE_STEPS, rawSteps);
                    long clampedDur = Math.max(0L, Math.min(MAX_MINUTE_DURATION_MS, rawDur));
                    buckets.add(new MinuteBucket(minute, clampedSteps, clampedDur));
                }
            }
        }

        int generation = 0;
        int sourceEpoch = 0;
        String coverageKind = "complete";
        String tz = java.util.TimeZone.getDefault().getID();
        String updatedAtIso = "";

        try (Cursor c = db.rawQuery(
                "SELECT " + COL_GENERATION + ", " + COL_SOURCE_EPOCH + ", "
                        + COL_COVERAGE_KIND + ", " + COL_TZ + ", " + COL_UPDATED_AT
                        + " FROM " + TABLE_DAY_HANDOFF + " WHERE " + COL_DATE + " = ?",
                new String[]{String.valueOf(dateInt)}
        )) {
            if (c.moveToFirst()) {
                generation = c.getInt(0);
                sourceEpoch = c.getInt(1);
                coverageKind = c.getString(2);
                tz = c.getString(3);
                updatedAtIso = c.getString(4);
            }
        }

        return new DayPrecision(
                dateInt,
                generation,
                sourceEpoch,
                buckets,
                hourly.steps,
                hourly.durationMs,
                coverageKind,
                tz,
                updatedAtIso
        );
    }

    /**
     * Lists recent local calendar dates ({@code YYYY-MM-DD}, newest first) with non-zero minute or hourly data,
     * bounded by {@code limit} (1..90) for controlled client backfill.
     */
    public synchronized List<String> listPrecisionDates(int limit) {
        int bounded = Math.max(1, Math.min(90, limit));
        List<String> dates = new ArrayList<>();
        SQLiteDatabase db = getReadableDatabase();
        try (Cursor c = db.rawQuery(
                "SELECT " + COL_DATE + " FROM ("
                        + "SELECT DISTINCT " + COL_DATE + " FROM " + TABLE_MINUTE_STEPS + " WHERE " + COL_STEP_COUNT + " > 0"
                        + " UNION "
                        + "SELECT DISTINCT " + COL_DATE + " FROM " + TABLE_HOURLY_STEPS + " WHERE " + COL_STEP_COUNT + " > 0"
                        + ") ORDER BY " + COL_DATE + " DESC LIMIT ?",
                new String[]{String.valueOf(bounded)}
        )) {
            while (c.moveToNext()) {
                String key = dateIntToKey(c.getInt(0));
                if (key != null && !key.isEmpty()) {
                    dates.add(key);
                }
            }
        }
        return dates;
    }

    public synchronized long getMonthlyAverageMsPerStep(int yearMonthPrefix) {
        int ym = yearMonthPrefix >= 10_000_000 ? (yearMonthPrefix / 100) : yearMonthPrefix;
        int startDate = ym * 100 + 1;
        int endDate = ym * 100 + 31;

        SQLiteDatabase db = getReadableDatabase();
        try (Cursor cursor = db.rawQuery(
                "SELECT SUM(" + COL_STEP_COUNT + "), SUM(" + COL_ACTIVE_DURATION_MS + ")"
                        + " FROM " + TABLE_HOURLY_STEPS
                        + " WHERE " + COL_ACTIVE_DURATION_MS + " > 0 AND " + COL_STEP_COUNT + " > 0"
                        + " AND " + COL_DATE + " BETWEEN ? AND ?",
                new String[]{String.valueOf(startDate), String.valueOf(endDate)}
        )) {
            if (cursor.moveToFirst() && !cursor.isNull(0) && !cursor.isNull(1)) {
                long totalSteps = cursor.getLong(0);
                long totalDurationMs = cursor.getLong(1);
                if (totalSteps > 0 && totalDurationMs > 0) {
                    return Math.max(1L, totalDurationMs / totalSteps);
                }
            }
        }
        return -1L;
    }

    public synchronized int pruneZeroStepPastDays(int todayDateInt) {
        SQLiteDatabase db = getWritableDatabase();
        int deletedHourly;
        db.beginTransaction();
        try {
            SQLiteStatement stmt = db.compileStatement(
                    "DELETE FROM " + TABLE_HOURLY_STEPS
                            + " WHERE " + COL_DATE + " != ?"
                            + " AND " + COL_DATE + " IN ("
                            + "SELECT " + COL_DATE + " FROM " + TABLE_HOURLY_STEPS
                            + " WHERE " + COL_DATE + " != ?"
                            + " GROUP BY " + COL_DATE
                            + " HAVING SUM(" + COL_STEP_COUNT + ") <= 0)"
            );
            try {
                stmt.bindLong(1, todayDateInt);
                stmt.bindLong(2, todayDateInt);
                deletedHourly = stmt.executeUpdateDelete();
            } finally {
                stmt.close();
            }

            db.delete(
                    TABLE_MINUTE_STEPS,
                    COL_DATE + " != ? AND " + COL_STEP_COUNT + " <= 0",
                    new String[]{String.valueOf(todayDateInt)}
            );
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
        return deletedHourly;
    }

    // -------------------------------------------------------------------------
    // Durable Pending Handoff & Day Generation Suppression (Phase B3)
    // -------------------------------------------------------------------------

    /**
     * Atomically applies any buffered hourly/minute deltas and records the cumulative {@code day_handoff}
     * snapshot in a single SQLite transaction so {@code minute_steps}, {@code hourly_steps}, and
     * {@code day_handoff.measured_steps} never diverge on live precision reads or abrupt process kills.
     */
    public synchronized HandoffSnapshot commitStepUpdateAtomic(
            int dateInt,
            int hour,
            long pendingHourlySteps,
            long pendingHourlyDurationMs,
            int minuteOfDay,
            long pendingMinuteSteps,
            long pendingMinuteDurationMs,
            int sourceEpoch,
            long seq,
            int measuredSteps,
            long activeDurationMs,
            String coverageKind,
            String tz,
            String updatedAtIso
    ) {
        long safeHSteps = Math.max(0L, pendingHourlySteps);
        long safeHDur = Math.max(0L, pendingHourlyDurationMs);
        long safeMSteps = Math.max(0L, pendingMinuteSteps);
        long safeMDur = Math.max(0L, pendingMinuteDurationMs);
        if ((safeHSteps > 0L || safeHDur > 0L) && (hour < 0 || hour > 23)) {
            throw new IllegalArgumentException("hour must be in 0..23, got " + hour);
        }
        if (safeMSteps > 0L && (minuteOfDay < 0 || minuteOfDay > 1439)) {
            throw new IllegalArgumentException("minuteOfDay must be in 0..1439, got " + minuteOfDay);
        }

        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            if (safeHSteps > 0L || safeHDur > 0L) {
                addHourlyDeltaInTx(db, dateInt, hour, safeHSteps, safeHDur);
            }
            if (safeMSteps > 0L) {
                addMinuteDeltaInTx(db, dateInt, minuteOfDay, safeMSteps, safeMDur);
            }
            HandoffSnapshot result = recordDaySnapshotInTx(
                    db,
                    dateInt,
                    sourceEpoch,
                    seq,
                    measuredSteps,
                    activeDurationMs,
                    coverageKind,
                    tz,
                    updatedAtIso
            );
            db.setTransactionSuccessful();
            return result;
        } finally {
            db.endTransaction();
        }
    }

    /**
     * Records a durable cumulative measured snapshot for {@code dateInt} in {@code day_handoff},
     * guaranteeing monotonic {@code seq} and non-decreasing {@code measured_steps} within the same
     * {@code (dateInt, generation, sourceEpoch)}.
     */
    public synchronized HandoffSnapshot recordDaySnapshot(
            int dateInt,
            int sourceEpoch,
            long seq,
            int measuredSteps,
            long activeDurationMs,
            String coverageKind,
            String tz,
            String updatedAtIso
    ) {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            HandoffSnapshot result = recordDaySnapshotInTx(
                    db,
                    dateInt,
                    sourceEpoch,
                    seq,
                    measuredSteps,
                    activeDurationMs,
                    coverageKind,
                    tz,
                    updatedAtIso
            );
            db.setTransactionSuccessful();
            return result;
        } finally {
            db.endTransaction();
        }
    }

    private static HandoffSnapshot recordDaySnapshotInTx(
            SQLiteDatabase db,
            int dateInt,
            int sourceEpoch,
            long seq,
            int measuredSteps,
            long activeDurationMs,
            String coverageKind,
            String tz,
            String updatedAtIso
    ) {
        int safeEpoch = Math.max(1, sourceEpoch);
        int safeSteps = Math.max(0, measuredSteps);
        long safeDur = Math.max(0L, activeDurationMs);
        String safeCoverage = coverageKind != null ? coverageKind : "complete";
        String safeTz = (tz != null && !tz.isEmpty()) ? tz : "UTC";
        String safeUpdatedAt = updatedAtIso != null ? updatedAtIso : "";

        int generation = 0;
        int prevEpoch = 0;
        long prevSeq = 0L;
        long prevAcked = 0L;
        int prevSteps = 0;
        long prevDur = 0L;

        try (Cursor c = db.rawQuery(
                "SELECT " + COL_GENERATION + ", " + COL_SOURCE_EPOCH + ", " + COL_SEQ + ", "
                        + COL_ACKED_SEQ + ", " + COL_MEASURED_STEPS + ", " + COL_ACTIVE_DURATION_MS
                        + " FROM " + TABLE_DAY_HANDOFF + " WHERE " + COL_DATE + " = ?",
                new String[]{String.valueOf(dateInt)}
        )) {
            if (c.moveToFirst()) {
                generation = c.getInt(0);
                prevEpoch = c.getInt(1);
                prevSeq = c.getLong(2);
                prevAcked = c.getLong(3);
                prevSteps = c.getInt(4);
                prevDur = c.getLong(5);
            }
        }

        int nextSteps = (prevEpoch == safeEpoch) ? Math.max(prevSteps, safeSteps) : safeSteps;
        long nextDur = (prevEpoch == safeEpoch) ? Math.max(prevDur, safeDur) : safeDur;
        long nextSeq = Math.max(prevSeq + 1L, seq);

        ContentValues cv = new ContentValues();
        cv.put(COL_DATE, dateInt);
        cv.put(COL_GENERATION, generation);
        cv.put(COL_SOURCE_EPOCH, safeEpoch);
        cv.put(COL_SEQ, nextSeq);
        cv.put(COL_ACKED_SEQ, prevAcked);
        cv.put(COL_MEASURED_STEPS, nextSteps);
        cv.put(COL_ACTIVE_DURATION_MS, nextDur);
        cv.put(COL_COVERAGE_KIND, safeCoverage);
        cv.put(COL_TZ, safeTz);
        cv.put(COL_UPDATED_AT, safeUpdatedAt);
        db.insertWithOnConflict(TABLE_DAY_HANDOFF, null, cv, SQLiteDatabase.CONFLICT_REPLACE);

        return new HandoffSnapshot(
                dateInt, generation, safeEpoch, nextSeq, nextSteps, nextDur, safeCoverage, safeTz, safeUpdatedAt
        );
    }

    /**
     * Returns all unacknowledged cumulative snapshots with {@code seq > acked_seq} and {@code seq > afterSeq},
     * ordered ascending by {@code seq}.
     */
    public synchronized List<HandoffSnapshot> drainPendingSnapshots(long afterSeq) {
        List<HandoffSnapshot> list = new ArrayList<>();
        SQLiteDatabase db = getReadableDatabase();
        try (Cursor c = db.rawQuery(
                "SELECT " + COL_DATE + ", " + COL_GENERATION + ", " + COL_SOURCE_EPOCH + ", " + COL_SEQ + ", "
                        + COL_MEASURED_STEPS + ", " + COL_ACTIVE_DURATION_MS + ", "
                        + COL_COVERAGE_KIND + ", " + COL_TZ + ", " + COL_UPDATED_AT
                        + " FROM " + TABLE_DAY_HANDOFF
                        + " WHERE " + COL_SEQ + " > " + COL_ACKED_SEQ
                        + " AND " + COL_SEQ + " > ?"
                        + " AND " + COL_SOURCE_EPOCH + " > 0"
                        + " ORDER BY " + COL_SEQ + " ASC",
                new String[]{String.valueOf(Math.max(0L, afterSeq))}
        )) {
            while (c.moveToNext()) {
                list.add(new HandoffSnapshot(
                        c.getInt(0),
                        c.getInt(1),
                        c.getInt(2),
                        c.getLong(3),
                        c.getInt(4),
                        c.getLong(5),
                        c.getString(6),
                        c.getString(7),
                        c.getString(8)
                ));
            }
        }
        return list;
    }

    /** Marks all pending snapshots with {@code seq <= upToSeq} as durably handed off to IndexedDB. */
    public synchronized int acknowledgeSnapshots(long upToSeq) {
        if (upToSeq <= 0L) {
            return 0;
        }
        SQLiteDatabase db = getWritableDatabase();
        SQLiteStatement stmt = db.compileStatement(
                "UPDATE " + TABLE_DAY_HANDOFF
                        + " SET " + COL_ACKED_SEQ + " = " + COL_SEQ
                        + " WHERE " + COL_SEQ + " <= ? AND " + COL_ACKED_SEQ + " < " + COL_SEQ
        );
        try {
            stmt.bindLong(1, upToSeq);
            return stmt.executeUpdateDelete();
        } finally {
            stmt.close();
        }
    }

    /**
     * Mirrors a confirmed Move day clear into native SQLite:
     * wipes {@code hourly_steps} and {@code minute_steps} for {@code dateInt}, advances {@code day_handoff.generation},
     * resets measured steps to 0, and marks any pending handoff for the old generation as acknowledged so nothing resurrects.
     *
     * @return the new generation stored for {@code dateInt}.
     */
    public synchronized int mirrorDayClear(int dateInt, int minGeneration, String nowIso) {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            db.delete(TABLE_HOURLY_STEPS, COL_DATE + " = ?", new String[]{String.valueOf(dateInt)});
            db.delete(TABLE_MINUTE_STEPS, COL_DATE + " = ?", new String[]{String.valueOf(dateInt)});

            int prevGen = 0;
            int prevEpoch = 0;
            long prevSeq = 0L;
            try (Cursor c = db.rawQuery(
                    "SELECT " + COL_GENERATION + ", " + COL_SOURCE_EPOCH + ", " + COL_SEQ
                            + " FROM " + TABLE_DAY_HANDOFF + " WHERE " + COL_DATE + " = ?",
                    new String[]{String.valueOf(dateInt)}
            )) {
                if (c.moveToFirst()) {
                    prevGen = c.getInt(0);
                    prevEpoch = c.getInt(1);
                    prevSeq = c.getLong(2);
                }
            }

            int nextGen = Math.max(prevGen + 1, Math.max(1, minGeneration));
            ContentValues cv = new ContentValues();
            cv.put(COL_DATE, dateInt);
            cv.put(COL_GENERATION, nextGen);
            cv.put(COL_SOURCE_EPOCH, prevEpoch);
            cv.put(COL_SEQ, prevSeq);
            cv.put(COL_ACKED_SEQ, prevSeq);
            cv.put(COL_MEASURED_STEPS, 0);
            cv.put(COL_ACTIVE_DURATION_MS, 0L);
            cv.put(COL_COVERAGE_KIND, "complete");
            cv.put(COL_TZ, "UTC");
            cv.put(COL_UPDATED_AT, nowIso != null ? nowIso : "");
            db.insertWithOnConflict(TABLE_DAY_HANDOFF, null, cv, SQLiteDatabase.CONFLICT_REPLACE);
            db.setTransactionSuccessful();
            return nextGen;
        } finally {
            db.endTransaction();
        }
    }

    /** Formats {@code YYYYMMDD} as {@code "YYYY-MM-DD"}. */
    public static String dateIntToKey(int dateInt) {
        return HandoffLogic.dateIntToKey(dateInt);
    }

    /** Parses {@code "YYYY-MM-DD"} into {@code YYYYMMDD}, or returns -1 if invalid. */
    public static int dateKeyToInt(String dateKey) {
        return HandoffLogic.dateKeyToInt(dateKey);
    }
}
