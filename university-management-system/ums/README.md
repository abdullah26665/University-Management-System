# University Management System

A full-stack web application for managing students, teachers, courses, marks and attendance, with role-based access for **administrators**, **teachers** and **students**.

**Live demo:** _add your deployed URL here_  |  **Repository:** _add your GitHub URL here_

## Features

| Area | What it does |
|---|---|
| Authentication | Email and password sign in, passwords hashed with bcrypt, sessions with signed JWT tokens (8 hours) |
| Authorization | Every API route checks the user's role on the server (administrator, teacher, student) |
| Administrator | Manage users and courses, enroll students, post announcements, view any student's transcript, see top performers and students at risk |
| Teacher | Create assessments (quizzes, assignments, midterm, final, project, lab) with maximum marks and weights, enter marks and press Save, take attendance for a chosen class date, export marks to CSV, see class average and "At risk" badges |
| Student | View every quiz, assignment and exam score, GPA, dated attendance, browse and enroll in courses, one-click transcript, GPA simulator and target planner |
| Notifications | Teachers and administrators are notified when a student enrolls; students are notified when marks are posted or they are enrolled |
| Profile | Every user can change their own password |
| Early warnings | Automatic warning when GPA is below 2.00 or attendance is below 75% |
| Transcript | Formal transcript with credits earned, cumulative GPA, attendance and academic standing |

## Technology

- **Frontend:** HTML, CSS and vanilla JavaScript single-page app (`public/index.html`)
- **Backend:** Node.js and Express (`src/app.js`)
- **Database:** SQLite through `better-sqlite3` (`src/db.js`)
- **Security:** bcryptjs, jsonwebtoken, helmet, login rate limiting, input validation, parameterised SQL
- **Tests:** Node's built-in test runner (`tests/api.test.js`, 13 tests)
- **CI:** GitHub Actions runs the tests on every push

## Run locally

```bash
npm install
cp .env.example .env     # optional; set JWT_SECRET
npm start                # http://localhost:3000
npm test                 # run the automated tests
```

The database file is created and filled with demo data on first start.

## Demo accounts

| Role | Email | Password |
|---|---|---|
| Administrator | admin@uni.edu | admin123 |
| Teacher | teacher@uni.edu | teach123 |
| Student | student@uni.edu | stud123 |

More teachers are `teacher2@uni.edu` to `teacher6@uni.edu` (password `teach123`). Other students use their first name, for example `sara@uni.edu` (password `stud123`).

## REST API

All routes except `/api/health` and `/api/auth/login` need the header `Authorization: Bearer <token>`.

| Method and path | Role | Purpose |
|---|---|---|
| POST `/api/auth/login` | public | Sign in, returns a token |
| POST `/api/auth/password` | any | Change own password |
| GET `/api/bootstrap` | any | Data the signed-in user may see |
| POST `/api/users`, DELETE `/api/users/:id` | admin | Create and delete users |
| POST `/api/courses`, DELETE `/api/courses/:id` | admin | Create and delete courses |
| POST `/api/enrollments` | admin, student (self) | Enroll a student (teacher and admins are notified) |
| DELETE `/api/enrollments/:id` | admin | Remove an enrollment |
| POST `/api/assessments`, DELETE `/api/assessments/:id` | teacher (own course) | Add or delete a quiz, assignment, midterm, final, project or lab |
| PUT `/api/scores` | teacher (own course) | Save marks for many students at once (students are notified) |
| POST `/api/attendance` | teacher (own course) | Save attendance for one class date |
| POST `/api/announcements`, DELETE `/api/announcements/:id` | admin | Manage announcements |
| GET `/api/notifications`, POST `/api/notifications/read` | any | Read own notifications, mark them read |
| GET `/api/health` | public | Health check for the host |

## Documentation

- [Project plan](docs/PROJECT_PLAN.md): scope, requirements, timeline, risks
- [System design](docs/SYSTEM_DESIGN.md): architecture, database diagram, role matrix, security

## Deploy (Render)

1. Push this folder to a GitHub repository (see below).
2. On render.com choose **New, Blueprint** (or **Web Service**) and select the repository. `render.yaml` sets the build command, start command, health check and a generated `JWT_SECRET`.
3. After the deploy finishes, open the URL and sign in with a demo account.

SQLite is stored on the server's disk. On a free plan the disk is reset on each deploy, and the demo data is created again automatically. For permanent data, attach a persistent disk and set `DB_PATH` to a path on it.

## Push to GitHub

```bash
git init
git add .
git commit -m "University Management System"
git branch -M main
git remote add origin https://github.com/<your-username>/<repository>.git
git push -u origin main
```

## Project structure

```
server.js            starts the server
src/app.js           routes, authentication, authorization
src/db.js            database schema and demo data
public/index.html    frontend
tests/api.test.js    automated API tests
docs/                plan and design documents
render.yaml          deployment settings
.github/workflows/   continuous integration
```

## Notes

This project does not use AI features, so model integration, RAG and vector databases do not apply. Server request logs (method, path, status code and time) are printed to the console.
