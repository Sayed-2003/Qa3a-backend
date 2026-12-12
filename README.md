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
