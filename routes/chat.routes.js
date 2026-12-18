const router = require("express").Router()
const ChatMessage = require("../models/ChatMessage")
const verifyToken = require("../middleware/verifyToken")
const { ChatAccessError, getChatAccess } = require("../utils/chatSession")
const { serializeChatMessage } = require("../utils/chatMessage")

router.use(verifyToken)

router.get("/:bookingId/messages", async (req, res, next) => {
  try {
    const { booking } = await getChatAccess(req.user, req.params.bookingId)
    const requestedLimit = Number(req.query.limit)
    const limit = Number.isInteger(requestedLimit)
      ? Math.min(Math.max(requestedLimit, 1), 100)
      : 50

    const newestFirst = await ChatMessage.find({ booking: booking._id })
      .sort({ createdAt: -1 })
      .limit(limit)
      .populate("sender", "username role")

    return res.status(200).json({
      booking: {
        id: booking._id.toString(),
        purpose: booking.purpose,
        date: booking.date,
        startTime: booking.startTime,
        endTime: booking.endTime,
        classroom: booking.classroom,
      },
      messages: newestFirst.reverse().map(serializeChatMessage),
    })
  } catch (err) {
    if (err instanceof ChatAccessError) {
      return res.status(err.status).json({ message: err.message })
    }
    return next(err)
  }
})

module.exports = router
