// src/domain/search.ts
/** Ignores case, accents, hyphens and repeated spaces. */
var normalize = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
var names = (exercise) => [exercise.name, ...exercise.aliases];
/** Finds an exercise already using one of these names, so one movement keeps one history. */
function findNameConflict(exercises, wanted, ownId) {
	const keys = new Set(wanted.map(normalize).filter(Boolean));
	return exercises.find((exercise) => exercise.id !== ownId && names(exercise).some((name) => keys.has(normalize(name))));
}

// src/db/upgrades.ts
var SQUAT = "exercise-squat";
var SQUAT_BAR = {
	weight: 20,
	unit: "kg"
};
/**
* Before database version 2 and backup format 2, squat sets held only the plates on each side.
* The bar was always 20 kg. Used for the database and for older files,
* so restoring an old backup does not bring the gap back.
*/
function addSquatBar(data) {
	return addUsualBar(data, SQUAT, SQUAT_BAR);
}
/** The bars of the other exercises with plates on each side. */
var CONFIRMED_BARS = {
	"exercise-barbell-bent-over-row": {
		weight: 20,
		unit: "kg"
	},
	"exercise-barbell-curl": {
		weight: 10,
		unit: "kg"
	},
	"exercise-inclined-bench-press": {
		weight: 20,
		unit: "kg"
	}
};
/** The same for database version 4 and backup format 3. What did not change stays the same object. */
function addConfirmedBars(data) {
	return Object.entries(CONFIRMED_BARS).reduce((before, [id, bar]) => addUsualBar(before, id, bar), data);
}
/** Gives an exercise its usual bar, unless it has one, and its past sets too. */
function addUsualBar(data, id, bar) {
	const exercise = data.exercises.find((candidate) => candidate.id === id);
	if (exercise && exercise.weightMode !== "perSide") return data;
	return {
		...data,
		exercises: data.exercises.map((other) => other === exercise && !other.bar ? {
			...other,
			bar
		} : other),
		sessions: data.sessions.map((session) => addBar(session, id, bar))
	};
}
/** Adds the bar to the sets of an exercise that have a weight but no bar. Returns the same session when there are none. */
function addBar(session, exerciseId, bar) {
	if (!session.entries.some((entry) => entry.exerciseId === exerciseId && entry.sets.some(lacksBar))) return session;
	return {
		...session,
		entries: session.entries.map((entry) => entry.exerciseId === exerciseId ? {
			...entry,
			sets: entry.sets.map((set) => lacksBar(set) ? {
				...set,
				bar
			} : set)
		} : entry)
	};
}
var lacksBar = (set) => !set.bar && set.parts.some((part) => part.weight !== void 0);

// src/db/seed.ts
/**
* Starter library with stable ids for backup compatibility.
*
* The ids are fixed, so existing backups can refer to these exercises and two
* devices do not each create their own copy. Do not change an existing id, nor the date:
* a copy that still has it was never changed, and gives way to any other version.
*/
var SEEDED_AT = "2026-12-11T00:00:00.000Z";
var stamps = {
	createdAt: SEEDED_AT,
	updatedAt: SEEDED_AT
};
var ABS = "type-abs";
var LEGS = "type-legs";
var UPPER = "type-upper-body";
var CALI = "type-calisthenics";
var seedSessionTypes = () => [
	{
		id: ABS,
		name: "Abs",
		color: "yellow",
		order: 0,
		archived: false,
		...stamps
	},
	{
		id: LEGS,
		name: "Legs",
		color: "blue",
		order: 1,
		archived: false,
		...stamps
	},
	{
		id: UPPER,
		name: "Upper body",
		color: "red",
		order: 2,
		archived: false,
		...stamps
	},
	{
		id: CALI,
		name: "Calisthenics",
		color: "green",
		order: 3,
		archived: false,
		...stamps
	}
];
var exercise = (name, usualFor, measures, options = {}) => ({
	id: `exercise-${normalize(name).replaceAll(" ", "-")}`,
	name,
	aliases: [],
	measures,
	unit: "kg",
	weightMode: "total",
	repsPerSide: false,
	step: 2.5,
	note: "",
	usualFor,
	archived: false,
	...stamps,
	...options
});
var WEIGHTED = ["reps", "weight"];
var EXERCISES = [
	exercise("Pull-up", [UPPER, CALI], [
		"reps",
		"assist",
		"band"
	], {
		unit: "lb",
		step: 15
	}),
	exercise("Dips", [UPPER, CALI], ["reps", "assist"], {
		unit: "lb",
		step: 15
	}),
	exercise("Inclined dumbbell press", [UPPER], WEIGHTED, {
		weightMode: "perArm",
		step: 2
	}),
	exercise("Machine curl", [UPPER], WEIGHTED, {
		unit: "lb",
		step: 15
	}),
	exercise("Rope triceps pushdown", [UPPER], WEIGHTED, {
		unit: "lb",
		step: 5
	}),
	exercise("Barbell bent over row", [UPPER], WEIGHTED, {
		weightMode: "perSide",
		bar: CONFIRMED_BARS["exercise-barbell-bent-over-row"]
	}),
	exercise("Lateral raise machine", [UPPER], WEIGHTED, {
		unit: "lb",
		step: 10
	}),
	exercise("Lat pulldown", [UPPER], WEIGHTED, {
		unit: "lb",
		step: 10
	}),
	exercise("Machine fly", [UPPER], WEIGHTED, {
		unit: "lb",
		step: 15
	}),
	exercise("Machine reverse fly", [UPPER], WEIGHTED, {
		unit: "lb",
		step: 15
	}),
	exercise("Dumbbell press", [UPPER], WEIGHTED, {
		weightMode: "perArm",
		step: 2
	}),
	exercise("Dumbbell curl", [UPPER], WEIGHTED, {
		weightMode: "perArm",
		step: 2
	}),
	exercise("Lateral raise", [UPPER], WEIGHTED, {
		weightMode: "perArm",
		step: 1
	}),
	exercise("Barbell curl", [UPPER], WEIGHTED, {
		weightMode: "perSide",
		bar: CONFIRMED_BARS["exercise-barbell-curl"]
	}),
	exercise("One-arm dumbbell row", [UPPER], WEIGHTED, {
		repsPerSide: true,
		step: 2
	}),
	exercise("Dumbbell shoulder press", [UPPER], WEIGHTED, {
		weightMode: "perArm",
		step: 2
	}),
	exercise("Dumbbell triceps kickback", [UPPER], WEIGHTED, { step: 2 }),
	exercise("Inclined bench press", [UPPER], WEIGHTED, {
		weightMode: "perSide",
		bar: CONFIRMED_BARS["exercise-inclined-bench-press"]
	}),
	exercise("Biceps curl", [UPPER], WEIGHTED),
	exercise("Negative pull-up", [], ["reps"]),
	exercise("Squat", [LEGS], WEIGHTED, {
		weightMode: "perSide",
		bar: SQUAT_BAR
	}),
	exercise("Leg extension", [LEGS], WEIGHTED, {
		unit: "lb",
		step: 15
	}),
	exercise("Leg curl", [LEGS], WEIGHTED, {
		unit: "lb",
		step: 15
	}),
	exercise("Bulgarian split squat", [LEGS], WEIGHTED, {
		weightMode: "perArm",
		repsPerSide: true,
		step: 2
	}),
	exercise("Glute trainer", [LEGS], WEIGHTED, { step: 5 }),
	exercise("Back extension", [LEGS], WEIGHTED, { step: 4 }),
	exercise("Leg press", [LEGS], WEIGHTED, { step: 5 }),
	exercise("Hip adduction", [LEGS], WEIGHTED, {
		unit: "lb",
		step: 15
	}),
	exercise("Hip abduction", [LEGS], WEIGHTED, {
		unit: "lb",
		step: 15
	}),
	exercise("Standing calf raise", [LEGS], WEIGHTED, { step: 5 }),
	exercise("Calf press", [LEGS], WEIGHTED, { step: 5 }),
	exercise("Walking lunges", [LEGS], WEIGHTED, {
		weightMode: "perArm",
		repsPerSide: true,
		step: 2
	}),
	exercise("Glute raise facing floor", [], WEIGHTED),
	exercise("Ball bridge", [], ["reps"]),
	exercise("Ball hip raise", [], ["reps"]),
	exercise("Skateboard plank", [], ["reps"]),
	exercise("Abdominal machine", [ABS], WEIGHTED, {
		unit: "lb",
		step: 10
	}),
	exercise("Russian twists", [ABS], WEIGHTED, {
		repsPerSide: true,
		step: 2
	}),
	exercise("Incline bench leg raises", [ABS], ["reps"]),
	exercise("Cable woodchopper", [ABS], WEIGHTED, {
		unit: "lb",
		repsPerSide: true,
		step: 5
	}),
	exercise("Plank", [ABS, CALI], ["time"]),
	exercise("Ab crunch machine", [ABS], WEIGHTED),
	exercise("Hanging leg raises", [ABS], ["reps"]),
	exercise("Decline sit-ups", [ABS], WEIGHTED, { step: 5 }),
	exercise("Cable crunch", [ABS], WEIGHTED, {
		unit: "lb",
		step: 5
	}),
	exercise("Ab wheel rollout", [ABS], ["reps"]),
	exercise("Side plank", [ABS, CALI], ["time"], { repsPerSide: true }),
	exercise("Australian rows", [CALI], ["reps"]),
	exercise("Chin-up", [CALI], [
		"reps",
		"assist",
		"band"
	], {
		unit: "lb",
		step: 15
	}),
	exercise("Push-ups", [CALI], ["reps"]),
	exercise("Pike push-ups", [CALI], ["reps"]),
	exercise("Dead hang", [CALI], ["time", "band"]),
	exercise("Bicycle crunch", [CALI], ["reps"], { repsPerSide: true }),
	exercise("Treadmill", [], ["distance", "time"]),
	exercise("Rowing machine", [], ["distance", "time"])
];
/** By table, as in the database. */
var SEED_IDS = {
	sessionTypes: new Set(seedSessionTypes().map((type) => type.id)),
	exercises: new Set(EXERCISES.map((fields) => fields.id))
};
/** A first-run record that the user never changed. */
var isUntouchedSeed = (table, record) => record.updatedAt === "2026-12-11T00:00:00.000Z" && SEED_IDS[table]?.has(record.id) === true;

