// middleware/authorizeRoles.js

// This middleware checks the role of the logged in user
// ALWAYS use it after verifyToken because it needs req.user
// Example: router.get('/', verifyToken, authorizeRoles('admin'), ...)
// Example: router.post('/', verifyToken, authorizeRoles('admin', 'instructor'), ...)

function authorizeRoles(...allowedRoles) {
  return function (req, res, next) {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ message: "You are not allowed to do this action." });
    }
    next();
  };
}

module.exports = authorizeRoles;
