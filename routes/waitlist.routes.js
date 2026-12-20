const router = require("express").Router()
const mongoose = require("mongoose")
const Classroom = require("../models/Classroom")
const WaitlistEntry = require("../models/WaitlistEntry")
const verifyToken = require("../middleware/verifyToken")
const validateObjectId = require("../middleware/validateObjectId")
const { OPERATING_HOURS, parseTime } = require("../utils/bookingTime")
const { campusNow } = require("../utils/campusTime")
const { findConflict } = require("../utils/safeBooking")

router.post("/", verifyToken, async (req, res) => {
  try {
    const { classroom, date, startTime, endTime, purpose, attendees } = req.body || {}
    if (!classroom || !date || !startTime || !endTime || !purpose?.trim() || attendees === undefined) {
      return res.status(400).json({ message: "classroom, date, startTime, endTime, purpose, and attendees are required" })
    }

    const startMinutes = parseTime(startTime)
    const endMinutes = parseTime(endTime)
    if (startMinutes === null || endMinutes === null || startMinutes >= endMinutes) {
      return res.status(400).json({ message: "Choose a valid start and end time" })
    }
    if (startMinutes < OPERATING_HOURS.start || endMinutes > OPERATING_HOURS.end) {
      return res.status(400).json({ message: "Bookings must be within 08:00-22:00" })
    }

    if (!mongoose.Types.ObjectId.isValid(classroom)) {
      return res.status(404).json({ message: "Classroom not found" })
    }
    const foundClassroom = await Classroom.findById(classroom)
    if (!foundClassroom) return res.status(404).json({ message: "Classroom not found" })

    const count = Number(attendees)
    if (!Number.isInteger(count) || count < 1 || count > foundClassroom.capacity) {
      return res.status(400).json({ message: `Attendees must be from 1 to ${foundClassroom.capacity}` })
    }

    const day = new Date(date)
    if (Number.isNaN(day.getTime())) return res.status(400).json({ message: "Invalid date" })
    day.setUTCHours(0, 0, 0, 0)
    const start = new Date(day)
    start.setUTCHours(0, startMinutes, 0, 0)
    if (start <= campusNow()) {
      return res.status(400).json({ message: "You can only join the waitlist for a future time" })
    }

    const slot = { date: day, startTime, endTime }
    const foundConflict = await findConflict(classroom, slot)
    if (!foundConflict) {
      return res.status(400).json({ message: "This time is free, you can book it directly" })
    }
    if (foundConflict.user.toString() === req.user._id.toString()) {
      return res.status(400).json({ message: "You already have a booking at this time" })
    }

    const foundEntry = await WaitlistEntry.findOne({ user: req.user._id, classroom, date: day, startTime, endTime, status: "waiting" })
    if (foundEntry) {
      return res.status(400).json({ message: "You are already on the waitlist for this time" })
    }

    const createdEntry = await WaitlistEntry.create({
      user: req.user._id,
      classroom,
      date: day,
      startTime,
      endTime,
      purpose: purpose.trim(),
      attendees: count,
    })
    const position = await WaitlistEntry.countDocuments({
      classroom,
      date: day,
      status: "waiting",
      createdAt: { $lte: createdEntry.createdAt },
    })
    res.status(201).json({ ...createdEntry.toJSON(), position })
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: "Internal Server Error" })
  }
})

router.get("/me", verifyToken, async (req, res) => {
  try {
    const allEntries = await WaitlistEntry.find({ user: req.user._id, status: "waiting" })
      .populate("classroom", "name building")
      .sort({ date: 1, startTime: 1 })
    res.status(200).json(allEntries)
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: "Internal Server Error" })
  }
})

router.delete("/:id", verifyToken, validateObjectId, async (req, res) => {
  try {
    const foundEntry = await WaitlistEntry.findById(req.params.id)
    if (!foundEntry) return res.status(404).json({ message: "Waitlist entry not found" })
    if (foundEntry.user.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: "Not authorized to change this waitlist entry" })
    }
    if (foundEntry.status !== "waiting") {
      return res.status(400).json({ message: "You are no longer on this waitlist" })
    }

    foundEntry.status = "left"
    await foundEntry.save()
    res.status(200).json({ message: "You left the waitlist" })
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: "Internal Server Error" })
  }
})

module.exports = router
