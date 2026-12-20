const Booking = require("../models/Booking")
const Classroom = require("../models/Classroom")

const MAX_TRIES = 5

function findConflict(classroomId, oneBooking) {
  const dayEnd = new Date(oneBooking.date)
  dayEnd.setUTCHours(23, 59, 59, 999)
  return Booking.findOne({
    classroom: classroomId,
    date: { $gte: oneBooking.date, $lte: dayEnd },
    status: { $in: ["pending", "approved"] },
    startTime: { $lt: oneBooking.endTime },
    endTime: { $gt: oneBooking.startTime },
  })
}

async function createBookingsSafely(classroomId, bookingsData) {
  for (let tryNumber = 0; tryNumber < MAX_TRIES; tryNumber++) {
    const foundClassroom = await Classroom.findById(classroomId)
    const version = foundClassroom.bookingVersion || 0

    for (const oneBooking of bookingsData) {
      const foundConflict = await findConflict(classroomId, oneBooking)
      if (foundConflict) return { conflict: foundConflict, failedBooking: oneBooking }
    }

    const createdBookings = await Booking.insertMany(bookingsData)

    const versionFilter = version === 0 ? { $in: [0, null] } : version
    const lockResult = await Classroom.updateOne(
      { _id: classroomId, bookingVersion: versionFilter },
      { $inc: { bookingVersion: 1 } },
    )
    if (lockResult.modifiedCount === 1) return { createdBookings }

    await Booking.deleteMany({ _id: { $in: createdBookings.map((oneCreated) => oneCreated._id) } })
  }

  return { busy: true }
}

module.exports = { createBookingsSafely, findConflict }
