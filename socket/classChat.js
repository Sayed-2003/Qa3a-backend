const jwt = require("jsonwebtoken")
const ChatMessage = require("../models/ChatMessage")
const User = require("../models/User")
const { ChatAccessError, getChatAccess } = require("../utils/chatSession")
const { serializeChatMessage } = require("../utils/chatMessage")

const MAX_MESSAGE_LENGTH = 500
const MAX_MESSAGES_PER_WINDOW = 5
const RATE_LIMIT_WINDOW_MS = 10 * 1000

function acknowledge(callback, payload) {
  if (typeof callback === "function") callback(payload)
}

function canSendMessage(socket) {
  const now = Date.now()
  const recentMessages = (socket.data.messageTimestamps || []).filter(
    (timestamp) => now - timestamp < RATE_LIMIT_WINDOW_MS,
  )

  if (recentMessages.length >= MAX_MESSAGES_PER_WINDOW) {
    socket.data.messageTimestamps = recentMessages
    return false
  }

  socket.data.messageTimestamps = [...recentMessages, now]
  return true
}

function configureClassChat(io) {
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token
      if (!token) return next(new Error("Authentication required"))

      const decoded = jwt.verify(token, process.env.JWT_SECRET)
      const user = await User.findById(decoded._id).select("username role isActive")
      if (!user || !user.isActive) return next(new Error("Authentication required"))

      socket.data.user = {
        _id: user._id.toString(),
        username: user.username,
        role: user.role,
      }
      socket.data.messageTimestamps = []
      return next()
    } catch {
      return next(new Error("Authentication required"))
    }
  })

  io.on("connection", (socket) => {
    socket.on("chat:join", async ({ bookingId } = {}, callback) => {
      try {
        const { booking, room } = await getChatAccess(socket.data.user, bookingId)
        socket.join(room)
        acknowledge(callback, {
          ok: true,
          booking: {
            id: booking._id.toString(),
            purpose: booking.purpose,
            classroom: booking.classroom?.name,
          },
        })
      } catch (err) {
        acknowledge(callback, {
          ok: false,
          message: err instanceof ChatAccessError ? err.message : "Unable to join class chat",
        })
      }
    })

    socket.on("chat:send", async ({ bookingId, text } = {}, callback) => {
      const messageText = typeof text === "string" ? text.trim() : ""
      if (!messageText || messageText.length > MAX_MESSAGE_LENGTH) {
        return acknowledge(callback, {
          ok: false,
          message: `Messages must be between 1 and ${MAX_MESSAGE_LENGTH} characters`,
        })
      }
      if (!canSendMessage(socket)) {
        return acknowledge(callback, {
          ok: false,
          message: "You are sending messages too quickly. Please wait a moment.",
        })
      }

      try {
        const { booking, room } = await getChatAccess(socket.data.user, bookingId)
        if (!socket.rooms.has(room)) {
          return acknowledge(callback, { ok: false, message: "Join the class chat before sending a message" })
        }

        const createdMessage = await ChatMessage.create({
          booking: booking._id,
          sender: socket.data.user._id,
          text: messageText,
        })
        await createdMessage.populate("sender", "username role")

        const message = serializeChatMessage(createdMessage)
        io.to(room).emit("chat:message", message)
        return acknowledge(callback, { ok: true, message })
      } catch (err) {
        return acknowledge(callback, {
          ok: false,
          message: err instanceof ChatAccessError ? err.message : "Unable to send message",
        })
      }
    })
  })
}

module.exports = configureClassChat
