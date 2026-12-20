const mongoose = require("mongoose")
const Attendance = require("../models/Attendance")
const Booking = require("../models/Booking")
const User = require("../models/User")
const { toRealTime } = require("./campusTime")

const EARLY_ACCESS_MINUTES = 15
const LATE_ACCESS_MINUTES = 30

class ChatAccessError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function sessionWindow(booking) {
  const date = new Date(booking.date)
  const [startHours, startMinutes] = booking.startTime.split(":").map(Number)
  const [endHours, endMinutes] = booking.endTime.split(":").map(Number)

  if (
    Number.isNaN(date.getTime()) ||
    !Number.isInteger(startHours) ||
    !Number.isInteger(startMinutes) ||
    !Number.isInteger(endHours) ||
    !Number.isInteger(endMinutes)
  ) {
    return null
  }

  const start = toRealTime(new Date(Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
    startHours,
    startMinutes,
  )))
  const end = toRealTime(new Date(Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
    endHours,
    endMinutes,
  )))

  return {
    opensAt: new Date(start.getTime() - EARLY_ACCESS_MINUTES * 60 * 1000),
    closesAt: new Date(end.getTime() + LATE_ACCESS_MINUTES * 60 * 1000),
  }
}

function isSessionActive(booking, now = new Date()) {
  const window = sessionWindow(booking)
  return Boolean(window && now >= window.opensAt && now <= window.closesAt)
}

function chatRoomName(bookingId) {
  return `class-chat:${bookingId}`
}

async function getChatAccess(identity, bookingId, { history = false } = {}) {
  if (!mongoose.Types.ObjectId.isValid(bookingId)) {
    throw new ChatAccessError(400, "A valid class session is required")
  }

  const booking = await Booking.findById(bookingId)
    .populate("user", "username role")
    .populate("classroom", "name building")

  if (!booking) throw new ChatAccessError(404, "Class session not found")
  if (booking.status !== "approved") {
    throw new ChatAccessError(403, "Chat is only available for approved class sessions")
  }
  if (!['instructor', 'admin'].includes(booking.user?.role)) {
    throw new ChatAccessError(403, "Chat is only available for instructor-led class sessions")
  }
  const window = sessionWindow(booking)
  if (!window || (history ? new Date() < window.opensAt : !isSessionActive(booking))) {
    throw new ChatAccessError(403, "This class chat is not active right now")
  }

  const userId = identity?._id?.toString()
  if (!userId) throw new ChatAccessError(401, "You must be signed in to use class chat")
  const user = await User.findById(userId).select("username role isActive")
  if (!user || !user.isActive) throw new ChatAccessError(401, "Your account is disabled or unavailable")

  if (user.role === "admin") {
    return { booking, room: chatRoomName(booking._id) }
  }

  if (user.role === "instructor" && booking.user._id.toString() === userId) {
    return { booking, room: chatRoomName(booking._id) }
  }

  if (user.role === "student") {
    const hasCheckedIn = await Attendance.exists({
      booking: booking._id,
      student: userId,
      status: { $in: ["present", "late"] },
    })
    if (hasCheckedIn) return { booking, room: chatRoomName(booking._id) }
  }

  throw new ChatAccessError(403, "Check in to this class before joining its chat")
}

module.exports = {
  ChatAccessError,
  chatRoomName,
  getChatAccess,
  isSessionActive,
  sessionWindow,
}
