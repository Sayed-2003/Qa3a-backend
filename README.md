# Qa3a Backend - Classroom Booking API

## Phase 1: Authentication and Roles

Roles: `student` (default on sign up), `instructor`, `admin`.
Nobody can sign up as admin. Create the first admin with `npm run seed:admin`, then the admin promotes users from the Manage Users page.

    npm install
    cp .env.example .env      # then put your MONGODB_URI and JWT_SECRET
    npm run seed:admin        # one time only
    npm run dev

| Method | Route | Who |
|---|---|---|
| POST | /auth/sign-up | anyone (always becomes student), body { username, email, password } |
| POST | /auth/sign-in | anyone, returns accessToken + user with role |
| GET | /auth/me | logged in |
| GET | /users | admin |
| PUT | /users/:id/role | admin, body { "role": "instructor" } |
| PUT | /users/:id/status | admin, body { "isActive": false } |

Protect any future route like this:

    router.post('/', verifyToken, authorizeRoles('admin'), async (req, res) => { ... })
    router.post('/', verifyToken, authorizeRoles('student', 'instructor'), async (req, res) => { ... })

Note: the role is saved inside the token, so after an admin changes someone's role, that user must sign in again to get the new role.

## Classrooms and bookings

| Method | Route | Who |
|---|---|---|
| GET | /classrooms/:id/availability?date=YYYY-MM-DD | anyone |
| POST | /bookings | logged in |
| GET | /bookings/me | logged in |
| GET | /bookings?status=pending | admin |
| PUT | /bookings/:id/approve | admin |
| PUT | /bookings/:id/reject | admin |
| PUT | /bookings/:id/cancel | booking owner |

Availability returns booked slots and contiguous free gaps in the 08:00-22:00 UTC operating window. Pending and approved bookings occupy time; classrooms under maintenance have no free slots. Booking times use `HH:mm` and must fit within that window.

## Attendance

One record = one user in one classroom on one day (a user can't have two records for the same classroom and day).
Status: `present`, `late`, `absent`. Method: `qr` (the user checked himself in) or `manual` (marked by instructor/admin).

| Method | Route | Who |
|---|---|---|
| POST | /attendance/check-in | student, instructor. body { classroom, notes? }. Checks you in for today, 409 if already checked in |
| GET | /attendance/me | logged in, my attendance history |
| POST | /attendance | instructor, admin. body { user, classroom, date?, status?, notes? } |
| GET | /attendance?classroom=&date=&user=&status= | instructor, admin |
| PUT | /attendance/:id | instructor, admin. body { status?, notes? } |
| DELETE | /attendance/:id | admin |
