const jwt = require('jsonwebtoken')
const User = require('../models/User')

async function verifyToken(req, res, next) {
  try {
    const token = req.headers.authorization.split(' ')[1]
    const decoded = jwt.verify(token, process.env.JWT_SECRET)

    const foundUser = await User.findById(decoded._id).select('username role isActive')
    if (!foundUser || !foundUser.isActive) {
      return res.status(401).json({ message: 'Your account is disabled or no longer exists.' })
    }

    req.user = { ...decoded, username: foundUser.username, role: foundUser.role }

    next()
  } catch (err) {
    res.status(401).json({ message: 'Invalid token.' })
  }
}

module.exports = verifyToken
