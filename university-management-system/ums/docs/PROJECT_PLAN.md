# Project Plan

## 1. Goal
Build a secure web application that lets a university manage academic records for administrators, teachers and students, and warns about students who are falling behind.

## 2. Scope
**In scope:** sign in, role-based access, users, courses, enrollments, assessments, scores, dated attendance, notifications, announcements, GPA calculation, early warnings, transcript, GPA simulator, REST API, database, automated tests, documentation, GitHub repository and live deployment.

**Out of scope:** online payments, timetable scheduling, email notifications, AI features.

## 3. Users and roles
| Role | Needs |
|---|---|
| Administrator | Maintain users and courses, enroll students, announce news, monitor students at risk |
| Teacher | Enter marks and attendance for their own courses, see who needs help |
| Student | See results, GPA and attendance, get warnings, request a transcript, plan grades |

## 4. Requirements
**Functional**
1. Users sign in with email and password.
2. Each role sees and does only what it is allowed to.
3. Administrators create and delete users and courses and enroll students.
4. Teachers create assessments (quizzes, assignments, exams) with maximum marks and weights, save marks with an explicit Save button, and record attendance for a chosen class date, for their own courses only.
5. Teachers and administrators are notified when a student enrolls, and students are notified when marks are posted.
6. The system calculates GPA on a 4.00 scale weighted by credits.
7. The system warns when GPA is below 2.00 or attendance is below 75%.
8. Students can view a transcript and simulate future GPA.

**Non-functional:** passwords are hashed, all inputs are validated, the interface works on phones and desktops, the API responds in under one second for normal use, and tests run automatically.

## 5. Work breakdown and timeline
| Week | Work | Result |
|---|---|---|
| 1 | Requirements, roles, user stories, wireframes | This plan, role matrix |
| 2 | Database design and API design | ER diagram, endpoint list |
| 3 | Backend: authentication, users, courses, enrollments | Working API |
| 4 | Backend: marks, attendance, announcements; frontend screens | Role dashboards |
| 5 | GPA, warnings, transcript, simulator; automated tests | Tested features |
| 6 | Documentation, GitHub, deployment, demo rehearsal | Live system |

## 6. Grading criteria mapping
| Criterion | Weight | Evidence |
|---|---|---|
| Project planning | 20% | This document, commit history, issues |
| System design | 10% | `docs/SYSTEM_DESIGN.md` diagrams and tables |
| Development and implementation | 50% | Frontend, backend, database, APIs, authentication, authorization, features |
| Deployment | 20% | Live URL, GitHub repository, CI, README |

## 7. Risks
| Risk | Effect | Response |
|---|---|---|
| Data lost on free hosting | Demo data resets | Data is reseeded automatically; use a persistent disk if needed |
| Weak secrets in production | Accounts could be forged | Set a long random `JWT_SECRET` |
| Running out of time | Missing features | Core features first, extras last |

## 8. Testing plan
Automated API tests cover sign in, token checks, role permissions, validation, duplicate handling, marks, attendance and enrollment. Manual checks cover each role's screens on desktop and phone.
