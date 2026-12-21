const ClassAttendance = require("../models/ClassAttendance")
const router = require("express").Router()
const mongoose = require("mongoose")
const crypto = require("crypto")
const verifyToken = require("../middleware/verifyToken")
const authorizeRoles = require("../middleware/authorizeRoles")
const validateObjectId = require("../middleware/validateObjectId")
const Attendance = require("../models/Attendance")
const Booking = require("../models/Booking")
const Classroom = require("../models/Classroom")
const User = require("../models/User")
const { campusNow, campusNowMinutes } = require("../utils/campusTime")

const STATUSES = ["present", "late", "absent"]

router.use(verifyToken)


function startOfDay(dateInput) {
  const day = dateInput ? new Date(dateInput) : campusNow()
  if (Number.isNaN(day.getTime())) return null
  day.setUTCHours(0, 0, 0, 0)
  return day
}

function populateAttendance(query) {
  return query
    .populate({ path: "booking", select: "date startTime endTime purpose status user", populate: { path: "user", select: "username role" } })
    .populate("student", "username email role")
    .populate("user", "username email role")
    .populate("classroom", "name building")
    .populate("markedBy", "username")
}

async function ownsBooking(user, bookingId) {
  if (user.role === "admin") return true
  const foundBooking = await Booking.findById(bookingId).select("user")
  return Boolean(foundBooking && foundBooking.user.toString() === user._id.toString())
}

function handleError(res, err) {
  console.log(err)
  if (err.code === 11000) {
    return res.status(409).json({ message: "Attendance for this booking already exists" })
  }
  if (err.name === "ValidationError" || err.name === "CastError") {
    return res.status(400).json({ message: err.message })
  }
  return res.status(500).json({ message: "Internal Server Error" })
}


router.post("/check-in", authorizeRoles("student", "instructor"), async (req, res) => {
  try {
    const { booking: bookingId, notes } = req.body
    if (!mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({ message: "A valid booking id is required" })
    }

    const booking = await Booking.findById(bookingId)
    if (!booking) {
      return res.status(404).json({ message: "Booking not found" })
    }
    if (booking.user.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: "This booking does not belong to you" })
    }
    if (booking.status !== "approved") {
      return res.status(400).json({ message: "Only approved bookings can be checked in" })
    }

    const day = startOfDay(booking.date)
    if (!day || day.getTime() !== startOfDay().getTime()) {
      return res.status(400).json({ message: "Check-in is only available on the booking date" })
    }

    const now = new Date()
    const nowMinutes = campusNowMinutes()
    if (nowMinutes < minutesOf(booking.startTime) - 15) {
      return res.status(400).json({ message: "Check-in opens 15 minutes before the booking starts" })
    }
    if (nowMinutes > minutesOf(booking.endTime)) {
      return res.status(400).json({ message: "This booking has already ended" })
    }

    const room = await Classroom.findById(booking.classroom)
    if (!room) {
      return res.status(404).json({ message: "Classroom not found" })
    }
    if (room.status === "maintenance") {
      return res.status(400).json({ message: "Classroom is under maintenance" })
    }

    const attendance = await Attendance.create({
      booking: booking._id,
      student: booking.user,
      classroom: booking.classroom,
      user: booking.user,
      date: day,
      status: nowMinutes > minutesOf(booking.startTime) + 10 ? "late" : "present",
      checkInTime: now,
      method: "qr",
      notes,
    })

    res.status(201).json(attendance)
  } catch (err) {
    handleError(res, err)
  }
})


router.get("/me", async (req, res) => {
  try {
    const myAttendance = await populateAttendance(
      Attendance.find({
        $or: [{ student: req.user._id }, { user: req.user._id }],
      }).sort({ date: -1 }),
    )
    const sheets = await ClassAttendance.find(
      { "marks.student": req.user._id },
      { date: 1, className: 1, "marks.$": 1 },
    ).lean()
    const classRecords = sheets.map(({ _id, date, className, marks }) => ({
      _id, date, className, status: marks[0].status, method: "manual",
    }))
    res.json([...myAttendance, ...classRecords].sort((a, b) => b.date - a.date))
  } catch (err) {
    handleError(res, err)
  }
})

