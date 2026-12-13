// imports
const connectToDB = require('./config/db.js')
const express = require("express") //importing express package
const app = express() // creates a express application
const dotenv = require("dotenv").config() //this allows me to use my .env values in this file
const morgan = require('morgan')
const cors = require('cors')
const errorHandler = require('./middleware/errorHandler')
const { standardLimiter } = require('./middleware/rateLimiters')

// Routes Import
const authRoutes = require('./routes/auth.routes')
const classroomRoutes = require('./routes/classroom.routes')
const usersRoutes = require('./routes/users.routes')
const attendanceRoutes = require('./routes/attendance.routes')
const bookingRoutes = require('./routes/booking.routes')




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



// Error handler (must be after the routes)
app.use(errorHandler)


// connect to database and listen on Port 3000
async function startServer() {
    const PORT = process.env.PORT || 3000;
    await connectToDB();

    app.listen(PORT, () => {
        console.log(`App is running on port ${PORT}`);
    });
}
startServer();