const router = require("express").Router()
const mongoose = require("mongoose")
const verifyToken = require("../middleware/verifyToken")
const authorizeRoles = require("../middleware/authorizeRoles")
const Classroom = require("../models/Classroom")
const { getActiveRooms, createRoom } = require("../socket/videoCall")


router.get("/", verifyToken, (req, res) => {
  res.status(200).json(getActiveRooms())
})


router.post("/", verifyToken, authorizeRoles("instructor"), async (req, res) => {
  try {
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

    const createdCall = createRoom(req.body.title, classroomName, req.user)
    res.status(201).json(createdCall)
  } catch (err) {
    console.log(err)
    res.status(500).json({ message: "Internal Server Error" })
  }
})

module.exports = router
