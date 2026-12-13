// Express application: authentication, role-based authorization and REST API.
const path = require("path");
const express = require("express");
const helmet = require("helmet");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const SECRET = process.env.JWT_SECRET || "dev-only-secret-change-me";
const fail = (res, code, error) => res.status(code).json({ error });

function createApp(db) {
  const app = express();
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(express.json({ limit: "50kb" }));

  // Request log (method, path, status, duration).
  app.use((req, res, next) => {
    const start = Date.now();
    res.on("finish", () => {
      if (process.env.NODE_ENV !== "test") console.log(`${new Date().toISOString()} ${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - start}ms`);
    });
    next();
  });

  // --- Authentication: verifies the JWT and loads the user from the database.
  const auth = (req, res, next) => {
    try {
      const payload = jwt.verify((req.headers.authorization || "").replace(/^Bearer /, ""), SECRET);
      const user = db.prepare("SELECT id,name,email,role FROM users WHERE id=?").get(payload.sub);
      if (!user) throw new Error("unknown user");
      req.user = user;
      next();
    } catch {
      fail(res, 401, "Please sign in again.");
    }
  };
  // --- Authorization: only the listed roles may continue.
  const only = (...roles) => (req, res, next) =>
    roles.includes(req.user.role) ? next() : fail(res, 403, "You do not have permission for that action.");

  const api = express.Router();
  api.get("/health", (req, res) => res.json({ status: "ok" }));

  // Simple brute-force protection: 8 attempts per email per minute.
  const attempts = new Map();
  api.post("/auth/login", (req, res) => {
    const email = String(req.body?.email || "").trim();
    const password = String(req.body?.password || "");
    const key = email.toLowerCase(), now = Date.now();
    const hit = attempts.get(key);
    if (hit && now - hit.t < 60000 && hit.n >= 8) return fail(res, 429, "Too many attempts. Try again in a minute.");
    const user = db.prepare("SELECT * FROM users WHERE lower(email)=lower(?)").get(email);
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      attempts.set(key, { n: hit && now - hit.t < 60000 ? hit.n + 1 : 1, t: hit && now - hit.t < 60000 ? hit.t : now });
      return fail(res, 401, "Email or password is incorrect.");
    }
    attempts.delete(key);
    const { id, name, role } = user;
    res.json({ token: jwt.sign({ sub: id, role }, SECRET, { expiresIn: "8h" }), user: { id, name, email: user.email, role } });
  });

  // Everything the signed-in user is allowed to see, filtered by role.
  api.get("/bootstrap", auth, (req, res) => {
    const me = req.user;
    const E = "SELECT id,student_id AS sid,course_id AS cid,marks AS g,present AS p,total AS t FROM enrollments";
    let users = db.prepare("SELECT id,name,email,role FROM users").all();
    let enr;
    if (me.role === "admin") enr = db.prepare(E).all();
    else if (me.role === "teacher") {
      enr = db.prepare(E + " WHERE course_id IN (SELECT id FROM courses WHERE teacher_id=?)").all(me.id);
      const ids = new Set([me.id, ...enr.map((e) => e.sid)]);
      users = users.filter((u) => ids.has(u.id));
    } else {
      enr = db.prepare(E + " WHERE student_id=?").all(me.id);
      users = users.filter((u) => u.id === me.id || u.role === "teacher");
    }
    res.json({
      me, users, enr,
      courses: db.prepare("SELECT id,code,name,credits,teacher_id AS tid FROM courses").all(),
      notes: db.prepare("SELECT id,text AS t,substr(created_at,1,10) AS d FROM announcements ORDER BY id DESC").all(),
    });
  });

  // --- Users (admin)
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

  // --- Courses (admin)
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

  // --- Enrollments: admins enroll anyone, students enroll themselves.
  api.post("/enrollments", auth, only("admin", "student"), (req, res) => {
    const { studentId, courseId } = req.body || {};
    if (req.user.role === "student" && studentId !== req.user.id) return fail(res, 403, "You do not have permission for that action.");
    if (!db.prepare("SELECT 1 FROM users WHERE id=? AND role='student'").get(studentId) || !db.prepare("SELECT 1 FROM courses WHERE id=?").get(courseId)) return fail(res, 404, "Student or course not found.");
    if (db.prepare("SELECT 1 FROM enrollments WHERE student_id=? AND course_id=?").get(studentId, courseId)) return fail(res, 409, "Already enrolled in that course.");
    const id = db.prepare("INSERT INTO enrollments(student_id,course_id) VALUES(?,?)").run(studentId, courseId).lastInsertRowid;
    res.status(201).json({ id });
  });
  api.delete("/enrollments/:id", auth, only("admin"), (req, res) => {
    db.prepare("DELETE FROM enrollments WHERE id=?").run(req.params.id);
    res.json({ ok: true });
  });

  // --- Marks and attendance: teachers, own courses only.
  const owns = (user, courseId) => db.prepare("SELECT 1 FROM courses WHERE id=? AND teacher_id=?").get(courseId, user.id);
  api.put("/grades", auth, only("teacher"), (req, res) => {
    const { courseId, studentId, marks } = req.body || {};
    if (!owns(req.user, courseId)) return fail(res, 403, "You can only grade your own courses.");
    if (marks !== null && !(Number.isInteger(marks) && marks >= 0 && marks <= 100)) return fail(res, 400, "Marks must be a whole number from 0 to 100.");
    const r = db.prepare("UPDATE enrollments SET marks=? WHERE course_id=? AND student_id=?").run(marks, courseId, studentId);
    r.changes ? res.json({ ok: true }) : fail(res, 404, "Enrollment not found.");
  });
  api.post("/attendance", auth, only("teacher"), (req, res) => {
    const { courseId, present } = req.body || {};
    if (!owns(req.user, courseId)) return fail(res, 403, "You can only mark attendance for your own courses.");
    const here = new Set(Array.isArray(present) ? present : []);
    const rows = db.prepare("SELECT id,student_id FROM enrollments WHERE course_id=?").all(courseId);
    const upd = db.prepare("UPDATE enrollments SET total=total+1, present=present+? WHERE id=?");
    db.transaction(() => rows.forEach((r) => upd.run(here.has(r.student_id) ? 1 : 0, r.id)))();
    res.json({ ok: true });
  });

  // --- Announcements (admin writes, everyone reads via /bootstrap)
  api.post("/announcements", auth, only("admin"), (req, res) => {
    const text = String(req.body?.text || "").trim();
    if (!text) return fail(res, 400, "Write the announcement first.");
    res.status(201).json({ id: db.prepare("INSERT INTO announcements(text) VALUES(?)").run(text.slice(0, 500)).lastInsertRowid });
  });
  api.delete("/announcements/:id", auth, only("admin"), (req, res) => {
    db.prepare("DELETE FROM announcements WHERE id=?").run(req.params.id);
    res.json({ ok: true });
  });

  app.use("/api", api);
  app.use("/api", (req, res) => fail(res, 404, "Not found."));
  app.use(express.static(path.join(__dirname, "..", "public")));
  app.use((err, req, res, next) => { console.error(err); fail(res, 500, "Something went wrong."); });
  return app;
}

module.exports = { createApp };
