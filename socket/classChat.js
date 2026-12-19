const jwt = require("jsonwebtoken")
const ChatMessage = require("../models/ChatMessage")
const User = require("../models/User")
const { ChatAccessError, getChatAccess } = require("../utils/chatSession")
const { serializeChatMessage } = require("../utils/chatMessage")

const MAX_MESSAGE_LENGTH = 500
const MAX_MESSAGES_PER_WINDOW = 5
const RATE_LIMIT_WINDOW_MS = 10 * 1000
const messageTimestamps = new Map()

function acknowledge(callback, payload) {
  if (typeof callback === "function") callback(payload)
}

function canSendMessage(userId) {
  const now = Date.now()
  for (const [id, timestamps] of messageTimestamps) {
    if (now - timestamps[timestamps.length - 1] >= RATE_LIMIT_WINDOW_MS) messageTimestamps.delete(id)
  }
  const recentMessages = (messageTimestamps.get(userId) || []).filter(
    (timestamp) => now - timestamp < RATE_LIMIT_WINDOW_MS,
  )

  if (recentMessages.length >= MAX_MESSAGES_PER_WINDOW) {
    messageTimestamps.set(userId, recentMessages)
    return false
  }

  messageTimestamps.set(userId, [...recentMessages, now])
  return true
}

async function checkSocketAccess(socket, bookingId) {
  let decoded
  try {
    decoded = jwt.verify(socket.handshake.auth?.token, process.env.JWT_SECRET)
  } catch {
    throw new ChatAccessError(401, "Your session has expired. Please sign in again.")
  }
  return getChatAccess(decoded, bookingId)
}

async function deliverToAuthorizedMembers(io, room, bookingId, message) {
  const sockets = await io.in(room).fetchSockets()
  await Promise.all(sockets.map(async (member) => {
    try {
      await checkSocketAccess(member, bookingId)
      member.emit("chat:message", message)
    } catch (err) {
      // Fail closed, including when access cannot be verified because the database is unavailable.
      await member.leave(room)
      member.emit("chat:access-revoked", {
        message: err instanceof ChatAccessError ? err.message : "Unable to verify class chat access",
      })
    }
  }))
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
      return next()
    } catch {
      return next(new Error("Authentication required"))
    }
  })

  io.on("connection", (socket) => {
    socket.on("chat:join", async (payload, callback) => {
      try {
        const { booking, room } = await checkSocketAccess(socket, payload?.bookingId)
        await socket.join(room)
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

    socket.on("chat:send", async (payload, callback) => {
      const { bookingId, text } = payload && typeof payload === "object" ? payload : {}
      const messageText = typeof text === "string" ? text.trim() : ""
      if (!messageText || messageText.length > MAX_MESSAGE_LENGTH) {
        return acknowledge(callback, {
          ok: false,
          message: `Messages must be between 1 and ${MAX_MESSAGE_LENGTH} characters`,
        })
      }
      if (!canSendMessage(socket.data.user._id)) {
        return acknowledge(callback, {
          ok: false,
          message: "You are sending messages too quickly. Please wait a moment.",
        })
      }

      try {
        const { booking, room } = await checkSocketAccess(socket, bookingId)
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
        await deliverToAuthorizedMembers(io, room, bookingId, message)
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
