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
| PUT | /bookings/series/:seriesId/approve | admin |
| PUT | /bookings/series/:seriesId/cancel | booking owner |

Send `repeatWeeks` (1-12) with POST /bookings to book the same time every week. All weeks are booked together: if one week conflicts, none are booked.

Availability returns booked slots and contiguous free gaps in the 08:00-22:00 operating window (Bahrain time). Pending and approved bookings occupy time; classrooms under maintenance have no free slots. Booking times use `HH:mm` and must fit within that window.

All booking dates and times are in the campus time zone. It is `Asia/Bahrain` by default; set `TIME_ZONE` in `.env` to change it.

## Waitlist

| Method | Route | Who |
|---|---|---|
| POST | /waitlist | logged in |
| GET | /waitlist/me | logged in |
| DELETE | /waitlist/:id | entry owner |

Users can join the waitlist only for a time that is already taken. When a booking at that time is cancelled or rejected, the first person on the waitlist whose time is now free gets a pending booking and a notification.

## Attendance

Attendance records are tied to an approved booking. One booking can have one attendance record.
Status: `present`, `late`, `absent`. Method: `qr` (the user checked himself in) or `manual` (marked by instructor/admin).

| Method | Route | Who |
|---|---|---|
| POST | /attendance/check-in | booking owner (student/instructor). body { booking, notes? }. Checks you in on the booking date |
| GET | /attendance/me | logged in, my attendance history |
| GET | /attendance/booking/:id | booking owner, instructor, admin |
| POST | /attendance | instructor, admin. body { booking, status?, notes? } |
| GET | /attendance?booking=&student=&classroom=&date=&user=&status= | instructor, admin |
| PUT | /attendance/:id | instructor, admin. body { status?, notes? } |
| DELETE | /attendance/:id | admin |

For existing databases, run `npm run migrate:attendance` once to replace the old per-classroom/day unique index. Existing records remain readable in `/attendance/me`, but only new records can be associated with bookings.

## Video calls

An instructor starts a video call and students join it. Built with WebRTC (the video goes straight from browser to browser) and Socket.IO (the server only passes the offer, answer and ICE candidate messages between browsers), based on [this tutorial](https://dev.to/emilshiju/building-a-real-time-video-chat-app-with-webrtc-socketio-nodejs-and-react--2e42). The tutorial is 1 to 1, so every person keeps one connection with every other person in the room (a mesh). This works well up to about 6 to 8 people.

Run `npm install` in the backend and the frontend after pulling (adds `socket.io` and `socket.io-client`).

| Method | Route | Who |
|---|---|---|
| GET | /calls | logged in, list of live calls |
| POST | /calls | instructor. body { title?, classroom? } returns { roomId, ... } |

Socket.IO (`socket/videoCall.js`). The client sends its JWT in `auth.token` and the server checks it before connecting.

| Event | Direction | What |
|---|---|---|
| join-room | client to server | { roomId }, the reply has the people already inside |
| calling | both ways | { type: offer / answer / candidate, to, sdp, candidate }, sent to one person only |
| leave-room | client to server | leave the call |
| user-left | server to client | remove that person's video |
| call-ended | server to client | the instructor ended the call |

Test on one computer: sign in as an instructor in a normal Chrome window, open Video Calls and press Start Call. Sign in as a student in an Incognito window and press Join. Allow the camera in both. The browser only allows the camera on `localhost` or `https`.

Limits: calls are kept in memory, so restarting the server or refreshing the instructor's page ends the call. A student can't join before the instructor. Only STUN servers are used, so some strict networks would also need a TURN server.

## Notifications

Users get a notification when an admin approves or rejects their booking, when their room is set to maintenance, and about an hour before an approved booking starts. Admins get one for every new booking request.

| Method | Route | Who |
|---|---|---|
| GET | /notifications | logged in, my latest 50 and the unread count |
| PUT | /notifications/:id/read | logged in, mark one as read |
| PUT | /notifications/read-all | logged in, mark all as read |

## Analytics

| Method | Route | Who |
|---|---|---|
| GET | /analytics/summary?from=YYYY-MM-DD&to=YYYY-MM-DD | admin. Defaults to the last 30 days. Returns booking, user, classroom and attendance totals, no-shows, busiest rooms, peak hours, busiest days and occupancy per room |
