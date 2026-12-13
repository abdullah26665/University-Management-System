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

test("health check responds", async () => assert.equal((await call("GET", "/health")).status, 200));

test("login succeeds with correct credentials and fails with wrong ones", async () => {
  const ok = await call("POST", "/auth/login", { email: "admin@uni.edu", password: "admin123" });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.role, "admin");
  assert.ok(ok.body.token);
  assert.equal((await call("POST", "/auth/login", { email: "admin@uni.edu", password: "wrong" })).status, 401);
});

test("protected routes need a valid token", async () => {
  assert.equal((await call("GET", "/bootstrap")).status, 401);
  assert.equal((await call("GET", "/bootstrap", null, "not-a-token")).status, 401);
});

test("responses never contain password hashes", async () => {
  const r = await call("GET", "/bootstrap", null, await login("admin@uni.edu", "admin123"));
  assert.ok(!JSON.stringify(r.body).includes("password"));
});

test("students only receive their own enrollments", async () => {
  const token = await login("student@uni.edu", "stud123");
  const r = await call("GET", "/bootstrap", null, token);
  assert.ok(r.body.enr.length > 0);
  assert.ok(r.body.enr.every((e) => e.sid === r.body.me.id));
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
  assert.ok(await login("new.student@uni.edu", "secret1"));
});

test("teachers can grade their own course but not another teacher's", async () => {
  const t1 = await login("teacher@uni.edu", "teach123");
  const t2 = await login("teacher2@uni.edu", "teach123");
  const data = (await call("GET", "/bootstrap", null, t1)).body;
  const e = data.enr[0];
  assert.equal((await call("PUT", "/grades", { courseId: e.cid, studentId: e.sid, marks: 91 }, t1)).status, 200);
  assert.equal((await call("PUT", "/grades", { courseId: e.cid, studentId: e.sid, marks: 91 }, t2)).status, 403);
  assert.equal((await call("PUT", "/grades", { courseId: e.cid, studentId: e.sid, marks: 150 }, t1)).status, 400);
  const after = (await call("GET", "/bootstrap", null, t1)).body.enr.find((x) => x.id === e.id);
  assert.equal(after.g, 91);
});

test("attendance increases the class total", async () => {
  const t1 = await login("teacher@uni.edu", "teach123");
  const before = (await call("GET", "/bootstrap", null, t1)).body.enr;
  const cid = before[0].cid;
  assert.equal((await call("POST", "/attendance", { courseId: cid, present: [before[0].sid] }, t1)).status, 200);
  const after = (await call("GET", "/bootstrap", null, t1)).body.enr.find((x) => x.id === before[0].id);
  assert.equal(after.t, before[0].t + 1);
  assert.equal(after.p, before[0].p + 1);
});

test("students can enroll themselves once, but not other students", async () => {
  const token = await login("sara@uni.edu", "stud123");
  const data = (await call("GET", "/bootstrap", null, token)).body;
  const free = data.courses.find((c) => !data.enr.some((e) => e.cid === c.id));
  assert.equal((await call("POST", "/enrollments", { studentId: data.me.id, courseId: free.id }, token)).status, 201);
  assert.equal((await call("POST", "/enrollments", { studentId: data.me.id, courseId: free.id }, token)).status, 409);
  assert.equal((await call("POST", "/enrollments", { studentId: data.me.id + 1, courseId: free.id }, token)).status, 403);
});

test("administrators can post and delete announcements", async () => {
  const admin = await login("admin@uni.edu", "admin123");
  const made = await call("POST", "/announcements", { text: "Library closes early today." }, admin);
  assert.equal(made.status, 201);
  assert.equal((await call("POST", "/announcements", { text: "x" }, await login("student@uni.edu", "stud123"))).status, 403);
  assert.equal((await call("DELETE", "/announcements/" + made.body.id, null, admin)).status, 200);
});