// src/domain/id.ts
/** crypto.randomUUID is missing on plain http:// addresses, such as a phone on the local network. */
function newId() {
	if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
	const bytes = crypto.getRandomValues(/* @__PURE__ */ new Uint8Array(16));
	bytes[6] = bytes[6] & 15 | 64;
	bytes[8] = bytes[8] & 63 | 128;
	const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
	return [
		hex.slice(0, 8),
		hex.slice(8, 12),
		hex.slice(12, 16),
		hex.slice(16, 20),
		hex.slice(20)
	].join("-");
}

// src/sync/protocol.ts
/** The names of the app's tables, in the order records must arrive: routines, sessions and plans refer to the others. */
var KINDS = [
	"settings",
	"bodyWeights",
	"sessionTypes",
	"exercises",
	"routines",
	"sessions",
	"plans"
];
/** Key order does not matter, and a missing field equals an undefined one. */
function stable(value) {
	if (Array.isArray(value)) return value.map(stable);
	if (typeof value !== "object" || value === null) return value;
	const fields = Object.entries(value).filter(([, field]) => field !== void 0);
	return Object.fromEntries(fields.sort(([a], [b]) => a < b ? -1 : 1).map(([name, field]) => [name, stable(field)]));
}
var identical = (a, b) => JSON.stringify(stable(a)) === JSON.stringify(stable(b));
/** The same for the user: only the moment of the last change may differ. */
var sameContent = (a, b) => identical({
	...a,
	updatedAt: ""
}, {
	...b,
	updatedAt: ""
});

