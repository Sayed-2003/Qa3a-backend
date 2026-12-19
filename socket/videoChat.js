const jwt = require("jsonwebtoken")
const mongoose = require("mongoose")
const VideoChatMessage = require("../models/VideoChatMessage")
const User = require("../models/User")

const sentByUser = new Map()
const RATE_WINDOW = 10000
const MAX_MESSAGES = 5

class VideoChatError extends Error {}

function serialize(message) {
  return {
    id: message._id.toString(),
    text: message.text,
    createdAt: message.createdAt,
    sender: message.sender && {
      id: message.sender._id.toString(),
      username: message.sender.username,
      role: message.sender.role,
    },
  }
}

function acknowledge(callback, response) {
  if (typeof callback === "function") callback(response)
}

async function checkAccess(socket, rooms) {
  let identity
  try {
    identity = jwt.verify(socket.handshake.auth?.token, process.env.JWT_SECRET)
  } catch {
    throw new VideoChatError("Your session has expired. Please sign in again.")
  }
  const room = rooms[socket.roomId]
  if (!room || !room.participants[socket.id] || !socket.rooms.has(socket.roomId)) {
    throw new VideoChatError("Join the video call to use its chat.")
  }
  const user = await User.findById(identity._id).select("username role isActive")
  if (!user?.isActive) throw new VideoChatError("Your account is disabled or unavailable.")
  if (rooms[room.roomId] !== room || socket.roomId !== room.roomId || !room.participants[socket.id]) {
    throw new VideoChatError("Join the video call to use its chat.")
  }
  return { room, user }
}

function withinRateLimit(userId) {
  const now = Date.now()
  for (const [id, timestamps] of sentByUser) {
    if (now - timestamps[timestamps.length - 1] >= RATE_WINDOW) sentByUser.delete(id)
  }
  const timestamps = (sentByUser.get(userId) || []).filter((time) => now - time < RATE_WINDOW)
  if (timestamps.length >= MAX_MESSAGES) return false
  sentByUser.set(userId, [...timestamps, now])
  return true
}

function setupVideoChat(io, socket, rooms) {
  socket.on("video-chat:history", async (payload, callback) => {
    try {
      const { room } = await checkAccess(socket, rooms)
      const filter = { roomId: room.roomId }
      if (payload?.before) {
        if (!mongoose.isValidObjectId(payload.before)) throw new VideoChatError("Invalid history cursor.")
        const cursor = await VideoChatMessage.findOne({ _id: payload.before, roomId: room.roomId })
        if (!cursor) throw new VideoChatError("Invalid history cursor.")
        filter.$or = [
          { createdAt: { $lt: cursor.createdAt } },
          { createdAt: cursor.createdAt, _id: { $lt: cursor._id } },
        ]
      }
      const messages = await VideoChatMessage.find(filter)
        .sort({ createdAt: -1, _id: -1 }).limit(51).populate("sender", "username role")
      const hasMore = messages.length > 50
      if (hasMore) messages.pop()
      await checkAccess(socket, rooms)
      acknowledge(callback, { ok: true, messages: messages.reverse().map(serialize), hasMore })
    } catch (err) {
      acknowledge(callback, { ok: false, message: err instanceof VideoChatError ? err.message : "Unable to load messages." })
    }
  })

  socket.on("video-chat:send", async (payload, callback) => {
    const text = typeof payload?.text === "string" ? payload.text.trim() : ""
    if (!text || text.length > 500) {
      return acknowledge(callback, { ok: false, message: "Messages must be between 1 and 500 characters." })
    }
    try {
      const { room, user } = await checkAccess(socket, rooms)
      if (!withinRateLimit(user._id.toString())) {
        return acknowledge(callback, { ok: false, message: "You're sending messages too quickly. Please wait." })
      }
      const message = await VideoChatMessage.create({ roomId: room.roomId, sender: user._id, text })
      await message.populate("sender", "username role")
      const serialized = serialize(message)
      const members = await io.in(room.roomId).fetchSockets()
      await Promise.all(members.map(async (member) => {
        try {
          // A participant may have left or been disabled while a message was saved.
          await checkAccess(member, rooms)
          if (member.roomId === room.roomId) member.emit("video-chat:message", serialized)
        } catch {
          member.emit("video-chat:access-revoked", { message: "Your chat access is no longer available." })
        }
      }))
      return acknowledge(callback, { ok: true, message: serialized })
    } catch (err) {
      return acknowledge(callback, { ok: false, message: err instanceof VideoChatError ? err.message : "Unable to send message." })
    }
  })
}

module.exports = { setupVideoChat }
