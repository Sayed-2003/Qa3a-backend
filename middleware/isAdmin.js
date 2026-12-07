const User = require("../models/User");

async function isAdmin(req, res, next) {
  try {
    const user = await User.findById(req.user._id);
    if (user?.role !== "admin") {
      return res.status(403).json({ message: "Admins only" });
    }
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = isAdmin;