// server/store.ts
/** How many records go in one answer. */
var PAGE = 500;
var REPLACED_SHOWN = 200;
var later = (a, b) => Date.parse(a) > Date.parse(b);
/**
* The shared copy of the training data, in one SQLite file.
*
* Every change gets the next number of a single sequence. A device asks for what came after
* the last number it saw, so no clock decides what is sent. Clocks only settle conflicts.
*/
var SyncStore = class {
	db;
	page;
	id;
	constructor(db, page = PAGE) {
		this.db = db;
		this.page = page;
		this.id = this.db.prepare(`SELECT value FROM training_meta WHERE name = 'id'`).get().value;
	}
	/** One exchange is one transaction: stopped in the middle, it never happened. */
	sync({ device, server, since, changes }) {
		this.db.exec("BEGIN IMMEDIATE");
		try {
			const answer = this.exchange(device, server, since, changes);
			this.db.exec("COMMIT");
			return answer;
		} catch (error) {
			this.db.exec("ROLLBACK");
			throw error;
		}
	}
	/** Only session dates and an active flag are needed outside the tracker. */
	summary() {
		const rows = this.db.prepare(`
      SELECT json_extract(record, '$.startedAt') AS startedAt, json_extract(record, '$.endedAt') AS endedAt
      FROM training_records WHERE kind = 'sessions' AND deleted = 0
    `).all();
		return {
			completed: rows.filter((row) => row.endedAt !== null).map((row) => row.startedAt),
			active: rows.some((row) => row.endedAt === null)
		};
	}
	/** The versions that lost, newest first. */
	replaced() {
		return this.db.prepare("SELECT * FROM training_replaced ORDER BY number DESC LIMIT ?").all(REPLACED_SHOWN).map((row) => ({
			...row,
			record: JSON.parse(row.record)
		}));
	}
	exchange(device, server, since, changes) {
		if (server !== null && server !== this.id || since > this.lastVersion()) return {
			server: this.id,
			reset: true,
			results: [],
			rows: [],
			next: 0,
			more: false
		};
		const results = changes.map((change) => this.apply(change, device));
		const found = this.db.prepare("SELECT * FROM training_records WHERE version > ? ORDER BY version LIMIT ?").all(since, this.page + 1);
		const rows = found.slice(0, this.page).map((row) => ({
			kind: row.kind,
			id: row.id,
			version: row.version,
			record: row.deleted || !row.record ? null : JSON.parse(row.record)
		}));
		return {
			server: this.id,
			results,
			rows,
			next: rows.at(-1)?.version ?? since,
			more: found.length > this.page
		};
	}
	apply(change, device) {
		return change.record ? this.save(change, change.record, device) : this.delete(change, device);
	}
	save(change, received, device) {
		const { kind, mode, changedAt } = change;
		const id = this.mergedId(kind, change.id) ?? this.mergeByName(kind, received) ?? change.id;
		const stored = this.read(kind, id);
		let record = this.withCurrentIds(kind, received);
		if (id !== change.id) record = {
			...record,
			id,
			createdAt: stored?.record?.createdAt ?? record.createdAt
		};
		const answer = (accepted, version, current) => ({
			kind,
			id: change.id,
			version,
			accepted,
			...!identical(current, received) && { record: current },
			...id !== change.id && { mergedInto: id }
		});
		if (stored && !stored.deleted && identical(stored.record, record)) return answer(true, stored.version, record);
		if (stored && isConflict(change, stored, device, id)) {
			if (!(mode === "add" ? stored.deleted : later(changedAt, stored.changedAt))) {
				const current = stored.deleted ? null : stored.record;
				if (mode !== "add") this.keepReplaced(kind, record, changedAt, current);
				return answer(false, stored.version, current);
			}
			if (!stored.deleted) this.keepReplaced(kind, stored.record, stored.changedAt, record);
		} else if (stored && !stored.deleted && mode === "replace") this.keepReplaced(kind, stored.record, stored.changedAt, record);
		this.bringBackWhatItUses(kind, record);
		return answer(true, this.write(kind, id, {
			record,
			deleted: false,
			changedAt,
			device: id === change.id ? device : ""
		}), record);
	}
	delete(change, device) {
		const { kind, id, changedAt, mode } = change;
		const stored = this.read(kind, id);
		if (!stored || stored.deleted) return {
			kind,
			id,
			version: stored?.version ?? 0,
			accepted: true
		};
		const conflict = isConflict(change, stored, device, id);
		if (conflict && !later(changedAt, stored.changedAt) || this.isUsed(kind, id)) return {
			kind,
			id,
			version: stored.version,
			accepted: false,
			record: stored.record
		};
		if (conflict || mode === "replace") this.keepReplaced(kind, stored.record, stored.changedAt, null);
		return {
			kind,
			id,
			version: this.write(kind, id, {
				...stored,
				deleted: true,
				changedAt,
				device
			}),
			accepted: true
		};
	}
	keepReplaced(kind, record, changedAt, winner) {
		if (!record || isUntouchedSeed(kind, record) || winner && sameContent(record, winner)) return;
		this.db.prepare("INSERT INTO training_replaced (kind, record, changedAt, replacedAt) VALUES (?, ?, ?, ?)").run(kind, JSON.stringify(record), changedAt, (/* @__PURE__ */ new Date()).toISOString());
	}
	/** One movement keeps one history, even when it was created on two devices. Sessions, routines and plans are never merged. */
	mergeByName(kind, received) {
		if (kind !== "exercises" && kind !== "sessionTypes" || this.read(kind, received.id)) return void 0;
		const twin = this.findByName(kind, received);
		if (twin) this.db.prepare("INSERT INTO training_merged VALUES (?, ?, ?)").run(kind, received.id, twin.id);
		return twin?.id;
	}
	findByName(kind, received) {
		const known = this.db.prepare("SELECT record FROM training_records WHERE kind = ? AND deleted = 0").all(kind).map((row) => JSON.parse(row.record));
		if (kind === "exercises") return findNameConflict(known, [received.name, ...received.aliases]);
		return known.find((type) => normalize(type.name) === normalize(received.name));
	}
	mergedId(kind, id) {
		return this.db.prepare("SELECT into_id FROM training_merged WHERE kind = ? AND id = ?").get(kind, id)?.into_id;
	}
	/** The record with every reference to a merged exercise or session type brought up to date. */
	withCurrentIds(kind, record) {
		const current = (of, id) => this.mergedId(of, id) ?? id;
		if (kind === "exercises") {
			const exercise = record;
			return {
				...exercise,
				usualFor: [...new Set(exercise.usualFor.map((id) => current("sessionTypes", id)))]
			};
		}
		if (kind === "sessions") {
			const session = record;
			return {
				...session,
				typeId: current("sessionTypes", session.typeId),
				entries: session.entries.map((entry) => ({
					...entry,
					exerciseId: current("exercises", entry.exerciseId)
				}))
			};
		}
		if (kind === "routines" || kind === "plans") {
			const list = record;
			return {
				...list,
				typeId: current("sessionTypes", list.typeId),
				items: list.items.map((item) => ({
					...item,
					exerciseId: current("exercises", item.exerciseId)
				}))
			};
		}
		return record;
	}
	isUsed(kind, id) {
		if (kind !== "exercises" && kind !== "sessionTypes") return false;
		return Boolean(this.db.prepare(`SELECT 1 FROM training_records WHERE kind IN ('sessions', 'routines', 'plans') AND deleted = 0 AND instr(record, ?) > 0 LIMIT 1`).get(JSON.stringify(id)));
	}
	bringBackWhatItUses(kind, record) {
		if (kind !== "sessions" && kind !== "routines" && kind !== "plans") return;
		const { typeId } = record;
		const list = kind === "sessions" ? record.entries : record.items;
		const used = [["sessionTypes", typeId], ...list.map(({ exerciseId }) => ["exercises", exerciseId])];
		for (const [of, id] of used) {
			const stored = this.read(of, id);
			if (stored?.deleted && stored.record) this.write(of, id, {
				...stored,
				deleted: false,
				device: ""
			});
		}
	}
	lastVersion() {
		return this.db.prepare("SELECT coalesce(max(version), 0) AS last FROM training_records").get().last;
	}
	read(kind, id) {
		const row = this.db.prepare("SELECT * FROM training_records WHERE kind = ? AND id = ?").get(kind, id);
		return row && {
			...row,
			deleted: Boolean(row.deleted),
			record: row.record ? JSON.parse(row.record) : null
		};
	}
	write(kind, id, stored) {
		const version = this.lastVersion() + 1;
		this.db.prepare(`INSERT OR REPLACE INTO training_records (kind, id, version, changedAt, deleted, device, record) VALUES (?, ?, ?, ?, ?, ?, ?)`).run(kind, id, version, stored.changedAt, stored.deleted ? 1 : 0, stored.device, stored.record && JSON.stringify(stored.record));
		return version;
	}
};
/**
* The device had not seen the stored version. Its own last change is not a conflict: the
* answer to it may have been lost.
*/
var isConflict = (change, stored, device, id) => change.base !== stored.version && !(stored.device === device && id === change.id);
function createSchema(db) {
	db.exec(`
      CREATE TABLE IF NOT EXISTS training_meta (name TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS training_records (
        kind TEXT NOT NULL, id TEXT NOT NULL, version INTEGER NOT NULL UNIQUE, changedAt TEXT NOT NULL,
        deleted INTEGER NOT NULL, device TEXT NOT NULL, record TEXT,
        PRIMARY KEY (kind, id)
      );
      CREATE TABLE IF NOT EXISTS training_merged (
        kind TEXT NOT NULL, id TEXT NOT NULL, into_id TEXT NOT NULL, PRIMARY KEY (kind, id)
      );
      CREATE TABLE IF NOT EXISTS training_replaced (
        number INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, record TEXT NOT NULL,
        changedAt TEXT NOT NULL, replacedAt TEXT NOT NULL
      );
    `);
	db.prepare(`INSERT OR IGNORE INTO training_meta VALUES ('format', '1'), ('id', ?)`).run(newId());
}

