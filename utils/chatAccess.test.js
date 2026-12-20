jest.mock("../models/Booking", () => ({ findById: jest.fn() }))
jest.mock("../models/User", () => ({ findById: jest.fn() }))
jest.mock("../models/Attendance", () => ({ exists: jest.fn() }))

const mongoose = require("mongoose")
const Booking = require("../models/Booking")
const User = require("../models/User")
const Attendance = require("../models/Attendance")
const { getChatAccess } = require("./chatSession")
const { campusNow } = require("./campusTime")

const bookingId = new mongoose.Types.ObjectId()
const instructorId = new mongoose.Types.ObjectId()
const userId = new mongoose.Types.ObjectId()

function mockBooking() {
  const date = campusNow()
  const minutes = date.getUTCHours() * 60 + date.getUTCMinutes()
  const time = (value) => `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`
  return {
    _id: bookingId,
    status: "approved",
    date,
    startTime: time(Math.max(0, minutes - 1)),
    endTime: time(Math.min(1439, minutes + 1)),
    user: { _id: instructorId, role: "instructor" },
  }
}

beforeEach(() => {
  jest.clearAllMocks()
  const query = { populate: jest.fn() }
  query.populate.mockReturnValueOnce(query).mockResolvedValueOnce(mockBooking())
  Booking.findById.mockReturnValue(query)
  Attendance.exists.mockResolvedValue(true)
})

test("does not trust an administrator role from a stale token", async () => {
  User.findById.mockReturnValue({ select: jest.fn().mockResolvedValue({ _id: userId, role: "student", isActive: true }) })
  Attendance.exists.mockResolvedValue(false)
  await expect(getChatAccess({ _id: userId, role: "admin" }, bookingId.toString())).rejects.toThrow("Check in")
})

test("rejects a disabled account even when its token is valid", async () => {
  User.findById.mockReturnValue({ select: jest.fn().mockResolvedValue({ _id: userId, role: "admin", isActive: false }) })
  await expect(getChatAccess({ _id: userId, role: "admin" }, bookingId.toString(), { history: true })).rejects.toThrow("disabled")
})

test("allows a checked-in student", async () => {
  User.findById.mockReturnValue({ select: jest.fn().mockResolvedValue({ _id: userId, role: "student", isActive: true }) })
  await expect(getChatAccess({ _id: userId }, bookingId.toString())).resolves.toMatchObject({ room: `class-chat:${bookingId}` })
})
