# Qa3a - Classroom Booking and Class Management Backend

## Overview

Qa3a is a campus platform where instructors reserve classrooms, students follow their classes, and admins manage rooms, bookings, and user accounts.

Instructors can request a room for one session or reserve the same time every week. If a room is already booked, they can join the waitlist. Students can read announcements, join live video calls, and check their attendance.

This repository contains the backend REST API built with Node.js, Express.js, MongoDB, and Mongoose. It also uses Socket.IO for real-time chat and video call signaling. Visitors can browse classrooms and check availability without signing in.

The React application is available in the [Qa3a frontend repository](https://github.com/Sayed-2003/Qa3a-frontend).

## Technologies Used

- JavaScript
- Node.js
- Express.js
- MongoDB
- Mongoose
- bcrypt
- JSON Web Tokens (jsonwebtoken)
- Socket.IO
- Multer
- Cloudinary
- CORS
- dotenv
- Morgan
- Express Rate Limit
- Nodemon
- Jest and Supertest

## Getting Started

To run the Qa3a backend locally, you need Node.js 22.13 or later, npm, Git, and a local MongoDB server or MongoDB Atlas connection string.

1. Clone the repository.

   ```bash
   git clone https://github.com/Sayed-2003/Qa3a-backend.git
   ```

2. Go into the project folder.

   ```bash
   cd Qa3a-backend
   ```

3. Install the dependencies.

   ```bash
   npm install
   ```

4. Create a `.env` file in the root of the project.

   ```env
   MONGODB_URI=mongodb://127.0.0.1:27017/qa3a
   JWT_SECRET=replace_with_a_long_random_secret
   PORT=3000
   CLIENT_URL=http://localhost:5173
   TIME_ZONE=Asia/Bahrain
   ADMIN_USERNAME=campusadmin
   ADMIN_EMAIL=admin@example.com
   ADMIN_PASSWORD=replace_with_a_unique_password
   ```

   Replace the JWT secret and admin password before starting the server. If you use Atlas, replace `MONGODB_URI` with your connection string. Set `CLIENT_URL` to the frontend origin and match `TIME_ZONE` to the frontend's `VITE_TIME_ZONE`.

5. Create the first admin account.

   ```bash
   npm run seed:admin
   ```

   The script skips existing usernames. Sign in as the admin to promote a registered student to instructor.

6. Start the application in development mode.

   ```bash
   npm run dev
   ```

   Use `npm start` to run without Nodemon or `npm test -- --runInBand` to run the Jest tests.

7. Open [http://localhost:3000/classrooms](http://localhost:3000/classrooms) in your browser or API client. The API returns a list of classrooms or an empty array if no rooms have been created.

8. Run the frontend separately or use an API client to test the routes below.

### Authentication

Send `username`, `email`, and `password` as JSON to `/auth/sign-up`. All new accounts start as students.

Send `username` and `password` to `/auth/sign-in` to receive an `accessToken` and the user's details. Include the token in the header of protected requests.

```http
Authorization: Bearer YOUR_ACCESS_TOKEN
```

Tokens expire after one hour. The server checks the user's current role and account status in MongoDB on each protected HTTP request.

### Image Uploads

Admins can upload classroom photos through `/uploads/classroom-image`.

- Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` in the backend `.env` file.
- Use `multipart/form-data` and name the file field `image`.
- Supported formats are JPEG, PNG, and WebP.
- The maximum file size is 5 MB.

## User Stories

- As a visitor, I want to browse classrooms and check when a room is free.
- As a student, I want to see my classes and read announcements from my instructors.
- As a student, I want to join a live call and review my attendance history.
- As an instructor, I want to reserve a classroom for one session or a weekly series.
- As an instructor, I want to join a waitlist when my preferred time is taken.
- As an instructor, I want to take attendance and start a video call for my class.
- As an admin, I want to assign instructors and students to classes.
- As an admin, I want to manage accounts, review booking requests, and mark rooms for maintenance.
- As an admin, I want to see which rooms and hours are busiest.

## Database Design

![Qa3a entity relationship diagram](./assets/ERD/Qa3a.drawio.png)

The database contains ten models.

| Model | Purpose |
|-------|---------|
| User | Stores usernames, email addresses, hashed passwords, roles, and account status |
| Class | Connects an instructor with enrolled students and stores class announcements |
| Classroom | Stores room location, capacity, equipment, photos, and maintenance status |
| Booking | Stores room reservations, approval decisions, and recurring series IDs |
| WaitlistEntry | Tracks requests for occupied time slots |
| ClassAttendance | Stores a daily attendance sheet for a class |
| Attendance | Records individual attendance for an approved booking |
| ChatMessage | Stores messages for a booked session |
| VideoChatMessage | Stores messages exchanged in a video room |
| Notification | Stores personal alerts and their read status |

All models include timestamps. A class can have one attendance sheet per campus day, even without a room booking. Booking attendance allows one record per student per booking.

For databases using the legacy classroom/day attendance index, review `scripts/migrateAttendanceIndex.js` and run `npm run migrate:attendance` once.

## Routes

The default API base URL is `http://localhost:3000`. Public routes can be used without a token. All other routes require a valid JWT.

### Authentication Routes

| Method | Route | Description | Access |
|--------|-------|-------------|--------|
| POST | `/auth/sign-up` | Create a student account | Public |
| POST | `/auth/sign-in` | Sign in and receive an access token | Public |
| GET | `/auth/me` | Get the current user’s profile | Signed-in user |

### User Routes

| Method | Route | Description | Access |
|--------|-------|-------------|--------|
| GET | `/users` | List user accounts | Admin |
| PUT | `/users/:id/role` | Change a user’s `role` | Admin |
| PUT | `/users/:id/status` | Enable or disable an account with `isActive` | Admin |

### Class Routes

| Method | Route | Description | Access |
|--------|-------|-------------|--------|
| GET | `/classes` | List classes available to the user | Signed-in user |
| GET | `/classes/:id` | Get a class and its roster | Class member or admin |
| GET | `/classes/:id/attendance` | Get today’s attendance sheet | Assigned instructor |
| PUT | `/classes/:id/attendance` | Save today’s `date` and `marks` | Assigned instructor |
| POST | `/classes/:id/announcements` | Post an announcement with `text` | Assigned instructor |
| POST | `/classes` | Create a class | Admin |
| PUT | `/classes/:id` | Update class details or membership | Admin |
| DELETE | `/classes/:id` | Delete a class | Admin |

To create a class, send `name`, `code`, an `instructor` ID, and a `students` array of user IDs.

### Classroom Routes

| Method | Route | Description | Access |
|--------|-------|-------------|--------|
| GET | `/classrooms` | List classrooms | Public |
| GET | `/classrooms/:id/availability` | Check booked and free slots with `?date=YYYY-MM-DD` | Public |
| GET | `/classrooms/:id` | Get classroom details | Public |
| POST | `/classrooms` | Create a classroom | Admin |
| PUT | `/classrooms/:id` | Edit a classroom | Admin |
| PUT | `/classrooms/:id/maintenance` | Change maintenance status | Admin |
| DELETE | `/classrooms/:id` | Delete a classroom | Admin |

### Image Upload Routes

| Method | Route | Description | Access |
|--------|-------|-------------|--------|
| POST | `/uploads/classroom-image` | Upload a classroom photo to Cloudinary | Admin |

### Booking Routes

| Method | Route | Description | Access |
|--------|-------|-------------|--------|
| POST | `/bookings` | Request a reservation | Signed-in user |
| GET | `/bookings/me` | Get personal bookings | Signed-in user |
| GET | `/bookings` | List bookings, optionally filtered by `?status=pending` | Admin |
| PUT | `/bookings/:id/approve` | Approve a booking | Admin |
| PUT | `/bookings/:id/reject` | Reject a booking | Admin |
| PUT | `/bookings/:id/cancel` | Cancel a booking | Booking owner |
| PUT | `/bookings/series/:seriesId/approve` | Approve a weekly series | Admin |
| PUT | `/bookings/series/:seriesId/cancel` | Cancel a weekly series | Booking owner |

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

### Waitlist Routes

| Method | Route | Description | Access |
|--------|-------|-------------|--------|
| POST | `/waitlist` | Join the waitlist for an occupied slot | Signed-in user |
| GET | `/waitlist/me` | Get personal waitlist entries | Signed-in user |
| DELETE | `/waitlist/:id` | Leave the waitlist | Entry owner |

For an occupied slot, send the same fields without `repeatWeeks` to `POST /waitlist`. After cancellation or rejection, the first eligible person whose requested interval is free receives a pending booking and a notification.

### Attendance Routes

| Method | Route | Description | Access |
|--------|-------|-------------|--------|
| POST | `/attendance/check-in` | Check in for a booking | Student or instructor who owns the booking |
| GET | `/attendance/me` | Get personal attendance history | Signed-in user |
| GET | `/attendance/booking/:id` | Get attendance for a booking | Booking owner or admin |
| POST | `/attendance` | Create a manual record | Instructor or admin |
| GET | `/attendance` | List attendance records | Instructor or admin |
| PUT | `/attendance/:id` | Edit a record | Instructor or admin |
| DELETE | `/attendance/:id` | Delete a record | Admin |
| GET | `/attendance/qr-code/:id` | Get a classroom check-in code | Admin |
| PUT | `/attendance/qr-code/:id` | Replace a classroom check-in code | Admin |
| POST | `/attendance/qr-check-in` | Check in using a QR code | Student or instructor |
| GET | `/attendance/session/:id` | View session attendance | Instructor who owns the booking or admin |

Attendance status can be `present`, `late`, or `absent`. The instructor report routes `/classes/records/directory` and `/classes/:id/records` are currently unavailable. Use `/classes/:id/attendance` for today’s class sheet.

### Video Call Routes

| Method | Route | Description | Access |
|--------|-------|-------------|--------|
| GET | `/calls` | List live calls for assigned classes, optionally filtered by `classId` | Student or instructor |
| POST | `/calls` | Start a call with `classId` and optional `title` and `classroom` | Assigned instructor |

Socket.IO clients send the JWT in `auth.token`. Clients emit `join-room` with `roomId`, exchange WebRTC offers, answers and ICE candidates through `calling`, and emit `leave-room` on exit. Listen for `user-left` and `call-ended`. Media travels between peers. Rooms live in memory, so a server restart ends active calls. Networks that block direct connections may require a TURN relay.

### Chat Routes

| Method | Route | Description | Access |
|--------|-------|-------------|--------|
| GET | `/chat/:bookingId/messages` | Get the message history for a booked session | Checked-in student, booking instructor, or admin |

### Notification Routes

| Method | Route | Description | Access |
|--------|-------|-------------|--------|
| GET | `/notifications` | Get personal notifications and unread count | Signed-in user |
| PUT | `/notifications/read-all` | Mark all notifications as read | Signed-in user |
| PUT | `/notifications/:id/read` | Mark one notification as read | Signed-in user |

### Analytics Routes

| Method | Route | Description | Access |
|--------|-------|-------------|--------|
| GET | `/analytics/summary` | Get booking, classroom, user, and attendance statistics | Admin |

Use `?from=YYYY-MM-DD&to=YYYY-MM-DD` to select a date range. The default is the last 30 days.

## Features

- Student registration and JWT authentication
- Role-based access for students, instructors, and admins
- Classroom availability, equipment details, and image uploads
- Weekly reservations with conflict checks and waitlist notifications
- Booking approvals, cancellations, and reminders
- Class rosters, announcements, and daily attendance sheets
- Manual and QR code check-ins for booked sessions
- Real-time chat and WebRTC video calls
- Room usage and attendance analytics

## Future Enhancements

- Instructor attendance reports across multiple class sessions
- Calendar integration for approved bookings
- Email notifications for booking decisions
- TURN support for calls on restricted networks

## Credits

- Developed by Sayed Ali, Sayed Baqer, and Mohammed.
- The video implementation adapts [Emil Shiju’s WebRTC and Socket.IO tutorial](https://dev.to/emilshiju/building-a-real-time-video-chat-app-with-webrtc-socketio-nodejs-and-react--2e42) for group calls.
- Thanks for Jameela, Sayed Hamed and Omar for their help in the project 
