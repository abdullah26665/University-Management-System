# University Management System

A full-stack web application for managing students, teachers, courses, marks and attendance, with role-based access for administrators, teachers and students.

**Live demo:** https://university-management-system-9d5d5.containers.snapdeploy.app

Note: the free host sleeps when not used, so the first load may take 1 to 2 minutes.

## Demo accounts

| Role | Email | Password |
|---|---|---|
| Administrator | admin@uni.edu | admin123 |
| Teacher | teacher@uni.edu | teach123 |
| Student | student@uni.edu | stud123 |

## Features

- Secure login with hashed passwords and token-based sessions
- Role-based authorization on every API route
- Administrator: manage users, courses, enrollments and announcements
- Teacher: enter marks and take attendance for their own courses
- Student: marks, GPA, attendance, transcript and GPA simulator
- Automatic warnings for low GPA (below 2.00) and low attendance (below 75%)

## Technology

Frontend: HTML, CSS, JavaScript | Backend: Node.js and Express | Database: SQLite | Tests: Node test runner | Hosting: SnapDeploy (Docker)

## Documentation

- [Full project README](ums/README.md)
- [Project plan](ums/docs/PROJECT_PLAN.md)
- [System design](ums/docs/SYSTEM_DESIGN.md)
- [Source code](ums)
