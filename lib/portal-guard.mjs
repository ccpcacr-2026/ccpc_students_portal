// Who may call which /api/portal action. The browser proves who it is with a pass
// issued at sign-in: the student pass (same token the quizzes use) or the portal
// Admin pass. An action that is not listed here is Admin-only, so a new action is
// closed until someone decides otherwise.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { verifyQuizToken } from './quiz-token.mjs';

export const ADMIN_TOKEN_MS = 30 * 24 * 60 * 60 * 1000;

// Changing ADMIN_PASS or the service key ends every Admin pass.
const key = () => {
  const secret = process.env.SUPABASE_SERVICE_KEY;
  if (!secret) throw new Error('SUPABASE_SERVICE_KEY is not set');
  return createHmac('sha256', secret).update('ccpc-portal-admin-v1|' + (process.env.ADMIN_PASS || '')).digest();
};
const sign = body => createHmac('sha256', key()).update(body).digest('base64url');

export function signAdminToken(now = Date.now()) {
  const body = `admin.${now}`;
  return `${body}.${sign(body)}`;
}

export function verifyAdminToken(token, now = Date.now()) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3 || parts[0] !== 'admin') return false;
  const want = Buffer.from(sign(`admin.${parts[1]}`));
  const got = Buffer.from(parts[2]);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return false;
  const age = now - Number(parts[1]);
  return Number.isFinite(age) && age <= ADMIN_TOKEN_MS && age >= -5 * 60 * 1000;
}

export function sessionFrom(req) {
  if (verifyAdminToken(req.headers.get('x-ccpc-admin'))) return { role: 'admin', id: 'admin' };
  const id = verifyQuizToken(req.headers.get('x-ccpc-student'));
  return id ? { role: 'student', id } : null;
}

const set = s => new Set(s.trim().split(/\s+/));

// No sign-in needed.
const PUBLIC = set(`
  get_notices login nfc_login reset_pin viewas_login viewas_end
  get_public_profile get_bus_data get_house_colors
`);

// Any signed-in student. Nothing here belongs to one particular student.
const SIGNED_IN = set(`
  get_teacher_directory get_class_routine get_lesson_plan_print get_teacher_schedule
  get_editable_fields get_profile_sections get_group_values get_house_values
  get_permanent_tabs_config get_student_data_headers get_class_house_options
  lookup_student_by_id search_students get_tracking_config ping_presence ping_page
`);

// The field that says who is acting. For a student it must be their own id;
// it is filled in from the pass when the page leaves it out.
const ACTS_AS = {};
const bind = (field, names) => set(names).forEach(a => { ACTS_AS[a] = field; });
bind('student_id', `
  get_student_notifications mark_notification_read mark_all_notifications_read
  get_student_forum_posts create_student_forum_post get_student_forum_replies create_student_forum_reply
  get_student_diary_entries add_diary_reply get_diary_entry_replies
  get_my_club get_club_notices self_assign_club
  get_student_message_threads get_student_message_thread send_student_message student_chat_upload_url
  get_tabs get_student_tab_data submit update_student_profile upload_photo set_student_pin
  get_group_forms get_my_team create_group respond_to_invite
  get_attendance get_attendance_summary get_my_omr_results
  get_my_fees get_my_exams get_my_report_card
  get_calendar_events get_active_announcements get_exam_routine
  canteen_menu canteen_place_order canteen_active_orders canteen_history canteen_topup_request
`);
bind('leader_id', `invite_to_group cancel_invite update_group_data disband_group submit_group_team`);
// leave_group: student_id is the member being removed (a leader may remove others).
bind('actor_id', `leave_group`);

const refuse = (status, code, message) => ({ status, code, message });
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Returns null when the call may go ahead, otherwise { status, code, message }.
// May rewrite `payload` (fills in the caller's id, cleans filter text).
export function checkAccess(action, payload, who) {
  if (typeof action !== 'string') return refuse(400, 'bad_request', 'Bad request');

  // Values that the route places inside a query filter.
  if (action === 'search_students') {
    for (const k of ['q', 'query']) if (payload[k] != null) payload[k] = String(payload[k]).replace(/[,()"\\*%:&]/g, ' ');
    for (const k of ['class', 'section', 'name', 'roll']) if (payload[k] != null) payload[k] = String(payload[k]);
  }
  if (action === 'get_student_message_thread' || action === 'send_student_message') {
    const t = payload.teacher_id;
    if (!(typeof t === 'string' || typeof t === 'number') || !/^[^\s,()"'\\*:&]+$/.test(String(t))) {
      return refuse(400, 'bad_request', 'That teacher could not be found.');
    }
  }
  if (action === 'get_calendar_events' && !(DATE.test(payload.from_date) && DATE.test(payload.to_date))) {
    return refuse(400, 'bad_request', 'Invalid dates.');
  }

  if (PUBLIC.has(action)) return null;
  if (!who) return refuse(401, 'signin', 'Please refresh the page and sign in again.');
  if (who.role === 'admin') return null;
  if (SIGNED_IN.has(action)) return null;

  const field = Object.prototype.hasOwnProperty.call(ACTS_AS, action) ? ACTS_AS[action] : null;
  if (!field) return refuse(403, 'admin_only', 'Only the portal Admin can do this.');
  const given = payload[field];
  if (given != null && given !== '' && String(given) !== who.id) {
    return refuse(403, 'not_yours', 'You can only do this for your own account.');
  }
  payload[field] = who.id;
  return null;
}