router.get("/booking/:id", validateObjectId, async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id)
    if (!booking) {
      return res.status(404).json({ message: "Booking not found" })
    }
    if (req.user.role !== "admin" && booking.user.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: "You are not allowed to view this booking's attendance" })
    }

    const attendance = await populateAttendance(
      Attendance.find({ booking: booking._id }).sort({ date: -1 }),
    )
    return res.status(200).json(attendance)
  } catch (err) {
    return handleError(res, err)
  }
})


router.post("/", authorizeRoles("instructor", "admin"), async (req, res) => {
  try {
    const { booking: bookingId, status, notes, student } = req.body

    if (!mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({ message: "A valid booking id is required" })
    }
    if (status && !STATUSES.includes(status)) {
      return res.status(400).json({ message: "Status must be present, late or absent" })
    }

    const booking = await Booking.findById(bookingId)
    if (!booking) {
      return res.status(404).json({ message: "Booking not found" })
    }
    if (booking.status !== "approved") {
      return res.status(400).json({ message: "Attendance can only be marked for approved bookings" })
    }

    if (req.user.role !== "admin" && booking.user.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: "You can only mark attendance for your own class" })
    }

    let foundPerson = null
    if (student) {
      const studentFilter = mongoose.Types.ObjectId.isValid(student)
        ? { _id: student }
        : { username: String(student).toLowerCase().trim() }
      foundPerson = await User.findOne(studentFilter)
      if (!foundPerson || foundPerson.role !== "student") {
        return res.status(404).json({ message: "Student not found" })
      }
    } else {
      foundPerson = await User.findById(booking.user)
      if (!foundPerson) {
        return res.status(404).json({ message: "User not found" })
      }
    }
    const room = await Classroom.findById(booking.classroom)
    if (!room) {
      return res.status(404).json({ message: "Classroom not found" })
    }

    const attendance = await Attendance.create({
      booking: booking._id,
      student: foundPerson._id,
      classroom: booking.classroom,
      user: foundPerson._id,
      date: startOfDay(booking.date),
      status: status || "present",
      checkInTime: status === "absent" ? undefined : new Date(),
      method: "manual",
      markedBy: req.user._id,
      notes,
    })

    res.status(201).json(attendance)
  } catch (err) {
    handleError(res, err)
  }
})


router.get("/", authorizeRoles("instructor", "admin"), async (req, res) => {
  try {
    const { booking, classroom, date, student, user, status } = req.query
    const filter = {}

    if (booking) {
      if (!mongoose.Types.ObjectId.isValid(booking)) return res.status(400).json({ message: "Invalid booking id" })
      filter.booking = booking
    }
    if (classroom) {
      if (!mongoose.Types.ObjectId.isValid(classroom)) return res.status(400).json({ message: "Invalid classroom id" })
      filter.classroom = classroom
    }
    if (student) {
      if (!mongoose.Types.ObjectId.isValid(student)) return res.status(400).json({ message: "Invalid student id" })
      filter.student = student
    }
    if (user) {
      if (!mongoose.Types.ObjectId.isValid(user)) return res.status(400).json({ message: "Invalid user id" })
      filter.user = user
    }
    if (date) {
      const day = startOfDay(date)
      if (!day) return res.status(400).json({ message: "Invalid date" })
      filter.date = day
    }
    if (status) {
      if (!STATUSES.includes(status)) return res.status(400).json({ message: "Status must be present, late or absent" })
      filter.status = status
    }

    if (req.user.role === "instructor") {
      const myBookingIds = await Booking.find({ user: req.user._id }).distinct("_id")
      if (filter.booking) {
        if (!myBookingIds.some((oneId) => oneId.toString() === filter.booking)) {
          return res.status(200).json([])
        }
      } else {
        filter.booking = { $in: myBookingIds }
      }
    }

    const allAttendance = await populateAttendance(
      Attendance.find(filter).sort({ date: -1, createdAt: -1 }),
    )
    res.status(200).json(allAttendance)
  } catch (err) {
    handleError(res, err)
  }
})


