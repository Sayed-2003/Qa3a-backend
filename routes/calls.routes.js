const router = require("express").Router()
const mongoose = require("mongoose")
const verifyToken = require("../middleware/verifyToken")
const authorizeRoles = require("../middleware/authorizeRoles")
const Class = require("../models/Class")
const Classroom = require("../models/Classroom")
const { getActiveRooms, createRoom } = require("../socket/videoCall")


router.get("/", verifyToken, authorizeRoles("student", "instructor"), async (req, res) => {
  const filter = req.user.role === "student" ? { students: req.user._id } : { instructor: req.user._id }
  if (req.query.classId !== undefined) {
    if (!mongoose.isObjectIdOrHexString(req.query.classId)) return res.sendStatus(400)
    filter._id = req.query.classId
  }
  const classes = await Class.find(filter).select("instructor")
  const owners = new Map(classes.map(c => [String(c._id), String(c.instructor)]))
  res.json(getActiveRooms(owners))
})


router.post("/", verifyToken, authorizeRoles("instructor"), async (req, res) => {
  try {
    const classId = req.body?.classId
    if (!mongoose.isObjectIdOrHexString(classId)) return res.status(400).json({ message: "Choose a class." })
    const assigned = await Class.findOne({ _id: classId, instructor: req.user._id }).select("code")
    if (!assigned) return res.status(403).json({ message: "You do not teach this class." })
    let classroomName = null

    if (req.body.classroom) {
      if (!mongoose.Types.ObjectId.isValid(req.body.classroom)) {
        return res.status(400).json({ message: "A valid classroom id is required" })
      }
      const foundClassroom = await Classroom.findById(req.body.classroom)
      if (!foundClassroom) {
        return res.status(404).json({ message: "Classroom not found" })
      }
      classroomName = foundClassroom.name
    }

    const createdCall = createRoom(req.body.title, classroomName, req.user, String(assigned._id))
    res.status(201).json(createdCall)
  } catch (err) {
    console.log(err)
    res.status(500).json({ message: "Internal Server Error" })
  }
})

module.exports = router
