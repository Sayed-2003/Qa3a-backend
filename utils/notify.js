const Notification = require("../models/Notification")
const User = require("../models/User")

function describeBooking(booking, classroomName) {
  const day = new Date(booking.date).toISOString().slice(0, 10)
  return `${classroomName || "the classroom"} on ${day} ${booking.startTime}-${booking.endTime}`
}

async function notifyUser(userId, message, link) {
  try {
    await Notification.create({ user: userId, message, link })
  } catch (err) {
    console.error(err)
  }
}

async function notifyAdmins(message, link) {
  try {
    const allAdmins = await User.find({ role: "admin", isActive: true }).select("_id")
    await Notification.insertMany(allAdmins.map((oneAdmin) => ({ user: oneAdmin._id, message, link })))
  } catch (err) {
    console.error(err)
  }
}

module.exports = { describeBooking, notifyUser, notifyAdmins }
