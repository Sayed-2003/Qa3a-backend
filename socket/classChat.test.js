jest.mock("jsonwebtoken", () => ({ verify: jest.fn() }))
jest.mock("../models/User", () => ({ findById: jest.fn() }))
jest.mock("../models/ChatMessage", () => ({ create: jest.fn() }))
jest.mock("../utils/chatSession", () => ({
  ChatAccessError: class ChatAccessError extends Error {},
  getChatAccess: jest.fn(),
}))
jest.mock("../utils/chatMessage", () => ({ serializeChatMessage: jest.fn() }))

const jwt = require("jsonwebtoken")
const User = require("../models/User")
const ChatMessage = require("../models/ChatMessage")
const { ChatAccessError, getChatAccess } = require("../utils/chatSession")
const { serializeChatMessage } = require("../utils/chatMessage")
const configureClassChat = require("./classChat")

function setupSocket(userId, token = userId) {
  const handlers = {}
  return {
    handshake: { auth: { token } },
    data: { user: { _id: userId } },
    rooms: new Set(["room"]),
    on: (name, handler) => { handlers[name] = handler },
    join: jest.fn(),
    leave: jest.fn(),
    emit: jest.fn(),
    handlers,
  }
}

function setupServer(members) {
  const io = {
    use: jest.fn(),
    on: jest.fn(),
    in: jest.fn(() => ({ fetchSockets: jest.fn().mockResolvedValue(members) })),
  }
  configureClassChat(io)
  const connect = io.on.mock.calls[0][1]
  return { io, connect }
}

beforeEach(() => {
  jest.clearAllMocks()
  jwt.verify.mockImplementation((token) => {
    if (token === "expired") throw new Error("expired")
    return { _id: token }
  })
  getChatAccess.mockResolvedValue({ booking: { _id: "booking" }, room: "room" })
  ChatMessage.create.mockResolvedValue({ populate: jest.fn().mockResolvedValue(undefined) })
  serializeChatMessage.mockReturnValue({ id: "message", text: "hello" })
})

test("checks each recipient and removes revoked or expired users before delivery", async () => {
  const sender = setupSocket("sender-access-test")
  const revoked = setupSocket("revoked")
  const expired = setupSocket("expired-user", "expired")
  getChatAccess.mockImplementation(async (user) => {
    if (user._id === "revoked") throw new ChatAccessError("Access removed")
    return { booking: { _id: "booking" }, room: "room" }
  })
  const { connect } = setupServer([sender, revoked, expired])
  connect(sender)
  const ack = jest.fn()

  await sender.handlers["chat:send"]({ bookingId: "booking", text: "hello" }, ack)

  expect(sender.emit).toHaveBeenCalledWith("chat:message", expect.objectContaining({ text: "hello" }))
  expect(revoked.leave).toHaveBeenCalledWith("room")
  expect(expired.leave).toHaveBeenCalledWith("room")
  expect(revoked.emit).toHaveBeenCalledWith("chat:access-revoked", expect.any(Object))
  expect(revoked.emit).not.toHaveBeenCalledWith("chat:message", expect.anything())
  expect(ack).toHaveBeenCalledWith(expect.objectContaining({ ok: true }))
})

test("rate limit applies across sockets for the same user", async () => {
  const first = setupSocket("sender-rate-test")
  const second = setupSocket("sender-rate-test")
  const { connect } = setupServer([first])
  connect(first)
  connect(second)
  for (let i = 0; i < 5; i++) {
    await first.handlers["chat:send"]({ bookingId: "booking", text: "hello" }, jest.fn())
  }
  const ack = jest.fn()
  await second.handlers["chat:send"]({ bookingId: "booking", text: "hello" }, ack)
  expect(ack).toHaveBeenCalledWith(expect.objectContaining({ ok: false, message: expect.stringContaining("quickly") }))
  expect(ChatMessage.create).toHaveBeenCalledTimes(5)
})

test("handles malformed messages and rejects expired tokens", async () => {
  const socket = setupSocket("malformed-user", "expired")
  const { connect } = setupServer([])
  connect(socket)
  const invalidAck = jest.fn()
  await socket.handlers["chat:send"](null, invalidAck)
  expect(invalidAck).toHaveBeenCalledWith(expect.objectContaining({ ok: false }))

  const expiredAck = jest.fn()
  await socket.handlers["chat:join"]({ bookingId: "booking" }, expiredAck)
  expect(expiredAck).toHaveBeenCalledWith(expect.objectContaining({ ok: false }))
  expect(socket.join).not.toHaveBeenCalled()
})

test("socket handshake rejects a disabled account", async () => {
  User.findById.mockReturnValue({ select: jest.fn().mockResolvedValue({ isActive: false }) })
  const { io } = setupServer([])
  const next = jest.fn()
  await io.use.mock.calls[0][0](setupSocket("disabled"), next)
  expect(next).toHaveBeenCalledWith(expect.any(Error))
})
