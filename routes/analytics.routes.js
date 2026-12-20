const router = require("express").Router()
const verifyToken = require("../middleware/verifyToken")
const authorizeRoles = require("../middleware/authorizeRoles")
const Booking = require("../models/Booking")
const Attendance = require("../models/Attendance")
const Classroom = require("../models/Classroom")
const User = require("../models/User")
const { OPERATING_HOURS, parseTime } = require("../utils/bookingTime")
const { campusNow, campusToday } = require("../utils/campusTime")

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
const DAY_MS = 24 * 60 * 60 * 1000

router.use(verifyToken, authorizeRoles("admin"))

function isDateText(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T00:00:00.000Z`).getTime())
}

function bookingHours(oneBooking) {
  return (parseTime(oneBooking.endTime) - parseTime(oneBooking.startTime)) / 60
}


router.get("/summary", async (req, res) => {
  try {
    const to = isDateText(req.query.to) ? req.query.to : campusToday()
    const defaultFrom = new Date(new Date(`${to}T00:00:00.000Z`).getTime() - 29 * DAY_MS).toISOString().slice(0, 10)
    const from = isDateText(req.query.from) ? req.query.from : defaultFrom

    if (from > to) {
      return res.status(400).json({ message: "The start date must be before the end date" })
    }

    const fromDate = new Date(`${from}T00:00:00.000Z`)
    const toDate = new Date(`${to}T23:59:59.999Z`)
    const days = Math.round((new Date(`${to}T00:00:00.000Z`) - fromDate) / DAY_MS) + 1

    const allBookings = await Booking.find({ date: { $gte: fromDate, $lte: toDate } })
      .populate("classroom", "name")
      .populate("user", "username")
    const approvedBookings = allBookings.filter((oneBooking) => oneBooking.status === "approved")

    const bookingTotals = { total: allBookings.length, approved: 0, pending: 0, rejected: 0, cancelled: 0 }
    allBookings.forEach((oneBooking) => {
      bookingTotals[oneBooking.status] = bookingTotals[oneBooking.status] + 1
    })

    const allUsers = await User.find().select("role")
    const userTotals = { total: allUsers.length, student: 0, instructor: 0, admin: 0 }
    allUsers.forEach((oneUser) => {
      userTotals[oneUser.role] = userTotals[oneUser.role] + 1
    })

    const allClassrooms = await Classroom.find().select("name status")
    const classroomTotals = {
      total: allClassrooms.length,
      maintenance: allClassrooms.filter((oneClassroom) => oneClassroom.status === "maintenance").length,
    }

    const allAttendance = await Attendance.find({ date: { $gte: fromDate, $lte: toDate } }).select("status booking")
    const attendanceTotals = { present: 0, late: 0, absent: 0 }
    allAttendance.forEach((oneAttendance) => {
      attendanceTotals[oneAttendance.status] = attendanceTotals[oneAttendance.status] + 1
    })
    const attendedCount = attendanceTotals.present + attendanceTotals.late
    const attendedRate = allAttendance.length === 0 ? 0 : Math.round((attendedCount / allAttendance.length) * 100)

    const now = campusNow()
    const checkedInBookingIds = new Set(
      allAttendance
        .filter((oneAttendance) => oneAttendance.status !== "absent")
        .map((oneAttendance) => oneAttendance.booking?.toString()),
    )
    const noShowBookings = approvedBookings
      .filter((oneBooking) => {
        const bookingEnd = new Date(oneBooking.date)
        bookingEnd.setUTCHours(0, parseTime(oneBooking.endTime), 0, 0)
        return bookingEnd < now && !checkedInBookingIds.has(oneBooking._id.toString())
      })
      .sort((first, second) => second.date - first.date)

    const roomStats = {}
    allClassrooms.forEach((oneClassroom) => {
      roomStats[oneClassroom._id.toString()] = { name: oneClassroom.name, bookings: 0, hours: 0 }
    })
    const hourStats = {}
    const dayStats = DAY_NAMES.map((day) => ({ day, bookings: 0 }))

    approvedBookings.forEach((oneBooking) => {
      const roomId = oneBooking.classroom?._id?.toString()
      if (roomStats[roomId]) {
        roomStats[roomId].bookings = roomStats[roomId].bookings + 1
        roomStats[roomId].hours = roomStats[roomId].hours + bookingHours(oneBooking)
      }
      const hour = `${oneBooking.startTime.slice(0, 2)}:00`
      hourStats[hour] = (hourStats[hour] || 0) + 1
      dayStats[new Date(oneBooking.date).getUTCDay()].bookings = dayStats[new Date(oneBooking.date).getUTCDay()].bookings + 1
    })

    const availableHours = days * ((OPERATING_HOURS.end - OPERATING_HOURS.start) / 60)
    const busiestRooms = Object.values(roomStats)
      .filter((oneRoom) => oneRoom.bookings > 0)
      .sort((first, second) => second.bookings - first.bookings || second.hours - first.hours)
      .slice(0, 10)
    const occupancy = Object.values(roomStats).map((oneRoom) => ({
      name: oneRoom.name,
      bookedHours: oneRoom.hours,
      availableHours,
      rate: Math.round((oneRoom.hours / availableHours) * 1000) / 10,
    }))
    const peakHours = Object.entries(hourStats)
      .sort(([first], [second]) => first.localeCompare(second))
      .map(([hour, bookings]) => ({ hour, bookings }))

    res.status(200).json({
      range: { from, to, days },
      totals: { bookings: bookingTotals, users: userTotals, classrooms: classroomTotals },
      attendance: { ...attendanceTotals, attendedRate },
      noShows: {
        total: noShowBookings.length,
        recent: noShowBookings.slice(0, 10).map((oneBooking) => ({
          _id: oneBooking._id,
          room: oneBooking.classroom?.name || "-",
          date: oneBooking.date,
          startTime: oneBooking.startTime,
          endTime: oneBooking.endTime,
          purpose: oneBooking.purpose,
          bookedBy: oneBooking.user?.username,
        })),
      },
      busiestRooms,
      peakHours,
      peakDays: dayStats,
      occupancy,
    })
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: "Internal Server Error" })
  }
})

module.exports = router
