jest.mock('../models/Class', () => ({ exists: jest.fn() }))
const Class = require('../models/Class')
jest.mock('../models/User', () => ({ findById: jest.fn() }))
jest.mock('../models/VideoChatMessage', () => ({ create: jest.fn(), find: jest.fn(), findOne: jest.fn() }))

const http = require('http')
const jwt = require('jsonwebtoken')
const { Server } = require('socket.io')
const { io: connectClient } = require('socket.io-client')
const User = require('../models/User')
const VideoChatMessage = require('../models/VideoChatMessage')
const { setupVideoCall, createRoom } = require('./videoCall')

let server
let io
let clients
let disabledUsers
const teacher = { _id: 'teacher-video-test', username: 'teacher', role: 'instructor' }
const student = { _id: 'student-video-test', username: 'student', role: 'student' }

function connect(user) {
  const token = jwt.sign(user, process.env.JWT_SECRET)
  const socket = connectClient(`http://127.0.0.1:${server.address().port}`, {
    auth: { token }, forceNew: true, reconnection: false,
  })
  clients.push(socket)
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket))
    socket.once('connect_error', reject)
  })
}

function send(socket, event, payload) {
  return new Promise((resolve, reject) => {
    socket.timeout(2000).emit(event, payload, (err, response) => err ? reject(err) : resolve(response))
  })
}

beforeEach(async () => {
  process.env.JWT_SECRET = 'video-chat-test-secret'
  clients = []
  disabledUsers = new Set()
  Class.exists.mockImplementation(async ({ _id, students }) =>
    !students || (_id === 'first' && students === student._id))
  User.findById.mockImplementation((id) => ({
    select: async () => ({ _id: id, username: id, role: id.includes('teacher') ? 'instructor' : 'student', isActive: !disabledUsers.has(id) }),
  }))
  VideoChatMessage.create.mockImplementation(async ({ roomId, sender, text }) => ({
    _id: 'message-id', roomId, text, createdAt: new Date('2026-01-01T00:00:00Z'),
    sender: { _id: sender, username: sender, role: 'student' },
    populate: async () => {},
  }))
  VideoChatMessage.find.mockReturnValue({
    sort: jest.fn().mockReturnThis(), limit: jest.fn().mockReturnThis(),
    populate: jest.fn().mockResolvedValue([]),
  })
  server = http.createServer()
  io = new Server(server)
  setupVideoCall(io)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
})

afterEach(async () => {
  clients.forEach((socket) => socket.disconnect())
  await new Promise((resolve) => io.close(resolve))
  jest.clearAllMocks()
})

test('only call participants can send and receive messages', async () => {
  const room = createRoom('Class', null, teacher, 'first')
  const teacherSocket = await connect(teacher)
  const studentSocket = await connect(student)
  const outsider = await connect({ _id: 'outsider-video-test', username: 'outsider', role: 'student' })
  const otherTeacher = { _id: 'other-teacher-video-test', username: 'other', role: 'instructor' }
  const otherRoom = createRoom('Other class', null, otherTeacher, 'second')
  const otherSocket = await connect(otherTeacher)
  expect((await send(teacherSocket, 'join-room', { roomId: room.roomId })).room.roomId).toBe(room.roomId)
  expect((await send(studentSocket, 'join-room', { roomId: room.roomId })).room.roomId).toBe(room.roomId)
  expect((await send(otherSocket, 'join-room', { roomId: otherRoom.roomId })).room.roomId).toBe(otherRoom.roomId)
  expect((await send(studentSocket, 'join-room', { roomId: otherRoom.roomId })).message).toMatch(/not assigned/)
  expect((await send(outsider, 'join-room', { roomId: room.roomId })).message).toMatch(/not assigned/)
  expect((await send(outsider, 'video-chat:send', { text: 'hello' })).ok).toBe(false)
  expect((await send(outsider, 'video-chat:history', {})).ok).toBe(false)

  const received = new Promise((resolve) => studentSocket.once('video-chat:message', resolve))
  const outsideMessage = jest.fn()
  outsider.on('video-chat:message', outsideMessage)
  const otherRoomMessage = jest.fn()
  otherSocket.on('video-chat:message', otherRoomMessage)
  const ack = await send(teacherSocket, 'video-chat:send', { text: 'hello' })
  expect(ack.ok).toBe(true)
  expect(await received).toMatchObject({ text: 'hello', sender: { id: teacher._id } })
  expect(outsideMessage).not.toHaveBeenCalled()
  expect(otherRoomMessage).not.toHaveBeenCalled()
  expect(VideoChatMessage.create).toHaveBeenCalledWith({ roomId: room.roomId, sender: teacher._id, text: 'hello' })
  expect((await send(studentSocket, 'video-chat:history', {}))).toMatchObject({ ok: true, messages: [] })
})

test('disabled call participants do not receive chat messages', async () => {
  const room = createRoom('Class', null, teacher, 'first')
  const teacherSocket = await connect(teacher)
  const studentSocket = await connect(student)
  await send(teacherSocket, 'join-room', { roomId: room.roomId })
  await send(studentSocket, 'join-room', { roomId: room.roomId })
  disabledUsers.add(student._id)
  const revoked = new Promise((resolve) => studentSocket.once('video-chat:access-revoked', resolve))
  const received = jest.fn()
  studentSocket.on('video-chat:message', received)
  expect((await send(teacherSocket, 'video-chat:send', { text: 'hello' })).ok).toBe(true)
  expect(await revoked).toHaveProperty('message')
  expect(received).not.toHaveBeenCalled()
})