// src/i18n/en.ts
/** "2 more reps", "1 fewer pause". */
var counted = (amount, one) => `${Math.abs(amount)} ${amount > 0 ? "more" : "fewer"} ${one}${Math.abs(amount) === 1 ? "" : "s"}`;
var plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
var gap = (days) => days < 14 ? plural(days, "day") : days < 60 ? `${Math.floor(days / 7)} weeks` : `${Math.max(2, Math.floor(days / 30.4))} months`;
var LOCALE = "en-GB";
var en = {
	/** Used for dates and sorting. */
	locale: LOCALE,
	appName: "Training",
	common: {
		cancel: "Cancel",
		save: "Save",
		close: "Close",
		undo: "Undo",
		add: "Add",
		back: "Back",
		edit: "Edit",
		loading: "Loading…",
		noType: "No type"
	},
	errors: {
		saveFailed: "That change could not be saved. Reload the page and try again.",
		storageFailed: "The browser did not open the app’s storage. Private windows can block it. Close other tabs of this app, then reload.",
		crashTitle: "This screen stopped working",
		crashText: "Your logged sets are still stored in this browser. Reloading usually fixes it.",
		reload: "Reload",
		unknownExercise: "Unknown exercise",
		unknownType: "Unknown type",
		sessionActive: "Another session is already in progress. End it first.",
		notFound: "This page does not exist."
	},
	nav: {
		label: "Main",
		today: "Today",
		history: "History",
		progress: "Progress",
		exercises: "Exercises",
		settings: "Settings",
		active: "In progress"
	},
	today: {
		start: "Start a session",
		chooseType: "Session type",
		place: "Place",
		placeHint: "Where you train",
		startButton: "Start session",
		startType: (type) => `Start ${type}`,
		typeOptional: "The type is optional. You can set it later, from the title of the session.",
		never: "Not done yet",
		activeTitle: "Session in progress",
		startedAt: (time) => `Started ${time}`,
		resume: "Resume session",
		recent: "Recent sessions",
		severalActive: "Two devices each started a session. Both are kept: end them, or delete the one you do not need.",
		noTypes: "Every session type is archived. Start without one, or restore one in Settings.",
		routines: "Start with a routine"
	},
	plan: {
		add: "Plan a session",
		newTitle: "Plan a session",
		editTitle: "Edit planned session",
		today: "Planned for today",
		planned: "Planned",
		missed: "Not done",
		day: "Date",
		type: "Session type",
		typeMissing: "Choose a session type.",
		dayMissing: "Enter a complete date.",
		dayPast: "Choose today or a later day.",
		exercises: "Exercises (optional)",
		empty: "None yet. You can also decide during the session.",
		fromRoutine: "Add from a routine",
		inPlan: "In this plan",
		note: "Note (optional)",
		start: "Start planned session",
		edit: "Edit plan",
		delete: "Delete plan",
		saved: (type, day) => `${type} planned for ${day}`,
		deleted: "Plan deleted",
		cell: (type, missed) => `${type}, ${missed ? "not done" : "planned"}`,
		nothing: "Nothing planned on this date.",
		goToToday: "Today"
	},
	session: {
		end: "End",
		details: "Session details",
		elapsed: "Elapsed time",
		started: (time) => `from ${time}`,
		addExercise: "Add exercise",
		usualFor: (type) => `Usual for ${type}`,
		usualWithoutType: "Usual without a type",
		emptyTitle: "Add your first exercise",
		emptyText: "Pick one below, or add any other. You can change the order later.",
		emptyPast: "No exercises in this session.",
		selectExercise: "Choose an exercise to see its sets.",
		reorder: "Reorder",
		reorderDone: "Done",
		moveUp: (name) => `Move ${name} up`,
		moveDown: (name) => `Move ${name} down`,
		noSets: "No sets yet",
		notFound: "This session no longer exists.",
		ended: "Session saved",
		deleted: "Session deleted",
		discarded: "Session discarded",
		delete: "Delete session",
		reopen: "Continue this session",
		reopened: "Session continued",
		summary: (exercises, sets) => `${plural(exercises, "exercise")}, ${plural(sets, "set")}`,
		durationUnknown: "Duration not recorded",
		inProgress: "In progress",
		saveAsRoutine: "Save as a routine"
	},
	past: {
		add: "Add a past session",
		title: "Add a past session",
		day: "Date",
		start: "Start time (optional)",
		duration: "Duration (optional)",
		hint: "Leave the time and duration empty if you do not remember them. You add the exercises and sets next.",
		confirm: "Add session",
		errors: {
			incomplete: "Enter a complete date.",
			needsStart: "Enter the start time too, or leave the duration empty.",
			future: "A past session must have ended already. Check the date, time and duration."
		}
	},
	rest: {
		title: "Rest timer",
		running: "Rest",
		over: "Rest over",
		left: (clock) => `Rest ${clock}`,
		shorter: (seconds) => `−${seconds} s`,
		shorterLabel: (seconds) => `${seconds} seconds less rest`,
		longer: (seconds) => `+${seconds} s`,
		longerLabel: (seconds) => `${seconds} seconds more rest`,
		skip: "Skip",
		close: "Close the rest timer",
		usual: "Usual rest",
		start: "Start rest",
		startsWith: "What starts the rest",
		starts: {
			auto: "Automatic",
			manual: "Button",
			both: "Both"
		},
		startsText: {
			auto: "Starts each time you log a set, and after each round of a superset.",
			manual: "Starts only when you press Start rest at the top of the session, whether or not you have logged a set.",
			both: "Starts when you log a set or press Start rest, whichever comes first. A set logged during a rest you started yourself does not start it again."
		},
		settingsText: "The phone vibrates at the end if the app is on screen, so the screen stays on until then.",
		settingsHint: "0 turns it off. An exercise can have its own rest: choose Edit on its page.",
		off: "No rest timer, except for exercises with their own rest.",
		ofExercise: "Rest after a set",
		modes: {
			usual: (time) => `Usual, ${time}`,
			own: "Its own",
			none: "No timer"
		},
		usualOff: "none",
		describe: (time) => `rest ${time}`
	},
	routines: {
		title: "Routines",
		text: "A routine is a list of exercises to start a session from. The sets are filled in from last time, as usual.",
		add: "Add a routine",
		newTitle: "New routine",
		editTitle: "Edit routine",
		name: "Name",
		nameTaken: "Another routine has this name.",
		type: "Session type",
		exercises: "Exercises",
		empty: "No exercises yet.",
		missing: "Add at least one exercise.",
		removeExercise: (name) => `Remove ${name}`,
		inRoutine: "In this routine",
		archived: "Archived exercises are skipped when you start a session.",
		saved: (name) => `Routine “${name}” saved`,
		deleted: (name) => `Routine “${name}” deleted`,
		delete: "Delete routine"
	},
	entry: {
		done: "Done",
		nextSet: (number) => `Next set ${number}`,
		emptySet: "Select Edit to enter set details.",
		lastTime: (date) => `Last time, ${date}`,
		best: (date) => `Best, ${date}`,
		bestBadge: "Best",
		afterBreak: (gap) => `${gap} since last time. Doing less after a break is normal.`,
		bestSet: "Best set comparison",
		withLastTime: "Last time",
		withBest: (date) => `Your best (${date})`,
		withBoth: "Last time, also your best",
		firstTime: "First time logging this exercise.",
		today: "This session",
		set: (number) => `Set ${number}`,
		editSet: (number) => `Edit set ${number}`,
		logSet: (number) => `Log set ${number}`,
		addSet: "Add a set",
		saveSet: "Save set",
		deleteSet: "Delete set",
		setDeleted: (number) => `Set ${number} deleted`,
		setLogged: (name, number) => `${name}: set ${number} logged`,
		note: "Note for this session",
		editExercise: "Edit exercise",
		superset: "Superset",
		remove: "Remove",
		removed: (name) => `${name} removed`,
		collapse: "Close exercise"
	},
	set: {
		perSide: "per side",
		drop: (number) => `Drop ${number}`,
		addDrop: "Drop",
		removeDrop: (number) => `Remove drop ${number}`,
		failed: "Failed",
		addNote: "Note",
		bar: "Bar",
		barWeight: (weight) => `Bar: ${weight}`,
		perSideTotal: (total, unit) => `per side, total\u00a0${total}\u00a0${unit}`,
		noteHint: "Grip, form, how it felt",
		pauses: "Pauses",
		some: "Some",
		many: "Many",
		atRep: "After rep…",
		atTime: "At time…",
		asLastTime: (positions) => `As last time: ${positions}`,
		every: (interval) => `Every ${interval}`,
		clearPositions: "Clear",
		totalReps: (total) => `Counted over all ${total} reps, both sides together.`,
		needReps: "Enter the reps first.",
		needTime: "Enter the time first.",
		removePause: (position) => `Remove the pause at ${position}`,
		pauseTooLate: "That is after the end of the set.",
		decrease: (field) => `Decrease ${field}`,
		increase: (field) => `Increase ${field}`,
		minutes: "min",
		seconds: "s",
		minutesOf: (field) => `${field}: minutes`,
		secondsOf: (field) => `${field}: seconds`,
		unit: (current, other) => `Unit: ${current}. Change to ${other}`,
		otherBand: "Other band",
		missing: {
			reps: "Enter the reps to log this set.",
			time: "Enter the time to log this set.",
			distance: "Enter the distance or the time to log this set."
		},
		missingDrop: (number) => `Enter the reps for drop ${number}, or remove it.`
	},
	superset: {
		title: (name) => `Superset with ${name}`,
		text: "Logging a set moves to the next linked exercise.",
		addOther: "Add another exercise to this superset",
		empty: "There is no other exercise in this session yet.",
		break: "Break superset"
	},
	picker: {
		title: "Add exercise",
		search: "Search or type a new name",
		usual: (type) => `Usual for ${type}`,
		all: "All exercises",
		results: "Results",
		archived: "Archived",
		create: (name) => `Create “${name}”`,
		createNew: "Create a new exercise",
		inSession: "In this session",
		noResult: "No exercise has this name."
	},
	end: {
		title: "End session",
		confirm: "End session",
		keepGoing: "Keep going",
		start: "Start",
		end: "End",
		duration: "Duration",
		exercises: "Exercises",
		sets: "Sets",
		forgotten: "Your last set was more than 90 minutes ago, so the end time is set to that moment.",
		invalid: "The end must be after the start.",
		incomplete: "Enter a complete date and time.",
		unknown: "Only the date of this session is known. Enter both times if you remember them.",
		emptyTitle: "Nothing was logged",
		emptyText: "This session has no sets, so it will not be kept.",
		discard: "Discard session",
		note: "Session note"
	},
	details: {
		title: "Session details",
		type: "Type",
		note: "Session note"
	},
	history: {
		title: "History",
		all: "All",
		filter: "Show",
		emptyTitle: "No sessions yet",
		emptyText: "Sessions appear here once you have started one, or added a past one.",
		emptyFilter: "No sessions of this type.",
		count: (count) => plural(count, "session")
	},
	progress: {
		title: "Progress",
		same: "The same",
		sameAsLastTime: "Same as last time",
		notComparable: "Not comparable: another band or kind of help",
		thanLastTime: (facts) => `${facts} than last time`,
		marks: {
			best: "New best",
			bestAtLoad: "Best at this weight",
			bestWithHelp: "Best with this assistance"
		},
		facts: {
			weight: (amount, unit, mode, rounded) => `${rounded ? "about " : ""}${Math.abs(amount)} ${unit} ${amount > 0 ? "more" : "less"}${mode === "perArm" ? " per arm" : mode === "perSide" ? " per side" : ""}`,
			assist: (amount, unit, rounded) => `${rounded ? "about " : ""}${Math.abs(amount)} ${unit} ${amount > 0 ? "more" : "less"} assistance`,
			band: (without) => without ? "without a band" : "with a band",
			reps: (amount, perSide) => `${counted(amount, "rep")}${perSide ? " per side" : ""}`,
			time: (amount, text) => `${text} ${amount > 0 ? "longer" : "shorter"}`,
			distance: (amount) => `${Math.abs(amount) / 1e3} km ${amount > 0 ? "farther" : "less"}`,
			pace: (amount, text) => `${text} ${amount > 0 ? "slower" : "faster"}`,
			pauses: (amount) => counted(amount, "pause"),
			pausesUnknown: (fewer) => fewer ? "fewer pauses" : "more pauses",
			firstPause: (amount, text) => `first pause ${text} ${amount > 0 ? "later" : "earlier"}`,
			drops: (amount) => `${counted(amount, "rep")} in drops`
		},
		noData: "Log this exercise to see its progress here.",
		bests: "Personal bests",
		overall: {
			weight: "Heaviest",
			assist: "Least assistance",
			reps: "Most reps",
			distance: "Longest distance",
			time: "Longest time"
		},
		byLoad: "Best at each weight",
		byHelp: "Best with each assistance",
		beaten: "A lighter weight is left out when you did at least as much with a heavier one.",
		beatenHelp: "Sets with more help are left out when you did at least as much with less.",
		showAll: (count) => `Show ${count} more`,
		showFewer: "Show fewer",
		chart: "Best set of each session",
		chartShows: "Chart shows",
		wholeSession: "Whole session",
		allWork: {
			sets: "Number of sets",
			reps: "All reps",
			moved: "Volume"
		},
		strengthHint: "Highest estimated one-rep max per session using Epley’s formula (weight × (1 + reps ÷ 30)). Compare sets at similar effort. Estimates are less reliable above 10 reps.",
		strengthBody: "Includes body weight and added weight, minus assistance.",
		metrics: {
			strength: "Estimated Strength (e1RM)",
			weight: "Weight",
			assist: "Assistance",
			reps: "Reps",
			distance: "Distance",
			time: "Time"
		},
		weightAndReps: "Weight and reps",
		repsAtWeight: "Reps at one weight",
		weightAxis: (unit, mode, withBar) => `${unit}${mode === "perArm" ? " per arm" : mode === "perSide" ? withBar ? ", both sides and the bar" : " per side, without the bar" : ""}`,
		assistAxis: (unit) => `${unit} of assistance. Higher on the chart is less help`,
		axis: {
			reps: "reps",
			distance: "km",
			time: "minutes:seconds"
		},
		load: "Sets with",
		loadOption: (load, sessions) => `${load} (${sessions}×)`,
		noWeight: "No weight",
		noHelp: "No assistance",
		noBand: "No band",
		range: "Period",
		ranges: {
			week: "7 days",
			month: "1 month",
			quarter: "3 months",
			half: "6 months",
			year: "1 year",
			all: "All"
		},
		showAllTime: "Show all",
		onePoint: "One session so far. The line starts with the second.",
		nonePeriod: (period) => `Nothing in the last ${period}.`,
		left: (count) => `${plural(count, "session")} without this value ${count === 1 ? "is" : "are"} not shown.`,
		leftBand: (count) => `${plural(count, "session")} with a band ${count === 1 ? "is" : "are"} not shown.`,
		filled: "no pauses",
		hollow: "with pauses",
		thisSession: "This session",
		openSession: "Open session",
		chartHelp: "Use the left and right arrow keys to move between sessions.",
		chartHelpDays: "Use the left and right arrow keys to move between days.",
		work: {
			sets: "Sets",
			reps: "Reps",
			duration: "Duration"
		},
		workAxis: {
			sets: "sets",
			reps: "reps in all sets",
			duration: "minutes"
		},
		repsBothSides: "reps in all sets, both sides",
		setCount: (count) => plural(count, "set"),
		repCount: (count) => plural(count, "rep"),
		moved: (amount, unit) => `${amount.toLocaleString(LOCALE)} ${unit} moved`,
		movedAxis: (unit, mode, body) => `${unit}: reps × ${body ? "body weight, plus added weight, minus assistance" : mode === "perArm" ? "both dumbbells" : mode === "perSide" ? "both sides and the bar" : "weight"}`,
		movedText: "Volume adds up weight × reps across all sets. It can drop as you get stronger if you do fewer reps or sets.",
		leftSets: {
			reps: (count) => `${plural(count, "set")} without recorded reps ${count === 1 ? "is" : "are"} not counted.`,
			moved: (count) => `${plural(count, "set")} without reps or a weight ${count === 1 ? "is" : "are"} not counted.`,
			body: (count) => `${plural(count, "set")} with a band, or without recorded reps, ${count === 1 ? "is" : "are"} not counted.`
		},
		withoutBar: (count) => `${plural(count, "set")} without a recorded bar: only the plates are counted.`,
		beforeBodyWeight: (count) => `${plural(count, "session")} from before your first recorded body weight ${count === 1 ? "is" : "are"} not shown.`,
		exercises: "Exercises",
		trendsText: "The best set of your first sessions in this period, then of your last ones.",
		onceInPeriod: "Once in this period",
		fromTo: (first, last) => `${first} → ${last}`,
		verdicts: (better, same, lower) => `${plural(better, "exercise")} better, ${same} the same, ${lower} lower`,
		noSets: "No sets in this period.",
		perSession: "Per session",
		typeNotFound: "This session type no longer exists.",
		typeEmpty: (type) => `No finished ${type} session yet. Its progress appears here after the first one.`,
		overview: "Overview",
		newBests: "New bests",
		newBestCount: (count) => plural(count, "new best"),
		exercisesBetter: "Exercises better",
		exercisesSame: "The same",
		exercisesLower: "Lower",
		latestBests: "Latest bests",
		training: "Training",
		perPeriod: "Grouped by",
		kinds: {
			day: "Day",
			week: "Week",
			month: "Month",
			year: "Year"
		},
		from: (date) => `from ${date}`,
		share: "Share by type",
		measure: "Show",
		count: "Sessions",
		duration: "Hours",
		total: "Total",
		sessions: (count) => plural(count, "session"),
		average: (duration) => `${duration} on average`,
		noDuration: "No recorded time",
		untimed: (count) => `${plural(count, "session")} of this period ${count === 1 ? "has" : "have"} no recorded time, such as those added from your old notes or without times. ${count === 1 ? "It is" : "They are"} not counted here.`,
		cell: (type, period, value) => `${type}, ${period}: ${value}`,
		weekOf: (date) => `Week of ${date}`,
		noTraining: "Your training appears here once you have finished a session.",
		neglected: "Not done recently",
		neglectedText: "Exercises you did in at least 3 sessions, but not in the last 4 weeks. Archive one to take it off this list.",
		noneNeglected: "You did all your regular exercises in the last 4 weeks.",
		perExercise: "Charts and personal bests are on the page of each exercise.",
		seeExercises: "Choose an exercise"
	},
	bodyWeight: {
		title: "Body weight",
		none: "Add it to count your own weight in pull-ups and dips. It never changes your comparisons or bests.",
		add: "Add body weight",
		edit: "Edit body weight",
		change: (weight, day) => `Edit ${weight}, ${day}`,
		unit: "Unit",
		day: "Date",
		missing: "Enter a weight above 0.",
		wrongDay: "Enter a date, today at the latest.",
		show: (count) => count === 1 ? "Show the entry" : `Show all ${count} entries`,
		hide: "Hide entries",
		delete: "Delete this entry",
		deleted: "Body weight deleted",
		ofExercise: "You lift your own body weight",
		ofExerciseHint: "Includes it in volume and estimated strength. Leave it off when you lift only part of your body, as in push-ups."
	},
	exercises: {
		title: "Exercises",
		search: "Search exercises",
		create: "New exercise",
		active: "Active",
		showArchived: (count) => `Archived (${count})`,
		noResult: "No exercise matches this search.",
		noArchived: "No archived exercises.",
		select: "Choose an exercise to see its past sets.",
		notFound: "This exercise no longer exists.",
		never: "Never done",
		aliases: "Also called",
		permanentNote: "Permanent note",
		permanentNoteHint: "Machine settings, grip, anything true every time",
		pastSets: "Past sets",
		noPastSets: "Sets you log for this exercise appear here.",
		archive: "Archive",
		unarchive: "Restore",
		delete: "Delete",
		archivedToast: (name) => `${name} archived`,
		unarchivedToast: (name) => `${name} restored`,
		deletedToast: (name) => `${name} deleted`,
		archivedBadge: "Archived"
	},
	exerciseForm: {
		createTitle: "New exercise",
		editTitle: "Edit exercise",
		create: "Create",
		createAndAdd: "Create and add",
		name: "Name",
		nameMissing: "Enter a name.",
		nameTaken: (name) => `“${name}” already uses this name.`,
		nameTakenArchived: (name) => `“${name}” already uses this name. It is in the archive, where you can restore it.`,
		aliases: "Other names",
		aliasesHint: "Separate with commas. Search finds them too.",
		measures: "What a set records",
		measuresMissing: "Choose at least one of reps, time or distance.",
		unit: "Usual unit",
		weightMode: "Weight is counted",
		repsPerSide: "Each side is done separately",
		repsPerSideHint: "Reps or time are entered for one side.",
		step: "Step of the + and − buttons",
		bar: "Bar weight",
		barHint: "New sets start with it. Leave it empty if there is no bar. Past sets keep the bar they have.",
		barForPast: (sets) => `Also add it to ${plural(sets, "past set")} without a bar`,
		barAdded: (sets) => `Bar added to ${plural(sets, "past set")}`,
		stepInvalid: "Enter a step above 0.",
		usualFor: "Usual in",
		usualForHint: "Suggested first in these sessions.",
		meaningChanged: (sets) => `This also changes how ${plural(sets, "past set")} of this exercise ${sets === 1 ? "is" : "are"} read. The numbers stay as entered.`
	},
	importing: {
		title: "Old sessions",
		text: "Add sessions from a file, such as your converted training notes. What is already in the app stays.",
		button: "Add sessions from a file",
		question: (count) => `Add ${plural(count, "session")}?`,
		keeps: "They are added to your history. Nothing already in the app is changed or removed.",
		toAdd: "To add",
		range: (first, last) => `${first} to ${last}`,
		alreadyThere: "Already in the app",
		newExercises: "New exercises",
		reviewHint: "The notes were unclear here. You can check them later, in History.",
		different: (names) => `The app counts weight or sides differently from the file for: ${names}. The numbers are added as they are in the file.`,
		confirm: (count) => `Add ${plural(count, "session")}`,
		done: (count) => `${plural(count, "session")} added`,
		nothingTitle: "Nothing to add",
		nothingNew: "Every session of this file is already in the app.",
		empty: "This file contains no finished session.",
		twin: "The app already has a session of this type on this day. Delete one of them if they are the same."
	},
	review: {
		title: "To review",
		filter: (count) => `To review (${count})`,
		text: "The old notes were unclear in these sessions. Compare each one with the original text, correct it if needed, then mark it as checked.",
		markChecked: "Mark as checked",
		checked: "Marked as checked",
		allDone: "Nothing left to review.",
		original: "Original notes",
		exercise: "Exercise",
		view: "Show"
	},
	settings: {
		title: "Settings",
		types: "Session types",
		addType: "Add a type",
		typeName: "Name",
		typeColor: "Color",
		customColor: "Custom color",
		hexColor: "Hex color",
		invalidColor: "Enter six hexadecimal digits, for example #0088FF.",
		newType: "New session type",
		editType: "Edit session type",
		typeNameTaken: "Another session type has this name.",
		archive: "Archive",
		restore: "Restore",
		delete: "Delete",
		typeDeleted: (name) => `${name} deleted`,
		typeArchived: (name) => `${name} archived`,
		archivedBadge: "Archived",
		appearance: "Appearance",
		theme: {
			system: "Same as device",
			light: "Light",
			dark: "Dark"
		},
		backup: "Backup",
		backupText: "Save a separate Training backup or restore one from Sports Tracker. Body readings are backed up with your daily entries.",
		contents: (sessions, exercises, routines = 0, bodyWeights = 0, plans = 0) => [
			plural(sessions, "session"),
			plural(exercises, "exercise"),
			routines && plural(routines, "routine"),
			bodyWeights && plural(bodyWeights, "body weight"),
			plans && plural(plans, "planned session")
		].filter(Boolean).join(", "),
		keepsRoutines: "This file is from before routines and the rest timer existed, so the ones in the app stay.",
		keepsBodyWeights: "This file is from before the app recorded body weight, so the values in the app stay.",
		keepsPlans: "This file is from before sessions could be planned, so the plans in the app stay.",
		export: "Save a backup file",
		exported: "Backup file saved",
		lastExport: (when) => `Last backup file: ${when}`,
		neverExported: "No backup file saved from this browser yet.",
		import: "Restore from a file",
		restoreTitle: "Replace everything with this backup?",
		restoreText: "This removes what is in the app now and puts the content of the file in its place, here and on every device that syncs. The versions it replaces stay available under Sync.",
		inFile: "In the file",
		inApp: "In the app now",
		savedOn: (when) => `Saved ${when}`,
		restoreConfirm: "Replace with backup",
		restored: "Backup restored",
		backupErrors: {
			notJson: "Choose a Training or Sports Tracker backup.",
			wrongApp: "This file is not a Sports Tracker backup.",
			newer: "This backup comes from a newer version of the app. Update the app first.",
			damaged: (where) => `This backup is damaged (${where}). Nothing was changed.`
		}
	},
	sync: {
		title: "Sync",
		text: "Training uses your Lifestyle Assistant connection. Changes made offline will sync when you reconnect.",
		status: {
			waiting: "Looking for the sync server…",
			syncing: "Syncing…",
			synced: "Up to date",
			unreachable: "The sync server does not answer. Your changes are kept on this device and sent when it is back.",
			outdated: "This version of the app is too old to sync. Your changes are kept on this device. Update the app to send them.",
			ahead: "The sync server is older than this app. Your changes are kept on this device. Update the server to resume sync.",
			failed: "Sync did not work. Your changes are kept on this device, and it will be tried again."
		},
		toSend: (count) => `${plural(count, "change")} to send`,
		nothingToSend: "Nothing waiting to be sent",
		last: (when) => `Last sync: ${when}`,
		never: "Not synced yet",
		now: "Sync now",
		refused: "The sync server refused a change.",
		replaced: "Replaced versions",
		replacedText: "When the same item was changed on two devices, the latest change was kept. Restoring a backup also replaces versions. They are listed here, in case you want one back.",
		noReplaced: "None.",
		replacedUnavailable: "The list is on the sync server, which does not answer.",
		changedAt: (when) => `Version of ${when}`,
		nowDeleted: "No longer in the app",
		showSets: "Show its sets",
		bringBack: "Bring back",
		bringBackLabel: (name) => `Bring back ${name}`,
		broughtBack: "Version brought back",
		more: (count) => `Show ${count} more`,
		kinds: {
			sessionTypes: "Session type",
			exercises: "Exercise",
			sessions: "Session",
			routines: "Routine",
			settings: "Setting",
			bodyWeights: "Body weight",
			plans: "Planned session"
		}
	},
	update: {
		ready: "A new version of the app is ready.",
		now: "Update"
	},
	colors: {
		yellow: "Yellow",
		burgundy: "Burgundy",
		blue: "Blue",
		crimson: "Crimson",
		red: "Red",
		coral: "Coral",
		green: "Green",
		gold: "Gold",
		orange: "Orange",
		violet: "Violet",
		teal: "Teal",
		gray: "Gray"
	},
	measures: {
		reps: "Reps",
		weight: "Weight",
		assist: "Assistance",
		band: "Band",
		time: "Time",
		distance: "Distance"
	},
	weightModes: {
		total: "In total",
		perArm: "Per arm",
		perSide: "Per side"
	},
	weightModeHint: {
		total: "",
		perArm: "per arm",
		perSide: "per side, without the bar"
	},
	units: {
		kg: "kg",
		lb: "lb"
	},
	km: "km",
	/** The pieces of a written set, such as "8 reps × 32 kg per arm, pauses after 4, 7". */
	format: {
		number: (value) => String(value),
		reps: (count) => `${count} ${count === 1 ? "rep" : "reps"}`,
		perSide: (amount) => `${amount} per side`,
		weight: (value, unit, mode) => `${value} ${unit}${mode === "perArm" ? " per arm" : mode === "perSide" ? " per side" : ""}`,
		bar: (value, unit) => `${value} ${unit} bar`,
		plus: (plates, bar) => `${plates} + ${bar}`,
		times: (amount, load) => `${amount} × ${load}`,
		assisted: (value, unit) => `assisted ${value} ${unit}`,
		band: (band) => `${band} band`,
		distanceInTime: (distance, time) => `${distance} in ${time}`,
		kilometers: (km) => `${km} km`,
		somePauses: "some pauses",
		manyPauses: "many pauses",
		pausesAfter: (positions) => `${positions.length === 1 ? "pause" : "pauses"} after ${positions.join(", ")}`,
		pausesAt: (times) => `${times.length === 1 ? "pause" : "pauses"} at ${times.join(", ")}`,
		failed: "failed",
		time: (hours, minutes, seconds) => [
			hours && `${hours} h`,
			minutes && `${minutes} min`,
			(seconds || !hours && !minutes) && `${seconds} s`
		].filter(Boolean).join(" "),
		duration: (hours, minutes) => hours ? `${hours} h${minutes ? ` ${minutes} min` : ""}` : minutes ? `${minutes} min` : "Under 1 min",
		ago: (days) => days <= 0 ? "today" : days === 1 ? "yesterday" : `${gap(days)} ago`,
		earlier: (days) => days <= 0 ? "the same day" : `${gap(days)} earlier`,
		gap
	}
};

