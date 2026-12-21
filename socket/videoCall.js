const Class = require("../models/Class")
const User = require("../models/User")
const jwt = require("jsonwebtoken")
const crypto = require("crypto")
const { setupVideoChat } = require("./videoChat")

const rooms = Object.create(null)
const EMPTY_ROOM_MINUTES = 10

function removeEmptyRooms() {
  const now = Date.now()
  Object.values(rooms).forEach((oneRoom) => {
    const isEmpty = Object.keys(oneRoom.participants).length === 0
    if (isEmpty && now - oneRoom.emptySince.getTime() > EMPTY_ROOM_MINUTES * 60 * 1000) {
      delete rooms[oneRoom.roomId]
    }
  })
}

function roomInfo(room) {
  return {
    roomId: room.roomId,
    classId: room.classId,
    title: room.title,
    classroomName: room.classroomName,
    instructorName: room.instructorName,
    createdAt: room.createdAt,
    participantsCount: Object.keys(room.participants).length,
  }
}

function getActiveRooms(owners) {
  return Object.values(rooms).filter(room => owners.get(room.classId) === room.instructorId).map(roomInfo)
}

function createRoom(title, classroomName, user, classId) {
  const roomId = crypto.randomUUID()
  rooms[roomId] = {
    roomId,
    classId,
    title: title?.trim() || `${user.username}'s class`,
    classroomName,
    instructorId: String(user._id),
    instructorName: user.username,
    createdAt: new Date(),
    emptySince: new Date(),
    participants: {},
  }
  return roomInfo(rooms[roomId])
}

function setupVideoCall(io) {
  setInterval(removeEmptyRooms, 60 * 1000).unref()

  io.use((socket, next) => {
    try {
      const decoded = jwt.verify(socket.handshake.auth.token, process.env.JWT_SECRET)
      socket.user = decoded
      next()
    } catch (err) {
      next(new Error("Invalid token."))
    }
  })

  io.on("connection", (socket) => {
    setupVideoChat(io, socket, rooms)
    function leaveRoom() {
      const roomId = socket.roomId
      const foundRoom = rooms[roomId]
      if (!foundRoom) return

      delete foundRoom.participants[socket.id]
      if (Object.keys(foundRoom.participants).length === 0) foundRoom.emptySince = new Date()
      socket.leave(roomId)
      socket.roomId = null

      if (foundRoom.instructorId === socket.user._id) {
        socket.to(roomId).emit("call-ended")
        io.in(roomId).socketsLeave(roomId)
        delete rooms[roomId]
      } else {
        socket.to(roomId).emit("user-left", { socketId: socket.id })
      }
    }


    socket.on("join-room", async ({ roomId }, callback) => {
      if (typeof callback !== "function" || typeof roomId !== "string") return
      const foundRoom = rooms[roomId]
      if (!foundRoom) return callback({ message: "This call does not exist or it has ended." })

      const isOwner = foundRoom.instructorId === socket.user._id
      try {
        const user = await User.findById(socket.user._id).select("role isActive")
        const filter = { _id: foundRoom.classId, instructor: foundRoom.instructorId }
        if (!isOwner) filter.students = socket.user._id
        if (!user?.isActive || user.role !== (isOwner ? "instructor" : "student") ||
            !await Class.exists(filter)) {
          return callback({ message: "You are not assigned to this class." })
        }
      } catch {
        return callback({ message: "Could not verify class access." })
      }
      if (!socket.connected || rooms[roomId] !== foundRoom) return callback({ message: "Call ended." })
      const instructorIsHere = Object.values(foundRoom.participants).some((oneParticipant) => oneParticipant.role === "instructor")
      if (!isOwner && !instructorIsHere) {
        return callback({ message: "Wait for the instructor to join first." })
      }

      if (socket.roomId !== roomId) leaveRoom()

      const others = Object.entries(foundRoom.participants).map(([socketId, oneParticipant]) => ({ socketId, ...oneParticipant }))

      foundRoom.participants[socket.id] = {
        userId: socket.user._id,
        username: socket.user.username,
        role: isOwner ? "instructor" : "student",
      }
      socket.join(roomId)
      socket.roomId = roomId

      callback({ room: roomInfo(foundRoom), others })
    })


    socket.on("calling", (message) => {
      const foundRoom = rooms[socket.roomId]
      if (!foundRoom || !foundRoom.participants[message.to]) return

      io.to(message.to).emit("calling", {
        type: message.type,
        sdp: message.sdp,
        candidate: message.candidate,
        from: socket.id,
        user: foundRoom.participants[socket.id],
      })
    })


    socket.on("leave-room", leaveRoom)

    socket.on("disconnect", leaveRoom)
  })
}

module.exports = { setupVideoCall, getActiveRooms, createRoom, removeEmptyRooms }