router.put("/:id", authorizeRoles("instructor", "admin"), validateObjectId, async (req, res) => {
  try {
    const { status, notes } = req.body
    const updates = {}

    if (status !== undefined) {
      if (!STATUSES.includes(status)) {
        return res.status(400).json({ message: "Status must be present, late or absent" })
      }
      updates.status = status
    }
    if (notes !== undefined) updates.notes = notes

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ message: "Send status or notes to update" })
    }

    updates.markedBy = req.user._id

    const foundAttendance = await Attendance.findById(req.params.id)
    if (!foundAttendance) {
      return res.status(404).json({ message: "Attendance not found" })
    }
    if (!(await ownsBooking(req.user, foundAttendance.booking))) {
      return res.status(403).json({ message: "You can only change attendance for your own class" })
    }

    const updatedAttendance = await populateAttendance(
      Attendance.findByIdAndUpdate(req.params.id, updates, { returnDocument: "after", runValidators: true }),
    )
    if (!updatedAttendance) {
      return res.status(404).json({ message: "Attendance not found" })
    }
    res.status(200).json(updatedAttendance)
  } catch (err) {
    handleError(res, err)
  }
})


router.delete("/:id", authorizeRoles("admin"), validateObjectId, async (req, res) => {
  try {
    const deletedAttendance = await Attendance.findByIdAndDelete(req.params.id)
    if (!deletedAttendance) {
      return res.status(404).json({ message: "Attendance not found" })
    }
    res.status(200).json({ message: "Attendance deleted", attendance: deletedAttendance })
  } catch (err) {
    handleError(res, err)
  }
})

function minutesOf(time) {
  const [hours, minutes] = time.split(":").map(Number)
  return hours * 60 + minutes
}


router.get("/qr-code/:id", authorizeRoles("admin"), validateObjectId, async (req, res) => {
  try {
    const foundClassroom = await Classroom.findById(req.params.id).select("+checkInCode").lean()
    if (!foundClassroom) {
      return res.status(404).json({ message: "Classroom not found" })
    }

    let checkInCode = foundClassroom.checkInCode
    if (!checkInCode) {
      checkInCode = crypto.randomBytes(16).toString("hex")
      await Classroom.updateOne({ _id: foundClassroom._id }, { checkInCode })
    }

    res.status(200).json({ classroom: { _id: foundClassroom._id, name: foundClassroom.name, building: foundClassroom.building }, checkInCode })
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: "Internal Server Error" })
  }
})


router.put("/qr-code/:id", authorizeRoles("admin"), validateObjectId, async (req, res) => {
  try {
    const checkInCode = crypto.randomBytes(16).toString("hex")
    const updatedClassroom = await Classroom.findByIdAndUpdate(req.params.id, { checkInCode }, { returnDocument: "after" })
    if (!updatedClassroom) {
      return res.status(404).json({ message: "Classroom not found" })
    }

    res.status(200).json({ classroom: { _id: updatedClassroom._id, name: updatedClassroom.name, building: updatedClassroom.building }, checkInCode })
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: "Internal Server Error" })
  }
})


