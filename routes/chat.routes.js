const router = require("express").Router()
const ChatMessage = require("../models/ChatMessage")
const mongoose = require("mongoose")
const verifyToken = require("../middleware/verifyToken")
const { ChatAccessError, getChatAccess, isSessionActive, sessionWindow } = require("../utils/chatSession")
const { serializeChatMessage } = require("../utils/chatMessage")

router.use(verifyToken)

router.get("/:bookingId/messages", async (req, res, next) => {
  try {
    const { booking } = await getChatAccess(req.user, req.params.bookingId, { history: true })
    const requestedLimit = Number(req.query.limit)
    const limit = Number.isInteger(requestedLimit)
      ? Math.min(Math.max(requestedLimit, 1), 100)
      : 50

    const filter = { booking: booking._id }
    if (req.query.before) {
      if (!mongoose.isValidObjectId(req.query.before)) {
        return res.status(400).json({ message: "Invalid history cursor" })
      }
      const cursor = await ChatMessage.findOne({ _id: req.query.before, booking: booking._id })
      if (!cursor) return res.status(400).json({ message: "Invalid history cursor" })
      filter.$or = [
        { createdAt: { $lt: cursor.createdAt } },
        { createdAt: cursor.createdAt, _id: { $lt: cursor._id } },
      ]
    }
    const newestFirst = await ChatMessage.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit + 1)
      .populate("sender", "username role")
    const hasMore = newestFirst.length > limit
    if (hasMore) newestFirst.pop()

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
      hasMore,
      active: isSessionActive(booking),
      closesAt: sessionWindow(booking).closesAt,
    })
  } catch (err) {
    if (err instanceof ChatAccessError) {
      return res.status(err.status).json({ message: err.message })
    }
    return next(err)
  }
})

module.exports = router
