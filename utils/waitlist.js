const WaitlistEntry = require("../models/WaitlistEntry")
const Classroom = require("../models/Classroom")
const { parseTime } = require("./bookingTime")
const { campusNow } = require("./campusTime")
const { createBookingsSafely } = require("./safeBooking")
const { describeBooking, notifyUser, notifyAdmins } = require("./notify")

function entryStart(entry) {
  const moment = new Date(entry.date)
  moment.setUTCHours(0, parseTime(entry.startTime) || 0, 0, 0)
  return moment
}

async function promoteWaitlist(classroomId, date) {
  try {
    const dayStart = new Date(date)
    dayStart.setUTCHours(0, 0, 0, 0)
    const dayEnd = new Date(date)
    dayEnd.setUTCHours(23, 59, 59, 999)

    const foundClassroom = await Classroom.findById(classroomId)
    if (!foundClassroom || foundClassroom.status === "maintenance") return

    const waitingEntries = await WaitlistEntry.find({
      classroom: classroomId,
      date: { $gte: dayStart, $lte: dayEnd },
      status: "waiting",
    }).sort({ createdAt: 1 })

    const now = campusNow()
    for (const oneEntry of waitingEntries) {
      if (entryStart(oneEntry) <= now) {
        oneEntry.status = "expired"
        await oneEntry.save()
        continue
      }

      const result = await createBookingsSafely(classroomId, [{
        user: oneEntry.user,
        classroom: classroomId,
        date: oneEntry.date,
        startTime: oneEntry.startTime,
        endTime: oneEntry.endTime,
        purpose: oneEntry.purpose,
        attendees: oneEntry.attendees,
      }])
      if (!result.createdBookings) continue

      oneEntry.status = "booked"
      oneEntry.booking = result.createdBookings[0]._id
      await oneEntry.save()

      const details = describeBooking(oneEntry, foundClassroom.name)
      await notifyUser(oneEntry.user, `A spot opened up. Your waitlist request for ${details} is now a booking waiting for admin approval`, "/my-bookings")
      await notifyAdmins(`A waitlist request for ${details} became a new booking request`, "/admin/bookings")
    }
  } catch (err) {
    console.error(err)
  }
}

module.exports = { promoteWaitlist }