router.post("/qr-check-in", authorizeRoles("student", "instructor"), async (req, res) => {
  try {
    const { classroom, code } = req.body

    if (!mongoose.Types.ObjectId.isValid(classroom) || !code) {
      return res.status(400).json({ message: "This QR code is not valid" })
    }

    const foundClassroom = await Classroom.findById(classroom).select("+checkInCode")
    if (!foundClassroom) {
      return res.status(404).json({ message: "Classroom not found" })
    }
    if (foundClassroom.checkInCode !== code) {
      return res.status(403).json({ message: "This QR code is old or wrong. Ask the admin for the new one" })
    }
    if (foundClassroom.status === "maintenance") {
      return res.status(400).json({ message: "Classroom is under maintenance" })
    }

    const today = startOfDay()
    const tomorrow = new Date(today)
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1)

    const todaysBookings = await Booking.find({
      user: req.user._id,
      classroom: foundClassroom._id,
      status: "approved",
      date: { $gte: today, $lt: tomorrow },
    })

    const now = new Date()
    const nowMinutes = campusNowMinutes()
    const currentBooking = todaysBookings.find((oneBooking) => {
      return nowMinutes >= minutesOf(oneBooking.startTime) - 15 && nowMinutes <= minutesOf(oneBooking.endTime)
    })

    let foundSession = currentBooking

    if (!foundSession && req.user.role === "student") {
      const roomBookings = await Booking.find({
        classroom: foundClassroom._id,
        status: "approved",
        date: { $gte: today, $lt: tomorrow },
      }).populate("user", "role")

      foundSession = roomBookings.find((oneBooking) => {
        const isClass = oneBooking.user && ["instructor", "admin"].includes(oneBooking.user.role)
        return isClass && nowMinutes >= minutesOf(oneBooking.startTime) - 15 && nowMinutes <= minutesOf(oneBooking.endTime)
      })
    }

    if (!foundSession) {
      return res.status(404).json({ message: `You have no approved booking or class in ${foundClassroom.name} right now. Check-in opens 15 minutes before it starts` })
    }

    const isLate = nowMinutes > minutesOf(foundSession.startTime) + 10

    const newAttendance = await Attendance.create({
      booking: foundSession._id,
      student: req.user._id,
      user: req.user._id,
      classroom: foundClassroom._id,
      date: today,
      status: isLate ? "late" : "present",
      checkInTime: now,
      method: "qr",
    })

    const createdAttendance = await Attendance.findById(newAttendance._id)
      .populate({ path: "booking", select: "date startTime endTime purpose status user", populate: { path: "user", select: "username role" } })
      .populate("classroom", "name building")
    res.status(201).json(createdAttendance)
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ message: "You already checked in for this booking" })
    }
    console.error(err)
    res.status(500).json({ message: "Internal Server Error" })
  }
})

router.get("/session/:id", authorizeRoles("instructor", "admin"), validateObjectId, async (req, res) => {
  try {
    const foundBooking = await Booking.findById(req.params.id)
      .populate("user", "username role")
      .populate("classroom", "name building checkInCode")
    if (!foundBooking) {
      return res.status(404).json({ message: "Booking not found" })
    }
    if (req.user.role !== "admin" && foundBooking.user._id.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: "You can only see attendance for your own class" })
    }

    const sessionAttendance = await populateAttendance(
      Attendance.find({ booking: foundBooking._id, student: { $ne: foundBooking.user._id } }).sort({ checkInTime: 1 }),
    )

    const counts = { present: 0, late: 0, absent: 0 }
    sessionAttendance.forEach((oneAttendance) => {
      counts[oneAttendance.status] = counts[oneAttendance.status] + 1
    })

    res.status(200).json({
      booking: {
        _id: foundBooking._id,
        date: foundBooking.date,
        startTime: foundBooking.startTime,
        endTime: foundBooking.endTime,
        purpose: foundBooking.purpose,
        status: foundBooking.status,
        user: foundBooking.user,
        classroom: { _id: foundBooking.classroom?._id, name: foundBooking.classroom?.name, building: foundBooking.classroom?.building },
      },
      checkInCode: foundBooking.classroom?.checkInCode,
      attendance: sessionAttendance,
      counts,
      total: sessionAttendance.length,
    })
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: "Internal Server Error" })
  }
})

module.exports = router
