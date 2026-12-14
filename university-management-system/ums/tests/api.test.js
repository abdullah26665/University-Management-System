process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-secret";
const test = require("node:test");
const assert = require("node:assert/strict");
const { open, seed } = require("../src/db");
const { createApp } = require("../src/app");

let server, base;
test.before(async () => {
  const db = open(":memory:");
  seed(db);
  server = createApp(db).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(() => { server.closeAllConnections?.(); server.close(); });

const call = async (method, path, body, token) => {
  const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const login = async (email, password) => (await call("POST", "/auth/login", { email, password })).body.token;
const data = async (token) => (await call("GET", "/bootstrap", null, token)).body;

test("health check responds", async () => assert.equal((await call("GET", "/health")).status, 200));

test("login succeeds with correct credentials and fails with wrong ones", async () => {
  const ok = await call("POST", "/auth/login", { email: "admin@uni.edu", password: "admin123" });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.role, "admin");
  assert.equal((await call("POST", "/auth/login", { email: "admin@uni.edu", password: "wrong" })).status, 401);
});

test("protected routes need a valid token", async () => {
  assert.equal((await call("GET", "/bootstrap")).status, 401);
  assert.equal((await call("GET", "/bootstrap", null, "not-a-token")).status, 401);
});

test("responses never contain password hashes", async () => {
  assert.ok(!JSON.stringify(await data(await login("admin@uni.edu", "admin123"))).includes("password"));
});

test("students only receive their own enrollments, scores and attendance", async () => {
  const d = await data(await login("student@uni.edu", "stud123"));
  assert.ok(d.enr.length > 0 && d.assess.length > 0 && d.att.length > 0);
  assert.ok(d.enr.every((e) => e.sid === d.me.id));
  assert.ok(d.scores.every((s) => s.sid === d.me.id));
  assert.ok(d.att.every((r) => r.sid === d.me.id));
});

test("only administrators can create courses", async () => {
  const course = { code: "TS101", name: "Testing Course", credits: 3 };
  assert.equal((await call("POST", "/courses", course, await login("student@uni.edu", "stud123"))).status, 403);
  assert.equal((await call("POST", "/courses", course, await login("teacher@uni.edu", "teach123"))).status, 403);
  const admin = await login("admin@uni.edu", "admin123");
  assert.equal((await call("POST", "/courses", course, admin)).status, 201);
  assert.equal((await call("POST", "/courses", course, admin)).status, 409);
});

test("administrators can add users and duplicate emails are rejected", async () => {
  const admin = await login("admin@uni.edu", "admin123");
  const user = { name: "New Student", email: "new.student@uni.edu", password: "secret1", role: "student" };
  assert.equal((await call("POST", "/users", user, admin)).status, 201);
  assert.equal((await call("POST", "/users", user, admin)).status, 409);
  assert.equal((await call("POST", "/users", { ...user, email: "bad", password: "1" }, admin)).status, 400);
});

test("users can change their own password", async () => {
  const token = await login("new.student@uni.edu", "secret1");
  assert.equal((await call("POST", "/auth/password", { current: "wrong", next: "another1" }, token)).status, 400);
  assert.equal((await call("POST", "/auth/password", { current: "secret1", next: "x" }, token)).status, 400);
  assert.equal((await call("POST", "/auth/password", { current: "secret1", next: "another1" }, token)).status, 200);
  assert.equal(await login("new.student@uni.edu", "secret1"), undefined);
  assert.ok(await login("new.student@uni.edu", "another1"));
});

test("teachers manage assessments for their own courses; weights cannot exceed 100%", async () => {
  const t1 = await login("teacher@uni.edu", "teach123"), t2 = await login("teacher2@uni.edu", "teach123");
  const d = await data(t1);
  const course = d.courses.find((c) => c.tid === d.me.id);
  const quiz = { courseId: course.id, title: "Quiz 3", type: "Quiz", maxMarks: 10, weight: 5 };
  assert.equal((await call("POST", "/assessments", quiz, t1)).status, 400); // seed weights already total 100%
  const final = d.assess.find((a) => a.cid === course.id && a.type === "Final");
  assert.equal((await call("DELETE", "/assessments/" + final.id, null, t2)).status, 403);
  assert.equal((await call("DELETE", "/assessments/" + final.id, null, t1)).status, 200);
  assert.equal((await call("POST", "/assessments", { ...quiz, weight: 40 }, t1)).status, 201);
  assert.equal((await call("POST", "/assessments", { ...quiz, type: "Nonsense", weight: 1 }, t1)).status, 400);
  assert.equal((await call("POST", "/assessments", quiz, t2)).status, 403);
});

test("saving marks validates the maximum, checks ownership and notifies the student", async () => {
  const t1 = await login("teacher@uni.edu", "teach123"), t2 = await login("teacher2@uni.edu", "teach123");
  const d = await data(t1);
  const e = d.enr[0], a = d.assess.find((x) => x.cid === e.cid);
  const save = (marks, token = t1) => call("PUT", "/scores", { courseId: e.cid, scores: [{ assessmentId: a.id, studentId: e.sid, marks }] }, token);
  assert.equal((await save(a.max + 1)).status, 400);
  assert.equal((await save(a.max, t2)).status, 403);
  assert.equal((await save(a.max)).status, 200);
  const after = await data(t1);
  assert.equal(after.scores.find((s) => s.aid === a.id && s.sid === e.sid).m, a.max);
  const email = d.users.find((u) => u.id === e.sid).email;
  const n = await call("GET", "/notifications", null, await login(email, "stud123"));
  assert.ok(n.body.some((x) => x.t.startsWith("New marks posted")));
});

test("attendance is saved per date and saving the same date twice does not double count", async () => {
  const t1 = await login("teacher@uni.edu", "teach123"), t2 = await login("teacher2@uni.edu", "teach123");
  const d = await data(t1);
  const cid = d.enr[0].cid, ids = d.enr.filter((e) => e.cid === cid).map((e) => e.sid);
  const before = d.enr.find((e) => e.cid === cid && e.sid === ids[0]);
  const post = (date, token = t1) => call("POST", "/attendance", { courseId: cid, date, present: [ids[0]] }, token);
  assert.equal((await post("2026-12-05")).status, 200);
  assert.equal((await post("2026-12-05")).status, 200);
  const after = await data(t1);
  assert.equal(after.enr.find((e) => e.cid === cid && e.sid === ids[0]).t, before.t + 1);
  assert.equal(after.att.find((r) => r.cid === cid && r.sid === ids[0] && r.d === "2026-12-05").s, "P");
  assert.equal((await post("2999-01-01")).status, 400);
  assert.equal((await post("not-a-date")).status, 400);
  assert.equal((await post("2026-12-06", t2)).status, 403);
});

test("enrolling notifies the course teacher and the administrator", async () => {
  const admin = await login("admin@uni.edu", "admin123"), sara = await login("sara@uni.edu", "stud123");
  const d = await data(sara);
  const free = d.courses.find((c) => c.tid && !d.enr.some((e) => e.cid === c.id));
  assert.equal((await call("POST", "/enrollments", { studentId: d.me.id, courseId: free.id }, sara)).status, 201);
  assert.equal((await call("POST", "/enrollments", { studentId: d.me.id, courseId: free.id }, sara)).status, 409);
  assert.equal((await call("POST", "/enrollments", { studentId: d.me.id + 1, courseId: free.id }, sara)).status, 403);
  const teacher = (await data(admin)).users.find((u) => u.id === free.tid);
  const text = `Sara Ahmed enrolled in ${free.code}`;
  const tn = await call("GET", "/notifications", null, await login(teacher.email, "teach123"));
  assert.ok(tn.body.some((n) => n.t.startsWith(text)));
  const an = await call("GET", "/notifications", null, admin);
  assert.ok(an.body.some((n) => n.t.startsWith(text)));
  assert.equal((await call("POST", "/notifications/read", null, admin)).status, 200);
  assert.ok((await call("GET", "/notifications", null, admin)).body.every((n) => n.r === 1));
});

test("administrators can post and delete announcements", async () => {
  const admin = await login("admin@uni.edu", "admin123");
  const made = await call("POST", "/announcements", { text: "Library closes early today." }, admin);
  assert.equal(made.status, 201);
  assert.equal((await call("POST", "/announcements", { text: "x" }, await login("student@uni.edu", "stud123"))).status, 403);
  assert.equal((await call("DELETE", "/announcements/" + made.body.id, null, admin)).status, 200);
});
