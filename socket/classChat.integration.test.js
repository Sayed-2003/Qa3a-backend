jest.mock("../models/Class", () => ({ exists: async ({ instructor }) => instructor === "teacher" }))
jest.mock("../models/User", () => ({ findById: jest.fn() }))
jest.mock("../models/ChatMessage", () => ({ create: jest.fn() }))
jest.mock("../utils/chatSession", () => ({
  ChatAccessError: class ChatAccessError extends Error {},
  getChatAccess: jest.fn(),
}))
jest.mock("../utils/chatMessage", () => ({ serializeChatMessage: jest.fn() }))

const http = require("http")
const jwt = require("jsonwebtoken")
const { Server } = require("socket.io")
const { io: connectClient } = require("socket.io-client")
const User = require("../models/User")
const ChatMessage = require("../models/ChatMessage")
const { ChatAccessError, getChatAccess } = require("../utils/chatSession")
const { serializeChatMessage } = require("../utils/chatMessage")
const configureClassChat = require("./classChat")
const { setupVideoCall, createRoom } = require("./videoCall")

let server
let io
let clients

function connect(url, token) {
  const socket = connectClient(url, { auth: { token }, forceNew: true, reconnection: false })
  clients.push(socket)
  return new Promise((resolve, reject) => {
    socket.once("connect", () => resolve(socket))
    socket.once("connect_error", reject)
  })
}

function send(socket, event, payload) {
  return new Promise((resolve, reject) => {
    socket.timeout(2000).emit(event, payload, (err, response) => err ? reject(err) : resolve(response))
  })
}

beforeEach(async () => {
  process.env.JWT_SECRET = "test-secret"
  clients = []
  User.findById.mockImplementation((id) => ({ select: async () => ({ _id: id, role: id === "teacher" ? "instructor" : "student", isActive: true }) }))
  ChatMessage.create.mockResolvedValue({ populate: async () => {} })
  serializeChatMessage.mockReturnValue({ id: "saved-message", text: "hello" })
  getChatAccess.mockResolvedValue({ booking: { _id: "booking" }, room: "chat-room" })
  server = http.createServer()
  io = new Server(server)
  configureClassChat(io)
  setupVideoCall(io)
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
})

afterEach(async () => {
  clients.forEach((socket) => socket.disconnect())
  await new Promise((resolve) => io.close(resolve))
  jest.clearAllMocks()
})

test("delivers saved messages and stops delivery after access is revoked", async () => {
  const url = `http://127.0.0.1:${server.address().port}`
  const sender = await connect(url, jwt.sign({ _id: "sender" }, process.env.JWT_SECRET))
  const student = await connect(url, jwt.sign({ _id: "student" }, process.env.JWT_SECRET))
  expect((await send(sender, "chat:join", { bookingId: "booking" })).ok).toBe(true)
  expect((await send(student, "chat:join", { bookingId: "booking" })).ok).toBe(true)

  const received = new Promise((resolve) => student.once("chat:message", resolve))
  expect((await send(sender, "chat:send", { bookingId: "booking", text: "hello" })).ok).toBe(true)
  expect(await received).toEqual({ id: "saved-message", text: "hello" })

  getChatAccess.mockImplementation(async (user) => {
    if (user._id === "student") throw new ChatAccessError("Access revoked")
    return { booking: { _id: "booking" }, room: "chat-room" }
  })
  const revoked = new Promise((resolve) => student.once("chat:access-revoked", resolve))
  const receivedAgain = jest.fn()
  student.on("chat:message", receivedAgain)
  expect((await send(sender, "chat:send", { bookingId: "booking", text: "hello" })).ok).toBe(true)
  expect(await revoked).toEqual({ message: "Access revoked" })
  expect(receivedAgain).not.toHaveBeenCalled()
})

test("handles chat and video call events on the same Socket.IO server", async () => {
  const url = `http://127.0.0.1:${server.address().port}`
  const user = { _id: "teacher", username: "teacher", role: "instructor" }
  const room = createRoom("Test class", null, user, "class")
  const teacher = await connect(url, jwt.sign(user, process.env.JWT_SECRET))

  expect((await send(teacher, "chat:join", { bookingId: "booking" })).ok).toBe(true)
  const video = await send(teacher, "join-room", { roomId: room.roomId })
  expect(video.room.roomId).toBe(room.roomId)
  expect(video.others).toEqual([])
})
