// Database layer: SQLite schema and demo data.
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");

const TYPES = ["Quiz", "Assignment", "Midterm", "Final", "Project", "Lab"];

function open(file = process.env.DB_PATH || "data.sqlite") {
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(`
    CREATE TABLE IF NOT EXISTS users(
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin','teacher','student')), created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS courses(
      id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
      credits INTEGER NOT NULL CHECK(credits BETWEEN 1 AND 6),
      teacher_id INTEGER REFERENCES users(id) ON DELETE SET NULL);
    CREATE TABLE IF NOT EXISTS enrollments(
      id INTEGER PRIMARY KEY,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(student_id, course_id));
    CREATE TABLE IF NOT EXISTS assessments(
      id INTEGER PRIMARY KEY,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('Quiz','Assignment','Midterm','Final','Project','Lab')),
      max_marks REAL NOT NULL CHECK(max_marks > 0),
      weight REAL NOT NULL CHECK(weight > 0 AND weight <= 100));
    CREATE TABLE IF NOT EXISTS scores(
      id INTEGER PRIMARY KEY,
      assessment_id INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      marks REAL NOT NULL CHECK(marks >= 0), UNIQUE(assessment_id, student_id));
    CREATE TABLE IF NOT EXISTS attendance(
      id INTEGER PRIMARY KEY,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      class_date TEXT NOT NULL, present INTEGER NOT NULL CHECK(present IN (0,1)),
      UNIQUE(course_id, student_id, class_date));
    CREATE TABLE IF NOT EXISTS announcements(
      id INTEGER PRIMARY KEY, text TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS notifications(
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      text TEXT NOT NULL, is_read INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  `);
  return db;
}

// Fills an empty database with demo users, courses, assessments, scores and dated attendance.
function seed(db) {
  if (db.prepare("SELECT COUNT(*) AS n FROM users").get().n) return;
  const cache = {};
  const hash = (p) => (cache[p] ||= bcrypt.hashSync(p, 10));
  const addUser = db.prepare("INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)");
  const user = (n, e, p, r) => addUser.run(n, e, hash(p), r).lastInsertRowid;

  const admin = user("Admin Office", "admin@uni.edu", "admin123", "admin");
  const teachers = ["Doctor Ayesha Khan", "Professor Imran Malik", "Doctor Sana Rauf", "Professor Kamran Ali", "Doctor Nadia Hussain", "Professor Faisal Mehmood"]
    .map((n, i) => user(n, i ? `teacher${i + 1}@uni.edu` : "teacher@uni.edu", "teach123", "teacher"));
  const names = ["Ali Raza", "Sara Ahmed", "Hamza Tariq", "Zainab Fatima", "Usman Sheikh", "Ayesha Siddiqui", "Bilal Hussain", "Maryam Nawaz", "Hassan Javed", "Fatima Noor", "Omar Farooq", "Hira Aslam", "Daniyal Butt", "Noor ul Ain", "Taha Mirza", "Iqra Saeed", "Saad Qureshi", "Rabia Chaudhry", "Faizan Ahmed", "Mahnoor Khan", "Shahzaib Rana", "Laiba Tariq", "Ahmad Raza", "Sidra Malik", "Zeeshan Haider", "Anam Shah", "Junaid Iqbal", "Komal Yousaf", "Rehan Akram", "Mehwish Ali", "Talha Mahmood"];
  const students = names.map((n, i) => user(n, i ? n.split(" ")[0].toLowerCase() + "@uni.edu" : "student@uni.edu", "stud123", "student"));

  const addCourse = db.prepare("INSERT INTO courses(code,name,credits,teacher_id) VALUES(?,?,?,?)");
  const courseDefs = [
    ["CS101", "Introduction to Programming", 3, 0], ["EE201", "Circuit Analysis", 4, 1], ["MA101", "Calculus I", 3, 0],
    ["PH101", "Applied Physics", 3, 1], ["CS202", "Data Structures and Algorithms", 4, 0], ["EE301", "Electronic Devices and Circuits", 4, 2],
    ["CS303", "Database Systems", 3, 3], ["MA201", "Linear Algebra", 3, 4], ["HU101", "Communication Skills", 2, 5],
  ];
  const courses = courseDefs.map(([c, n, cr, t]) => addCourse.run(c, n, cr, teachers[t]).lastInsertRowid);

  // Every course has the same grading scheme (weights add up to 100). The final exam is not graded yet.
  const kinds = [["Quiz 1", "Quiz", 10, 10], ["Quiz 2", "Quiz", 10, 10], ["Assignment 1", "Assignment", 20, 20], ["Midterm Exam", "Midterm", 50, 20], ["Final Exam", "Final", 100, 40]];
  const addA = db.prepare("INSERT INTO assessments(course_id,title,type,max_marks,weight) VALUES(?,?,?,?,?)");
  const assess = courses.map((c) => kinds.map((k) => addA.run(c, ...k).lastInsertRowid));

  const dates = ["2026-11-02", "2026-11-04", "2026-11-09", "2026-11-11", "2026-11-16", "2026-11-18", "2026-11-23", "2026-11-25", "2026-11-30", "2026-12-02"];
  const addEnr = db.prepare("INSERT INTO enrollments(student_id,course_id) VALUES(?,?)");
  const addScore = db.prepare("INSERT INTO scores(assessment_id,student_id,marks) VALUES(?,?,?)");
  const addAtt = db.prepare("INSERT INTO attendance(course_id,student_id,class_date,present) VALUES(?,?,?,?)");
  const enrolled = [];
  students.forEach((s, i) => courses.forEach((c, j) => {
    if ((i + j) % 3 === 0 || (i % 2 && j === 4)) return;
    addEnr.run(s, c);
    enrolled.push([s, c]);
    // Deterministic results so some students trigger the low GPA / low attendance warnings.
    const target = Math.max(30, 50 + ((i * 7 + j * 11) % 46) - (i % 4 === 2 ? 28 : 0));
    kinds.slice(0, 4).forEach((k, n) => {
      const pct = Math.min(100, Math.max(0, target + ((i * 3 + n * 5 + j) % 9) - 4));
      addScore.run(assess[j][n], s, Math.round((k[2] * pct) / 100 * 2) / 2);
    });
    const total = 8 + ((i + j) % 3), absences = ((i + j) % 3) + (i % 4 === 1 ? 3 : 0), mult = total === 9 ? 5 : 3;
    for (let k = 0; k < total; k++) addAtt.run(c, s, dates[k], (k * mult + i + j) % total < absences ? 0 : 1);
  }));

  const note = db.prepare("INSERT INTO announcements(text) VALUES(?)");
  note.run("Students with attendance below 75% must meet their teacher.");
  note.run("Final examinations begin on 15 January. Check your timetable.");

  // A few sample notifications so the feature is visible on first run.
  const notify = db.prepare("INSERT INTO notifications(user_id,text) VALUES(?,?)");
  const name = (id) => names[students.indexOf(id)], code = (id) => courseDefs[courses.indexOf(id)][0];
  enrolled.slice(-3).forEach(([s, c]) => {
    notify.run(admin, `${name(s)} enrolled in ${code(c)}`);
    notify.run(teachers[courseDefs[courses.indexOf(c)][3]], `${name(s)} enrolled in ${code(c)}`);
  });
}

module.exports = { open, seed, TYPES };
