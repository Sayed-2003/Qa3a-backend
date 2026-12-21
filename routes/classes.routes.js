const ClassAttendance = require("../models/ClassAttendance")
const { campusToday } = require("../utils/campusTime")
const router = require("express").Router()
const mongoose = require("mongoose")
const Class = require("../models/Class")
const User = require("../models/User")
const verifyToken = require("../middleware/verifyToken")
const authorizeRoles = require("../middleware/authorizeRoles")
const validateObjectId = require("../middleware/validateObjectId")

router.use(verifyToken)

const withRoster = (query) => query
  .populate("instructor", "username email role")
  .populate("students", "username email role")

async function validateRoster({ instructor, students = [] }) {
  if (!mongoose.isValidObjectId(instructor)) return { error: "Choose a valid instructor" }
  if (!Array.isArray(students) || students.some((id) => !mongoose.isValidObjectId(id))) {
    return { error: "Students must be a list of valid users" }
  }

  const studentIds = [...new Set(students.map(String))]
  if (studentIds.includes(String(instructor))) {
    return { error: "An instructor cannot also be a student in the same class" }
  }

  const people = await User.find({ _id: { $in: [instructor, ...studentIds] } }).select("role isActive")
  const teacher = people.find((person) => person._id.toString() === String(instructor))
  const selectedStudents = people.filter((person) => person._id.toString() !== String(instructor))

  if (!teacher || teacher.role !== "instructor" || !teacher.isActive) {
    return { error: "The selected instructor must be an active instructor" }
  }
  if (selectedStudents.length !== studentIds.length || selectedStudents.some((person) => person.role !== "student" || !person.isActive)) {
    return { error: "Every selected student must be an active student" }
  }

  return { instructor, students: studentIds }
}

router.get("/", async (req, res, next) => {
  try {
    const filter = req.user.role === "admin"
      ? {}
      : req.user.role === "instructor"
        ? { instructor: req.user._id }
        : { students: req.user._id }
    const classes = await withRoster(Class.find(filter).select("-announcements").sort({ code: 1, name: 1 }))
    return res.status(200).json(classes)
  } catch (err) {
    return next(err)
  }
})

router.get("/:id", validateObjectId, async (req, res, next) => {
  try {
    const oneClass = await withRoster(Class.findById(req.params.id))
    if (!oneClass) return res.status(404).json({ message: "Class not found" })

    const userId = req.user._id.toString()
    const assigned = req.user.role === "admin"
      || (req.user.role === "instructor" && String(oneClass.instructor?._id) === userId)
      || (req.user.role === "student" && oneClass.students.some(student => String(student._id) === userId))
    if (!assigned) return res.status(403).json({ message: "You are not assigned to this class" })

    return res.status(200).json(oneClass)
  } catch (err) {
    return next(err)
  }
})

async function loadTeachingClass(req, res, next) {
  const course = await Class.findOne({ _id: req.params.id, instructor: req.user._id })
    .select("code name students")
  if (!course) return res.status(403).json({ message: "You do not teach this class." })
  req.course = course
  next()
}

const attendanceAccess = [authorizeRoles("instructor"), validateObjectId, loadTeachingClass]

router.get("/:id/attendance", ...attendanceAccess, async (req, res) => {
  const date = campusToday()
  const sheet = await ClassAttendance.findOne({ course: req.course._id, date })
  res.json({ date, marks: sheet?.marks || [] })
})

router.put("/:id/attendance", ...attendanceAccess, async (req, res) => {
  const { date, marks } = req.body || {}
  if (date !== campusToday()) {
    return res.status(409).json({ message: "The day has changed. Reopen attendance." })
  }
  const remaining = new Set(req.course.students.map(String))
  if (!Array.isArray(marks) || !marks.length || marks.some(mark =>
    !remaining.delete(mark?.student) || !["present", "late", "absent"].includes(mark.status)
  ) || remaining.size) {
    return res.status(400).json({ message: "Mark every enrolled student exactly once. Reload if the roster changed." })
  }
  const sheet = await ClassAttendance.findOneAndUpdate(
    { course: req.course._id, date },
    { $set: {
      markedBy: req.user._id,
      className: req.course.code + " - " + req.course.name,
      marks: marks.map(({ student, status }) => ({ student, status })),
    } },
    { upsert: true, returnDocument: "after", runValidators: true },
  )
  res.json({ date, marks: sheet.marks })
})

router.post("/:id/announcements", authorizeRoles("instructor"), validateObjectId, async (req, res) => {
  const text = typeof req.body?.text === "string" ? req.body.text.trim() : ""
  if (!text || text.length > 3000) {
    return res.status(400).json({ message: "Enter an announcement of 1 to 3000 characters." })
  }
  const updated = await Class.findOneAndUpdate(
    { _id: req.params.id, instructor: req.user._id },
    { $push: { announcements: { text, author: req.user.username } } },
    { new: true, runValidators: true },
  )
  if (!updated) return res.status(403).json({ message: "You do not teach this class." })
  return res.status(201).json(updated.announcements.at(-1))
})

router.post("/", authorizeRoles("admin"), async (req, res, next) => {
  try {
    const { name, code, instructor, students = [] } = req.body || {}
    if (!String(name || "").trim() || !String(code || "").trim()) {
      return res.status(400).json({ message: "Class name and code are required" })
    }
    const roster = await validateRoster({ instructor, students })
    if (roster.error) return res.status(400).json({ message: roster.error })

    const created = await Class.create({ name: name.trim(), code: code.trim(), ...roster })
    return res.status(201).json(await withRoster(Class.findById(created._id)))
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ message: "A class with this code already exists" })
    return next(err)
  }
})

router.put("/:id", authorizeRoles("admin"), validateObjectId, async (req, res, next) => {
  try {
    const oneClass = await Class.findById(req.params.id)
    if (!oneClass) return res.status(404).json({ message: "Class not found" })

    const name = req.body?.name === undefined ? oneClass.name : String(req.body.name).trim()
    const code = req.body?.code === undefined ? oneClass.code : String(req.body.code).trim()
    if (!name || !code) return res.status(400).json({ message: "Class name and code are required" })

    const roster = await validateRoster({
      instructor: req.body?.instructor === undefined ? oneClass.instructor : req.body.instructor,
      students: req.body?.students === undefined ? oneClass.students : req.body.students,
    })
    if (roster.error) return res.status(400).json({ message: roster.error })

    oneClass.set({ name, code, ...roster })
    await oneClass.save()
    return res.status(200).json(await withRoster(Class.findById(oneClass._id)))
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ message: "A class with this code already exists" })
    return next(err)
  }
})

router.delete("/:id", authorizeRoles("admin"), validateObjectId, async (req, res, next) => {
  try {
    const deleted = await Class.findByIdAndDelete(req.params.id)
    if (!deleted) return res.status(404).json({ message: "Class not found" })
    return res.status(200).json({ message: "Class deleted" })
  } catch (err) {
    return next(err)
  }
})

module.exports = router
