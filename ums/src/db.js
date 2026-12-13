// Database layer: SQLite schema and demo data.
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");

function open(file = process.env.DB_PATH || "data.sqlite") {
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(`
    CREATE TABLE IF NOT EXISTS users(
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin','teacher','student')),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS courses(
      id INTEGER PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      credits INTEGER NOT NULL CHECK(credits BETWEEN 1 AND 6),
      teacher_id INTEGER REFERENCES users(id) ON DELETE SET NULL);
    CREATE TABLE IF NOT EXISTS enrollments(
      id INTEGER PRIMARY KEY,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      marks INTEGER CHECK(marks IS NULL OR marks BETWEEN 0 AND 100),
      present INTEGER NOT NULL DEFAULT 0,
      total INTEGER NOT NULL DEFAULT 0,
      UNIQUE(student_id, course_id));
    CREATE TABLE IF NOT EXISTS announcements(
      id INTEGER PRIMARY KEY,
      text TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  `);
  return db;
}

// Fills an empty database with demo users, courses, marks and attendance.
function seed(db) {
  if (db.prepare("SELECT COUNT(*) AS n FROM users").get().n) return;
  const cache = {};
  const hash = (p) => (cache[p] ||= bcrypt.hashSync(p, 10));
  const addUser = db.prepare("INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)");
  const user = (n, e, p, r) => addUser.run(n, e, hash(p), r).lastInsertRowid;

  user("Admin Office", "admin@uni.edu", "admin123", "admin");
  const teachers = ["Doctor Ayesha Khan", "Professor Imran Malik", "Doctor Sana Rauf", "Professor Kamran Ali", "Doctor Nadia Hussain", "Professor Faisal Mehmood"]
    .map((n, i) => user(n, i ? `teacher${i + 1}@uni.edu` : "teacher@uni.edu", "teach123", "teacher"));
  const names = ["Ali Raza", "Sara Ahmed", "Hamza Tariq", "Zainab Fatima", "Usman Sheikh", "Ayesha Siddiqui", "Bilal Hussain", "Maryam Nawaz", "Hassan Javed", "Fatima Noor", "Omar Farooq", "Hira Aslam", "Daniyal Butt", "Noor ul Ain", "Taha Mirza", "Iqra Saeed", "Saad Qureshi", "Rabia Chaudhry", "Faizan Ahmed", "Mahnoor Khan", "Shahzaib Rana", "Laiba Tariq", "Ahmad Raza", "Sidra Malik", "Zeeshan Haider", "Anam Shah", "Junaid Iqbal", "Komal Yousaf", "Rehan Akram", "Mehwish Ali", "Talha Mahmood"];
  const students = names.map((n, i) => user(n, i ? n.split(" ")[0].toLowerCase() + "@uni.edu" : "student@uni.edu", "stud123", "student"));

  const addCourse = db.prepare("INSERT INTO courses(code,name,credits,teacher_id) VALUES(?,?,?,?)");
  const courses = [
    ["CS101", "Introduction to Programming", 3, 0], ["EE201", "Circuit Analysis", 4, 1], ["MA101", "Calculus I", 3, 0],
    ["PH101", "Applied Physics", 3, 1], ["CS202", "Data Structures and Algorithms", 4, 0], ["EE301", "Electronic Devices and Circuits", 4, 2],
    ["CS303", "Database Systems", 3, 3], ["MA201", "Linear Algebra", 3, 4], ["HU101", "Communication Skills", 2, 5],
  ].map(([c, n, cr, t]) => addCourse.run(c, n, cr, teachers[t]).lastInsertRowid);

  // Deterministic marks and attendance so some students trigger the low GPA / attendance warnings.
  const addEnr = db.prepare("INSERT INTO enrollments(student_id,course_id,marks,present,total) VALUES(?,?,?,?,?)");
  students.forEach((s, i) => courses.forEach((c, j) => {
    if ((i + j) % 3 === 0 || (i % 2 && j === 4)) return;
    const total = 8 + ((i + j) % 3);
    const marks = Math.max(30, 50 + ((i * 7 + j * 11) % 46) - (i % 4 === 2 ? 28 : 0));
    const present = total - ((i + j) % 3) - (i % 4 === 1 ? 3 : 0);
    addEnr.run(s, c, marks, present, total);
  }));

  const note = db.prepare("INSERT INTO announcements(text) VALUES(?)");
  note.run("Students with attendance below 75% must meet their teacher.");
  note.run("Final examinations begin on 15 January. Check your timetable.");
}

module.exports = { open, seed };
