# System Design

## 1. Architecture
```mermaid
flowchart LR
  B[Browser: HTML, CSS, JavaScript] -- HTTPS and JSON --> E[Express server]
  E --> A[Authentication: bcrypt and JWT]
  E --> R[Role checks]
  E --> D[(SQLite database)]
  E --> S[Static files: public/]
```
The browser stores the token for the session and sends it in the `Authorization` header. The server verifies the token, loads the user from the database, checks the role, and only then runs the request.

## 2. Database design
```mermaid
erDiagram
  USERS ||--o{ COURSES : teaches
  USERS ||--o{ ENROLLMENTS : "student enrolls"
  COURSES ||--o{ ENROLLMENTS : has
  COURSES ||--o{ ASSESSMENTS : "graded by"
  ASSESSMENTS ||--o{ SCORES : receives
  USERS ||--o{ SCORES : earns
  COURSES ||--o{ ATTENDANCE : "class dates"
  USERS ||--o{ ATTENDANCE : "present or absent"
  USERS ||--o{ NOTIFICATIONS : receives
  USERS { int id PK
    text name
    text email UK
    text password_hash
    text role }
  COURSES { int id PK
    text code UK
    text name
    int credits
    int teacher_id FK }
  ENROLLMENTS { int id PK
    int student_id FK
    int course_id FK }
  ASSESSMENTS { int id PK
    int course_id FK
    text title
    text type
    real max_marks
    real weight }
  SCORES { int id PK
    int assessment_id FK
    int student_id FK
    real marks }
  ATTENDANCE { int id PK
    int course_id FK
    int student_id FK
    text class_date
    int present }
  ANNOUNCEMENTS { int id PK
    text text }
  NOTIFICATIONS { int id PK
    int user_id FK
    text text
    int is_read }
```
Eight tables. A student's final percentage is the weighted average of the graded assessments, and attendance is calculated from one record per student per class date. `SCORES` has a unique pair (assessment, student) and `ATTENDANCE` a unique triple (course, student, date), so saving the same date again updates instead of counting twice.

## 3. Role matrix
| Action | Administrator | Teacher | Student |
|---|---|---|---|
| Sign in | Yes | Yes | Yes |
| Manage users and courses | Yes | No | No |
| Enroll students | Any student | No | Self only |
| Add assessments, enter marks, take attendance by date | No | Own courses | No |
| Post announcements | Yes | No | No |
| View all data | Yes | Own courses | Own records |
| View transcript | Any student | No | Own |

## 4. Business rules
- Grade points: A (85 and above) = 4, B (75 to 84) = 3, C (65 to 74) = 2, D (50 to 64) = 1, below 50 = 0.
- Course total = sum of (score ÷ maximum marks × weight) for graded assessments, divided by the weight of those assessments. Assessment weights in a course may not exceed 100%.
- GPA = sum of (grade points × credits) ÷ sum of credits, for courses with marks.
- Warning when GPA is below 2.00 or overall attendance is below 75%.
- Academic standing: Dean's list at 3.50 or above, probation below 2.00, otherwise good standing.

## 5. Security design
| Threat | Protection |
|---|---|
| Stolen database | Passwords stored as bcrypt hashes |
| Forged sessions | Signed JWT with expiry, secret from environment |
| Unauthorized access | Role check on every protected route, ownership check for marks and attendance |
| SQL injection | Parameterised queries only |
| Password guessing | Limit of 8 attempts per email per minute |
| Data leakage | Responses are filtered by role and never include password hashes |
| Common web attacks | `helmet` security headers, request size limit |

## 6. Key flow: teacher saves marks
```mermaid
sequenceDiagram
  participant T as Teacher browser
  participant S as Server
  participant D as Database
  T->>S: PUT /api/scores (token, course, list of marks)
  S->>S: Verify token and role
  S->>D: Does this teacher own the course?
  D-->>S: yes
  S->>D: Validate maximum marks, save scores, notify students
  S-->>T: 200 ok
  T->>S: GET /api/bootstrap
  S-->>T: Updated data
```

## 7. Deployment
Single Node.js web service on Render. Build: `npm install`. Start: `npm start`. Health check: `/api/health`. Environment variable: `JWT_SECRET`. GitHub Actions runs the tests on each push.
