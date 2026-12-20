const router = require("express").Router()
const verifyToken = require("../middleware/verifyToken")
const validateObjectId = require("../middleware/validateObjectId")
const Notification = require("../models/Notification")

router.use(verifyToken)


router.get("/", async (req, res) => {
  try {
    const myNotifications = await Notification.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(50)
    const unreadCount = await Notification.countDocuments({ user: req.user._id, isRead: false })
    res.status(200).json({ notifications: myNotifications, unreadCount })
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: "Internal Server Error" })
  }
})


router.put("/read-all", async (req, res) => {
  try {
    await Notification.updateMany({ user: req.user._id, isRead: false }, { isRead: true })
    res.status(200).json({ message: "All notifications marked as read" })
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: "Internal Server Error" })
  }
})


router.put("/:id/read", validateObjectId, async (req, res) => {
  try {
    const updatedNotification = await Notification.findOneAndUpdate(
      { _id: req.params.id, user: req.user._id },
      { isRead: true },
      { returnDocument: "after" },
    )
    if (!updatedNotification) {
      return res.status(404).json({ message: "Notification not found" })
    }
    res.status(200).json(updatedNotification)
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: "Internal Server Error" })
  }
})

module.exports = router