// src/i18n/index.ts
var t = en;

// src/domain/noType.ts
/**
* What a session or a routine without a type refers to. It is never stored as a session type, so it
* cannot be renamed, archived or deleted. Its id is in the stored sessions: never change it.
*/
var NO_TYPE = {
	id: "no-type",
	name: t.common.noType,
	color: "gray",
	order: Number.MAX_SAFE_INTEGER,
	archived: false,
	createdAt: "2026-12-18T00:00:00.000Z",
	updatedAt: "2026-12-18T00:00:00.000Z"
};

// src/domain/plans.ts
/** A calendar day, as stored in a plan and used by <input type="date">. */
function isDay(value) {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
	const date = /* @__PURE__ */ new Date(`${value}T00:00:00Z`);
	return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

// src/db/validation.ts
var BackupError = class extends Error {};
var isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var isText = (value) => typeof value === "string";
var isFlag = (value) => typeof value === "boolean";
var isAmount = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0;
var isDate = (value) => typeof value === "string" && !Number.isNaN(Date.parse(value));
var isTexts = (value) => Array.isArray(value) && value.every(isText);
var isOneOf = (...options) => (value) => options.includes(value);
var isUnit = isOneOf("kg", "lb");
var isMeasure = isOneOf("reps", "weight", "assist", "band", "time", "distance");
var isBar = (value) => isObject(value) && isAmount(value.weight) && isUnit(value.unit);
var maybe = (test) => (value) => value === void 0 || test(value);
function check(valid, where) {
	if (!valid) throw new BackupError(t.settings.backupErrors.damaged(where));
}
function checkFields(value, where, tests) {
	check(isObject(value), where);
	for (const [field, test] of Object.entries(tests)) check(test(value[field]), `${where}.${field}`);
	return value;
}
function checkRecords(list, where) {
	check(Array.isArray(list), where);
	const ids = /* @__PURE__ */ new Set();
	list.forEach((record, index) => {
		const path = `${where}[${index}]`;
		checkRecord(where, record, path);
		const { id } = record;
		check(!ids.has(id), `${path}.id`);
		ids.add(id);
	});
}
/** Checks one record fully. The sync server uses it too, so it never stores what a backup would refuse. */
function checkRecord(kind, record, where) {
	checkFields(record, where, {
		id: isText,
		createdAt: isDate,
		updatedAt: isDate
	});
	CHECKS[kind](record, where);
}
var checkSessionType = (record, where) => void checkFields(record, where, {
	name: isText,
	color: isText,
	order: isAmount,
	archived: isFlag
});
var checkExercise = (record, where) => void checkFields(record, where, {
	name: isText,
	aliases: isTexts,
	measures: (value) => Array.isArray(value) && value.every(isMeasure),
	unit: isUnit,
	weightMode: isOneOf("total", "perArm", "perSide"),
	bar: maybe(isBar),
	repsPerSide: isFlag,
	step: isAmount,
	rest: maybe(isAmount),
	note: isText,
	usualFor: isTexts,
	liftsBody: maybe(isFlag),
	archived: isFlag
});
function checkRoutine(record, where) {
	const { items } = checkFields(record, where, {
		name: isText,
		typeId: isText,
		order: isAmount,
		items: Array.isArray
	});
	checkItems(items, where);
}
function checkPlan(record, where) {
	const { items } = checkFields(record, where, {
		day: (value) => typeof value === "string" && isDay(value),
		typeId: isText,
		items: Array.isArray,
		note: isText,
		sessionId: (id) => id === null || isText(id)
	});
	checkItems(items, where);
}
function checkItems(items, where) {
	items.forEach((item, index) => checkFields(item, `${where}.items[${index}]`, {
		id: isText,
		exerciseId: isText,
		supersetId: (id) => id === null || isText(id)
	}));
}
var checkBodyWeight = (record, where) => void checkFields(record, where, {
	at: isDate,
	weight: (value) => isAmount(value) && value !== 0,
	unit: isUnit
});
var checkSettings = (record, where) => void checkFields(record, where, {
	rest: isAmount,
	restStart: maybe(isOneOf("auto", "manual", "both"))
});
function checkSession(record, where) {
	checkFields(record, where, {
		typeId: isText,
		place: isText,
		startedAt: isDate,
		endedAt: (value) => value === null || isDate(value),
		timeKnown: isFlag,
		note: isText,
		entries: Array.isArray,
		source: isOneOf("app", "import"),
		review: isTexts,
		original: maybe(isText)
	}).entries.forEach((value, entryIndex) => {
		const entryPath = `${where}.entries[${entryIndex}]`;
		checkFields(value, entryPath, {
			id: isText,
			exerciseId: isText,
			supersetId: (id) => id === null || isText(id),
			note: isText,
			sets: Array.isArray
		}).sets.forEach((set, setIndex) => checkSet(set, `${entryPath}.sets[${setIndex}]`));
	});
}
function checkSet(value, where) {
	checkFields(value, where, {
		id: isText,
		loggedAt: (at) => at === null || isDate(at),
		parts: (parts) => Array.isArray(parts) && parts.length > 0,
		bar: maybe(isBar),
		failed: isFlag,
		note: isText
	}).parts.forEach((part, index) => {
		const path = `${where}.parts[${index}]`;
		const { pauses } = checkFields(part, path, {
			reps: maybe(isAmount),
			weight: maybe(isAmount),
			assist: maybe(isAmount),
			unit: maybe(isUnit),
			band: maybe(isText),
			seconds: maybe(isAmount),
			meters: maybe(isAmount)
		});
		if (pauses !== void 0) checkFields(pauses, `${path}.pauses`, {
			level: isOneOf("some", "many"),
			at: maybe((at) => Array.isArray(at) && at.every(isAmount))
		});
	});
}
var CHECKS = {
	sessionTypes: checkSessionType,
	exercises: checkExercise,
	sessions: checkSession,
	routines: checkRoutine,
	settings: checkSettings,
	bodyWeights: checkBodyWeight,
	plans: checkPlan
};

// src/db/format.ts
var APP = "sports-tracker";
/**
* 2 added the bar of squats, 3 the bars of the other exercises. Older files are upgraded when they are read.
* 4 added routines and settings, 5 body weights, 6 plans.
*/
var FORMAT = 6;
/** Reads a backup file and checks it fully, because restoring replaces the user's data. */
function parseBackup(text) {
	let value;
	try {
		value = JSON.parse(text);
	} catch {
		throw new BackupError(t.settings.backupErrors.notJson);
	}
	if (!isObject(value) || value.app !== "sports-tracker" || typeof value.format !== "number") throw new BackupError(t.settings.backupErrors.wrongApp);
	if (value.format > 6) throw new BackupError(t.settings.backupErrors.newer);
	check(isDate(value.exportedAt), "exportedAt");
	check(isObject(value.data), "data");
	const { sessionTypes, exercises, sessions, routines, settings, bodyWeights, plans } = value.data;
	checkRecords(sessionTypes, "sessionTypes");
	checkRecords(exercises, "exercises");
	checkRecords(sessions, "sessions");
	if (routines !== void 0) checkRecords(routines, "routines");
	if (settings !== void 0) checkRecords(settings, "settings");
	if (bodyWeights !== void 0) checkRecords(bodyWeights, "bodyWeights");
	if (plans !== void 0) checkRecords(plans, "plans");
	const backup = value;
	let { data } = backup;
	if (backup.format < 2) data = addSquatBar(data);
	if (backup.format < 3) data = addConfirmedBars(data);
	return {
		...backup,
		format: 6,
		data
	};
}

// server/index.ts
var Refused = class extends Error {
	status;
	details;
	constructor(status, message, details = {}) {
		super(message);
		this.status = status;
		this.details = details;
	}
};
function checkVersion(api) {
	if (api !== 4) throw new Refused(409, "The app and the sync server have different versions", { api: 4 });
}
/** Checked as strictly as a backup file: a damaged record must never reach the other devices. */
function readRequest(value) {
	const request = value;
	if (typeof request !== "object" || request === null) throw new Refused(400, "Expected an object");
	checkVersion(request.api);
	const { device, server, since, changes } = request;
	if (!(isFilled(device) && (server === null || isFilled(server)) && isVersion(since) && Array.isArray(changes))) throw new Refused(400, "Incomplete request");
	changes.forEach(checkChange);
	return {
		api: 4,
		device,
		server,
		since,
		changes
	};
}
function checkChange(change, index) {
	const where = `changes[${index}]`;
	if (!(typeof change === "object" && change !== null && KINDS.includes(change.kind) && isFilled(change.id) && isVersion(change.base) && isDate(change.changedAt) && [
		"edit",
		"add",
		"replace"
	].includes(change.mode))) throw new Refused(400, `Incomplete change (${where})`);
	if (change.record === null) return;
	checkRecord(change.kind, change.record, where);
	if (change.record.id !== change.id) throw new Refused(400, `Wrong id (${where})`);
}
var isFilled = (value) => typeof value === "string" && value.length > 0;
var isVersion = (value) => Number.isInteger(value) && value >= 0;

export { BackupError, KINDS, Refused, SyncStore, checkVersion, createSchema, parseBackup, readRequest };