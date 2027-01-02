// Shapes returned by ../../server.js. Keep in sync with the server.

export type Mode = 'attendance' | 'door';
export const MODE_NAME: Record<Mode, string> = { attendance: 'Attendance', door: 'Door counter' };

export interface SessionRef { sid: string; name: string; startTime: number | null; mode: Mode }

/** /api/status and every live-update event (safe to show anyone: no IDs). */
export interface PublicStatus {
  mode: Mode;
  session: SessionRef | null;
  count: number;   // attendance check-ins in the active session
  total: number;   // door: unique IDs + non-ID entries
  inside: number;  // door: entries minus check-outs
  exits: number;
}
export type UpdateType =
  | 'hello' | 'sessions' | 'checkins' | 'roster' | 'scan' | 'checkout' | 'blacklist' | 'fastpass' | 'accounts';
export interface UpdateEvent extends PublicStatus { type: UpdateType }

export interface DoorSummary {
  total: number; inside: number; exits: number; ids: number; nonId: number;
  fastpass: number; taps: number; duplicates: number; rejected: number;
}
export interface Session {
  sid: string; name: string; createdAt: number; startTime: number | null; mode: Mode;
  count: number; door: DoorSummary; active: boolean;
}

export interface Person { uid: string; name: string; gtid: string }
/** GET /api/roster/import. POST saves it, or returns a new preview if anything changed meanwhile. */
export interface RosterPreview {
  key: string; unchanged: number;
  add: { name: string; last4: string }[];
  change: { uid: string; name: string; newName: string }[];
  missing: NameOnly[]; noId: string[];
}
export type RosterImport = { added: number; updated: number; removed: number; total: number } | { preview: RosterPreview };
export interface NameOnly { uid: string; name: string }
/** method: scan = ID tap, typed = name typed at the scanner, manual = added on the admin page (by = account) */
export interface Checkin { uid: string; name: string; gtid?: string; ts: number; method: 'scan' | 'typed' | 'manual'; by?: string; late: boolean }

export type Role = 'admin' | 'staff';
export const ROLE_NAME: Record<Role, string> = { admin: 'Admin', staff: 'Door staff' };
/** accounts: whether they can open the Accounts page. rosterImport: whether a roster database is set up. */
export interface Me { username: string; role: Role; accounts: boolean; rosterImport: boolean }
export interface Account { username: string; role: Role; createdAt: number; you: boolean }

export type ScanStatus = 'accepted' | 'fastpass' | 'duplicate' | 'blacklisted' | 'nonid';
export interface Scan { id: string; at: string; status: ScanStatus }
export interface DoorDetail extends DoorSummary { scans: Scan[]; exitLog: { at: string }[] }

export interface ListEntry { id: string; note: string; addedAt: string }
export interface Lists { blacklist: ListEntry[]; fastpass: ListEntry[] }

/** POST /api/scan and /api/checkin-name in attendance mode */
export interface AttendanceResult {
  mode: 'attendance';
  status: 'ok' | 'duplicate' | 'unknown' | 'nosession' | 'error';
  name?: string; ts?: number; count?: number; late?: boolean;
}
/** POST /api/scan in door mode */
export type DoorResult =
  | ({ mode: 'door'; scan: Scan } & PublicStatus)
  | ({ mode: 'door'; status: 'nosession' } & PublicStatus)
  | { mode: 'door'; status: 'wrongmode' }
  | { mode: 'door'; error: string };
export type ScanResult = AttendanceResult | DoorResult;

export interface BulkResult {
  added: number; updated: number; unchanged: number; skippedBlacklisted: string[];
  invalid: number; removed: number; total: number;
}
