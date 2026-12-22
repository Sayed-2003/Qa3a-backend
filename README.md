# Qa3a Backend

Qa3a helps instructors reserve campus rooms and run classes. The API keeps **classes** and **classrooms** separate. A class has an instructor and a student roster. A classroom is a physical space with a capacity and a booking calendar. An instructor can take attendance or start a video call without reserving a room.

The [React frontend](https://github.com/Sayed-2003/Qa3a-frontend) uses this Express API and a Socket.IO server on the same port. MongoDB stores application data through Mongoose. The server uses bcrypt for passwords, JWTs for authentication, and Multer and Cloudinary for room photos.

## Getting started

Use Node.js 22.13+ on the 22.x line, npm, Git, and a local MongoDB instance or Atlas database.

```bash
git clone https://github.com/Sayed-2003/Qa3a-backend.git
cd Qa3a-backend
npm i
```

Create `.env` beside `server.js`. Replace both secret placeholders before running the seed script. Use a unique admin username and keep this file out of Git.

```dotenv
MONGODB_URI=mongodb://127.0.0.1:27017/qa3a
JWT_SECRET=replace_with_a_long_random_secret
PORT=3000
CLIENT_URL=http://localhost:5173
TIME_ZONE=Asia/Bahrain
ADMIN_USERNAME=campusadmin
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=replace_with_a_unique_password
```

For classroom photo uploads, also set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` on the server.

```bash
npm run seed:admin
npm run dev
```

The seed script creates the first admin once. It skips existing usernames. Open [the classroom list](http://localhost:3000/classrooms) to check the connection. An empty array is valid on a new database.

Use `npm start` to run without Nodemon and `npm test -- --runInBand` to run the Jest suite. For a database with the legacy classroom/day attendance index, review `scripts/migrateAttendanceIndex.js` and run `npm run migrate:attendance` once to migrate the index.

## Accounts and access

All paths below are relative to `http://localhost:3000`. Send JSON unless uploading a photo. Protected requests need an `Authorization: Bearer <accessToken>` header. Tokens expire after one hour. The HTTP middleware checks the current role and account status in MongoDB on each protected request.

| Method | Path | Access and purpose |
| --- | --- | --- |
| POST | `/auth/sign-up` | Public. Send `username`, `email` and `password` to create a student |
| POST | `/auth/sign-in` | Public. Send `username` and `password` for an `accessToken` and user details |
| GET | `/auth/me` | Signed-in user’s profile |
| GET | `/users` | Admin lists accounts |
| PUT | `/users/:id/role` | Admin sets `role`, for example `instructor` |
| PUT | `/users/:id/status` | Admin sets `isActive` |

## Classes and attendance

Admins create classes with `name`, `code`, an `instructor` ID and a `students` array of IDs. The assigned instructor can save one attendance sheet per class per campus day. Booking attendance uses separate records tied to approved reservations.

| Method | Path | Access and purpose |
| --- | --- | --- |
| GET | `/classes`, `/classes/:id` | Admins see all classes. Students and instructors see their own |
| POST | `/classes` | Admin creates a class |
| PUT, DELETE | `/classes/:id` | Admin updates or removes a class |
| POST | `/classes/:id/announcements` | Assigned instructor posts `text` |
| GET, PUT | `/classes/:id/attendance` | Assigned instructor reads or saves today’s `date` and `marks` |
| GET | `/attendance/me` | Signed-in user reads personal attendance |
| POST | `/attendance/check-in`, `/attendance/qr-check-in` | Student or instructor checks in |
| GET | `/attendance/booking/:id` | Booking owner or admin reads booking attendance |
| GET, POST | `/attendance` | Instructor or admin lists or creates records |
| PUT | `/attendance/:id` | Instructor or admin edits a record |
| DELETE | `/attendance/:id` | Admin removes a record |
| GET, PUT | `/attendance/qr-code/:id` | Admin reads or updates a QR code |
| GET | `/attendance/session/:id` | Instructor or admin reads a session, subject to ownership checks |

The frontend’s instructor report requests `GET /classes/records/directory`. This backend has no handler for that path. The daily sheet is available through `/classes/:id/attendance`.

## Classrooms and bookings

| Method | Path | Access and purpose |
| --- | --- | --- |
| GET | `/classrooms`, `/classrooms/:id` | Public room list and details |
| GET | `/classrooms/:id/availability?date=YYYY-MM-DD` | Public booked slots and free intervals |
| POST | `/classrooms` | Admin creates a room |
| PUT, DELETE | `/classrooms/:id` | Admin edits or removes a room |
| PUT | `/classrooms/:id/maintenance` | Admin changes maintenance status |
| POST | `/uploads/classroom-image` | Admin uploads a multipart `image` field, JPEG, PNG or WebP up to 5 MB |
| POST | `/bookings` | Signed-in user requests a slot |
| GET | `/bookings/me` | Signed-in user lists their bookings |
| GET | `/bookings?status=pending` | Admin reviews requests |
| PUT | `/bookings/:id/approve`, `/bookings/:id/reject` | Admin decides a request |
| PUT | `/bookings/:id/cancel` | Owner cancels a booking |
| PUT | `/bookings/series/:seriesId/approve` | Admin approves a series |
| PUT | `/bookings/series/:seriesId/cancel` | Owner cancels a series |
| POST, GET | `/waitlist` (POST), `/waitlist/me` (GET) | Signed-in user joins or lists their entries |
| DELETE | `/waitlist/:id` | Owner leaves the waitlist |

The frontend limits the booking page to instructors. The API checks for a signed-in account when creating a booking. For `POST /bookings`, use a real classroom ID and a future campus date.

```json
{
  "classroom": "<classroom ID>",
  "date": "2030-03-03",
  "startTime": "09:00",
  "endTime": "10:30",
  "purpose": "Database workshop",
  "attendees": 18,
  "repeatWeeks": 3
}
```

Bookings must fit within 08:00–22:00 campus time. Pending and approved requests block a slot. Rooms under maintenance have no free slots. `repeatWeeks` defaults to 1 and accepts 1–12. A conflict in any week blocks the series.

For an occupied slot, send the same fields without `repeatWeeks` to `POST /waitlist`. After cancellation or rejection, the first eligible person whose requested interval is free receives a pending booking and a notification.

## Communication and reporting

| Method | Path | Access and purpose |
| --- | --- | --- |
| GET | `/calls?classId=…` | Students and instructors list live calls for their classes. The filter is optional |
| POST | `/calls` | Assigned instructor sends `classId` and optionally `title` and `classroom` |
| GET | `/chat/:bookingId/messages` | Signed-in user requests message history |
| GET | `/notifications` | Personal notifications and unread count |
| PUT | `/notifications/:id/read`, `/notifications/read-all` | Mark one or all personal notifications as read |
| GET | `/analytics/summary?from=YYYY-MM-DD&to=YYYY-MM-DD` | Admin reviews usage, peak hours and attendance. Defaults to the last 30 days |

Socket.IO clients send the JWT in `auth.token`. Clients emit `join-room` with `roomId`, exchange WebRTC offers, answers and ICE candidates through `calling`, and emit `leave-room` on exit. Listen for `user-left` and `call-ended`. Media travels between peers. Rooms live in memory, so a server restart ends active calls. Networks that block direct connections may require a TURN relay.

## Data model

| Models | What they store |
| --- | --- |
| `User`, `Class` | Accounts, roles, teaching assignments, rosters and announcements |
| `Classroom`, `Booking`, `WaitlistEntry` | Physical rooms, reservations and requests for occupied slots |
| `ClassAttendance`, `Attendance` | Daily class sheets and individual booking attendance |
| `ChatMessage`, `VideoChatMessage`, `Notification` | Messages and personal alerts |

## Credits

Developed by Sayed Ali, Sayed Baqer and Mohammed. The video implementation adapts [Emil Shiju’s WebRTC and Socket.IO tutorial](https://dev.to/emilshiju/building-a-real-time-video-chat-app-with-webrtc-socketio-nodejs-and-react--2e42) for group calls.
