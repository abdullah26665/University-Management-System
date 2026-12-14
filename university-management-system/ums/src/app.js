// Express application: authentication, role-based authorization and REST API.
const path = require("path");
const express = require("express");
const helmet = require("helmet");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { TYPES } = require("./db");

const SECRET = process.env.JWT_SECRET || "dev-only-secret-change-me";
const fail = (res, code, error) => res.status(code).json({ error });
const today = () => new Date().toISOString().slice(0, 10);

function createApp(db) {
  const app = express();
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(express.json({ limit: "200kb" }));
  app.use((req, res, next) => {
    const start = Date.now();
    res.on("finish", () => {
      if (process.env.NODE_ENV !== "test") console.log(`${new Date().toISOString()} ${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - start}ms`);
    });
    next();
  });

  // Authentication: verify the JWT and load the user.
  const auth = (req, res, next) => {
    try {
      const payload = jwt.verify((req.headers.authorization || "").replace(/^Bearer /, ""), SECRET);
      const user = db.prepare("SELECT id,name,email,role FROM users WHERE id=?").get(payload.sub);
      if (!user) throw new Error("unknown user");
      req.user = user;
      next();
    } catch { fail(res, 401, "Please sign in again."); }
  };
  // Authorization: only the listed roles may continue.
  const only = (...roles) => (req, res, next) =>
    roles.includes(req.user.role) ? next() : fail(res, 403, "You do not have permission for that action.");
  const owns = (user, courseId) => db.prepare("SELECT 1 FROM courses WHERE id=? AND teacher_id=?").get(courseId, user.id);

  // Notifications: one row per recipient.
  const notify = (ids, text) => {
    const ins = db.prepare("INSERT INTO notifications(user_id,text) VALUES(?,?)");
    [...new Set(ids)].forEach((id) => id && ins.run(id, text));
  };
  const myNotifications = (id) => db.prepare("SELECT id,text AS t,substr(created_at,1,16) AS d,is_read AS r FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 30").all(id);

  // Final percentage = weighted average of the graded assessments; attendance counts come from dated records.
  function withResults(enr, assess, scores, att) {
    const byCourse = {};
    assess.forEach((a) => (byCourse[a.cid] ||= []).push(a));
    const mark = new Map(scores.map((s) => [s.aid + "-" + s.sid, s.m]));
    const att2 = {};
    att.forEach((r) => { const k = r.cid + "-" + r.sid; (att2[k] ||= { p: 0, t: 0 }).t++; if (r.s === "P") att2[k].p++; });
    return enr.map((e) => {
      let num = 0, den = 0;
      (byCourse[e.cid] || []).forEach((a) => { const m = mark.get(a.id + "-" + e.sid); if (m != null) { num += (m / a.max) * a.w; den += a.w; } });
      const a = att2[e.cid + "-" + e.sid] || { p: 0, t: 0 };
      return { id: e.id, sid: e.sid, cid: e.cid, g: den ? Math.round((100 * num) / den) : null, p: a.p, t: a.t };
    });
  }

  const api = express.Router();
  api.get("/health", (req, res) => res.json({ status: "ok" }));

  const attempts = new Map(); // simple brute-force protection: 8 attempts per email per minute
  api.post("/auth/login", (req, res) => {
    const email = String(req.body?.email || "").trim(), password = String(req.body?.password || "");
    const key = email.toLowerCase(), now = Date.now(), hit = attempts.get(key), fresh = hit && now - hit.t < 60000;
    if (fresh && hit.n >= 8) return fail(res, 429, "Too many attempts. Try again in a minute.");
    const user = db.prepare("SELECT * FROM users WHERE lower(email)=lower(?)").get(email);
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      attempts.set(key, { n: fresh ? hit.n + 1 : 1, t: fresh ? hit.t : now });
      return fail(res, 401, "Email or password is incorrect.");
    }
    attempts.delete(key);
    const { id, name, role } = user;
    res.json({ token: jwt.sign({ sub: id, role }, SECRET, { expiresIn: "8h" }), user: { id, name, email: user.email, role } });
  });

  // Change own password (requires the current password).
  api.post("/auth/password", auth, (req, res) => {
    const { current, next } = req.body || {};
    const row = db.prepare("SELECT password_hash FROM users WHERE id=?").get(req.user.id);
    if (!bcrypt.compareSync(String(current || ""), row.password_hash)) return fail(res, 400, "Your current password is incorrect.");
    if (String(next || "").length < 6) return fail(res, 400, "The new password must have at least 6 characters.");
    db.prepare("UPDATE users SET password_hash=? WHERE id=?").run(bcrypt.hashSync(next, 10), req.user.id);
    res.json({ ok: true });
  });

  // Everything the signed-in user may see, filtered by role.
  api.get("/bootstrap", auth, (req, res) => {
    const me = req.user;
    let users = db.prepare("SELECT id,name,email,role FROM users").all();
    const courses = db.prepare("SELECT id,code,name,credits,teacher_id AS tid FROM courses").all();
    let enr = db.prepare("SELECT id,student_id AS sid,course_id AS cid FROM enrollments").all();
    let assess = db.prepare("SELECT id,course_id AS cid,title,type,max_marks AS max,weight AS w FROM assessments").all();
    let scores = db.prepare("SELECT assessment_id AS aid,student_id AS sid,marks AS m FROM scores").all();
    let att = db.prepare("SELECT course_id AS cid,student_id AS sid,class_date AS d,CASE present WHEN 1 THEN 'P' ELSE 'A' END AS s FROM attendance").all();
    if (me.role === "teacher") {
      const mine = new Set(courses.filter((c) => c.tid === me.id).map((c) => c.id));
      enr = enr.filter((e) => mine.has(e.cid));
      const ids = new Set([me.id, ...enr.map((e) => e.sid)]);
      users = users.filter((u) => ids.has(u.id));
      assess = assess.filter((a) => mine.has(a.cid));
      att = att.filter((r) => mine.has(r.cid));
    } else if (me.role === "student") {
      enr = enr.filter((e) => e.sid === me.id);
      const mine = new Set(enr.map((e) => e.cid));
      users = users.filter((u) => u.id === me.id || u.role === "teacher");
      assess = assess.filter((a) => mine.has(a.cid));
      att = att.filter((r) => r.sid === me.id);
    }
    const aIds = new Set(assess.map((a) => a.id));
    scores = scores.filter((s) => aIds.has(s.aid) && (me.role !== "student" || s.sid === me.id));
    res.json({
      me, users, courses, assess, scores, att, enr: withResults(enr, assess, scores, att),
      notes: db.prepare("SELECT id,text AS t,substr(created_at,1,10) AS d FROM announcements ORDER BY id DESC").all(),
      notifs: myNotifications(me.id),
    });
  });

  // --- Users and courses (admin)
  api.post("/users", auth, only("admin"), (req, res) => {
    const { name, email, password, role } = req.body || {};
    if (!String(name || "").trim() || !/^\S+@\S+\.\S+$/.test(email || "") || String(password || "").length < 6 || !["admin", "teacher", "student"].includes(role))
      return fail(res, 400, "Enter a name, a valid email, a password of at least 6 characters and a role.");
    if (db.prepare("SELECT 1 FROM users WHERE lower(email)=lower(?)").get(email)) return fail(res, 409, "That email is already registered.");
    const id = db.prepare("INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)").run(name.trim(), email.trim(), bcrypt.hashSync(password, 10), role).lastInsertRowid;
    res.status(201).json({ id });
  });
  api.delete("/users/:id", auth, only("admin"), (req, res) => {
    if (+req.params.id === req.user.id) return fail(res, 400, "You cannot delete your own account.");
    db.prepare("DELETE FROM users WHERE id=?").run(req.params.id);
    res.json({ ok: true });
  });
  api.post("/courses", auth, only("admin"), (req, res) => {
    const { code, name, credits, teacherId } = req.body || {};
    if (!String(code || "").trim() || !String(name || "").trim() || !(credits >= 1 && credits <= 6)) return fail(res, 400, "Enter a course code, a name and credits between 1 and 6.");
    if (db.prepare("SELECT 1 FROM courses WHERE code=?").get(code.trim().toUpperCase())) return fail(res, 409, "That course code already exists.");
    const teacher = teacherId && db.prepare("SELECT id FROM users WHERE id=? AND role='teacher'").get(teacherId);
    const id = db.prepare("INSERT INTO courses(code,name,credits,teacher_id) VALUES(?,?,?,?)").run(code.trim().toUpperCase(), name.trim(), credits, teacher ? teacher.id : null).lastInsertRowid;
    res.status(201).json({ id });
  });
  api.delete("/courses/:id", auth, only("admin"), (req, res) => {
    db.prepare("DELETE FROM courses WHERE id=?").run(req.params.id);
    res.json({ ok: true });
  });

  // --- Enrollments: admins enroll anyone, students enroll themselves. The teacher and admins are notified.
  api.post("/enrollments", auth, only("admin", "student"), (req, res) => {
    const { studentId, courseId } = req.body || {};
    if (req.user.role === "student" && studentId !== req.user.id) return fail(res, 403, "You do not have permission for that action.");
    const student = db.prepare("SELECT id,name FROM users WHERE id=? AND role='student'").get(studentId);
    const course = db.prepare("SELECT id,code,name,teacher_id FROM courses WHERE id=?").get(courseId);
    if (!student || !course) return fail(res, 404, "Student or course not found.");
    if (db.prepare("SELECT 1 FROM enrollments WHERE student_id=? AND course_id=?").get(studentId, courseId)) return fail(res, 409, "Already enrolled in that course.");
    const id = db.prepare("INSERT INTO enrollments(student_id,course_id) VALUES(?,?)").run(studentId, courseId).lastInsertRowid;
    const text = `${student.name} enrolled in ${course.code} \u00b7 ${course.name}`;
    const admins = db.prepare("SELECT id FROM users WHERE role='admin'").all().map((a) => a.id);
    notify([...admins, course.teacher_id].filter((x) => x !== req.user.id), text);
    if (req.user.role === "admin") notify([student.id], `You were enrolled in ${course.code} \u00b7 ${course.name}`);
    res.status(201).json({ id });
  });
  api.delete("/enrollments/:id", auth, only("admin"), (req, res) => {
    db.prepare("DELETE FROM enrollments WHERE id=?").run(req.params.id);
    res.json({ ok: true });
  });

  // --- Assessments (quizzes, assignments, exams): teachers, own courses only. Weights may not exceed 100%.
  api.post("/assessments", auth, only("teacher"), (req, res) => {
    const { courseId, title, type, maxMarks, weight } = req.body || {};
    if (!owns(req.user, courseId)) return fail(res, 403, "You can only add assessments to your own courses.");
    if (!String(title || "").trim() || !TYPES.includes(type) || !(maxMarks > 0 && maxMarks <= 1000) || !(weight > 0 && weight <= 100))
      return fail(res, 400, "Enter a title, a type, maximum marks and a weight between 1 and 100.");
    const used = db.prepare("SELECT COALESCE(SUM(weight),0) AS w FROM assessments WHERE course_id=?").get(courseId).w;
    if (used + weight > 100) return fail(res, 400, `Weights would add up to ${used + weight}%. Only ${100 - used}% is left for this course.`);
    const id = db.prepare("INSERT INTO assessments(course_id,title,type,max_marks,weight) VALUES(?,?,?,?,?)").run(courseId, title.trim(), type, maxMarks, weight).lastInsertRowid;
    res.status(201).json({ id });
  });
  api.delete("/assessments/:id", auth, only("teacher"), (req, res) => {
    const a = db.prepare("SELECT course_id FROM assessments WHERE id=?").get(req.params.id);
    if (!a || !owns(req.user, a.course_id)) return fail(res, 403, "You can only change your own courses.");
    db.prepare("DELETE FROM assessments WHERE id=?").run(req.params.id);
    res.json({ ok: true });
  });

  // --- Save marks for many students and assessments at once (explicit Save button). Students are notified.
  api.put("/scores", auth, only("teacher"), (req, res) => {
    const { courseId, scores } = req.body || {};
    if (!owns(req.user, courseId)) return fail(res, 403, "You can only enter marks for your own courses.");
    if (!Array.isArray(scores) || scores.length > 3000) return fail(res, 400, "Nothing to save.");
    const as = new Map(db.prepare("SELECT id,title,max_marks AS max FROM assessments WHERE course_id=?").all(courseId).map((a) => [a.id, a]));
    const enrolled = new Set(db.prepare("SELECT student_id FROM enrollments WHERE course_id=?").all(courseId).map((r) => r.student_id));
    for (const s of scores) {
      const a = as.get(s.assessmentId);
      if (!a || !enrolled.has(s.studentId)) return fail(res, 400, "Unknown assessment or student.");
      if (s.marks !== null && !(typeof s.marks === "number" && s.marks >= 0 && s.marks <= a.max)) return fail(res, 400, `Marks for ${a.title} must be between 0 and ${a.max}.`);
    }
    const get = db.prepare("SELECT marks FROM scores WHERE assessment_id=? AND student_id=?");
    const put = db.prepare("INSERT INTO scores(assessment_id,student_id,marks) VALUES(?,?,?) ON CONFLICT(assessment_id,student_id) DO UPDATE SET marks=excluded.marks");
    const del = db.prepare("DELETE FROM scores WHERE assessment_id=? AND student_id=?");
    const changed = {};
    db.transaction(() => scores.forEach((s) => {
      const old = get.get(s.assessmentId, s.studentId)?.marks ?? null;
      if (old === s.marks) return;
      s.marks === null ? del.run(s.assessmentId, s.studentId) : put.run(s.assessmentId, s.studentId, s.marks);
      if (s.marks !== null) (changed[s.studentId] ||= []).push(as.get(s.assessmentId).title);
    }))();
    const code = db.prepare("SELECT code FROM courses WHERE id=?").get(courseId).code;
    Object.entries(changed).forEach(([sid, t]) => notify([+sid], `New marks posted in ${code}: ${t.join(", ")}`));
    res.json({ ok: true, updated: Object.keys(changed).length });
  });

  // --- Attendance for one class date. Saving the same date again updates it instead of counting twice.
  api.post("/attendance", auth, only("teacher"), (req, res) => {
    const { courseId, date, present } = req.body || {};
    if (!owns(req.user, courseId)) return fail(res, 403, "You can only mark attendance for your own courses.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "") || isNaN(Date.parse(date))) return fail(res, 400, "Choose a valid class date.");
    if (date > today()) return fail(res, 400, "Attendance cannot be saved for a future date.");
    const here = new Set(Array.isArray(present) ? present : []);
    const rows = db.prepare("SELECT student_id FROM enrollments WHERE course_id=?").all(courseId);
    const upsert = db.prepare("INSERT INTO attendance(course_id,student_id,class_date,present) VALUES(?,?,?,?) ON CONFLICT(course_id,student_id,class_date) DO UPDATE SET present=excluded.present");
    db.transaction(() => rows.forEach((r) => upsert.run(courseId, r.student_id, date, here.has(r.student_id) ? 1 : 0)))();
    res.json({ ok: true, date, students: rows.length });
  });

  // --- Announcements (admin) and notifications (everyone, own only)
  api.post("/announcements", auth, only("admin"), (req, res) => {
    const text = String(req.body?.text || "").trim();
    if (!text) return fail(res, 400, "Write the announcement first.");
    res.status(201).json({ id: db.prepare("INSERT INTO announcements(text) VALUES(?)").run(text.slice(0, 500)).lastInsertRowid });
  });
  api.delete("/announcements/:id", auth, only("admin"), (req, res) => {
    db.prepare("DELETE FROM announcements WHERE id=?").run(req.params.id);
    res.json({ ok: true });
  });
  api.get("/notifications", auth, (req, res) => res.json(myNotifications(req.user.id)));
  api.post("/notifications/read", auth, (req, res) => {
    db.prepare("UPDATE notifications SET is_read=1 WHERE user_id=?").run(req.user.id);
    res.json({ ok: true });
  });

  app.use("/api", api);
  app.use("/api", (req, res) => fail(res, 404, "Not found."));
  app.use(express.static(path.join(__dirname, "..", "public")));
  app.use((err, req, res, next) => { console.error(err); fail(res, 500, "Something went wrong."); });
  return app;
}

module.exports = { createApp };
