// imports
const connectToDB = require('./config/db.js')
const express = require("express") //importing express package
const http = require("http")
const { Server } = require("socket.io")
const app = express() // creates a express application
const dotenv = require("dotenv").config() //this allows me to use my .env values in this file
const morgan = require('morgan')
const cors = require('cors')
const errorHandler = require('./middleware/errorHandler')
const { standardLimiter } = require('./middleware/rateLimiters')
const { setupVideoCall } = require('./socket/videoCall')

// Routes Import
const authRoutes = require('./routes/auth.routes')
const classroomRoutes = require('./routes/classroom.routes')
const usersRoutes = require('./routes/users.routes')
const attendanceRoutes = require('./routes/attendance.routes')
const bookingRoutes = require('./routes/booking.routes')
const chatRoutes = require('./routes/chat.routes')
const configureClassChat = require('./socket/classChat')
const callsRoutes = require('./routes/calls.routes')
const notificationsRoutes = require('./routes/notifications.routes')
const analyticsRoutes = require('./routes/analytics.routes')
const waitlistRoutes = require('./routes/waitlist.routes')
const classesRoutes = require('./routes/classes.routes')
const uploadsRoutes = require('./routes/uploads.routes')
const { startBookingReminders } = require('./utils/bookingReminders')




// Middleware
app.use(
    cors({
        origin: process.env.CLIENT_URL || 'http://localhost:5173',
    })
);
app.use(express.json())
app.use(morgan('dev'))
app.use(standardLimiter)



// Routes
app.use('/auth',authRoutes)
app.use('/classrooms', classroomRoutes)
app.use('/users', usersRoutes)
app.use('/attendance', attendanceRoutes)
app.use('/bookings', bookingRoutes)
app.use('/chat', chatRoutes)
app.use('/calls', callsRoutes)
app.use('/notifications', notificationsRoutes)
app.use('/analytics', analyticsRoutes)
app.use('/waitlist', waitlistRoutes)
app.use('/classes', classesRoutes)
app.use('/uploads', uploadsRoutes)



// Error handler (must be after the routes)
app.use(errorHandler)


// connect to database and listen on Port 3000
async function startServer() {
    const PORT = process.env.PORT || 3000;
    await connectToDB();

    const server = http.createServer(app)
    const io = new Server(server, {
        cors: {
            origin: process.env.CLIENT_URL || 'http://localhost:5173',
            methods: ['GET', 'POST'],
        },
    })
    configureClassChat(io)
    setupVideoCall(io)
    startBookingReminders()

    server.listen(PORT, () => {
        console.log(`App is running on port ${PORT}`);
    });
}
startServer();
