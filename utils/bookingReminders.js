const Booking = require("../models/Booking")
const { campusNow, campusDayStart } = require("./campusTime")
const { formatTime } = require("./bookingTime")
const { describeBooking, notifyUser } = require("./notify")

const REMIND_MINUTES_BEFORE = 60

async function sendBookingReminders() {
  try {
    const now = campusNow()
    const nowMinutes = now.getUTCHours() * 60 + now.getUTCMinutes()
    const soonBookings = await Booking.find({
      status: "approved",
      reminderSent: { $ne: true },
      date: campusDayStart(),
      startTime: { $gt: formatTime(nowMinutes), $lte: formatTime(Math.min(nowMinutes + REMIND_MINUTES_BEFORE, 1439)) },
    }).populate("classroom", "name")

    for (const oneBooking of soonBookings) {
      await notifyUser(oneBooking.user, `Reminder: your booking for ${describeBooking(oneBooking, oneBooking.classroom?.name)} starts soon`, "/my-bookings")
      oneBooking.reminderSent = true
      await oneBooking.save()
    }
  } catch (err) {
    console.error(err)
  }
}

function startBookingReminders() {
  sendBookingReminders()
  setInterval(sendBookingReminders, 5 * 60 * 1000).unref()
}

module.exports = { startBookingReminders, sendBookingReminders }
